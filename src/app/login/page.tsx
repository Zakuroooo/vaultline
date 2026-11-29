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
  const [show, setShow] = useState(false);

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
            <input className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} autoComplete="username" />
          </label>
          <label className="block text-sm" htmlFor="password">Password</label>
          <div className="relative -mt-2">
            <input id="password" className="mt-1 w-full rounded border border-slate-300 py-1.5 pl-2 pr-10" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? "Hide password" : "Show password"}
              aria-pressed={show}
              className="absolute inset-y-0 right-0 mt-1 flex w-9 items-center justify-center rounded-r text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {show ? (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.1A10.4 10.4 0 0 1 12 5c5 0 9 4.5 10 7a12.5 12.5 0 0 1-3 4.2M6.1 6.1C3.8 7.6 2.5 9.8 2 12c1 2.5 5 7 10 7a10 10 0 0 0 4.5-1.1" /></svg>
              ) : (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
              )}
            </button>
          </div>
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
