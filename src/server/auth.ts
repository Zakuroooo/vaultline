import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { connectDb } from "./db";
import { Group, Session, User } from "./models";
import type { AuthContext } from "./authz";
import { errorResponse, unauthorized } from "./errors";

export const SESSION_COOKIE = "sid";
const SESSION_HOURS = 8;

export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSec: number): string {
  const secure = process.env.COOKIE_SECURE === "true" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export async function login(email: string, password: string) {
  await connectDb();
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  // Same message for unknown email and wrong password (no user enumeration).
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return null;
  const token = crypto.randomBytes(32).toString("base64url");
  await Session.create({
    tokenHash: hashToken(token),
    userId: user._id,
    expiresAt: new Date(Date.now() + SESSION_HOURS * 3600_000),
  });
  return { token, user, maxAgeSec: SESSION_HOURS * 3600 };
}

export async function logout(req: Request) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return;
  await connectDb();
  await Session.deleteOne({ tokenHash: hashToken(token) });
}

/**
 * Load the caller FRESH from the database on every request: session → current user role → current groups.
 * Nothing about permissions is cached in the cookie, so role and group changes apply on the next action.
 */
export async function getAuthContext(req: Request): Promise<AuthContext | null> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  await connectDb();
  const session = await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).lean();
  if (!session) return null;
  // User and groups only need session.userId, so fetch them in parallel (2 round trips per request, not 3).
  // Deliberately NOT cached: role and group changes must apply on the very next request (brief 5.3 / 5.4).
  const [user, groups] = await Promise.all([
    User.findById(session.userId).lean(),
    Group.find({ memberIds: session.userId }, { _id: 1 }).lean(),
  ]);
  if (!user) return null;
  return {
    user: { _id: user._id as Types.ObjectId, name: user.name, email: user.email, role: user.role },
    groupIds: groups.map((g) => g._id as Types.ObjectId),
  };
}

// ---------- Route wrappers: every route.ts export must use one of these (enforced by a test) ----------
type RouteCtx<P> = { params: Promise<P> };
export const SECURED = Symbol.for("securedRoute");

export function withAuth<P = Record<string, string>>(
  handler: (req: Request, auth: AuthContext, params: P) => Promise<Response>,
) {
  const wrapped = async (req: Request, ctx: RouteCtx<P>) => {
    try {
      const auth = await getAuthContext(req);
      if (!auth) throw unauthorized();
      return await handler(req, auth, (await ctx?.params) ?? ({} as P));
    } catch (err) {
      return errorResponse(err);
    }
  };
  return Object.assign(wrapped, { [SECURED]: "auth" as const });
}

/** For the few routes that must work without a session (login, public share links). */
export function publicRoute<P = Record<string, string>>(handler: (req: Request, params: P) => Promise<Response>) {
  const wrapped = async (req: Request, ctx: RouteCtx<P>) => {
    try {
      await connectDb();
      return await handler(req, (await ctx?.params) ?? ({} as P));
    } catch (err) {
      return errorResponse(err);
    }
  };
  return Object.assign(wrapped, { [SECURED]: "public" as const });
}
