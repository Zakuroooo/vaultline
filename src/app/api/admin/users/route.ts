import { withAuth } from "@/server/auth";
import { listUsersAdmin } from "@/server/services/sharing";

export const GET = withAuth(async (_req, auth) => Response.json({ items: await listUsersAdmin(auth) }));
