import { withAuth } from "@/server/auth";
import { getDocument, softDelete } from "@/server/services/documents";

type P = { id: string };

export const GET = withAuth<P>(async (_req, auth, { id }) => Response.json(await getDocument(auth, id)));

// Soft delete: moves the document to the trash.
export const DELETE = withAuth<P>(async (_req, auth, { id }) => {
  await softDelete(auth, id);
  return new Response(null, { status: 204 });
});
