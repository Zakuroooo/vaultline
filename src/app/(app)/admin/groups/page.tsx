"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Alert, Button, Card, Empty, Spinner } from "@/components/ui";

type G = { id: string; name: string; members: { id: string; name: string; role?: string }[] };
type U = { id: string; name: string; role: string };

export default function GroupsPage() {
  const me = useMe();
  const [groups, setGroups] = useState<G[] | null>(null);
  const [users, setUsers] = useState<U[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [g, u] = await Promise.all([api<{ items: G[] }>("/api/groups"), api<{ items: U[] }>("/api/admin/users")]);
      setGroups(g.items);
      setUsers(u.items);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); }
  }

  if (me.role !== "admin") return <Empty title="Admins only" />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Groups</h1>
      <Card className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New group name" className="flex-1 rounded border border-slate-300 px-2 py-1.5 text-sm" aria-label="New group name" />
        <Button onClick={() => (name.trim() ? run(() => api("/api/admin/groups", { method: "POST", json: { name } }).then(() => setName(""))) : setError("Enter a group name"))}>Create group</Button>
      </Card>
      {error && <Alert>{error}</Alert>}
      {groups === null ? <Spinner /> : groups.length === 0 ? <Empty title="No groups yet" /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((g) => (
            <Card key={g.id}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">{g.name}</h2>
                <Button variant="ghost" className="text-red-700" onClick={() => confirm(`Delete group ${g.name}? Access given through it is removed.`) && run(() => api(`/api/admin/groups/${g.id}`, { method: "DELETE" }))}>Delete</Button>
              </div>
              {g.members.length === 0 ? <p className="text-sm text-slate-500">No members.</p> : (
                <ul className="mb-2 space-y-1 text-sm">
                  {g.members.map((m) => (
                    <li key={m.id} className="flex items-center justify-between">
                      <span>{m.name} <span className="text-xs text-slate-500">({m.role})</span></span>
                      <Button variant="ghost" onClick={() => run(() => api(`/api/admin/groups/${g.id}/members/${m.id}`, { method: "DELETE" }))}>Remove</Button>
                    </li>
                  ))}
                </ul>
              )}
              <select defaultValue="" onChange={(e) => { const v = e.target.value; e.target.value = ""; if (v) run(() => api(`/api/admin/groups/${g.id}/members`, { method: "POST", json: { userId: v } })); }} className="w-full rounded border border-slate-300 px-2 py-1 text-sm" aria-label={`Add member to ${g.name}`}>
                <option value="">Add member…</option>
                {users.filter((u) => !g.members.some((m) => m.id === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
              </select>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
