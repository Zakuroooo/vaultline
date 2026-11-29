"use client";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";
export function Button({ variant = "primary", size = "md", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  const styles: Record<Variant, string> = {
    primary: "bg-brand text-white hover:bg-brand-ink",
    secondary: "border border-line bg-card text-ink hover:bg-subtle",
    danger: "bg-danger text-white hover:opacity-90",
    ghost: "text-ink-2 hover:bg-subtle",
  };
  const sizes = size === "sm" ? "min-h-8 px-2.5 text-[13px]" : "min-h-10 px-4 text-sm";
  return <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizes} ${styles[variant]} ${className}`} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card p-4 ${className}`}>{children}</div>;
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-muted" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-brand" />
      {label}
    </div>
  );
}

/** Skeleton rows for tables/lists while data loads. */
export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="card divide-y divide-line-2" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <div className="skeleton h-8 w-8" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3 w-1/3" />
            <div className="skeleton h-2.5 w-1/5" />
          </div>
          <div className="skeleton hidden h-3 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-muted" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
      </div>
      <p className="font-medium text-ink">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-muted">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info"; children: ReactNode }) {
  const s = { error: "border-[#ecd3d6] bg-danger-soft text-danger", success: "border-[#cdebd9] bg-ok-soft text-ok", info: "border-[#d6defc] bg-brand-soft text-brand-ink" }[kind];
  return <div role={kind === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-sm ${s}`}>{children}</div>;
}

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "indigo" | "amber" | "red" | "green" }) {
  const s = { slate: "bg-subtle text-ink-2", indigo: "bg-brand-soft text-brand-ink", amber: "bg-warn-soft text-[#8a5a00]", red: "bg-danger-soft text-danger", green: "bg-ok-soft text-ok" }[tone];
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${s}`}>{children}</span>;
}

/** Coloured file-type tile used in lists. */
export function FileIcon({ type }: { type?: string }) {
  const c = type === "pdf" ? "bg-[#fdecec] text-[#c0262d]" : type === "csv" ? "bg-[#e8f6ee] text-[#157f4b]" : "bg-[#eef1f6] text-[#3c4a63]";
  return (
    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[10px] font-bold uppercase ${c}`} aria-hidden="true">
      {type ?? "?"}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
