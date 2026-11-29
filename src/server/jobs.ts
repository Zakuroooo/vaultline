import { connectDb } from "./db";
import { DocumentModel, Version } from "./models";
import { storage } from "./storage";
import { purgeById } from "./services/documents";

/** Permanently remove documents whose 7 days in the trash are over (versions, links, files). */
export async function purgeExpiredTrash(now = new Date()) {
  await connectDb();
  const due = await DocumentModel.find({ deletedAt: { $ne: null }, purgeAt: { $lte: now } }, { _id: 1 }).lean();
  let purged = 0;
  for (const d of due) if (await purgeById(d._id)) purged++;
  return purged;
}

/**
 * Clean up after crashes: delete files no Version points to (older than 1 h, so in-flight uploads are safe),
 * and Version rows whose document no longer exists.
 */
export async function sweepOrphans(olderThanMs = 3600_000) {
  await connectDb();
  const docIds = new Set((await DocumentModel.find({}, { _id: 1 }).lean()).map((d) => String(d._id)));
  const versions = await Version.find({}, { docId: 1, storageKey: 1 }).lean();
  const dangling = versions.filter((v) => !docIds.has(String(v.docId)));
  if (dangling.length) await Version.deleteMany({ _id: { $in: dangling.map((v) => v._id) } });
  const referenced = new Set(versions.filter((v) => docIds.has(String(v.docId))).map((v) => v.storageKey));
  let removed = 0;
  for (const f of await storage().listKeys()) {
    if (!referenced.has(f.key) && Date.now() - f.mtimeMs > olderThanMs) {
      await storage().delete(f.key);
      removed++;
    }
  }
  return { danglingVersions: dangling.length, orphanFiles: removed };
}

const g = globalThis as unknown as { jobsStarted?: boolean };
export function startJobs(intervalMs = 10 * 60_000) {
  if (g.jobsStarted) return;
  g.jobsStarted = true;
  const run = () =>
    purgeExpiredTrash()
      .then(() => sweepOrphans())
      .catch((err) => console.error("background job failed", err));
  setTimeout(run, 5_000);
  setInterval(run, intervalMs).unref?.();
}
