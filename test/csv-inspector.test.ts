import http from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspect } from "../services/csv-inspector/csv.mjs";
import { call, fileForm, loginAs, resetDb } from "./helpers";
import * as docs from "@/app/api/documents/route";
import * as summary from "@/app/api/documents/[id]/csv-summary/route";

describe("csv-inspector parser", () => {
  it("counts rows/columns and handles quotes, commas and newlines inside quotes", () => {
    expect(inspect('name,"city, country",note\r\nAda,"London, UK","said ""hi"""\nBob,Paris,"two\nlines"\n')).toEqual({
      rowCount: 2, columnCount: 3, columns: ["name", "city, country", "note"],
    });
    expect(inspect("")).toEqual({ rowCount: 0, columnCount: 0, columns: [] });
  });
});

describe("CSV summary via the separate service", () => {
  let server: http.Server;
  let bob: string, david: string, id: string;
  beforeAll(async () => {
    await resetDb();
    bob = await loginAs("bob");
    david = await loginAs("david");
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(inspect(Buffer.concat(chunks).toString()))); });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const res = await call(docs.POST, { cookie: bob, method: "POST", form: fileForm("sales.csv", "region,amount\nnorth,10\nsouth,20\n") });
    id = ((await res.json()) as { id: string }).id;
  });
  afterAll(async () => {
    server.close();
    delete process.env.CSV_INSPECTOR_URL;
    await mongoose.disconnect();
  });

  it("returns stats when the service is up", async () => {
    process.env.CSV_INSPECTOR_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const body = await (await call(summary.GET, { cookie: bob, params: { id } })).json();
    expect(body).toEqual({ available: true, rowCount: 2, columnCount: 2, columns: ["region", "amount"] });
  });
  it("returns a clear 'unavailable' state when the service is down", async () => {
    process.env.CSV_INSPECTOR_URL = "http://127.0.0.1:1"; // nothing listens here
    const body = (await (await call(summary.GET, { cookie: bob, params: { id } })).json()) as { available: boolean; reason: string };
    expect(body.available).toBe(false);
    expect(body.reason).toMatch(/unavailable/);
  });
  it("same access rules: someone who can't see the doc gets 404", async () => {
    expect((await call(summary.GET, { cookie: david, params: { id } })).status).toBe(404);
  });
});
