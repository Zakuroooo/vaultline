import { withAuth } from "@/server/auth";
import { listGroups } from "@/server/services/sharing";

// Admins: all groups. Others: groups they belong to (used by the share picker).
export const GET = withAuth(async (_req, auth) => Response.json({ items: await listGroups(auth) }));
