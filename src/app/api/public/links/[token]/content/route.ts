import { publicRoute } from "@/server/auth";
import { fileResponse } from "@/server/http";
import { Version } from "@/server/models";
import { resolveLink } from "@/server/services/sharing";
import { storage } from "@/server/storage";
import { audit } from "@/server/audit";

// Latest version only, inline, never cached. Re-checked on every request.
export const GET = publicRoute<{ token: string }>(async (_req, { token }) => {
  const { doc } = await resolveLink(token);
  const v = await Version.findOne({ docId: doc._id, versionNo: doc.latestVersionNo }).lean();
  if (!v) throw new Error("Latest version missing");
  await audit({ guest: true }, "link_view", doc);
  return fileResponse(await storage().get(v.storageKey), { filename: doc.filename, mime: v.mime, inline: true });
});
