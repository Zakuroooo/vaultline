/** Seed the 4 demo users (+ one group and two sample documents). Safe to run many times. */
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDb } from "./db";
import { DocumentModel, Group, ShareLink, User, Version } from "./models";
import { storage } from "./storage";

export const DEMO_USERS = [
  { name: "Alice", email: "alice@demo.test", role: "admin" },
  { name: "Bob", email: "bob@demo.test", role: "editor" },
  { name: "Charlie", email: "charlie@demo.test", role: "editor" },
  { name: "David", email: "david@demo.test", role: "viewer" },
] as const;

export async function seed() {
  await connectDb();
  const password = process.env.SEED_PASSWORD ?? "password123";
  const passwordHash = await bcrypt.hash(password, 10);
  await Promise.all([User.syncIndexes(), DocumentModel.syncIndexes(), Version.syncIndexes(), Group.syncIndexes(), ShareLink.syncIndexes()]);

  const users: Record<string, mongoose.Types.ObjectId> = {};
  for (const u of DEMO_USERS) {
    const doc = await User.findOneAndUpdate(
      { email: u.email },
      { $set: { name: u.name, role: u.role, passwordHash } },
      { upsert: true, returnDocument: "after" },
    );
    users[u.name] = doc._id;
  }

  const finance = await Group.findOneAndUpdate(
    { name: "Finance" },
    { $setOnInsert: { name: "Finance", memberIds: [users.Charlie, users.David] } },
    { upsert: true, returnDocument: "after" },
  );

  if ((await DocumentModel.countDocuments()) === 0) {
    const samples = [
      { owner: "Bob", filename: "bob-project-notes.txt", text: "Bob's notes. Shared with David (view).", share: [{ t: "user", id: users.David }] },
      { owner: "Charlie", filename: "charlie-budget.csv", text: "item,amount\nlaptops,1200\nsoftware,300\n", share: [{ t: "group", id: finance._id }] },
    ];
    for (const s of samples) {
      const data = Buffer.from(s.text, "utf8");
      const key = await storage().put(data);
      const doc = await DocumentModel.create({
        filename: s.filename,
        filenameLower: s.filename.toLowerCase(),
        type: s.filename.endsWith(".csv") ? "csv" : "txt",
        mime: s.filename.endsWith(".csv") ? "text/csv" : "text/plain",
        ownerId: users[s.owner],
        versionCount: 1,
        latestVersionNo: 1,
        size: data.length,
        acl: s.share.map((g) => ({ principalType: g.t, principalId: g.id, level: "view", grantedBy: users[s.owner] })),
      });
      await Version.create({ docId: doc._id, versionNo: 1, storageKey: key, size: data.length, mime: doc.mime, uploadedBy: users[s.owner] });
    }
  }
  return users;
}

