"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Me } from "@/lib/api";
import { Badge } from "./ui";

const MeContext = createContext<Me["user"] | null>(null);
export const useMe = () => useContext(MeContext)!;

type Item = { href: string; label: string; icon: string; match: (path: string, scope: string | null) => boolean };
const ICON = {
  all: "M3 7h6l2 2h10v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  mine: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6",
  shared: "M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  users: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  groups: "M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 2.5-5 5-5s5 2 5 5M12 20c0-3 2.5-5 5-5s5 2 5 5",
  audit: "M9 5h10M9 12h10M9 19h10M4 5h.01M4 12h.01M4 19h.01",
};

const MAIN: Item[] = [
  { href: "/documents", label: "All documents", icon: ICON.all, match: (p, s) => p === "/documents" && !s },
  { href: "/documents?scope=mine", label: "My documents", icon: ICON.mine, match: (p, s) => p === "/documents" && s === "mine" },
  { href: "/documents?scope=shared", label: "Shared with me", icon: ICON.shared, match: (p, s) => p === "/documents" && s === "shared" },
  { href: "/trash", label: "Trash", icon: ICON.trash, match: (p) => p.startsWith("/trash") },
];
const ADMIN: Item[] = [
  { href: "/admin/users", label: "Users & roles", icon: ICON.users, match: (p) => p.startsWith("/admin/users") },
  { href: "/admin/groups", label: "Groups", icon: ICON.groups, match: (p) => p.startsWith("/admin/groups") },
  { href: "/admin/audit", label: "Audit log", icon: ICON.audit, match: (p) => p.startsWith("/admin/audit") },
];

function NavList({ items, onNavigate }: { items: Item[]; onNavigate: () => void }) {
  const path = usePathname();
  const scope = useSearchParams().get("scope");
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((i) => {
        const on = i.match(path, scope);
        return (
          <li key={i.href}>
            <Link
              href={i.href}
              onClick={onNavigate}
              aria-current={on ? "page" : undefined}
              className={`flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm ${on ? "bg-white/10 font-medium text-white" : "text-side-muted hover:bg-white/5 hover:text-white"}`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={i.icon} /></svg>
              {i.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me["user"] | null>(null);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // Re-read "me" on every navigation, so a role change made by an admin shows up in the UI immediately too.
  useEffect(() => {
    api<Me>("/api/auth/me").then((r) => setMe(r.user)).catch(() => {});
  }, [pathname]);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  if (!me) {
    return (
      <div className="flex min-h-screen">
        <div className="hidden w-60 bg-side md:block" />
        <div className="flex-1 p-8"><div className="skeleton mb-6 h-6 w-48" /><div className="skeleton h-64 w-full" /></div>
      </div>
    );
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-3">
      <Link href="/documents" className="flex items-center gap-2 px-2.5 pt-2 font-semibold text-white" onClick={() => setOpen(false)}>
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand text-[13px]" aria-hidden="true">S</span>
        SecureDocs
      </Link>
      <nav aria-label="Main" className="flex flex-col gap-6">
        <Suspense><NavList items={MAIN} onNavigate={() => setOpen(false)} /></Suspense>
        {me.role === "admin" && (
          <div>
            <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-side-muted">Admin</p>
            <Suspense><NavList items={ADMIN} onNavigate={() => setOpen(false)} /></Suspense>
          </div>
        )}
      </nav>
      <div className="mt-auto rounded-lg border border-white/10 bg-side-2 p-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-sm font-semibold text-white" aria-hidden="true">{me.name[0]}</span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-white">{me.name}</p>
            <Badge tone={me.role === "admin" ? "red" : me.role === "editor" ? "indigo" : "slate"}>{me.role}</Badge>
          </div>
        </div>
        <button onClick={logout} className="mt-3 w-full rounded-md px-2 py-1.5 text-left text-sm text-side-muted hover:bg-white/5 hover:text-white">Sign out</button>
      </div>
    </div>
  );

  return (
    <MeContext.Provider value={me}>
      <div className="min-h-screen md:flex">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 bg-side md:block">{sidebar}</aside>

        {/* Mobile top bar + slide-in menu */}
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3 md:hidden">
          <span className="font-semibold">SecureDocs</span>
          <button onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="rounded-md p-2 hover:bg-subtle">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
        </div>
        {open && (
          <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-64 bg-side">{sidebar}</aside>
          </div>
        )}

        <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </MeContext.Provider>
  );
}
