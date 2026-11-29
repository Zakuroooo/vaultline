import { publicRoute } from "@/server/auth";
import { resolveLink } from "@/server/services/sharing";

// Guest, no account. Returns only what the viewer page needs. 410 when expired/revoked/trashed.
export const GET = publicRoute<{ token: string }>(async (_req, { token }) => {
  const { link, doc } = await resolveLink(token);
  return Response.json(
    { filename: doc.filename, type: doc.type, size: doc.size, expiresAt: link.expiresAt, serverNow: new Date() },
    { headers: { "Cache-Control": "no-store" } },
  );
});
