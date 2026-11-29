"use client";
import { useRef, useState, type DragEvent } from "react";
import { api, fmtSize } from "@/lib/api";
import { Alert, Button } from "./ui";

const MAX = 5 * 1024 * 1024;
const OK_EXT = ["pdf", "csv", "txt"];

/** Instant feedback in the browser; the server re-checks everything (type by magic bytes, size, rights). */
function precheck(file: File): string {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!OK_EXT.includes(ext)) return `"${file.name}" is not allowed. Only PDF, CSV and TXT files.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX) return `"${file.name}" is ${fmtSize(file.size)}. The limit is 5 MB.`;
  return "";
}

/** Drag-and-drop or click-to-choose upload area with live validation. */
export function UploadBox({ url, label, onDone }: { url: string; label: string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  function pick(f: File | undefined) {
    setOk("");
    if (!f) return;
    const problem = precheck(f);
    setError(problem);
    setFile(problem ? null : f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files?.[0]);
  }

  async function upload() {
    if (!file) return setError("Choose a file first");
    const fd = new FormData();
    fd.append("file", file);
    setBusy(true);
    setError("");
    try {
      await api(url, { method: "POST", body: fd });
      setOk(`Uploaded ${file.name}`);
      setFile(null);
      if (input.current) input.current.value = "";
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        role="button"
        tabIndex={0}
        aria-label="Choose a file to upload, or drop it here"
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${over ? "border-brand bg-brand-soft" : "border-line bg-subtle hover:border-brand/50"}`}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mb-2 text-muted" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></svg>
        {file ? (
          <p className="text-sm"><span className="font-medium">{file.name}</span> <span className="text-muted">· {fmtSize(file.size)}</span></p>
        ) : (
          <p className="text-sm"><span className="font-medium text-brand">Choose a file</span> or drag it here</p>
        )}
        <p className="mt-1 text-xs text-muted">PDF, CSV or TXT · up to 5 MB</p>
        <input ref={input} type="file" accept=".pdf,.csv,.txt" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} tabIndex={-1} />
      </div>
      {error && <Alert>{error}</Alert>}
      {ok && <Alert kind="success">{ok}</Alert>}
      <div className="flex justify-end">
        <Button onClick={upload} disabled={busy || !file}>{busy ? "Uploading…" : label}</Button>
      </div>
    </div>
  );
}

/** Simple accessible modal. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="card relative w-full max-w-lg p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
