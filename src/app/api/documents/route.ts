import { withAuth } from "@/server/auth";
import { assertContentLength, checkUpload } from "@/server/files";
import { queryOf } from "@/server/http";
import { createDocument, listDocuments } from "@/server/services/documents";

// GET /api/documents?q=&type=pdf,csv&scope=all|mine|shared&status=active|trash&sort=&order=&page=&limit=
export const GET = withAuth(async (req, auth) => Response.json(await listDocuments(auth, queryOf(req))));

// POST /api/documents  (multipart/form-data, field "file")
export const POST = withAuth(async (req, auth) => {
  assertContentLength(req);
  if (auth.user.role === "viewer") return Response.json({ error: "Viewers cannot upload documents" }, { status: 403 });
  const form = await req.formData();
  const file = await checkUpload(form.get("file"));
  return Response.json(await createDocument(auth, file), { status: 201 });
});
