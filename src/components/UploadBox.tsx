"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { Alert, Button } from "./ui";

const MAX = 5 * 1024 * 1024;
const OK_EXT = ["pdf", "csv", "txt"];

/** File picker + client-side pre-check (the server re-checks everything). */
export function UploadBox({ url, label, onDone }: { url: string; label: string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);

  async function upload() {
    setError("");
    setOk("");
    const file = input.current?.files?.[0];
    if (!file) return setError("Choose a file first");
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!OK_EXT.includes(ext)) return setError("Only PDF, CSV and TXT files are allowed");
    if (file.size > MAX) return setError("File too large (max 5 MB)");
    const fd = new FormData();
    fd.append("file", file);
    setBusy(true);
    try {
      await api(url, { method: "POST", body: fd });
      setOk(`Uploaded ${file.name}`);
      if (input.current) input.current.value = "";
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept=".pdf,.csv,.txt" className="text-sm" />
        <Button onClick={upload} disabled={busy}>{busy ? "Uploading…" : label}</Button>
      </div>
      <p className="text-xs text-slate-500">PDF, CSV or TXT · max 5 MB</p>
      {error && <Alert>{error}</Alert>}
      {ok && <Alert kind="success">{ok}</Alert>}
    </div>
  );
}
