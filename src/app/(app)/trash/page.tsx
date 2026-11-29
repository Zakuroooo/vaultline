"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate, type DocRow } from "@/lib/api";
import { Alert, Button, Empty, Spinner } from "@/components/ui";

export default function TrashPage() {
  const [items, setItems] = useState<DocRow[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try { setItems((await api<{ items: DocRow[] }>("/api/documents?status=trash&limit=50")).items); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function act(url: string, method: string, confirmMsg?: string) {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setError("");
    try { await api(url, { method }); await load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Trash</h1>
        <p className="text-sm text-slate-500">Deleted documents are removed permanently after 7 days. Restoring brings back every version and all sharing.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {items === null ? <Spinner /> : items.length === 0 ? <Empty title="Trash is empty" /> : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Deleted by</th><th className="px-3 py-2">Deleted</th><th className="px-3 py-2">Removed for good</th><th className="px-3 py-2 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{d.tombstone ? <span className="text-slate-500 line-through">{d.filename}</span> : <Link className="text-indigo-700 hover:underline" href={`/documents/${d.id}`}>{d.filename}</Link>}</td>
                  <td className="px-3 py-2">{d.deletedBy?.name}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{d.deletedAt && fmtDate(d.deletedAt)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{d.purgeAt ? fmtDate(d.purgeAt) : "—"}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {d.actions.restore && <Button variant="secondary" onClick={() => act(`/api/documents/${d.id}/restore`, "POST")}>Restore</Button>}{" "}
                    {d.actions.purge && <Button variant="danger" onClick={() => act(`/api/documents/${d.id}/permanent`, "DELETE", `Delete "${d.filename}" forever? This cannot be undone.`)}>Delete forever</Button>}
                    {d.tombstone && <span className="text-xs text-slate-500">Only the owner or an admin can restore</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
