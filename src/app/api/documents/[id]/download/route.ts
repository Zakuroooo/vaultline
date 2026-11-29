import { z } from "zod";
import { withAuth } from "@/server/auth";
import { fileResponse, queryOf } from "@/server/http";
import { readVersion } from "@/server/services/documents";

const Q = z.object({ version: z.coerce.number().int().min(1).optional(), inline: z.enum(["0", "1"]).optional() });

// GET /api/documents/:id/download?version=2&inline=1
export const GET = withAuth<{ id: string }>(async (req, auth, { id }) => {
  const q = Q.parse(queryOf(req));
  const { doc, version, data } = await readVersion(auth, id, q.version, q.inline === "1" ? "preview" : "download");
  const name = version.versionNo === doc.latestVersionNo ? doc.filename : `v${version.versionNo}-${doc.filename}`;
  return fileResponse(data, { filename: name, mime: version.mime, inline: q.inline === "1" });
});
