"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Alert, Badge, Button, Empty, Spinner } from "@/components/ui";

type Entry = { id: string; at: string; actor: string; action: string; docId: string | null; docName: string | null; detail: string };
type Resp = { items: Entry[]; total: number; page: number; limit: number };
const ACTIONS = ["", "login", "upload", "new_version", "download", "preview", "delete", "restore", "purge", "auto_purge", "share_grant", "share_revoke", "link_create", "link_revoke", "link_view", "role_change", "group_create", "group_delete", "group_add_member", "group_remove_member"];

export default function AuditPage() {
  const me = useMe();
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api<Resp>(`/api/admin/audit?page=${page}${action ? `&action=${action}` : ""}`));
    } catch (e) { setError((e as Error).message); }
  }, [page, action]);
  useEffect(() => { load(); }, [load]);

  if (me.role !== "admin") return <Empty title="Admins only" />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <select value={action} onChange={(e) => { setPage(1); setAction(e.target.value); }} className="rounded border border-slate-300 px-2 py-1.5 text-sm" aria-label="Filter by action">
          {ACTIONS.map((a) => <option key={a} value={a}>{a ? a.replaceAll("_", " ") : "All actions"}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? <Spinner /> : data.items.length === 0 ? <Empty title="No entries" /> : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Who</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Document</th><th className="px-3 py-2">Detail</th></tr></thead>
            <tbody>
              {data.items.map((e) => (
                <tr key={e.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(e.at)}</td>
                  <td className="px-3 py-2">{e.actor}</td>
                  <td className="px-3 py-2"><Badge tone={["delete", "purge", "auto_purge"].includes(e.action) ? "red" : e.action.startsWith("link") ? "amber" : "slate"}>{e.action.replaceAll("_", " ")}</Badge></td>
                  <td className="px-3 py-2">{e.docId ? <Link className="text-indigo-700 hover:underline" href={`/documents/${e.docId}`}>{e.docName}</Link> : "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{e.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-sm">
            <span>{data.total} entries · page {data.page} of {pages}</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
