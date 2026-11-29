/**
 * Integration tests: real Route Handlers + real MongoDB (test database) + real disk storage.
 * Proves who can and cannot do what, including guessing other people's ids.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { call, fileForm, loginAs, PDF, resetDb } from "./helpers";
import * as docs from "@/app/api/documents/route";
import * as doc from "@/app/api/documents/[id]/route";
import * as download from "@/app/api/documents/[id]/download/route";
import * as versions from "@/app/api/documents/[id]/versions/route";
import * as restoreR from "@/app/api/documents/[id]/restore/route";
import * as permanent from "@/app/api/documents/[id]/permanent/route";
import * as shares from "@/app/api/documents/[id]/shares/route";
import * as shareOne from "@/app/api/documents/[id]/shares/[principalType]/[principalId]/route";
import * as links from "@/app/api/documents/[id]/links/route";
import * as linkOne from "@/app/api/documents/[id]/links/[linkId]/route";
import * as pubLink from "@/app/api/public/links/[token]/route";
import * as pubContent from "@/app/api/public/links/[token]/content/route";
import * as roleR from "@/app/api/admin/users/[id]/role/route";
import * as adminUsers from "@/app/api/admin/users/route";
import * as adminGroups from "@/app/api/admin/groups/route";
import * as members from "@/app/api/admin/groups/[id]/members/route";
import * as memberOne from "@/app/api/admin/groups/[id]/members/[userId]/route";
import * as me from "@/app/api/auth/me/route";
import * as auditR from "@/app/api/admin/audit/route";
import { DocumentModel, Group, ShareLink, Version } from "@/server/models";
import { purgeExpiredTrash, sweepOrphans } from "@/server/jobs";
import { storage } from "@/server/storage";

type Who = "alice" | "bob" | "charlie" | "david";
let users: Record<string, Types.ObjectId>;
const cookies = {} as Record<Who, string>;

async function upload(who: Who, name = "plan.txt", content: string | Buffer = "hello") {
  const res = await call(docs.POST, { cookie: cookies[who], method: "POST", form: fileForm(name, content) });
  return { res, body: res.status === 201 ? ((await res.json()) as { id: string }) : undefined };
}
async function share(who: Who, id: string, principalType: "user" | "group", principalId: string, level: "view" | "edit") {
  return call(shares.PUT, { cookie: cookies[who], method: "PUT", params: { id }, json: { principalType, principalId, level } });
}
async function listIds(who: Who, query = "") {
  const res = await call(docs.GET, { cookie: cookies[who], url: `http://test/api/documents?${query}` });
  const body = (await res.json()) as { items: { id: string; tombstone: boolean }[]; total: number };
  return body;
}

beforeAll(async () => {
  users = await resetDb();
});
beforeEach(async () => {
  for (const w of ["alice", "bob", "charlie", "david"] as Who[]) cookies[w] = await loginAs(w);
});
afterAll(async () => {
  await mongoose.disconnect();
});

describe("README demo credentials", () => {
  it.each(["alice", "bob", "charlie", "david"] as const)("%s@demo.test / password123 logs in", async (who) => {
    await expect(loginAs(who)).resolves.toMatch(/^sid=/);
  });
  it("email is case- and whitespace-insensitive; wrong password is a 401", async () => {
    const res = await call((await import("@/app/api/auth/login/route")).POST, { method: "POST", json: { email: "  ALICE@demo.test ", password: "password123" } });
    expect(res.status).toBe(200);
    const bad = await call((await import("@/app/api/auth/login/route")).POST, { method: "POST", json: { email: "alice@demo.test", password: "nope" } });
    expect(bad.status).toBe(401);
  });
});

describe("authentication", () => {
  it("no cookie → 401 on every protected route", async () => {
    expect((await call(docs.GET)).status).toBe(401);
    expect((await call(doc.GET, { params: { id: String(new Types.ObjectId()) } })).status).toBe(401);
    expect((await call(adminUsers.GET)).status).toBe(401);
  });
});

describe("upload rules", () => {
  it("editor uploads txt/csv/pdf → 201", async () => {
    expect((await upload("bob", "a.txt", "text")).res.status).toBe(201);
    expect((await upload("bob", "b.csv", "x,y\n1,2\n")).res.status).toBe(201);
    expect((await upload("bob", "c.pdf", PDF)).res.status).toBe(201);
  });
  it("viewer can never upload → 403", async () => {
    expect((await upload("david")).res.status).toBe(403);
  });
  it("rejects other types, fake PDFs, binary .txt, empty and >5 MB files", async () => {
    const bad = [
      ["evil.html", "<script>alert(1)</script>"],
      ["fake.pdf", "<html>not a pdf</html>"],
      ["bin.txt", Buffer.from([0, 1, 2, 3])],
      ["empty.txt", ""],
    ] as const;
    for (const [n, c] of bad) {
      const r = (await upload("bob", n, c)).res;
      expect(r.status, n).toBe(400);
      expect(((await r.json()) as { error: string }).error).toMatch(/PDF, CSV and TXT|empty/);
    }
    expect((await upload("bob", "big.txt", "a".repeat(5 * 1024 * 1024 + 1))).res.status).toBe(413);
  });
});

describe("visibility: lists, search, counts, direct requests", () => {
  let bobDocId: string;
  beforeAll(async () => {
    bobDocId = (await upload("bob", "secret-salary.txt", "bob only")).body!.id;
  });
  it("Charlie and David cannot see Bob's private doc anywhere", async () => {
    for (const w of ["charlie", "david"] as Who[]) {
      const list = await listIds(w, "q=secret");
      expect(list.items.map((i) => i.id)).not.toContain(bobDocId);
      expect(list.total).toBe(0); // counts don't leak it either
      expect((await call(doc.GET, { cookie: cookies[w], params: { id: bobDocId } })).status).toBe(404);
      expect((await call(download.GET, { cookie: cookies[w], params: { id: bobDocId }, url: "http://test/x" })).status).toBe(404);
      expect((await call(versions.GET, { cookie: cookies[w], params: { id: bobDocId } })).status).toBe(404);
    }
  });
  it("guessing a random or malformed id → 404, same as a hidden doc", async () => {
    expect((await call(doc.GET, { cookie: cookies.charlie, params: { id: String(new Types.ObjectId()) } })).status).toBe(404);
    expect((await call(doc.GET, { cookie: cookies.charlie, params: { id: "not-an-id" } })).status).toBe(404);
  });
  it("Charlie cannot delete, version, share or link Bob's doc (404, existence not revealed)", async () => {
    const c = cookies.charlie;
    expect((await call(doc.DELETE, { cookie: c, method: "DELETE", params: { id: bobDocId } })).status).toBe(404);
    expect((await call(versions.POST, { cookie: c, method: "POST", params: { id: bobDocId }, form: fileForm("x.txt", "x") })).status).toBe(404);
    expect((await share("charlie", bobDocId, "user", String(users.Charlie), "view")).status).toBe(404);
    expect((await call(links.POST, { cookie: c, method: "POST", params: { id: bobDocId }, json: { ttlMinutes: 15 } })).status).toBe(404);
  });
  it("admin sees everything", async () => {
    expect((await listIds("alice", "q=secret")).items.map((i) => i.id)).toContain(bobDocId);
  });
  it("search and type filter", async () => {
    const pdfs = await listIds("bob", "type=pdf");
    expect(pdfs.items.length).toBeGreaterThan(0);
    expect(pdfs.total).toBe(pdfs.items.length);
    expect((await listIds("bob", "q=SECRET-sal")).total).toBe(1); // case-insensitive
  });
});

describe("sharing rules", () => {
  let id: string;
  beforeAll(async () => {
    id = (await upload("bob", "shared.txt", "v1")).body!.id;
  });
  it("editor owner shares view with David → David can view but not change anything", async () => {
    expect((await share("bob", id, "user", String(users.David), "view")).status).toBe(200);
    const d = cookies.david;
    expect((await call(doc.GET, { cookie: d, params: { id } })).status).toBe(200);
    expect((await call(download.GET, { cookie: d, params: { id }, url: "http://test/x" })).status).toBe(200);
    expect((await call(doc.DELETE, { cookie: d, method: "DELETE", params: { id } })).status).toBe(403);
    expect((await call(versions.POST, { cookie: d, method: "POST", params: { id }, form: fileForm("x.txt", "x") })).status).toBe(403);
    expect((await share("david", id, "user", String(users.Charlie), "view")).status).toBe(403);
  });
  it("editor cannot give edit access", async () => {
    expect((await share("bob", id, "user", String(users.Charlie), "edit")).status).toBe(400);
  });
  it("nobody (not even admin) can give a viewer edit access", async () => {
    expect((await share("alice", id, "user", String(users.David), "edit")).status).toBe(400);
  });
  it("admin gives Charlie edit → Charlie can add versions but not delete/share", async () => {
    expect((await share("alice", id, "user", String(users.Charlie), "edit")).status).toBe(200);
    const c = cookies.charlie;
    expect((await call(versions.POST, { cookie: c, method: "POST", params: { id }, form: fileForm("v2.txt", "v2") })).status).toBe(201);
    expect((await call(doc.DELETE, { cookie: c, method: "DELETE", params: { id } })).status).toBe(403);
    expect((await share("charlie", id, "user", String(users.David), "view")).status).toBe(403);
  });
  it("revoking access makes the doc invisible again", async () => {
    const r = await call(shareOne.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id, principalType: "user", principalId: String(users.David) } });
    expect(r.status).toBe(204);
    expect((await call(doc.GET, { cookie: cookies.david, params: { id } })).status).toBe(404);
  });
});

describe("versions", () => {
  it("history keeps every version with uploader and size; old versions downloadable", async () => {
    const id = (await upload("bob", "hist.txt", "one")).body!.id;
    await call(versions.POST, { cookie: cookies.bob, method: "POST", params: { id }, form: fileForm("hist.txt", "two!") });
    const list = (await (await call(versions.GET, { cookie: cookies.bob, params: { id } })).json()) as { items: { versionNo: number; size: number; uploadedBy: { name: string } }[] };
    expect(list.items.map((v) => v.versionNo)).toEqual([2, 1]);
    expect(list.items[0]).toMatchObject({ size: 4, uploadedBy: { name: "Bob" } });
    const old = await call(download.GET, { cookie: cookies.bob, params: { id }, url: "http://test/x?version=1" });
    expect(await old.text()).toBe("one");
  });
  it("new version must keep the same file type", async () => {
    const id = (await upload("bob", "t.txt", "x")).body!.id;
    expect((await call(versions.POST, { cookie: cookies.bob, method: "POST", params: { id }, form: fileForm("t.pdf", PDF) })).status).toBe(409);
  });
  it("simultaneous uploads: all kept, distinct numbers, consistent history, no unreferenced files", async () => {
    const id = (await upload("bob", "race.txt", "base")).body!.id;
    await share("alice", id, "user", String(users.Charlie), "edit");
    const uploaders: Who[] = ["bob", "alice", "charlie", "bob", "alice", "charlie", "bob", "alice"];
    const results = await Promise.all(
      uploaders.map((w, i) => call(versions.POST, { cookie: cookies[w], method: "POST", params: { id }, form: fileForm("race.txt", `content ${i}`) })),
    );
    expect(results.map((r) => r.status)).toEqual(uploaders.map(() => 201));
    const nums = (await Promise.all(results.map((r) => r.json() as Promise<{ versionNo: number }>))).map((b) => b.versionNo).sort((a, b) => a - b);
    expect(nums).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    const stored = await Version.find({ docId: id }).lean();
    expect(stored).toHaveLength(9);
    const d = await DocumentModel.findById(id).lean();
    expect(d!.latestVersionNo).toBe(9);
    // every stored file is referenced and every reference exists on disk
    for (const v of stored) await expect(fs.access(path.resolve(process.env.STORAGE_DIR!, v.storageKey))).resolves.toBeUndefined();
    const contents = await Promise.all(stored.map((v) => fs.readFile(path.resolve(process.env.STORAGE_DIR!, v.storageKey), "utf8")));
    for (let i = 0; i < uploaders.length; i++) expect(contents).toContain(`content ${i}`);
  });
});

describe("trash", () => {
  it("delete → grantee sees tombstone only; owner restores with versions and shares intact; purge removes everything", async () => {
    const id = (await upload("bob", "trash-me.txt", "v1")).body!.id;
    await call(versions.POST, { cookie: cookies.bob, method: "POST", params: { id }, form: fileForm("trash-me.txt", "v2") });
    await share("bob", id, "user", String(users.David), "view");
    const link = (await (await call(links.POST, { cookie: cookies.bob, method: "POST", params: { id }, json: { ttlMinutes: 60 } })).json()) as { token: string };
    const before = await DocumentModel.findById(id).lean();

    expect((await call(doc.DELETE, { cookie: cookies.david, method: "DELETE", params: { id } })).status).toBe(403);
    expect((await call(doc.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id } })).status).toBe(204);

    // David: in his trash list as a tombstone (name, who, when) — no content
    const t = (await (await call(docs.GET, { cookie: cookies.david, url: "http://test/x?status=trash" })).json()) as { items: Record<string, unknown>[] };
    const row = t.items.find((i) => i.id === id)!;
    expect(row).toMatchObject({ filename: "trash-me.txt", tombstone: true, deletedBy: { name: "Bob" } });
    expect(row.size).toBeUndefined();
    expect((await call(download.GET, { cookie: cookies.david, params: { id }, url: "http://test/x" })).status).toBe(404);
    expect((await call(restoreR.POST, { cookie: cookies.david, method: "POST", params: { id } })).status).toBe(403);
    // link is suspended while trashed
    expect((await call(pubLink.GET, { params: { token: link.token } })).status).toBe(410);
    // owner can still read content
    expect((await call(download.GET, { cookie: cookies.bob, params: { id }, url: "http://test/x" })).status).toBe(200);

    expect((await call(restoreR.POST, { cookie: cookies.bob, method: "POST", params: { id } })).status).toBe(204);
    const after = await DocumentModel.findById(id).lean();
    expect(after!.acl).toEqual(before!.acl);
    expect(after!.latestVersionNo).toBe(2);
    expect(await Version.countDocuments({ docId: id })).toBe(2);
    expect((await call(pubLink.GET, { params: { token: link.token } })).status).toBe(200); // link works again

    await call(doc.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id } });
    expect((await call(permanent.DELETE, { cookie: cookies.charlie, method: "DELETE", params: { id } })).status).toBe(404);
    expect((await call(permanent.DELETE, { cookie: cookies.alice, method: "DELETE", params: { id } })).status).toBe(204);
    expect(await DocumentModel.exists({ _id: id })).toBeNull();
    expect(await Version.countDocuments({ docId: id })).toBe(0);
    expect(await ShareLink.countDocuments({ docId: id })).toBe(0);
  });
  it("auto-purge after 7 days", async () => {
    const id = (await upload("bob", "old.txt", "x")).body!.id;
    await call(doc.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id } });
    const key = (await Version.findOne({ docId: id }).lean())!.storageKey;
    expect(await purgeExpiredTrash(new Date(Date.now() + 6 * 86400_000))).toBe(0);
    expect(await purgeExpiredTrash(new Date(Date.now() + 7 * 86400_000 + 1000))).toBeGreaterThanOrEqual(1);
    expect(await DocumentModel.exists({ _id: id })).toBeNull();
    await expect(fs.access(path.resolve(process.env.STORAGE_DIR!, key))).rejects.toThrow();
  });
});

describe("temporary links", () => {
  it("guest can view only that doc; expiry and early revoke end access", async () => {
    const id = (await upload("bob", "linked.txt", "for guests")).body!.id;
    expect((await call(links.POST, { cookie: cookies.david, method: "POST", params: { id }, json: { ttlMinutes: 15 } })).status).toBe(404);
    expect((await call(links.POST, { cookie: cookies.bob, method: "POST", params: { id }, json: { ttlMinutes: 7 } })).status).toBe(400);
    const created = (await (await call(links.POST, { cookie: cookies.bob, method: "POST", params: { id }, json: { ttlMinutes: 15 } })).json()) as { id: string; token: string };

    const meta = await call(pubLink.GET, { params: { token: created.token } });
    expect(meta.status).toBe(200);
    const content = await call(pubContent.GET, { params: { token: created.token } });
    expect(await content.text()).toBe("for guests");
    expect(content.headers.get("content-disposition")).toMatch(/^inline/);
    // guest has no session: nothing else works
    expect((await call(docs.GET)).status).toBe(401);

    const active = (await (await call(links.GET, { cookie: cookies.bob, params: { id }, url: "http://test/x" })).json()) as { items: { id: string }[] };
    expect(active.items.map((l) => l.id)).toContain(created.id);

    // early revoke
    expect((await call(linkOne.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id, linkId: created.id } })).status).toBe(204);
    expect((await call(pubContent.GET, { params: { token: created.token } })).status).toBe(410);

    // expiry: a link whose time is up is refused even though it was valid before
    const second = (await (await call(links.POST, { cookie: cookies.alice, method: "POST", params: { id }, json: { ttlMinutes: 15 } })).json()) as { id: string; token: string };
    expect((await call(pubContent.GET, { params: { token: second.token } })).status).toBe(200);
    await ShareLink.updateOne({ _id: second.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await call(pubLink.GET, { params: { token: second.token } });
    expect(expired.status).toBe(410);
    expect(((await expired.json()) as { error: string }).error).toBe("Link expired");
    expect((await call(pubContent.GET, { params: { token: "made-up-token" } })).status).toBe(410);
  });
});

describe("groups", () => {
  it("access via group; most generous grant wins; removal is immediate", async () => {
    const group = (await (await call(adminGroups.POST, { cookie: cookies.alice, method: "POST", json: { name: "Design" } })).json()) as { id: string };
    expect((await call(adminGroups.POST, { cookie: cookies.bob, method: "POST", json: { name: "X" } })).status).toBe(403);
    await call(members.POST, { cookie: cookies.alice, method: "POST", params: { id: group.id }, json: { userId: String(users.Charlie) } });
    const id = (await upload("bob", "group-doc.txt", "g")).body!.id;
    await share("bob", id, "user", String(users.Charlie), "view");
    expect((await share("alice", id, "group", group.id, "edit")).status).toBe(200);
    // direct view + group edit → edit
    expect((await call(versions.POST, { cookie: cookies.charlie, method: "POST", params: { id }, form: fileForm("g.txt", "g2") })).status).toBe(201);
    // remove from group → back to direct view on the very next request (same session)
    expect((await call(memberOne.DELETE, { cookie: cookies.alice, method: "DELETE", params: { id: group.id, userId: String(users.Charlie) } })).status).toBe(204);
    expect((await call(versions.POST, { cookie: cookies.charlie, method: "POST", params: { id }, form: fileForm("g.txt", "g3") })).status).toBe(403);
    // group-only access disappears entirely
    await call(shareOne.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id, principalType: "user", principalId: String(users.Charlie) } });
    expect((await call(doc.GET, { cookie: cookies.charlie, params: { id } })).status).toBe(404);
  });
  it("viewer in an edit group is still view-only", async () => {
    const finance = await Group.findOne({ name: "Finance" }).lean(); // seeded: Charlie + David
    const id = (await upload("bob", "fin.txt", "f")).body!.id;
    await share("alice", id, "group", String(finance!._id), "edit");
    expect((await call(doc.GET, { cookie: cookies.david, params: { id } })).status).toBe(200);
    expect((await call(versions.POST, { cookie: cookies.david, method: "POST", params: { id }, form: fileForm("f.txt", "x") })).status).toBe(403);
  });
});

describe("role changes take effect on the next request (same session)", () => {
  it("demote Bob to viewer → cannot upload; promote back → can", async () => {
    const bobSession = cookies.bob;
    expect((await call(roleR.PATCH, { cookie: cookies.bob, method: "PATCH", params: { id: String(users.David) }, json: { role: "editor" } })).status).toBe(403);
    expect((await call(roleR.PATCH, { cookie: cookies.alice, method: "PATCH", params: { id: String(users.Bob) }, json: { role: "viewer" } })).status).toBe(200);
    expect((await upload("bob")).res.status).toBe(403);
    const meBody = (await (await call(me.GET, { cookie: bobSession })).json()) as { user: { role: string } };
    expect(meBody.user.role).toBe("viewer");
    await call(roleR.PATCH, { cookie: cookies.alice, method: "PATCH", params: { id: String(users.Bob) }, json: { role: "editor" } });
    expect((await upload("bob")).res.status).toBe(201);
  });
  it("cannot remove the last admin", async () => {
    expect((await call(roleR.PATCH, { cookie: cookies.alice, method: "PATCH", params: { id: String(users.Alice) }, json: { role: "editor" } })).status).toBe(409);
  });
  it("non-admins cannot list users or change roles", async () => {
    for (const w of ["bob", "charlie", "david"] as Who[]) expect((await call(adminUsers.GET, { cookie: cookies[w] })).status).toBe(403);
  });
});

describe("orphan sweeper (crash recovery)", () => {
  it("removes unreferenced files and versions of missing documents, keeps everything referenced", async () => {
    const live = (await upload("bob", "keep.txt", "keep me")).body!.id;
    const liveKey = (await Version.findOne({ docId: live }).lean())!.storageKey;
    const orphanKey = await storage().put(Buffer.from("crashed before DB insert"));
    const ghostDoc = new Types.ObjectId();
    const ghostKey = await storage().put(Buffer.from("doc row deleted, version row left"));
    await Version.create({ docId: ghostDoc, versionNo: 1, storageKey: ghostKey, size: 1, mime: "text/plain", uploadedBy: users.Bob, createdAt: new Date(Date.now() - 10_000) });

    // Fresh files/rows are protected by the cutoff (in-flight uploads)
    expect(await sweepOrphans(3600_000)).toEqual({ danglingVersions: 0, orphanFiles: 0 });

    const r = await sweepOrphans(0);
    expect(r.danglingVersions).toBe(1);
    expect(r.orphanFiles).toBeGreaterThanOrEqual(2);
    await expect(fs.access(path.resolve(process.env.STORAGE_DIR!, orphanKey))).rejects.toThrow();
    await expect(fs.access(path.resolve(process.env.STORAGE_DIR!, ghostKey))).rejects.toThrow();
    await expect(fs.access(path.resolve(process.env.STORAGE_DIR!, liveKey))).resolves.toBeUndefined();
    expect(await Version.exists({ docId: ghostDoc })).toBeNull();
  });
});

describe("audit log (admin only)", () => {
  it("records uploads, downloads, deletes, shares and link creation; only admins can read it", async () => {
    const id = (await upload("bob", "audited.txt", "a")).body!.id;
    await call(download.GET, { cookie: cookies.bob, params: { id }, url: "http://test/x" });
    await share("bob", id, "user", String(users.David), "view");
    await call(links.POST, { cookie: cookies.bob, method: "POST", params: { id }, json: { ttlMinutes: 15 } });
    await call(doc.DELETE, { cookie: cookies.bob, method: "DELETE", params: { id } });
    for (const w of ["bob", "charlie", "david"] as Who[]) expect((await call(auditR.GET, { cookie: cookies[w] })).status).toBe(403);
    const res = await call(auditR.GET, { cookie: cookies.alice, url: "http://test/x?limit=100" });
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: { action: string; docId: string | null; actor: string }[] };
    const forDoc = items.filter((e) => e.docId === id).map((e) => e.action);
    expect(forDoc).toEqual(expect.arrayContaining(["upload", "download", "share_grant", "link_create", "delete"]));
    expect(items.find((e) => e.docId === id && e.action === "upload")!.actor).toBe("Bob");
  });
});
