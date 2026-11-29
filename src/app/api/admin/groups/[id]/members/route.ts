import { withAuth } from "@/server/auth";
import { addMember } from "@/server/services/sharing";

// POST body: { userId }
export const POST = withAuth<{ id: string }>(async (req, auth, { id }) => {
  await addMember(auth, id, await req.json().catch(() => ({})));
  return new Response(null, { status: 204 });
});
