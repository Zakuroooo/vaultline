"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, fmtSize, type DocRow } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { UploadBox } from "@/components/UploadBox";
import { Alert, Badge, Button, Card, Empty, Spinner } from "@/components/ui";

type ListResp = { items: DocRow[]; total: number; page: number; limit: number };
const TYPES = ["pdf", "csv", "txt"] as const;

export default function DocumentsPage() {
  const me = useMe();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [scope, setScope] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResp | null>(null);
  const [deleted, setDeleted] = useState<DocRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQ(q); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "20", scope });
    if (debouncedQ) params.set("q", debouncedQ);
    if (types.length) params.set("type", types.join(","));
    try {
      const [active, trash] = await Promise.all([
        api<ListResp>(`/api/documents?${params}`),
        api<ListResp>(`/api/documents?status=trash&limit=50`),
      ]);
      setData(active);
      setDeleted(trash.items.filter((d) => d.tombstone)); // docs shared with me that someone deleted
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [page, scope, debouncedQ, types]);

  useEffect(() => { load(); }, [load]);

  async function remove(d: DocRow) {
    if (!confirm(`Move "${d.filename}" to the trash?`)) return;
    try {
      await api(`/api/documents/${d.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Documents</h1>
        {data && <p className="text-sm text-slate-500">{data.total} document{data.total === 1 ? "" : "s"}</p>}
      </div>

      {me.role !== "viewer" && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">Upload a document</h2>
          <UploadBox url="/api/documents" label="Upload" onDone={load} />
        </Card>
      )}

      <Card className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by filename…" className="min-w-[200px] flex-1 rounded border border-slate-300 px-2 py-1.5 text-sm" aria-label="Search by filename" />
        <div className="flex gap-2 text-sm">
          {TYPES.map((t) => (
            <label key={t} className="flex items-center gap-1">
              <input type="checkbox" checked={types.includes(t)} onChange={(e) => { setPage(1); setTypes((cur) => (e.target.checked ? [...cur, t] : cur.filter((x) => x !== t))); }} />
              {t.toUpperCase()}
            </label>
          ))}
        </div>
        <select value={scope} onChange={(e) => { setPage(1); setScope(e.target.value); }} className="rounded border border-slate-300 px-2 py-1.5 text-sm" aria-label="Scope">
          <option value="all">All I can see</option>
          <option value="mine">Owned by me</option>
          <option value="shared">Shared with me</option>
        </select>
      </Card>

      {error && <Alert>{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data && data.items.length === 0 ? (
        <Empty title={debouncedQ || types.length ? "No documents match your filters" : "No documents yet"} hint={me.role === "viewer" ? "Documents shared with you will appear here." : "Upload a PDF, CSV or TXT file to get started."} />
      ) : (
        data && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Size</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Updated</th><th className="px-3 py-2">Access</th><th className="px-3 py-2 text-right">Actions</th></tr>
              </thead>
              <tbody>
                {data.items.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100">
                    <td className="px-3 py-2"><Link href={`/documents/${d.id}`} className="font-medium text-indigo-700 hover:underline">{d.filename}</Link></td>
                    <td className="px-3 py-2"><Badge>{d.type}</Badge></td>
                    <td className="px-3 py-2">{fmtSize(d.size ?? 0)}</td>
                    <td className="px-3 py-2">{d.owner?.name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{d.updatedAt && fmtDate(d.updatedAt)}</td>
                    <td className="px-3 py-2"><Badge tone={d.myAccess === "manage" ? "green" : d.myAccess === "edit" ? "indigo" : "slate"}>{d.myAccess}</Badge></td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <a href={`/api/documents/${d.id}/download`} className="mr-2 text-indigo-700 hover:underline">Download</a>
                      {d.actions.delete && <Button variant="ghost" onClick={() => remove(d)} className="text-red-700">Delete</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-sm">
              <span>Page {data.page} of {pages}</span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          </div>
        )
      )}

      {deleted.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">Deleted documents that were shared with you</h2>
          <ul className="space-y-1 text-sm">
            {deleted.map((d) => (
              <li key={d.id} className="text-slate-600">
                <span className="line-through">{d.filename}</span> — deleted by {d.deletedBy?.name} on {d.deletedAt && fmtDate(d.deletedAt)}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
