/** Guard: every exported HTTP handler in src/app/api/** must go through withAuth or publicRoute. No route can forget. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SECURED } from "@/server/auth";

const PUBLIC_ALLOWED = ["auth/login", "auth/logout", "health", "public/links/[token]", "public/links/[token]/content"];

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routeFiles(p) : e.name === "route.ts" ? [p] : [];
  });
}

const apiDir = path.resolve(__dirname, "../src/app/api");

describe("every API route is wrapped", () => {
  for (const file of routeFiles(apiDir)) {
    const rel = path.relative(apiDir, path.dirname(file));
    it(rel, async () => {
      const mod = (await import(file)) as Record<string, unknown>;
      const handlers = ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) => m in mod);
      expect(handlers.length).toBeGreaterThan(0);
      for (const m of handlers) {
        const kind = (mod[m] as Record<symbol, string>)[SECURED];
        expect(kind, `${rel} ${m}`).toBeDefined();
        if (kind === "public") expect(PUBLIC_ALLOWED, `${rel} is public but not allow-listed`).toContain(rel);
      }
    });
  }
});
