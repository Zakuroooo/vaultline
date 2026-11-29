import { logout, publicRoute, sessionCookie } from "@/server/auth";

export const POST = publicRoute(async (req) => {
  await logout(req);
  return new Response(null, { status: 204, headers: { "Set-Cookie": sessionCookie("", 0) } });
});
