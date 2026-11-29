import { withAuth } from "@/server/auth";
import { grant, listShares } from "@/server/services/sharing";

type P = { id: string };
export const GET = withAuth<P>(async (_req, auth, { id }) => Response.json({ items: await listShares(auth, id) }));
// PUT body: { principalType: "user"|"group", principalId, level: "view"|"edit" }  (create or change a grant)
export const PUT = withAuth<P>(async (req, auth, { id }) =>
  Response.json({ items: await grant(auth, id, await req.json().catch(() => ({}))) }),
);
