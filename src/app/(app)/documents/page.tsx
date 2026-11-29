"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { api, fmtDate, fmtSize, type DocRow } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Modal, UploadBox } from "@/components/UploadBox";
import { Alert, Badge, Button, Empty, FileIcon, PageHeader, SkeletonRows } from "@/components/ui";

type ListResp = { items: DocRow[]; total: number; page: number; limit: number };
const TYPES = ["pdf", "csv", "txt"] as const;
const TITLES: Record<string, [string, string]> = {
  all: ["All documents", "Everything you're allowed to see"],
  mine: ["My documents", "Documents you own"],
  shared: ["Shared with me", "Documents other people gave you access to"],
};

export default function DocumentsPage() {
  return (
    <Suspense fallback={<SkeletonRows />}>
      <DocumentsView />
    </Suspense>
  );
}

function DocumentsView() {
  const me = useMe();
  const scope = useSearchParams().get("scope") ?? "all";
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResp | null>(null);
  const [deleted, setDeleted] = useState<DocRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  useEffect(() => { setPage(1); }, [scope]);
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedQ(q); setPage(1); }, 250);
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

  const toggleType = (t: string) => { setPage(1); setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t])); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const [title, subtitle] = TITLES[scope] ?? TITLES.all;
  const canUpload = me.role !== "viewer";

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={data ? `${subtitle} · ${data.total} document${data.total === 1 ? "" : "s"}` : subtitle}
        actions={canUpload && (
          <Button onClick={() => setUploading(true)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Upload
          </Button>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by filename" className="field pl-9" aria-label="Search by filename" />
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Filter by file type">
          {TYPES.map((t) => {
            const on = types.includes(t);
            return (
              <button key={t} onClick={() => toggleType(t)} aria-pressed={on}
                className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium uppercase ${on ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-card text-ink-2 hover:bg-subtle"}`}>
                {t}
              </button>
            );
          })}
        </div>
      </div>

      {error && <div className="mb-4"><Alert>{error} <button className="ml-2 underline" onClick={load}>Retry</button></Alert></div>}

      {loading && !data ? (
        <SkeletonRows />
      ) : data && data.items.length === 0 ? (
        <Empty
          title={debouncedQ || types.length ? "No documents match" : scope === "shared" ? "Nothing shared with you yet" : "No documents yet"}
          hint={debouncedQ || types.length ? "Try another search or clear the type filters." : canUpload ? "Upload a PDF, CSV or TXT file to get started." : "Documents people share with you will appear here."}
          action={canUpload && !debouncedQ && !types.length && scope !== "shared" ? <Button onClick={() => setUploading(true)}>Upload a document</Button> : undefined}
        />
      ) : (
        data && (
          <div className={`card overflow-hidden ${loading ? "opacity-60" : ""}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line text-left text-xs font-medium text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Name</th>
                    <th className="px-4 py-2.5 font-medium">Owner</th>
                    <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Size</th>
                    <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Updated</th>
                    <th className="hidden px-4 py-2.5 font-medium xl:table-cell">Access</th>
                    <th className="w-20 py-2.5 pr-3 text-right font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-2">
                  {data.items.map((d) => (
                    <tr key={d.id} className="hover:bg-subtle/60">
                      <td className="px-4 py-2.5">
                        <Link href={`/documents/${d.id}`} className="flex items-center gap-3 font-medium hover:text-brand">
                          <FileIcon type={d.type} />
                          <span className="truncate">{d.filename}</span>
                          {(d.latestVersionNo ?? 1) > 1 && <span className="text-xs font-normal text-muted">v{d.latestVersionNo}</span>}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-ink-2">{d.owner?.id === me.id ? "You" : d.owner?.name}</td>
                      <td className="hidden whitespace-nowrap px-4 py-2.5 text-ink-2 sm:table-cell">{fmtSize(d.size ?? 0)}</td>
                      <td className="hidden whitespace-nowrap px-4 py-2.5 text-ink-2 lg:table-cell">{d.updatedAt && fmtDate(d.updatedAt)}</td>
                      <td className="hidden px-4 py-2.5 xl:table-cell"><Badge tone={d.myAccess === "manage" ? "green" : d.myAccess === "edit" ? "indigo" : "slate"}>{d.myAccess === "manage" ? "owner/admin" : `can ${d.myAccess}`}</Badge></td>
                      <td className="whitespace-nowrap py-2.5 pl-1 pr-3 text-right">
                        <a href={`/api/documents/${d.id}/download`} aria-label={`Download ${d.filename}`} title="Download" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-2 hover:bg-subtle">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M4 20h16" /></svg>
                        </a>
                        {d.actions.delete && (
                          <button onClick={() => remove(d)} aria-label={`Move ${d.filename} to trash`} title="Move to trash" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-danger hover:bg-danger-soft">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-sm text-muted">
              <span>Page {data.page} of {pages}</span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          </div>
        )
      )}

      {deleted.length > 0 && scope !== "mine" && (
        <div className="card mt-6 p-4">
          <h2 className="mb-2 text-sm font-semibold">Deleted documents that were shared with you</h2>
          <ul className="space-y-1.5 text-sm">
            {deleted.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 text-ink-2">
                <span className="text-muted line-through">{d.filename}</span>
                <span>deleted by {d.deletedBy?.name} · {d.deletedAt && fmtDate(d.deletedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {uploading && (
        <Modal title="Upload a document" onClose={() => setUploading(false)}>
          <UploadBox url="/api/documents" label="Upload" onDone={() => { load(); setTimeout(() => setUploading(false), 600); }} />
        </Modal>
      )}
    </div>
  );
}
