"use client";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** fetch wrapper: JSON in/out, throws ApiError with the server's message. 401 → login page. */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    ...rest,
    headers: json !== undefined ? { "content-type": "application/json", ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    window.location.href = "/login";
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
export const fmtDate = (d: string | Date) => new Date(d).toLocaleString();

export type Me = { user: { id: string; name: string; email: string; role: "admin" | "editor" | "viewer" } };
export type Actions = { view: boolean; newVersion: boolean; delete: boolean; restore: boolean; purge: boolean; share: boolean; manageLinks: boolean };
export type DocRow = {
  id: string;
  filename: string;
  tombstone: boolean;
  type?: "pdf" | "csv" | "txt";
  size?: number;
  owner?: { id: string; name: string };
  latestVersionNo?: number;
  createdAt?: string;
  updatedAt?: string;
  myAccess?: string;
  deletedAt?: string;
  deletedBy?: { id: string; name: string };
  purgeAt?: string;
  actions: Actions;
};
