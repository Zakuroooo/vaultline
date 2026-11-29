import { withAuth } from "@/server/auth";
import { revokeShare } from "@/server/services/sharing";

type P = { id: string; principalType: string; principalId: string };
export const DELETE = withAuth<P>(async (_req, auth, p) => {
  await revokeShare(auth, p.id, p.principalType, p.principalId);
  return new Response(null, { status: 204 });
});
