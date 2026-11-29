import { withAuth } from "@/server/auth";
import { removeMember } from "@/server/services/sharing";

export const DELETE = withAuth<{ id: string; userId: string }>(async (_req, auth, { id, userId }) => {
  await removeMember(auth, id, userId);
  return new Response(null, { status: 204 });
});
