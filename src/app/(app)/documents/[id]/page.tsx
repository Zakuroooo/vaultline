"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, fmtDate, fmtSize, type DocRow } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Preview } from "@/components/Preview";
import { UploadBox } from "@/components/UploadBox";
import { Alert, Badge, Button, Card, Empty, FileIcon, SkeletonRows, Spinner } from "@/components/ui";

type Version = { versionNo: number; size: number; createdAt: string; uploadedBy: { name: string }; isLatest: boolean };
type Share = { principalType: "user" | "group"; principalId: string; name: string; role?: string; level: "view" | "edit" };
type Link_ = { id: string; createdBy: string; createdAt: string; expiresAt: string; status: string };
type Person = { id: string; name: string; role: string };
type GroupT = { id: string; name: string };

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const router = useRouter();
  const [doc, setDoc] = useState<DocRow | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("preview");

  const load = useCallback(async () => {
    setError("");
    try {
      const d = await api<DocRow>(`/api/documents/${id}`);
      setDoc(d);
      if (!d.tombstone) setVersions((await api<{ items: Version[] }>(`/api/documents/${id}/versions`)).items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError((err as Error).message);
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function act(fn: () => Promise<unknown>, done: string) {
    setError(""); setMsg("");
    try { await fn(); setMsg(done); await load(); } catch (err) { setError((err as Error).message); }
  }

  if (notFound) return <Empty title="Document not found" hint="It doesn't exist, or you don't have access to it." />;
  if (!doc) return error ? <Alert>{error}</Alert> : <SkeletonRows rows={3} />;

  if (doc.tombstone) {
    return (
      <Card>
        <h1 className="text-xl font-semibold line-through">{doc.filename}</h1>
        <p className="mt-2 text-sm text-ink-2">Deleted by {doc.deletedBy?.name} on {doc.deletedAt && fmtDate(doc.deletedAt)}. Only the owner or an admin can open or restore it.</p>
      </Card>
    );
  }

  const trashed = !!doc.deletedAt;
  const tabs = [
    { key: "preview", label: "Preview" },
    { key: "versions", label: `Versions (${versions.length})` },
    ...(doc.type === "csv" ? [{ key: "csv", label: "CSV stats" }] : []),
    ...(doc.actions.share ? [{ key: "sharing", label: "Sharing" }] : []),
    ...(doc.actions.manageLinks ? [{ key: "links", label: "Links" }] : []),
  ];
  return (
    <div>
      <Link href={trashed ? "/trash" : "/documents"} className="text-sm text-muted hover:text-ink">← {trashed ? "Trash" : "Documents"}</Link>
      <div className="mt-2 mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <FileIcon type={doc.type} />
          <div className="min-w-0">
            <h1 className="truncate text-[22px] font-semibold tracking-tight">{doc.filename}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <span>{fmtSize(doc.size ?? 0)}</span>·<span>owner {doc.owner?.name}</span>·<span>v{doc.latestVersionNo}</span>·<span>updated {doc.updatedAt && fmtDate(doc.updatedAt)}</span>
              <Badge tone={doc.myAccess === "manage" ? "green" : doc.myAccess === "edit" ? "indigo" : "slate"}>{doc.myAccess === "manage" ? "owner/admin" : `can ${doc.myAccess}`}</Badge>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/documents/${id}/download`}><Button variant="secondary">Download</Button></a>
          {doc.actions.delete && <Button variant="secondary" className="text-danger" onClick={() => confirm("Move this document to the trash?") && act(() => api(`/api/documents/${id}`, { method: "DELETE" }), "Moved to trash")}>Delete</Button>}
          {doc.actions.restore && <Button onClick={() => act(() => api(`/api/documents/${id}/restore`, { method: "POST" }), "Restored with all versions and sharing")}>Restore</Button>}
          {doc.actions.purge && <Button variant="danger" onClick={() => confirm("Delete forever? This cannot be undone.") && api(`/api/documents/${id}/permanent`, { method: "DELETE" }).then(() => router.push("/trash")).catch((e) => setError(e.message))}>Delete forever</Button>}
        </div>
      </div>
      {trashed && <div className="mb-4"><Alert kind="info">In the trash since {doc.deletedAt && fmtDate(doc.deletedAt)} (deleted by {doc.deletedBy?.name}). It will be removed permanently on {doc.purgeAt && fmtDate(doc.purgeAt)}.</Alert></div>}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}

      <div role="tablist" aria-label="Document sections" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} id={`tab-${t.key}`} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === t.key ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink"}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "preview" && (
          <div className="card p-4"><Preview key={doc.latestVersionNo} src={`/api/documents/${id}/download?inline=1`} type={doc.type!} /></div>
        )}
        {tab === "versions" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card lg:col-span-2">
              <ul className="divide-y divide-line-2">
                {versions.map((v) => (
                  <li key={v.versionNo} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">Version {v.versionNo} {v.isLatest && <Badge tone="green">latest</Badge>}</p>
                      <p className="text-xs text-muted">{v.uploadedBy.name} · {fmtDate(v.createdAt)} · {fmtSize(v.size)}</p>
                    </div>
                    <a className="inline-flex min-h-8 items-center rounded-md px-2.5 text-[13px] font-medium text-brand hover:bg-brand-soft" href={`/api/documents/${id}/download?version=${v.versionNo}`}>Download</a>
                  </li>
                ))}
              </ul>
            </div>
            {doc.actions.newVersion && (
              <div className="card p-4">
                <h2 className="mb-3 text-sm font-semibold">Upload a new version</h2>
                <UploadBox url={`/api/documents/${id}/versions`} label="Upload version" onDone={load} />
              </div>
            )}
          </div>
        )}
        {tab === "csv" && doc.type === "csv" && <CsvPanel id={id} version={doc.latestVersionNo!} />}
        {tab === "sharing" && doc.actions.share && <SharePanel id={id} isAdmin={me.role === "admin"} ownerId={doc.owner!.id} />}
        {tab === "links" && doc.actions.manageLinks && <LinksPanel id={id} />}
      </div>
    </div>
  );
}

function SharePanel({ id, isAdmin, ownerId }: { id: string; isAdmin: boolean; ownerId: string }) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [groups, setGroups] = useState<GroupT[]>([]);
  const [target, setTarget] = useState("");
  const [level, setLevel] = useState<"view" | "edit">("view");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setShares((await api<{ items: Share[] }>(`/api/documents/${id}/shares`)).items);
  }, [id]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
    api<{ items: Person[] }>("/api/users").then((r) => setPeople(r.items.filter((p) => p.id !== ownerId)));
    api<{ items: GroupT[] }>("/api/groups").then((r) => setGroups(r.items));
  }, [load, ownerId]);

  const [kind, pid] = target.split(":");
  const targetPerson = people.find((p) => p.id === pid);
  const canEdit = isAdmin && !(kind === "user" && targetPerson?.role === "viewer");

  async function add() {
    setError("");
    if (!target) return setError("Choose a person or group");
    try {
      setShares((await api<{ items: Share[] }>(`/api/documents/${id}/shares`, { method: "PUT", json: { principalType: kind, principalId: pid, level: canEdit ? level : "view" } })).items);
      setTarget("");
    } catch (e) { setError((e as Error).message); }
  }
  async function remove(s: Share) {
    try { await api(`/api/documents/${id}/shares/${s.principalType}/${s.principalId}`, { method: "DELETE" }); await load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <Card>
      <h2 className="mb-2 text-sm font-semibold">Sharing</h2>
      {shares === null ? <Spinner /> : shares.length === 0 ? <p className="text-sm text-muted">Not shared with anyone yet.</p> : (
        <ul className="mb-3 space-y-1 text-sm">
          {shares.map((s) => (
            <li key={s.principalType + s.principalId} className="flex items-center justify-between">
              <span>{s.principalType === "group" ? "👥 " : ""}{s.name} {s.role && <span className="text-xs text-muted">({s.role})</span>} <Badge tone={s.level === "edit" ? "indigo" : "slate"}>can {s.level}</Badge></span>
              <Button variant="ghost" onClick={() => remove(s)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="flex-1 rounded border border-line px-2 py-1 text-sm" aria-label="Share with">
          <option value="">Share with…</option>
          <optgroup label="People">{people.map((p) => <option key={p.id} value={`user:${p.id}`}>{p.name} ({p.role})</option>)}</optgroup>
          {groups.length > 0 && <optgroup label="Groups">{groups.map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name}</option>)}</optgroup>}
        </select>
        <select value={canEdit ? level : "view"} onChange={(e) => setLevel(e.target.value as "view" | "edit")} className="rounded border border-line px-2 py-1 text-sm" aria-label="Access level">
          <option value="view">Can view</option>
          {canEdit && <option value="edit">Can edit</option>}
        </select>
        <Button onClick={add}>Share</Button>
      </div>
      {!isAdmin && <p className="mt-1 text-xs text-muted">Editors can share view access only.</p>}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </Card>
  );
}

function LinksPanel({ id }: { id: string }) {
  const [links, setLinks] = useState<Link_[] | null>(null);
  const [ttl, setTtl] = useState("15");
  const [created, setCreated] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => setLinks((await api<{ items: Link_[] }>(`/api/documents/${id}/links`)).items), [id]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function create() {
    setError("");
    try {
      const r = await api<{ path: string }>(`/api/documents/${id}/links`, { method: "POST", json: { ttlMinutes: Number(ttl) } });
      const url = `${window.location.origin}${r.path}`;
      setCreated(url);
      navigator.clipboard?.writeText(url).catch(() => {});
      await load();
    } catch (e) { setError((e as Error).message); }
  }
  async function revoke(linkId: string) {
    try { await api(`/api/documents/${id}/links/${linkId}`, { method: "DELETE" }); await load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <Card>
      <h2 className="mb-2 text-sm font-semibold">Temporary view-only links</h2>
      <div className="flex gap-2">
        <select value={ttl} onChange={(e) => setTtl(e.target.value)} className="flex-1 rounded border border-line px-2 py-1 text-sm" aria-label="Link duration">
          <option value="15">15 minutes</option>
          <option value="60">1 hour</option>
          <option value="1440">24 hours</option>
        </select>
        <Button onClick={create}>Create link</Button>
      </div>
      {created && <div className="mt-2"><Alert kind="success">Link copied (shown only once): <span className="break-all font-mono text-xs">{created}</span></Alert></div>}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
      <h3 className="mt-3 text-xs font-semibold uppercase text-muted">Active links</h3>
      {links === null ? <Spinner /> : links.length === 0 ? <p className="text-sm text-muted">No active links.</p> : (
        <ul className="space-y-1 text-sm">
          {links.map((l) => (
            <li key={l.id} className="flex items-center justify-between">
              <span>by {l.createdBy} · expires {fmtDate(l.expiresAt)}</span>
              <Button variant="ghost" onClick={() => revoke(l.id)}>End now</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

type CsvSummary = { available: true; rowCount: number; columnCount: number; columns: string[] } | { available: false; reason: string };

/** Stats from the separate csv-inspector service; shows a clear "unavailable" state if that service is down. */
function CsvPanel({ id, version }: { id: string; version: number }) {
  const [s, setS] = useState<CsvSummary | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setS(null);
    setError("");
    api<CsvSummary>(`/api/documents/${id}/csv-summary`).then(setS).catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(() => { load(); }, [load, version]);
  return (
    <Card>
      <h2 className="mb-2 text-sm font-semibold">CSV inspector</h2>
      {error ? <Alert>{error}</Alert> : !s ? <Spinner label="Inspecting…" /> : s.available ? (
        <div className="space-y-1 text-sm">
          <p>{s.rowCount} rows · {s.columnCount} columns</p>
          <div className="flex flex-wrap gap-1">{s.columns.map((c, i) => <Badge key={i}>{c || "(blank)"}</Badge>)}</div>
        </div>
      ) : (
        <div className="space-y-2">
          <Alert kind="info">Unavailable: {s.reason}. The rest of the document still works.</Alert>
          <Button variant="secondary" onClick={load}>Try again</Button>
        </div>
      )}
    </Card>
  );
}
