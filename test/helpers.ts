import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { connectDb } from "@/server/db";
import { seed } from "../scripts/seed";
import { POST as loginRoute } from "@/app/api/auth/login/route";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: Request, ctx: { params: Promise<any> }) => Promise<Response>;

export async function resetDb() {
  await connectDb();
  await mongoose.connection.db!.dropDatabase();
  await fs.rm(path.resolve(process.env.STORAGE_DIR!), { recursive: true, force: true });
  return seed();
}

export async function loginAs(name: "alice" | "bob" | "charlie" | "david"): Promise<string> {
  const res = await loginRoute(
    new Request("http://test/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: `${name}@demo.test`, password: "password123" }),
    }),
    { params: Promise.resolve({}) },
  );
  const cookie = res.headers.get("set-cookie");
  if (!cookie) throw new Error(`login failed for ${name}`);
  return cookie.split(";")[0];
}

/** Call a real Route Handler like Next.js would. */
export async function call(
  handler: Handler,
  opts: { cookie?: string; method?: string; url?: string; params?: Record<string, string>; json?: unknown; form?: FormData } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    // Serialise like a browser does, so the request carries Content-Type (with boundary) and Content-Length.
    const tmp = new Request("http://test", { method: "POST", body: opts.form });
    const buf = await tmp.arrayBuffer();
    headers["content-type"] = tmp.headers.get("content-type")!;
    headers["content-length"] = String(buf.byteLength);
    body = buf;
  }
  const res = await handler(new Request(opts.url ?? "http://test/api", { method: opts.method ?? "GET", headers, body }), {
    params: Promise.resolve(opts.params ?? {}),
  });
  return res;
}

export function fileForm(name: string, content: string | Buffer, field = "file") {
  const fd = new FormData();
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : new Uint8Array(content);
  fd.append(field, new File([bytes], name));
  return fd;
}

export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "latin1");
