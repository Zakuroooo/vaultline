import { withAuth } from "@/server/auth";
import { queryOf } from "@/server/http";
import { createLink, listLinks } from "@/server/services/sharing";

type P = { id: string };
// GET ?status=active|all
export const GET = withAuth<P>(async (req, auth, { id }) =>
  Response.json({ items: await listLinks(auth, id, queryOf(req).status === "all" ? "all" : "active") }),
);
// POST body: { ttlMinutes: 15 | 60 | 1440 }
export const POST = withAuth<P>(async (req, auth, { id }) =>
  Response.json(await createLink(auth, id, await req.json().catch(() => ({}))), { status: 201 }),
);
