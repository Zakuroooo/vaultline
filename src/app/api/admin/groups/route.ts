import { withAuth } from "@/server/auth";
import { createGroup } from "@/server/services/sharing";

export const POST = withAuth(async (req, auth) =>
  Response.json(await createGroup(auth, await req.json().catch(() => ({}))), { status: 201 }),
);
