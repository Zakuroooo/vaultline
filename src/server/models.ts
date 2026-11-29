import mongoose, { Schema, type InferSchemaType, type Model, Types } from "mongoose";

export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export const FILE_TYPES = ["pdf", "csv", "txt"] as const;
export type FileType = (typeof FILE_TYPES)[number];
export const GRANT_LEVELS = ["view", "edit"] as const;
export type GrantLevel = (typeof GRANT_LEVELS)[number];

// Re-use compiled models across hot reloads.
function model<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T>) ?? mongoose.model<T>(name, schema);
}

// ---------- User ----------
const userSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true },
);
export type UserDoc = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };
export const User = model("User", userSchema);

// ---------- Session (server-side; role is NOT stored here) ----------
const sessionSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  expiresAt: { type: Date, required: true },
});
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Mongo removes expired sessions
export const Session = model("Session", sessionSchema);

// ---------- Group ----------
const groupSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    memberIds: { type: [Schema.Types.ObjectId], ref: "User", default: [], index: true },
  },
  { timestamps: true },
);
export const Group = model("Group", groupSchema);

// ---------- Document (metadata + embedded ACL) ----------
const aclEntrySchema = new Schema(
  {
    principalType: { type: String, enum: ["user", "group"], required: true },
    principalId: { type: Schema.Types.ObjectId, required: true },
    level: { type: String, enum: GRANT_LEVELS, required: true },
    grantedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    grantedAt: { type: Date, default: () => new Date() },
  },
  { _id: false },
);
export type AclEntry = InferSchemaType<typeof aclEntrySchema>;

const documentSchema = new Schema(
  {
    filename: { type: String, required: true },
    filenameLower: { type: String, required: true, index: true },
    type: { type: String, enum: FILE_TYPES, required: true },
    mime: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // versionCount = numbers handed out by atomic $inc; latestVersionNo = highest version actually stored
    versionCount: { type: Number, required: true, default: 0 },
    latestVersionNo: { type: Number, required: true, default: 0 },
    size: { type: Number, required: true, default: 0 },
    acl: { type: [aclEntrySchema], default: [] },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    purgeAt: { type: Date, default: null },
  },
  { timestamps: true },
);
// Compound indexes = filter fields + the default sort (updatedAt desc), so list pages are index scans
// with no in-memory sort. One per branch of visibleFilter's $or, plus one for the admin's empty filter.
documentSchema.index({ ownerId: 1, deletedAt: 1, updatedAt: -1, _id: -1 });
documentSchema.index({ "acl.principalId": 1, deletedAt: 1, updatedAt: -1, _id: -1 });
documentSchema.index({ deletedAt: 1, updatedAt: -1, _id: -1 });
documentSchema.index({ purgeAt: 1 });
export type DocumentDoc = InferSchemaType<typeof documentSchema> & { _id: Types.ObjectId };
export const DocumentModel = model("Document", documentSchema);

// ---------- Version ----------
const versionSchema = new Schema({
  docId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
  versionNo: { type: Number, required: true },
  storageKey: { type: String, required: true, unique: true }, // lets the sweeper check one file with an index seek
  size: { type: Number, required: true },
  mime: { type: String, required: true },
  uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  createdAt: { type: Date, default: () => new Date() },
});
versionSchema.index({ docId: 1, versionNo: 1 }, { unique: true }); // concurrency safety net
export const Version = model("Version", versionSchema);

// ---------- Temporary share link ----------
const shareLinkSchema = new Schema({
  docId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
  tokenHash: { type: String, required: true, unique: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  createdAt: { type: Date, default: () => new Date() },
});
shareLinkSchema.index({ docId: 1, createdAt: -1 }); // "links for this document, newest first"
export const ShareLink = model("ShareLink", shareLinkSchema);

// ---------- Audit log (admin-only view) ----------
export const AUDIT_ACTIONS = [
  "login", "upload", "new_version", "download", "preview", "delete", "restore", "purge", "auto_purge",
  "share_grant", "share_revoke", "link_create", "link_revoke", "link_view", "role_change",
  "group_create", "group_delete", "group_add_member", "group_remove_member",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
const auditSchema = new Schema({
  at: { type: Date, default: () => new Date() },
  actorId: { type: Schema.Types.ObjectId, ref: "User", default: null }, // null = guest link or system job
  actorName: { type: String, required: true },
  action: { type: String, enum: AUDIT_ACTIONS, required: true },
  docId: { type: Schema.Types.ObjectId, default: null },
  docName: { type: String, default: null },
  detail: { type: String, default: "" },
});
auditSchema.index({ at: -1 });
auditSchema.index({ action: 1, at: -1 });
auditSchema.index({ docId: 1, at: -1 });
export const AuditLog = model("AuditLog", auditSchema);
