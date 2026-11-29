/** Send file bytes safely: our stored MIME, no sniffing, no caching, attachment unless preview. */
export function fileResponse(data: Buffer, opts: { filename: string; mime: string; inline?: boolean }) {
  const disposition = opts.inline ? "inline" : "attachment";
  const ascii = opts.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": opts.mime === "application/pdf" ? opts.mime : `${opts.mime}; charset=utf-8`,
      "Content-Length": String(data.length),
      "Content-Disposition": `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(opts.filename)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      // Text is never rendered as HTML (nosniff + text/plain). PDFs need the browser's viewer, which a CSP sandbox blocks.
      ...(opts.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
    },
  });
}

export const queryOf = (req: Request) => Object.fromEntries(new URL(req.url).searchParams);
