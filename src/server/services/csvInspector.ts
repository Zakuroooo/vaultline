import type { AuthContext } from "../authz";
import { badRequest } from "../errors";
import { readVersion } from "./documents";

export type CsvSummary =
  | { available: true; rowCount: number; columnCount: number; columns: string[] }
  | { available: false; reason: string };

/**
 * Ask the separate csv-inspector service about the latest version of a CSV document.
 * Permission is checked here first (same rules as viewing). If the service is not configured, down or slow (>2 s),
 * we return { available: false } instead of failing — the rest of the page keeps working.
 */
export async function inspectCsv(ctx: AuthContext, id: string): Promise<CsvSummary> {
  const { doc, data } = await readVersion(ctx, id, undefined, "preview", "CSV inspector");
  if (doc.type !== "csv") throw badRequest("Only CSV documents can be inspected");
  const base = process.env.CSV_INSPECTOR_URL;
  if (!base) return { available: false, reason: "CSV inspector service is not configured" };
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/inspect`, {
      method: "POST",
      headers: { "content-type": "text/csv" },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return { available: false, reason: `CSV inspector returned ${res.status}` };
    const body = (await res.json()) as { rowCount: number; columnCount: number; columns: string[] };
    return { available: true, ...body };
  } catch {
    return { available: false, reason: "CSV inspector service is unavailable right now" };
  }
}
