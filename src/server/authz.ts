/**
 * The ONLY place that decides who may do what. Pure functions (no DB), so they are easy to test.
 *
 * Levels, lowest to highest: none < view < edit < manage
 *   admin            → manage on every document
 *   owner            → manage, capped by role (an owner demoted to viewer only gets view)
 *   everyone else    → the most generous of their direct grant and their groups' grants, capped by role
 * Role caps: admin = manage, editor = edit, viewer = view.
 */
import { Types } from "mongoose";
import type { GrantLevel, Role } from "./models";
import { badRequest, forbidden, notFound } from "./errors";

export type Level = "none" | "view" | "edit" | "manage";
const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2, manage: 3 };
const ROLE_CAP: Record<Role, Level> = { admin: "manage", editor: "edit", viewer: "view" };

export type AuthContext = {
  user: { _id: Types.ObjectId; name: string; email: string; role: Role };
  groupIds: Types.ObjectId[];
};

/** The fields of a document that access decisions depend on. */
export type DocAccessInfo = {
  ownerId: Types.ObjectId;
  acl: { principalType: "user" | "group"; principalId: Types.ObjectId; level: GrantLevel }[];
  deletedAt?: Date | null;
};

export type Action =
  | "view" // metadata, preview, download any version, list versions
  | "newVersion"
  | "delete" // move to trash
  | "restore"
  | "purge" // permanent delete
  | "viewTrashed" // see content of a trashed doc
  | "share" // grant / revoke / list grants
  | "manageLinks"; // create / list / revoke temporary links

const minLevel = (a: Level, b: Level): Level => (RANK[a] <= RANK[b] ? a : b);
const maxLevel = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

/** What the user could do on this document if it were not in the trash. */
export function getAccess(ctx: AuthContext, doc: DocAccessInfo): Level {
  const { user, groupIds } = ctx;
  if (user.role === "admin") return "manage";
  const cap = ROLE_CAP[user.role];
  // Owner: editors manage their own docs; an owner later demoted to viewer can only view them.
  // (Bug caught by test: min("manage", editorCap="edit") wrongly gave owners only "edit".)
  if (doc.ownerId.equals(user._id)) return user.role === "viewer" ? "view" : "manage";

  const groupSet = new Set(groupIds.map(String));
  let best: Level = "none";
  for (const g of doc.acl) {
    const mine =
      (g.principalType === "user" && g.principalId.equals(user._id)) ||
      (g.principalType === "group" && groupSet.has(String(g.principalId)));
    if (mine) best = maxLevel(best, g.level);
  }
  return minLevel(best, cap);
}

/** Can the user see that this document exists at all (incl. a trashed tombstone)? */
export function isVisible(ctx: AuthContext, doc: DocAccessInfo): boolean {
  return getAccess(ctx, doc) !== "none";
}

export function can(ctx: AuthContext, doc: DocAccessInfo, action: Action): boolean {
  const level = getAccess(ctx, doc);
  const trashed = !!doc.deletedAt;
  switch (action) {
    case "view":
      return !trashed && RANK[level] >= RANK.view;
    case "newVersion":
      return !trashed && RANK[level] >= RANK.edit;
    case "delete":
    case "share":
    case "manageLinks":
      return !trashed && level === "manage";
    case "restore":
    case "purge":
    case "viewTrashed":
      return trashed && level === "manage";
  }
}

/**
 * Throw the right error: invisible → 404 (never reveal existence), visible but not allowed → 403.
 * A grantee of a trashed doc only sees the tombstone, so content actions are 404 for them too.
 */
export function assertCan(ctx: AuthContext, doc: DocAccessInfo, action: Action): void {
  if (can(ctx, doc, action)) return;
  const level = getAccess(ctx, doc);
  if (level === "none") throw notFound();
  // Grantees see a trashed doc only as a tombstone: its content does not exist for them (404),
  // but they can see the row, so management actions on it are plainly forbidden (403).
  if (doc.deletedAt && level !== "manage" && (action === "view" || action === "viewTrashed")) throw notFound();
  throw forbidden();
}

/** Mongo filter for "documents this user may see". Used by list, search AND count, so they can't disagree. */
export function visibleFilter(ctx: AuthContext): Record<string, unknown> {
  if (ctx.user.role === "admin") return {};
  return {
    $or: [{ ownerId: ctx.user._id }, { "acl.principalId": { $in: [ctx.user._id, ...ctx.groupIds] } }],
  };
}

/** Rules for giving someone access (brief 4.2). The caller must already have "share" on the doc. */
export function assertGrantAllowed(
  ctx: AuthContext,
  target: { principalType: "user" | "group"; role?: Role; isOwner?: boolean; isSelf?: boolean },
  level: GrantLevel,
): void {
  if (target.isOwner) throw badRequest("The owner already has full access");
  if (target.isSelf) throw badRequest("You cannot share a document with yourself");
  if (level === "edit" && ctx.user.role !== "admin") {
    throw badRequest("Editors can only give view access");
  }
  if (level === "edit" && target.principalType === "user" && target.role === "viewer") {
    throw badRequest("Viewers can never be given edit access");
  }
  // Group grants may say "edit"; viewers in that group are still capped to view by getAccess().
}
