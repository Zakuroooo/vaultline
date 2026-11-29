import type { Types } from "mongoose";
import { z } from "zod";
import type { AuthContext } from "./authz";
import { forbidden } from "./errors";
import { AUDIT_ACTIONS, AuditLog, type AuditAction } from "./models";

type Actor = AuthContext | { guest: true } | { system: true };

/**
 * Record an important action. Never throws: a failed audit write is logged but must not break the user's action.
 * (Trade-off: favours availability; a compliance-grade system would write the audit entry in the same transaction.)
 */
export async function audit(actor: Actor, action: AuditAction, doc?: { _id: Types.ObjectId; filename?: string } | null, detail = "") {
  try {
    const who = "user" in actor ? { actorId: actor.user._id, actorName: actor.user.name } : { actorId: null, actorName: "guest" in actor ? "Guest (link)" : "System" };
    await AuditLog.create({ ...who, action, docId: doc?._id ?? null, docName: doc?.filename ?? null, detail });
  } catch (err) {
    console.error("audit write failed", err);
  }
}

const Q = z.object({
  action: z.enum(AUDIT_ACTIONS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function listAudit(ctx: AuthContext, raw: Record<string, string>) {
  if (ctx.user.role !== "admin") throw forbidden("Admins only");
  const q = Q.parse({ ...raw, action: raw.action || undefined });
  const filter = q.action ? { action: q.action } : {};
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ at: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return {
    items: items.map((a) => ({ id: String(a._id), at: a.at, actor: a.actorName, action: a.action, docId: a.docId ? String(a.docId) : null, docName: a.docName, detail: a.detail })),
    total, page: q.page, limit: q.limit,
  };
}
