import { withAuth } from "@/server/auth";

export const GET = withAuth(async (_req, auth) =>
  Response.json({
    user: { id: String(auth.user._id), name: auth.user.name, email: auth.user.email, role: auth.user.role },
    groupIds: auth.groupIds.map(String),
  }),
);
