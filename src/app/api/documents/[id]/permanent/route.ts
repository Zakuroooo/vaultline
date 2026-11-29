import { withAuth } from "@/server/auth";
import { purge } from "@/server/services/documents";

export const DELETE = withAuth<{ id: string }>(async (_req, auth, { id }) => {
  await purge(auth, id);
  return new Response(null, { status: 204 });
});
