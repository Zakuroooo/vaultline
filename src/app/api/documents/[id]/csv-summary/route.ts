import { withAuth } from "@/server/auth";
import { inspectCsv } from "@/server/services/csvInspector";

// GET /api/documents/:id/csv-summary → row count, column count, column names (via the csv-inspector service)
export const GET = withAuth<{ id: string }>(async (_req, auth, { id }) => Response.json(await inspectCsv(auth, id)));
