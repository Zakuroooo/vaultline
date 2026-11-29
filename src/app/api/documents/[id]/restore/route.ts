import { withAuth } from "@/server/auth";
import { restore } from "@/server/services/documents";

export const POST = withAuth<{ id: string }>(async (_req, auth, { id }) => {
  await restore(auth, id);
  return new Response(null, { status: 204 });
});
