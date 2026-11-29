"use client";
import { useEffect, useState } from "react";
import { Alert, Spinner } from "./ui";

/** Shows TXT as text, CSV as a table, PDF in the browser's viewer. Text is never rendered as HTML. */
export function Preview({ src, type, onError }: { src: string; type: string; onError?: (status: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (type === "pdf") return;
    let cancelled = false;
    fetch(src, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) {
          onError?.(r.status);
          throw new Error(r.status === 410 ? "Link expired" : "Could not load the preview");
        }
        return r.text();
      })
      .then((t) => !cancelled && setText(t))
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [src, type, onError]);

  if (type === "pdf") return <iframe src={src} title="PDF preview" className="h-[70vh] w-full rounded border border-slate-200" />;
  if (error) return <Alert>{error}</Alert>;
  if (text === null) return <Spinner label="Loading preview…" />;
  if (type === "csv") {
    const rows = text.trim().split(/\r?\n/).slice(0, 200).map((l) => l.split(","));
    return (
      <div className="max-h-[60vh] overflow-auto rounded border border-slate-200">
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={i === 0 ? "bg-slate-50 font-medium" : "border-t border-slate-100"}>
                {r.map((c, j) => <td key={j} className="px-2 py-1">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-3 text-sm">{text}</pre>;
}
