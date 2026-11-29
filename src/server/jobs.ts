import { connectDb } from "./db";
import { DocumentModel, Version } from "./models";
import { storage } from "./storage";
import { purgeById } from "./services/documents";
import { audit } from "./audit";

/** Permanently remove documents whose 7 days in the trash are over (versions, links, files). */
export async function purgeExpiredTrash(now = new Date()) {
  await connectDb();
  const due = await DocumentModel.find({ deletedAt: { $ne: null }, purgeAt: { $lte: now } }, { _id: 1, filename: 1 }).lean();
  let purged = 0;
  for (const d of due) {
    if (await purgeById(d._id)) {
      purged++;
      await audit({ system: true }, "auto_purge", d, "7 days in trash");
    }
  }
  return purged;
}

/**
 * Clean up after crashes, without loading whole collections into memory:
 *  1) Version rows whose document no longer exists (a crash in the middle of a permanent delete) — checked per batch of docIds.
 *  2) Files on disk that no Version references (a crash between writing the file and inserting the Version) —
 *     one indexed `exists` check per file (storageKey is unique-indexed).
 * Only rows/files older than the cutoff are touched, so in-flight uploads are never removed.
 */
export async function sweepOrphans(olderThanMs = 3600_000, batchSize = 500) {
  await connectDb();
  const cutoff = new Date(Date.now() - olderThanMs);

  let danglingVersions = 0;
  const docIds = await Version.distinct("docId", { createdAt: { $lt: cutoff } });
  for (let i = 0; i < docIds.length; i += batchSize) {
    const batch = docIds.slice(i, i + batchSize);
    const existing = new Set((await DocumentModel.find({ _id: { $in: batch } }, { _id: 1 }).lean()).map((d) => String(d._id)));
    const missing = batch.filter((id) => !existing.has(String(id)));
    if (missing.length) {
      const r = await Version.deleteMany({ docId: { $in: missing }, createdAt: { $lt: cutoff } });
      danglingVersions += r.deletedCount;
    }
  }

  // Runs after step 1, so files of the dangling versions just removed are cleaned up here too.
  let orphanFiles = 0;
  for (const f of await storage().listKeys()) {
    if (Date.now() - f.mtimeMs <= olderThanMs) continue;
    if (!(await Version.exists({ storageKey: f.key }))) {
      await storage().delete(f.key);
      orphanFiles++;
    }
  }
  return { danglingVersions, orphanFiles };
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
