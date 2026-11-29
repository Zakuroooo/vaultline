"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, fmtDate, fmtSize, type DocRow } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Preview } from "@/components/Preview";
import { UploadBox } from "@/components/UploadBox";
import { Alert, Badge, Button, Card, Empty, Spinner } from "@/components/ui";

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
  if (!doc) return error ? <Alert>{error}</Alert> : <Spinner />;

  if (doc.tombstone) {
    return (
      <Card>
        <h1 className="text-xl font-semibold line-through">{doc.filename}</h1>
        <p className="mt-2 text-sm text-slate-600">Deleted by {doc.deletedBy?.name} on {doc.deletedAt && fmtDate(doc.deletedAt)}. Only the owner or an admin can open or restore it.</p>
      </Card>
    );
  }

  const trashed = !!doc.deletedAt;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={trashed ? "/trash" : "/documents"} className="text-sm text-indigo-700">← Back</Link>
          <h1 className="mt-1 text-2xl font-semibold">{doc.filename}</h1>
          <p className="text-sm text-slate-500">
            <Badge>{doc.type}</Badge> · {fmtSize(doc.size ?? 0)} · owner {doc.owner?.name} · created {doc.createdAt && fmtDate(doc.createdAt)} · updated {doc.updatedAt && fmtDate(doc.updatedAt)} · your access <Badge tone="indigo">{doc.myAccess}</Badge>
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`/api/documents/${id}/download`}><Button variant="secondary">Download</Button></a>
          {doc.actions.delete && <Button variant="danger" onClick={() => confirm("Move to trash?") && act(() => api(`/api/documents/${id}`, { method: "DELETE" }), "Moved to trash")}>Delete</Button>}
          {doc.actions.restore && <Button onClick={() => act(() => api(`/api/documents/${id}/restore`, { method: "POST" }), "Restored")}>Restore</Button>}
          {doc.actions.purge && <Button variant="danger" onClick={() => confirm("Delete forever? This cannot be undone.") && api(`/api/documents/${id}/permanent`, { method: "DELETE" }).then(() => router.push("/trash")).catch((e) => setError(e.message))}>Delete forever</Button>}
        </div>
      </div>
      {trashed && <Alert kind="info">In the trash since {doc.deletedAt && fmtDate(doc.deletedAt)} (deleted by {doc.deletedBy?.name}). It will be removed permanently on {doc.purgeAt && fmtDate(doc.purgeAt)}.</Alert>}
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="success">{msg}</Alert>}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="mb-2 text-sm font-semibold">Preview (latest version)</h2>
          <Preview key={doc.latestVersionNo} src={`/api/documents/${id}/download?inline=1`} type={doc.type!} />
        </Card>

        <div className="space-y-5">
          <Card>
            <h2 className="mb-2 text-sm font-semibold">Version history</h2>
            <ul className="space-y-2 text-sm">
              {versions.map((v) => (
                <li key={v.versionNo} className="flex items-center justify-between gap-2">
                  <span>v{v.versionNo} {v.isLatest && <Badge tone="green">latest</Badge>}<br /><span className="text-xs text-slate-500">{v.uploadedBy.name} · {fmtDate(v.createdAt)} · {fmtSize(v.size)}</span></span>
                  <a className="text-indigo-700 hover:underline" href={`/api/documents/${id}/download?version=${v.versionNo}`}>Download</a>
                </li>
              ))}
            </ul>
            {doc.actions.newVersion && (
              <div className="mt-3 border-t pt-3">
                <UploadBox url={`/api/documents/${id}/versions`} label="Upload new version" onDone={load} />
              </div>
            )}
          </Card>
          {doc.type === "csv" && <CsvPanel id={id} version={doc.latestVersionNo!} />}
          {doc.actions.share && <SharePanel id={id} isAdmin={me.role === "admin"} ownerId={doc.owner!.id} />}
          {doc.actions.manageLinks && <LinksPanel id={id} />}
        </div>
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
      {shares === null ? <Spinner /> : shares.length === 0 ? <p className="text-sm text-slate-500">Not shared with anyone yet.</p> : (
        <ul className="mb-3 space-y-1 text-sm">
          {shares.map((s) => (
            <li key={s.principalType + s.principalId} className="flex items-center justify-between">
              <span>{s.principalType === "group" ? "👥 " : ""}{s.name} {s.role && <span className="text-xs text-slate-500">({s.role})</span>} <Badge tone={s.level === "edit" ? "indigo" : "slate"}>can {s.level}</Badge></span>
              <Button variant="ghost" onClick={() => remove(s)}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm" aria-label="Share with">
          <option value="">Share with…</option>
          <optgroup label="People">{people.map((p) => <option key={p.id} value={`user:${p.id}`}>{p.name} ({p.role})</option>)}</optgroup>
          {groups.length > 0 && <optgroup label="Groups">{groups.map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name}</option>)}</optgroup>}
        </select>
        <select value={canEdit ? level : "view"} onChange={(e) => setLevel(e.target.value as "view" | "edit")} className="rounded border border-slate-300 px-2 py-1 text-sm" aria-label="Access level">
          <option value="view">Can view</option>
          {canEdit && <option value="edit">Can edit</option>}
        </select>
        <Button onClick={add}>Share</Button>
      </div>
      {!isAdmin && <p className="mt-1 text-xs text-slate-500">Editors can share view access only.</p>}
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
        <select value={ttl} onChange={(e) => setTtl(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm" aria-label="Link duration">
          <option value="15">15 minutes</option>
          <option value="60">1 hour</option>
          <option value="1440">24 hours</option>
        </select>
        <Button onClick={create}>Create link</Button>
      </div>
      {created && <div className="mt-2"><Alert kind="success">Link copied (shown only once): <span className="break-all font-mono text-xs">{created}</span></Alert></div>}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
      <h3 className="mt-3 text-xs font-semibold uppercase text-slate-500">Active links</h3>
      {links === null ? <Spinner /> : links.length === 0 ? <p className="text-sm text-slate-500">No active links.</p> : (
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
