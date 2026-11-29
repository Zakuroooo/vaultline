"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Preview } from "@/components/Preview";
import { Card, Spinner } from "@/components/ui";

type Meta = { filename: string; type: string; size: number; expiresAt: string; serverNow: string };

/**
 * Public, view-only page for a temporary link. No account, no navigation to anything else.
 * Expiry: a timer to the server's expiresAt (corrected for clock skew) + a server re-check every 10 s
 * (catches early revoke). When either fires, the document is removed from the page.
 */
export default function SharedViewPage() {
  const { token } = useParams<{ token: string }>();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [expired, setExpired] = useState(false);
  const [left, setLeft] = useState(0);
  const skew = useRef(0);

  const check = useCallback(async () => {
    const r = await fetch(`/api/public/links/${token}`, { cache: "no-store" });
    if (!r.ok) { setExpired(true); return; }
    const m = (await r.json()) as Meta;
    skew.current = new Date(m.serverNow).getTime() - Date.now();
    setMeta(m);
  }, [token]);

  useEffect(() => { check().catch(() => setExpired(true)); }, [check]);

  useEffect(() => {
    if (!meta || expired) return;
    const tick = setInterval(() => {
      const ms = new Date(meta.expiresAt).getTime() - (Date.now() + skew.current);
      setLeft(Math.max(0, ms));
      if (ms <= 0) setExpired(true);
    }, 1000);
    const poll = setInterval(() => check().catch(() => setExpired(true)), 10_000);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [meta, expired, check]);

  if (expired) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <Card className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Link expired</h1>
          <p className="mt-2 text-sm text-slate-600">This view-only link has expired or was ended by its owner. Ask them for a new link.</p>
        </Card>
      </div>
    );
  }
  if (!meta) return <div className="p-6"><Spinner /></div>;
  const mins = Math.floor(left / 60000);
  const secs = Math.floor((left % 60000) / 1000);
  return (
    <div className="mx-auto max-w-5xl space-y-3 p-4" onContextMenu={(e) => e.preventDefault()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{meta.filename}</h1>
        <span className="rounded bg-amber-100 px-2 py-1 text-sm text-amber-800">View only · expires in {mins}:{String(secs).padStart(2, "0")}</span>
      </div>
      <Preview src={`/api/public/links/${token}/content`} type={meta.type} onError={(s) => s === 410 && setExpired(true)} />
    </div>
  );
}
