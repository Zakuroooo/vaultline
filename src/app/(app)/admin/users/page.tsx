"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useMe } from "@/components/AppShell";
import { Alert, Empty, Spinner } from "@/components/ui";

type U = { id: string; name: string; email: string; role: string };

export default function UsersPage() {
  const me = useMe();
  const [users, setUsers] = useState<U[] | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try { setUsers((await api<{ items: U[] }>("/api/admin/users")).items); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function change(u: U, role: string) {
    setError(""); setMsg("");
    try {
      await api(`/api/admin/users/${u.id}/role`, { method: "PATCH", json: { role } });
      setMsg(`${u.name} is now ${role}. This applies on their very next action.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  if (me.role !== "admin") return <Empty title="Admins only" />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Users and roles</h1>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="success">{msg}</Alert>}
      {users === null ? <Spinner /> : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Role</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{u.name}</td>
                  <td className="px-3 py-2">{u.email}</td>
                  <td className="px-3 py-2">
                    <select value={u.role} onChange={(e) => change(u, e.target.value)} className="rounded border border-slate-300 px-2 py-1" aria-label={`Role for ${u.name}`}>
                      <option value="admin">Admin</option><option value="editor">Editor</option><option value="viewer">Viewer</option>
                    </select>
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
