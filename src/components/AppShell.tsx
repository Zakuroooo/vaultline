"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Me } from "@/lib/api";
import { Badge, Spinner } from "./ui";

const MeContext = createContext<Me["user"] | null>(null);
export const useMe = () => useContext(MeContext)!;

export function AppShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me["user"] | null>(null);
  const pathname = usePathname();
  const router = useRouter();

  // Re-read "me" on every navigation, so a role change made by an admin shows up immediately in the UI too.
  useEffect(() => {
    api<Me>("/api/auth/me").then((r) => setMe(r.user)).catch(() => {});
  }, [pathname]);

  if (!me) return <div className="mx-auto max-w-6xl p-6"><Spinner /></div>;

  const nav = [
    { href: "/documents", label: "Documents" },
    { href: "/trash", label: "Trash" },
    ...(me.role === "admin" ? [{ href: "/admin/users", label: "Users" }, { href: "/admin/groups", label: "Groups" }, { href: "/admin/audit", label: "Audit log" }] : []),
  ];

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <MeContext.Provider value={me}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/documents" className="font-semibold text-indigo-700">SecureDocs</Link>
          <nav className="flex flex-wrap gap-1">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className={`rounded px-2 py-1 text-sm ${pathname.startsWith(n.href) ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <span>{me.name}</span>
            <Badge tone={me.role === "admin" ? "red" : me.role === "editor" ? "indigo" : "slate"}>{me.role}</Badge>
            <button onClick={logout} className="text-slate-500 hover:text-slate-900">Sign out</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </MeContext.Provider>
  );
}
