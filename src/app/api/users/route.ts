import { withAuth } from "@/server/auth";
import { listUsersForSharing } from "@/server/services/sharing";

export const GET = withAuth(async (_req, auth) => Response.json({ items: await listUsersForSharing(auth) }));
