/**
 * Brief 5.6: every role × every action, through the real routes.
 * Setup per case: a fresh document owned by Bob (editor), shared "edit" with Charlie (granted by Alice) and "view" with David.
 * Plus an "outsider" doc owned by Charlie that nobody else was given, to prove guessing ids gives 404.
 */
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call, fileForm, loginAs, resetDb } from "./helpers";
import * as docs from "@/app/api/documents/route";
import * as doc from "@/app/api/documents/[id]/route";
import * as download from "@/app/api/documents/[id]/download/route";
import * as versions from "@/app/api/documents/[id]/versions/route";
import * as restoreR from "@/app/api/documents/[id]/restore/route";
import * as permanent from "@/app/api/documents/[id]/permanent/route";
import * as shares from "@/app/api/documents/[id]/shares/route";
import * as links from "@/app/api/documents/[id]/links/route";
import type { Types } from "mongoose";

type Who = "alice" | "bob" | "charlie" | "david";
const WHO: Who[] = ["alice", "bob", "charlie", "david"];
let users: Record<string, Types.ObjectId>;
const c = {} as Record<Who, string>;

async function bobDoc(trashed = false) {
  const r = await call(docs.POST, { cookie: c.bob, method: "POST", form: fileForm("m.txt", "matrix") });
  const id = ((await r.json()) as { id: string }).id;
  await call(shares.PUT, { cookie: c.alice, method: "PUT", params: { id }, json: { principalType: "user", principalId: String(users.Charlie), level: "edit" } });
  await call(shares.PUT, { cookie: c.bob, method: "PUT", params: { id }, json: { principalType: "user", principalId: String(users.David), level: "view" } });
  if (trashed) await call(doc.DELETE, { cookie: c.bob, method: "DELETE", params: { id } });
  return id;
}

type Action = { name: string; trashed?: boolean; run: (who: Who, id: string) => Promise<Response>; expect: Record<Who, number> };
const ACTIONS: Action[] = [
  { name: "view metadata", run: (w, id) => call(doc.GET, { cookie: c[w], params: { id } }), expect: { alice: 200, bob: 200, charlie: 200, david: 200 } },
  { name: "download", run: (w, id) => call(download.GET, { cookie: c[w], params: { id }, url: "http://t/x" }), expect: { alice: 200, bob: 200, charlie: 200, david: 200 } },
  { name: "list versions", run: (w, id) => call(versions.GET, { cookie: c[w], params: { id } }), expect: { alice: 200, bob: 200, charlie: 200, david: 200 } },
  { name: "upload new version", run: (w, id) => call(versions.POST, { cookie: c[w], method: "POST", params: { id }, form: fileForm("m.txt", "v2") }), expect: { alice: 201, bob: 201, charlie: 201, david: 403 } },
  { name: "list shares", run: (w, id) => call(shares.GET, { cookie: c[w], params: { id } }), expect: { alice: 200, bob: 200, charlie: 403, david: 403 } },
  { name: "share view", run: (w, id) => call(shares.PUT, { cookie: c[w], method: "PUT", params: { id }, json: { principalType: "user", principalId: String(w === "alice" ? users.Bob : users.Alice), level: "view" } }), expect: { alice: 400, bob: 200, charlie: 403, david: 403 } },
  { name: "create temp link", run: (w, id) => call(links.POST, { cookie: c[w], method: "POST", params: { id }, json: { ttlMinutes: 15 } }), expect: { alice: 201, bob: 201, charlie: 403, david: 403 } },
  { name: "move to trash", run: (w, id) => call(doc.DELETE, { cookie: c[w], method: "DELETE", params: { id } }), expect: { alice: 204, bob: 204, charlie: 403, david: 403 } },
  { name: "download trashed", trashed: true, run: (w, id) => call(download.GET, { cookie: c[w], params: { id }, url: "http://t/x" }), expect: { alice: 200, bob: 200, charlie: 404, david: 404 } },
  { name: "restore", trashed: true, run: (w, id) => call(restoreR.POST, { cookie: c[w], method: "POST", params: { id } }), expect: { alice: 204, bob: 204, charlie: 403, david: 403 } },
  { name: "delete permanently", trashed: true, run: (w, id) => call(permanent.DELETE, { cookie: c[w], method: "DELETE", params: { id } }), expect: { alice: 204, bob: 204, charlie: 403, david: 403 } },
];
// Note: alice "share view" → 400 because Bob is the owner (no-op grant rejected); the admin's right to share is covered by other cases.

beforeAll(async () => {
  users = await resetDb();
  for (const w of WHO) c[w] = await loginAs(w);
});
afterAll(async () => {
  await mongoose.disconnect();
});

describe("role × action matrix (Bob's doc: Charlie can edit, David can view)", () => {
  for (const a of ACTIONS) {
    for (const w of WHO) {
      it(`${w} → ${a.name}${a.trashed ? " (in trash)" : ""} = ${a.expect[w]}`, async () => {
        const id = await bobDoc(a.trashed);
        expect((await a.run(w, id)).status).toBe(a.expect[w]);
      });
    }
  }
});

describe("upload a new document by role", () => {
  for (const [w, status] of [["alice", 201], ["bob", 201], ["charlie", 201], ["david", 403]] as const) {
    it(`${w} uploads = ${status}`, async () => {
      expect((await call(docs.POST, { cookie: c[w], method: "POST", form: fileForm("u.txt", "x") })).status).toBe(status);
    });
  }
});

describe("guessing identifiers of a document you were never given", () => {
  it("every action on Charlie's private doc is 404 for Bob and David (existence never revealed)", async () => {
    const r = await call(docs.POST, { cookie: c.charlie, method: "POST", form: fileForm("private.txt", "secret") });
    const id = ((await r.json()) as { id: string }).id;
    for (const w of ["bob", "david"] as Who[]) {
      for (const a of ACTIONS.filter((x) => !x.trashed)) {
        expect((await a.run(w, id)).status, `${w} ${a.name}`).toBe(404);
      }
    }
  });
});
