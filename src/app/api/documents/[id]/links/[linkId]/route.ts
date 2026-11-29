import { withAuth } from "@/server/auth";
import { revokeLink } from "@/server/services/sharing";

export const DELETE = withAuth<{ id: string; linkId: string }>(async (_req, auth, { id, linkId }) => {
  await revokeLink(auth, id, linkId);
  return new Response(null, { status: 204 });
});
