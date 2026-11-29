"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { Alert, Button, Card } from "@/components/ui";

const DEMO = [
  ["alice@demo.test", "Alice · Admin"],
  ["bob@demo.test", "Bob · Editor"],
  ["charlie@demo.test", "Charlie · Editor"],
  ["david@demo.test", "David · Viewer"],
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!email || !password) return setError("Enter your email and password");
    setBusy(true);
    try {
      await api("/api/auth/login", { method: "POST", json: { email, password } });
      router.push("/documents");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <h1 className="mb-1 text-xl font-semibold">Secure Document Workspace</h1>
        <p className="mb-4 text-sm text-slate-500">Sign in to continue</p>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm">
            Email
            <input className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          </label>
          <label className="block text-sm">
            Password
            <input className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" disabled={busy} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
        <div className="mt-5 border-t pt-3">
          <p className="mb-2 text-xs text-slate-500">Demo accounts (password in README):</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO.map(([e, label]) => (
              <button key={e} type="button" onClick={() => setEmail(e)} className="rounded border border-slate-200 px-2 py-1 text-left text-xs hover:bg-slate-50">{label}</button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
