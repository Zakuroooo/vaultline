import { z } from "zod";
import { login, publicRoute, sessionCookie } from "@/server/auth";
import { HttpError } from "@/server/errors";
import { audit } from "@/server/audit";

// Trim before validating, so " alice@demo.test" (pasted with a space) is not rejected as an invalid email.
const Body = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), password: z.string().min(1) });

export const POST = publicRoute(async (req) => {
  const { email, password } = Body.parse(await req.json().catch(() => ({})));
  const result = await login(email, password);
  if (!result) throw new HttpError(401, "Wrong email or password");
  const { user, token, maxAgeSec } = result;
  await audit({ user: { _id: user._id, name: user.name, email: user.email, role: user.role }, groupIds: [] }, "login");
  return Response.json(
    { user: { id: String(user._id), name: user.name, email: user.email, role: user.role } },
    { headers: { "Set-Cookie": sessionCookie(token, maxAgeSec) } },
  );
});
