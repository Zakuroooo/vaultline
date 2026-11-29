import { Types } from "mongoose";
import { z } from "zod";
import { assertCan, can, getAccess, visibleFilter, type AuthContext } from "../authz";
import { conflict, forbidden, notFound } from "../errors";
import { DocumentModel, FILE_TYPES, ShareLink, User, Version, type DocumentDoc } from "../models";
import { storage } from "../storage";
import type { CheckedFile } from "../files";
import { audit } from "../audit";

export const TRASH_DAYS = 7;

/** Parse an id from the URL. A malformed id is just "not found" (never a 500, never a hint). */
export function parseId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id) || String(new Types.ObjectId(id)) !== id) throw notFound();
  return new Types.ObjectId(id);
}

async function loadDoc(id: string) {
  const doc = await DocumentModel.findById(parseId(id)).lean<DocumentDoc>();
  if (!doc) throw notFound();
  return doc;
}

async function namesFor(ids: (Types.ObjectId | null | undefined)[]) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  const users = await User.find({ _id: { $in: unique } }, { name: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

function actionsFor(ctx: AuthContext, doc: DocumentDoc) {
  return {
    view: can(ctx, doc, "view") || can(ctx, doc, "viewTrashed"),
    newVersion: can(ctx, doc, "newVersion"),
    delete: can(ctx, doc, "delete"),
    restore: can(ctx, doc, "restore"),
    purge: can(ctx, doc, "purge"),
    share: can(ctx, doc, "share"),
    manageLinks: can(ctx, doc, "manageLinks"),
  };
}

/** Shape a document for the API. Grantees of a trashed doc get a tombstone: name + who deleted + when, nothing else. */
function present(ctx: AuthContext, doc: DocumentDoc, names: Map<string, string>) {
  const access = getAccess(ctx, doc);
  const deleted = doc.deletedAt
    ? { deletedAt: doc.deletedAt, deletedBy: { id: String(doc.deletedBy), name: names.get(String(doc.deletedBy)) ?? "Unknown" } }
    : {};
  if (doc.deletedAt && access !== "manage") {
    return { id: String(doc._id), filename: doc.filename, tombstone: true as const, ...deleted, actions: actionsFor(ctx, doc) };
  }
  return {
    id: String(doc._id),
    filename: doc.filename,
    type: doc.type,
    size: doc.size,
    owner: { id: String(doc.ownerId), name: names.get(String(doc.ownerId)) ?? "Unknown" },
    latestVersionNo: doc.latestVersionNo,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    myAccess: access,
    tombstone: false as const,
    ...deleted,
    purgeAt: doc.purgeAt ?? undefined,
    actions: actionsFor(ctx, doc),
  };
}

// ---------- List / search / filter ----------
export const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  type: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter((t) => (FILE_TYPES as readonly string[]).includes(t)) : [])),
  scope: z.enum(["all", "mine", "shared"]).default("all"),
  status: z.enum(["active", "trash"]).default("active"),
  sort: z.enum(["updatedAt", "createdAt", "filename", "size"]).default("updatedAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function listDocuments(ctx: AuthContext, rawQuery: Record<string, string>) {
  const q = ListQuery.parse(rawQuery);
  // ONE filter for items and total, so counts can never include documents the user may not see.
  const and: Record<string, unknown>[] = [visibleFilter(ctx)];
  and.push(q.status === "trash" ? { deletedAt: { $ne: null } } : { deletedAt: null });
  if (q.q) and.push({ filenameLower: { $regex: escapeRegex(q.q.toLowerCase()) } });
  if (q.type.length) and.push({ type: { $in: q.type } });
  if (q.scope === "mine") and.push({ ownerId: ctx.user._id });
  if (q.scope === "shared") and.push({ ownerId: { $ne: ctx.user._id } });
  const filter = { $and: and };

  const sortField = q.sort === "filename" ? "filenameLower" : q.sort;
  const [docs, total] = await Promise.all([
    DocumentModel.find(filter)
      // _id as tie-breaker in the SAME direction, so the default sort is fully covered by the compound indexes
      .sort({ [sortField]: q.order === "asc" ? 1 : -1, _id: q.order === "asc" ? 1 : -1 })
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean<DocumentDoc[]>(),
    DocumentModel.countDocuments(filter),
  ]);
  const names = await namesFor(docs.flatMap((d) => [d.ownerId, d.deletedBy]));
  return { items: docs.map((d) => present(ctx, d, names)), total, page: q.page, limit: q.limit };
}

// ---------- Create ----------
export async function createDocument(ctx: AuthContext, file: CheckedFile) {
  if (ctx.user.role === "viewer") throw forbidden("Viewers cannot upload documents");
  // File first, DB second: if the DB write fails we delete the file, so nothing is left unreferenced.
  const key = await storage().put(file.data);
  try {
    const doc = await DocumentModel.create({
      filename: file.filename,
      filenameLower: file.filename.toLowerCase(),
      type: file.type,
      mime: file.mime,
      ownerId: ctx.user._id,
      versionCount: 1,
      latestVersionNo: 1,
      size: file.data.length,
    });
    try {
      await Version.create({ docId: doc._id, versionNo: 1, storageKey: key, size: file.data.length, mime: file.mime, uploadedBy: ctx.user._id });
    } catch (err) {
      await DocumentModel.deleteOne({ _id: doc._id });
      throw err;
    }
    await audit(ctx, "upload", doc, `${file.type.toUpperCase()}, ${file.data.length} bytes`);
    return getDocument(ctx, String(doc._id));
  } catch (err) {
    await storage().delete(key);
    throw err;
  }
}

// ---------- Read ----------
export async function getDocument(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  if (getAccess(ctx, doc) === "none") throw notFound();
  const names = await namesFor([doc.ownerId, doc.deletedBy]);
  return present(ctx, doc, names);
}

/** Doc + permission check for content reads: active docs need "view", trashed docs need owner/admin. */
async function loadForContent(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, doc.deletedAt ? "viewTrashed" : "view");
  return doc;
}

export async function listVersions(ctx: AuthContext, id: string) {
  const doc = await loadForContent(ctx, id);
  const versions = await Version.find({ docId: doc._id }).sort({ versionNo: -1 }).lean();
  const names = await namesFor(versions.map((v) => v.uploadedBy));
  return versions.map((v) => ({
    versionNo: v.versionNo,
    size: v.size,
    createdAt: v.createdAt,
    uploadedBy: { id: String(v.uploadedBy), name: names.get(String(v.uploadedBy)) ?? "Unknown" },
    isLatest: v.versionNo === doc.latestVersionNo,
  }));
}

/** Every content read is audited (fail closed): "download" by default, "preview" for inline views and the CSV inspector. */
export async function readVersion(ctx: AuthContext, id: string, versionNo?: number, logAs: "download" | "preview" = "download", detail = "") {
  const doc = await loadForContent(ctx, id);
  const no = versionNo ?? doc.latestVersionNo;
  const v = await Version.findOne({ docId: doc._id, versionNo: no }).lean();
  if (!v) throw notFound("Version not found");
  const data = await storage().get(v.storageKey);
  await audit(ctx, logAs, doc, `v${v.versionNo}${detail ? ` · ${detail}` : ""}`);
  return { doc, version: v, data };
}

// ---------- New version (simultaneous uploads safe) ----------
/** Cheap check before reading a request body, so people without rights can't make us parse 5 MB. */
export async function assertCanAddVersion(ctx: AuthContext, id: string) {
  assertCan(ctx, await loadDoc(id), "newVersion");
}

export async function addVersion(ctx: AuthContext, id: string, file: CheckedFile) {
  const doc = await loadDoc(id);
  assertCan(ctx, doc, "newVersion");
  if (file.type !== doc.type) throw conflict(`A new version must also be a ${doc.type.toUpperCase()} file`);

  // 1) Write bytes to a fresh UUID path — two uploads can never overwrite each other.
  const key = await storage().put(file.data);
  try {
    // 2) Atomically claim the next number. $inc on one document is atomic in Mongo,
    //    so two concurrent uploads get different numbers (no lock, no retry loop).
    const claimed = await DocumentModel.findOneAndUpdate(
      { _id: doc._id, deletedAt: null },
      { $inc: { versionCount: 1 } },
      { returnDocument: "after", projection: { versionCount: 1 } },
    ).lean();
    if (!claimed) throw notFound(); // trashed or purged meanwhile
    const versionNo = claimed.versionCount;

    // 3) Record the version (unique docId+versionNo is the safety net).
    await Version.create({ docId: doc._id, versionNo, storageKey: key, size: file.data.length, mime: file.mime, uploadedBy: ctx.user._id });

    // 4) Move "latest" forward only — an out-of-order finisher can't move it backwards.
    await DocumentModel.updateOne(
      { _id: doc._id, latestVersionNo: { $lt: versionNo } },
      { $set: { latestVersionNo: versionNo, size: file.data.length, mime: file.mime, updatedAt: new Date() } },
    );
    await audit(ctx, "new_version", doc, `v${versionNo}, ${file.data.length} bytes`);
    return { versionNo };
  } catch (err) {
    await storage().delete(key); // never leave an unreferenced file
    throw err;
  }
}

// ---------- Trash ----------
export async function softDelete(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  if (doc.deletedAt) {
    if (getAccess(ctx, doc) === "none") throw notFound();
    throw conflict("Document is already in the trash");
  }
  assertCan(ctx, doc, "delete");
  const now = new Date();
  // Only these 3 fields change: versions, sharing and links stay exactly as they were, so restore is exact.
  const res = await DocumentModel.updateOne(
    { _id: doc._id, deletedAt: null },
    { $set: { deletedAt: now, deletedBy: ctx.user._id, purgeAt: new Date(now.getTime() + TRASH_DAYS * 86400_000) } },
  );
  if (res.modifiedCount === 0) throw conflict("Document is already in the trash");
  await audit(ctx, "delete", doc, "moved to trash");
}

export async function restore(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  if (!doc.deletedAt) {
    if (getAccess(ctx, doc) === "none") throw notFound();
    throw conflict("Document is not in the trash");
  }
  assertCan(ctx, doc, "restore");
  const res = await DocumentModel.updateOne(
    { _id: doc._id, deletedAt: { $ne: null } },
    { $set: { deletedAt: null, deletedBy: null, purgeAt: null } },
  );
  if (res.modifiedCount === 0) throw conflict("Document is not in the trash");
  await audit(ctx, "restore", doc);
}

export async function purge(ctx: AuthContext, id: string) {
  const doc = await loadDoc(id);
  if (!doc.deletedAt) {
    if (getAccess(ctx, doc) === "none") throw notFound();
    throw conflict("Move the document to the trash first");
  }
  assertCan(ctx, doc, "purge");
  if (await purgeById(doc._id)) await audit(ctx, "purge", doc, "deleted permanently");
}

/**
 * Permanent delete. Order matters: DB rows first, files last. If we crash halfway we are left with
 * orphan files only (cleaned by the sweeper), never with DB rows pointing at missing files.
 */
export async function purgeById(docId: Types.ObjectId) {
  const removed = await DocumentModel.findOneAndDelete({ _id: docId, deletedAt: { $ne: null } }).lean();
  if (!removed) return false; // restored or purged by someone else meanwhile
  const versions = await Version.find({ docId }, { storageKey: 1 }).lean();
  await Promise.all([Version.deleteMany({ docId }), ShareLink.deleteMany({ docId })]);
  await Promise.all(versions.map((v) => storage().delete(v.storageKey)));
  return true;
}
