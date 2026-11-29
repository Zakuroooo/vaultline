import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const unauthorized = () => new HttpError(401, "Please sign in");
export const forbidden = (msg = "You are not allowed to do this") => new HttpError(403, msg);
// Used for "does not exist" AND "exists but you may not see it" — never reveal which.
export const notFound = (msg = "Document not found") => new HttpError(404, msg);
export const conflict = (msg: string) => new HttpError(409, msg);
export const gone = (msg = "Link expired") => new HttpError(410, msg);
export const tooLarge = (msg = "File too large (max 5 MB)") => new HttpError(413, msg);

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return Response.json({ error: err.message, details: err.details }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return Response.json({ error: "Validation failed", details: err.issues }, { status: 400 });
  }
  console.error(err);
  return Response.json({ error: "Internal server error" }, { status: 500 });
}
