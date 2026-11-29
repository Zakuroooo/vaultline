import crypto from "node:crypto";
import { Types } from "mongoose";
import { z } from "zod";
import { assertCan, assertGrantAllowed, type AuthContext } from "../authz";
import { hashToken } from "../auth";
import { badRequest, conflict, forbidden, gone, notFound } from "../errors";
import { DocumentModel, Group, ROLES, ShareLink, User, type DocumentDoc } from "../models";
import { parseId } from "./documents";
import { audit } from "../audit";

async function loadDoc(id: string) {
  const doc = await DocumentModel.findById(parseId(id)).lean<DocumentDoc>();
  if (!doc) throw notFound();
  return doc;
}

export function requireAdmin(ctx: AuthContext) {
  if (ctx.user.role !== "admin") throw forbidden("Admins only");
}

// ---------- Per-document sharing ----------
export const GrantBody = z.object({
  principalType: z.enum(["user", "group"]),
  principalId: z.string(),
  level: z.enum(["view", "edit"]),
});

export async function listShares(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "share");
  const userIds = doc.acl.filter((a) => a.principalType === "user").map((a) => a.principalId);
  const groupIds = doc.acl.filter((a) => a.principalType === "group").map((a) => a.principalId);
  const [users, groups] = await Promise.all([
    User.find({ _id: { $in: userIds } }, { name: 1, role: 1 }).lean(),
    Group.find({ _id: { $in: groupIds } }, { name: 1 }).lean(),
  ]);
  const names = new Map<string, { name: string; role?: string }>([
    ...users.map((u) => [String(u._id), { name: u.name, role: u.role }] as const),
    ...groups.map((g) => [String(g._id), { name: g.name }] as const),
  ]);
  return doc.acl.map((a) => ({
    principalType: a.principalType,
    principalId: String(a.principalId),
    name: names.get(String(a.principalId))?.name ?? "(removed)",
    role: names.get(String(a.principalId))?.role,
    level: a.level,
    grantedAt: a.grantedAt,
  }));
}

export async function grant(ctx: AuthContext, id: string, body: unknown) {
  const { principalType, principalId: rawPid, level } = GrantBody.parse(body);
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "share");
  if (!Types.ObjectId.isValid(rawPid)) throw badRequest("Unknown user or group");
  const principalId = new Types.ObjectId(rawPid);

  let targetName = "";
  if (principalType === "user") {
    const target = await User.findById(principalId, { role: 1, name: 1 }).lean();
    if (!target) throw badRequest("Unknown user");
    targetName = target.name;
    assertGrantAllowed(
      ctx,
      { principalType, role: target.role, isOwner: doc.ownerId.equals(principalId), isSelf: ctx.user._id.equals(principalId) },
      level,
    );
  } else {
    const group = await Group.findById(principalId, { name: 1 }).lean();
    if (!group) throw badRequest("Unknown group");
    targetName = `group ${group.name}`;
    assertGrantAllowed(ctx, { principalType }, level);
  }

  // Upsert without a read-modify-write race: update in place if present, otherwise push if still absent.
  const now = new Date();
  const updated = await DocumentModel.updateOne(
    { _id: doc._id, acl: { $elemMatch: { principalType, principalId } } },
    { $set: { "acl.$.level": level, "acl.$.grantedBy": ctx.user._id, "acl.$.grantedAt": now } },
  );
  if (updated.matchedCount === 0) {
    await DocumentModel.updateOne(
      { _id: doc._id, acl: { $not: { $elemMatch: { principalType, principalId } } } },
      { $push: { acl: { principalType, principalId, level, grantedBy: ctx.user._id, grantedAt: now } } },
    );
  }
  await audit(ctx, "share_grant", doc, `${principalType} ${String(principalId)} (${targetName}) → can ${level}`);
  return listShares(ctx, id);
}

export async function revokeShare(ctx: AuthContext, id: string, principalType: string, principalId: string) {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "share");
  if (principalType !== "user" && principalType !== "group") throw notFound("Share not found");
  if (!Types.ObjectId.isValid(principalId)) throw notFound("Share not found");
  const res = await DocumentModel.updateOne(
    { _id: doc._id },
    { $pull: { acl: { principalType, principalId: new Types.ObjectId(principalId) } } },
  );
  if (res.modifiedCount === 0) throw notFound("Share not found");
  await audit(ctx, "share_revoke", doc, `${principalType} ${principalId}`);
}

// ---------- Temporary view-only links ----------
export const LINK_TTLS = [15, 60, 1440] as const; // minutes
export const LinkBody = z.object({ ttlMinutes: z.coerce.number().refine((n) => (LINK_TTLS as readonly number[]).includes(n), "Choose 15, 60 or 1440 minutes") });

export async function createLink(ctx: AuthContext, id: string, body: unknown) {
  const { ttlMinutes } = LinkBody.parse(body);
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "manageLinks");
  const token = crypto.randomBytes(32).toString("base64url"); // 256-bit; only the hash is stored
  const link = await ShareLink.create({
    docId: doc._id,
    tokenHash: hashToken(token),
    createdBy: ctx.user._id,
    expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
  });
  await audit(ctx, "link_create", doc, `expires in ${ttlMinutes} min`);
  return { id: String(link._id), path: `/s/${token}`, token, expiresAt: link.expiresAt };
}

export async function listLinks(ctx: AuthContext, id: string, status: "active" | "all" = "active") {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "manageLinks");
  const now = new Date();
  const filter = status === "active" ? { docId: doc._id, revokedAt: null, expiresAt: { $gt: now } } : { docId: doc._id };
  const links = await ShareLink.find(filter).sort({ createdAt: -1 }).lean();
  const creators = await User.find({ _id: { $in: links.map((l) => l.createdBy) } }, { name: 1 }).lean();
  const names = new Map(creators.map((u) => [String(u._id), u.name]));
  return links.map((l) => ({
    id: String(l._id),
    createdBy: names.get(String(l.createdBy)) ?? "Unknown",
    createdAt: l.createdAt,
    expiresAt: l.expiresAt,
    status: l.revokedAt ? "revoked" : l.expiresAt <= now ? "expired" : "active",
  }));
}

export async function revokeLink(ctx: AuthContext, id: string, linkId: string) {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "manageLinks");
  if (!Types.ObjectId.isValid(linkId)) throw notFound("Link not found");
  const res = await ShareLink.updateOne(
    { _id: new Types.ObjectId(linkId), docId: doc._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  if (res.matchedCount === 0) throw notFound("Link not found");
  await audit(ctx, "link_revoke", doc, `link ${linkId}`);
}

/** Checked on EVERY guest request: exists, not revoked, not expired, document not in trash. */
export async function resolveLink(token: string) {
  if (!token || token.length > 100) throw gone();
  const link = await ShareLink.findOne({ tokenHash: hashToken(token) }).lean();
  const now = new Date();
  if (!link || link.revokedAt || link.expiresAt <= now) throw gone();
  const doc = await DocumentModel.findById(link.docId).lean<DocumentDoc>();
  if (!doc || doc.deletedAt) throw gone();
  return { link, doc };
}

// ---------- Groups (admin) ----------
const NameBody = z.object({ name: z.string().trim().min(1).max(60) });
const MemberBody = z.object({ userId: z.string() });

export async function listGroups(ctx: AuthContext) {
  const filter = ctx.user.role === "admin" ? {} : { memberIds: ctx.user._id };
  const groups = await Group.find(filter).sort({ name: 1 }).lean();
  const users = await User.find({ _id: { $in: groups.flatMap((g) => g.memberIds) } }, { name: 1, role: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return groups.map((g) => ({
    id: String(g._id),
    name: g.name,
    members: g.memberIds.map((m: Types.ObjectId) => ({ id: String(m), name: byId.get(String(m))?.name ?? "?", role: byId.get(String(m))?.role })),
  }));
}

export async function createGroup(ctx: AuthContext, body: unknown) {
  requireAdmin(ctx);
  const { name } = NameBody.parse(body);
  try {
    const g = await Group.create({ name, memberIds: [] });
    await audit(ctx, "group_create", null, name);
    return { id: String(g._id), name: g.name, members: [] };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict("A group with this name already exists");
    throw err;
  }
}

export async function deleteGroup(ctx: AuthContext, groupId: string) {
  requireAdmin(ctx);
  const gid = parseId(groupId);
  const res = await Group.deleteOne({ _id: gid });
  if (res.deletedCount === 0) throw notFound("Group not found");
  // Access that came from this group disappears with it.
  await DocumentModel.updateMany({ "acl.principalId": gid }, { $pull: { acl: { principalType: "group", principalId: gid } } });
  await audit(ctx, "group_delete", null, `group ${groupId}`);
}

export async function addMember(ctx: AuthContext, groupId: string, body: unknown) {
  requireAdmin(ctx);
  const { userId } = MemberBody.parse(body);
  if (!Types.ObjectId.isValid(userId) || !(await User.exists({ _id: userId }))) throw badRequest("Unknown user");
  const res = await Group.updateOne({ _id: parseId(groupId) }, { $addToSet: { memberIds: new Types.ObjectId(userId) } });
  if (res.matchedCount === 0) throw notFound("Group not found");
  await audit(ctx, "group_add_member", null, `group ${groupId} + user ${userId}`);
}

export async function removeMember(ctx: AuthContext, groupId: string, userId: string) {
  requireAdmin(ctx);
  if (!Types.ObjectId.isValid(userId)) throw notFound("Member not found");
  const res = await Group.updateOne({ _id: parseId(groupId) }, { $pull: { memberIds: new Types.ObjectId(userId) } });
  if (res.matchedCount === 0) throw notFound("Group not found");
  if (res.modifiedCount === 0) throw notFound("Member not found");
  await audit(ctx, "group_remove_member", null, `group ${groupId} − user ${userId}`);
  // No cache to clear: access is recomputed from the DB on the user's next request.
}

// ---------- Users ----------
const RoleBody = z.object({ role: z.enum(ROLES) });

/** For the share picker: every user's name and role (no emails). */
export async function listUsersForSharing(ctx: AuthContext) {
  const users = await User.find({ _id: { $ne: ctx.user._id } }, { name: 1, role: 1 }).sort({ name: 1 }).lean();
  return users.map((u) => ({ id: String(u._id), name: u.name, role: u.role }));
}

export async function listUsersAdmin(ctx: AuthContext) {
  requireAdmin(ctx);
  const users = await User.find({}, { name: 1, email: 1, role: 1 }).sort({ name: 1 }).lean();
  return users.map((u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role }));
}

export async function changeRole(ctx: AuthContext, userId: string, body: unknown) {
  requireAdmin(ctx);
  const { role } = RoleBody.parse(body);
  const target = await User.findById(parseId(userId)).lean();
  if (!target) throw notFound("User not found");
  if (target.role === "admin" && role !== "admin" && (await User.countDocuments({ role: "admin" })) <= 1) {
    throw conflict("There must be at least one admin");
  }
  await User.updateOne({ _id: target._id }, { $set: { role } });
  await audit(ctx, "role_change", null, `${target.name}: ${target.role} → ${role}`);
  // Takes effect on the user's next request: withAuth reloads the role from the DB every time.
  return { id: String(target._id), name: target.name, email: target.email, role };
}
