import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { assertCan, assertGrantAllowed, can, getAccess, visibleFilter, type AuthContext, type DocAccessInfo } from "@/server/authz";
import type { Role } from "@/server/models";

const id = () => new Types.ObjectId();
const ids = { alice: id(), bob: id(), charlie: id(), david: id(), finance: id() };
const ctx = (who: keyof typeof ids, role: Role, groups: Types.ObjectId[] = []): AuthContext => ({
  user: { _id: ids[who], name: who, email: `${who}@demo.test`, role },
  groupIds: groups,
});
const alice = ctx("alice", "admin");
const bob = ctx("bob", "editor");
const charlie = ctx("charlie", "editor");
const david = ctx("david", "viewer");

const bobDoc = (acl: DocAccessInfo["acl"] = [], deletedAt: Date | null = null): DocAccessInfo => ({
  ownerId: ids.bob,
  acl,
  deletedAt,
});
const grantUser = (who: keyof typeof ids, level: "view" | "edit") => ({ principalType: "user" as const, principalId: ids[who], level });
const grantGroup = (level: "view" | "edit") => ({ principalType: "group" as const, principalId: ids.finance, level });

describe("getAccess: role × grant", () => {
  it("admin manages everything", () => expect(getAccess(alice, bobDoc())).toBe("manage"));
  it("owner editor manages own doc", () => expect(getAccess(bob, bobDoc())).toBe("manage"));
  it("other editor without grant sees nothing", () => expect(getAccess(charlie, bobDoc())).toBe("none"));
  it("viewer without grant sees nothing", () => expect(getAccess(david, bobDoc())).toBe("none"));
  it("editor with view grant → view", () => expect(getAccess(charlie, bobDoc([grantUser("charlie", "view")]))).toBe("view"));
  it("editor with edit grant → edit", () => expect(getAccess(charlie, bobDoc([grantUser("charlie", "edit")]))).toBe("edit"));
  it("viewer with edit grant is capped to view", () => expect(getAccess(david, bobDoc([grantUser("david", "edit")]))).toBe("view"));
  it("owner demoted to viewer only gets view", () => expect(getAccess(ctx("bob", "viewer"), bobDoc())).toBe("view"));
});

describe("getAccess: groups combine, most generous wins, capped by role", () => {
  const doc = bobDoc([grantUser("charlie", "view"), grantGroup("edit")]);
  it("editor in group: direct view + group edit → edit", () =>
    expect(getAccess(ctx("charlie", "editor", [ids.finance]), doc)).toBe("edit"));
  it("same editor removed from group → back to view", () => expect(getAccess(charlie, doc)).toBe("view"));
  it("viewer in an edit group is still view", () =>
    expect(getAccess(ctx("david", "viewer", [ids.finance]), bobDoc([grantGroup("edit")]))).toBe("view"));
  it("group-only access disappears when removed from group", () => {
    const d = bobDoc([grantGroup("view")]);
    expect(getAccess(ctx("david", "viewer", [ids.finance]), d)).toBe("view");
    expect(getAccess(david, d)).toBe("none");
  });
});

describe("can: actions", () => {
  const shared = bobDoc([grantUser("charlie", "edit"), grantUser("david", "view")]);
  const rows: [string, AuthContext, string, boolean][] = [
    ["admin", alice, "view", true], ["admin", alice, "newVersion", true], ["admin", alice, "delete", true],
    ["admin", alice, "share", true], ["admin", alice, "manageLinks", true],
    ["owner", bob, "view", true], ["owner", bob, "newVersion", true], ["owner", bob, "delete", true],
    ["owner", bob, "share", true], ["owner", bob, "manageLinks", true],
    ["edit-grantee", charlie, "view", true], ["edit-grantee", charlie, "newVersion", true],
    ["edit-grantee", charlie, "delete", false], ["edit-grantee", charlie, "share", false], ["edit-grantee", charlie, "manageLinks", false],
    ["viewer", david, "view", true], ["viewer", david, "newVersion", false], ["viewer", david, "delete", false],
    ["viewer", david, "share", false], ["viewer", david, "manageLinks", false],
  ];
  it.each(rows.map(([n, w, a, e]) => [n, a, e, w] as const))("%s → %s = %s", (_n, action, expected, who) => {
    expect(can(who, shared, action as never)).toBe(expected);
  });
});

describe("trash", () => {
  const trashed = bobDoc([grantUser("charlie", "edit"), grantUser("david", "view")], new Date());
  it("grantees cannot view content of trashed doc (404, tombstone only)", () => {
    expect(can(charlie, trashed, "view")).toBe(false);
    expect(() => assertCan(david, trashed, "view")).toThrow(expect.objectContaining({ status: 404 }));
  });
  it("owner and admin can view trashed, restore, purge", () => {
    for (const who of [bob, alice]) {
      expect(can(who, trashed, "viewTrashed")).toBe(true);
      expect(can(who, trashed, "restore")).toBe(true);
      expect(can(who, trashed, "purge")).toBe(true);
    }
  });
  it("nobody can add versions, share or link while trashed", () => {
    for (const a of ["newVersion", "share", "manageLinks", "delete"] as const) expect(can(alice, trashed, a)).toBe(false);
  });
  it("restore is not possible on an active doc", () => expect(can(alice, bobDoc(), "restore")).toBe(false));
});

describe("404 vs 403", () => {
  it("invisible doc → 404 (guessing an id reveals nothing)", () =>
    expect(() => assertCan(charlie, bobDoc(), "view")).toThrow(expect.objectContaining({ status: 404 })));
  it("visible but not allowed → 403", () =>
    expect(() => assertCan(david, bobDoc([grantUser("david", "view")]), "delete")).toThrow(expect.objectContaining({ status: 403 })));
});

describe("visibleFilter", () => {
  it("admin: no filter", () => expect(visibleFilter(alice)).toEqual({}));
  it("others: own OR granted to me or my groups", () => {
    const f = visibleFilter(ctx("david", "viewer", [ids.finance])) as { $or: unknown[] };
    expect(f.$or).toEqual([{ ownerId: ids.david }, { "acl.principalId": { $in: [ids.david, ids.finance] } }]);
  });
});

describe("assertGrantAllowed (sharing rules)", () => {
  it("editor can only give view", () => {
    expect(() => assertGrantAllowed(bob, { principalType: "user", role: "editor" }, "edit")).toThrow(/only give view/);
    expect(() => assertGrantAllowed(bob, { principalType: "user", role: "editor" }, "view")).not.toThrow();
  });
  it("viewer can never get edit, even from admin", () =>
    expect(() => assertGrantAllowed(alice, { principalType: "user", role: "viewer" }, "edit")).toThrow(/never be given edit/));
  it("admin can give edit to an editor or a group", () => {
    expect(() => assertGrantAllowed(alice, { principalType: "user", role: "editor" }, "edit")).not.toThrow();
    expect(() => assertGrantAllowed(alice, { principalType: "group" }, "edit")).not.toThrow();
  });
  it("cannot share with owner or self", () => {
    expect(() => assertGrantAllowed(alice, { principalType: "user", isOwner: true }, "view")).toThrow();
    expect(() => assertGrantAllowed(bob, { principalType: "user", isSelf: true }, "view")).toThrow();
  });
});
