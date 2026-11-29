import { withAuth } from "@/server/auth";
import { assertContentLength, checkUpload } from "@/server/files";
import { addVersion, assertCanAddVersion, listVersions } from "@/server/services/documents";

type P = { id: string };

export const GET = withAuth<P>(async (_req, auth, { id }) => Response.json({ items: await listVersions(auth, id) }));

// POST /api/documents/:id/versions  (multipart, field "file")
export const POST = withAuth<P>(async (req, auth, { id }) => {
  assertContentLength(req);
  await assertCanAddVersion(auth, id);
  const form = await req.formData();
  const file = await checkUpload(form.get("file"));
  return Response.json(await addVersion(auth, id, file), { status: 201 });
});
