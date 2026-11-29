import type { FileType } from "./models";
import { HttpError, badRequest, tooLarge } from "./errors";

export const MAX_BYTES = 5 * 1024 * 1024;
const MIME: Record<FileType, string> = { pdf: "application/pdf", csv: "text/csv", txt: "text/plain" };
const BAD_TYPE = "Only PDF, CSV and TXT files are allowed";

export type CheckedFile = { filename: string; type: FileType; mime: string; data: Buffer };

/**
 * Validate an uploaded file on the server. We never trust the browser's MIME type:
 * extension must be pdf/csv/txt AND the bytes must match (PDF magic bytes, or valid UTF-8 text with no NUL bytes).
 */
export async function checkUpload(value: FormDataEntryValue | null): Promise<CheckedFile> {
  if (!value || typeof value === "string") throw badRequest("Choose a file to upload");
  const file = value as File;
  if (file.size === 0) throw badRequest("The file is empty");
  if (file.size > MAX_BYTES) throw tooLarge();

  const filename = file.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 255) || "untitled";
  const ext = filename.toLowerCase().split(".").pop();
  if (ext !== "pdf" && ext !== "csv" && ext !== "txt") throw badRequest(BAD_TYPE);

  const data = Buffer.from(await file.arrayBuffer());
  if (data.length > MAX_BYTES) throw tooLarge();

  if (ext === "pdf") {
    if (data.subarray(0, 5).toString("latin1") !== "%PDF-") throw badRequest(`${BAD_TYPE} (this is not a real PDF)`);
  } else {
    const looksText = !data.includes(0) && isUtf8(data);
    if (!looksText) throw badRequest(`${BAD_TYPE} (this is not a plain text file)`);
  }
  return { filename, type: ext, mime: MIME[ext], data };
}

function isUtf8(buf: Buffer): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

/** Request body size pre-check, so a 50 MB upload is refused before we read it. */
export function assertContentLength(req: Request) {
  const raw = req.headers.get("content-length");
  const len = Number(raw);
  // Browsers always send Content-Length for form uploads; refuse unknown-length (chunked) bodies
  // so a client can't stream an unbounded body past this check.
  if (raw === null || !Number.isFinite(len) || len < 0) throw new HttpError(411, "Content-Length required");
  if (len > MAX_BYTES + 64 * 1024) throw tooLarge();
}
