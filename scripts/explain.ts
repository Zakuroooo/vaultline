/**
 * Evidence for "stays fast as documents grow": seed ~2,000 documents into a separate database and print
 * explain("executionStats") for the hot queries. Usage: npm run explain
 */
import mongoose, { Types } from "mongoose";
import { visibleFilter, type AuthContext } from "../src/server/authz";
import { DocumentModel, Group, ShareLink, User, Version } from "../src/server/models";

const uri = (process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/securedocs").replace(/\/[^/?]+(\?|$)/, "/securedocs_explain$1");
const N = 2000;

type Plan = { stage?: string; inputStage?: Plan; inputStages?: Plan[]; queryPlan?: Plan; indexName?: string };
function stages(p: Plan | undefined, out: string[] = []): string[] {
  if (!p) return out;
  if (p.queryPlan) return stages(p.queryPlan, out);
  if (p.stage) out.push(p.indexName ? `${p.stage}(${p.indexName})` : p.stage);
  stages(p.inputStage, out);
  for (const s of p.inputStages ?? []) stages(s, out);
  return out;
}

async function main() {
  await mongoose.connect(uri);
  await mongoose.connection.db!.dropDatabase();
  await Promise.all([DocumentModel, User, Group, Version, ShareLink].map((m) => (m as typeof DocumentModel).syncIndexes()));

  const editors = Array.from({ length: 20 }, () => new Types.ObjectId());
  const [bob, david] = [editors[0], new Types.ObjectId()];
  const groups = Array.from({ length: 10 }, () => new Types.ObjectId());
  const davidGroups = groups.slice(0, 2);
  const now = Date.now();
  const docs = Array.from({ length: N }, (_, i) => {
    const owner = editors[i % editors.length];
    const acl = [];
    if (i % 15 === 0) acl.push({ principalType: "user", principalId: david, level: "view", grantedBy: owner });
    if (i % 7 === 0) acl.push({ principalType: "group", principalId: groups[i % groups.length], level: "view", grantedBy: owner });
    return {
      filename: `report-${i}.txt`, filenameLower: `report-${i}.txt`, type: "txt", mime: "text/plain", ownerId: owner,
      versionCount: 1, latestVersionNo: 1, size: 100, acl,
      deletedAt: i % 23 === 0 ? new Date() : null, createdAt: new Date(now - i * 60_000), updatedAt: new Date(now - i * 60_000),
    };
  });
  const inserted = await DocumentModel.insertMany(docs, { lean: true });
  const target = inserted[0]._id;
  await Version.insertMany(Array.from({ length: 50 }, (_, v) => ({ docId: target, versionNo: v + 1, storageKey: new Types.ObjectId().toString(), size: 1, mime: "text/plain", uploadedBy: bob })));
  await Version.insertMany(inserted.slice(1).map((d) => ({ docId: d._id, versionNo: 1, storageKey: new Types.ObjectId().toString(), size: 1, mime: "text/plain", uploadedBy: bob })));
  await ShareLink.insertMany(Array.from({ length: 200 }, (_, k) => ({ docId: inserted[k % 50]._id, tokenHash: `hash-${k}`, createdBy: bob, expiresAt: new Date(now + 3600_000) })));

  const ctx = (id: Types.ObjectId, role: "admin" | "editor" | "viewer", g: Types.ObjectId[] = []): AuthContext => ({ user: { _id: id, name: "x", email: "x", role }, groupIds: g });
  const list = (c: AuthContext) => ({ $and: [visibleFilter(c), { deletedAt: null }] });
  const sort = { updatedAt: -1 as const, _id: -1 as const };

  const cases: [string, () => Promise<unknown>][] = [
    ["Editor list (own + shared), page 1", () => DocumentModel.find(list(ctx(bob, "editor"))).sort(sort).limit(20).explain("executionStats")],
    ["Viewer list via ACL + 2 groups, page 1", () => DocumentModel.find(list(ctx(david, "viewer", davidGroups))).sort(sort).limit(20).explain("executionStats")],
    ["Viewer count (same filter)", () => DocumentModel.find(list(ctx(david, "viewer", davidGroups))).select({ _id: 1 }).explain("executionStats")],
    ["Admin list (all active), page 1", () => DocumentModel.find(list(ctx(new Types.ObjectId(), "admin"))).sort(sort).limit(20).explain("executionStats")],
    ["Temp link lookup by token hash", () => ShareLink.findOne({ tokenHash: "hash-42" }).explain("executionStats")],
    ["Active links for one document", () => ShareLink.find({ docId: inserted[3]._id }).sort({ createdAt: -1 }).explain("executionStats")],
    ["Version history (50 versions)", () => Version.find({ docId: target }).sort({ versionNo: -1 }).explain("executionStats")],
  ];

  console.log(`\n${N} documents, 20 owners, 10 groups\n`);
  console.log("| Query | Plan (winning) | Keys examined | Docs examined | Returned | ms |");
  console.log("|---|---|---|---|---|---|");
  for (const [name, run] of cases) {
    const e = (await run()) as { queryPlanner: { winningPlan: Plan }; executionStats: { totalKeysExamined: number; totalDocsExamined: number; nReturned: number; executionTimeMillis: number } };
    const r = Array.isArray(e) ? e[0] : e;
    const plan = stages(r.queryPlanner.winningPlan).join(" → ");
    const s = r.executionStats;
    console.log(`| ${name} | ${plan} | ${s.totalKeysExamined} | ${s.totalDocsExamined} | ${s.nReturned} | ${s.executionTimeMillis} |`);
  }
  await mongoose.connection.db!.dropDatabase();
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
