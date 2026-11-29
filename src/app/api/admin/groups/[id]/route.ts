import { withAuth } from "@/server/auth";
import { deleteGroup } from "@/server/services/sharing";

export const DELETE = withAuth<{ id: string }>(async (_req, auth, { id }) => {
  await deleteGroup(auth, id);
  return new Response(null, { status: 204 });
});
