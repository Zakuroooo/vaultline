import { withAuth } from "@/server/auth";
import { listAudit } from "@/server/audit";
import { queryOf } from "@/server/http";

// GET /api/admin/audit?action=download&page=1&limit=50  (admins only)
export const GET = withAuth(async (req, auth) => Response.json(await listAudit(auth, queryOf(req))));
