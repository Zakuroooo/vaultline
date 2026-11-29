import { withAuth } from "@/server/auth";
import { changeRole } from "@/server/services/sharing";

// PATCH body: { role: "admin" | "editor" | "viewer" }
export const PATCH = withAuth<{ id: string }>(async (req, auth, { id }) =>
  Response.json(await changeRole(auth, id, await req.json().catch(() => ({})))),
);
