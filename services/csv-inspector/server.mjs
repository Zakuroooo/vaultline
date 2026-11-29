/**
 * CSV inspector: a separate, tiny service (no dependencies). POST /inspect with CSV text → row/column counts + names.
 * The main app calls it over HTTP and shows "unavailable" if this service is down or slow.
 */
import http from "node:http";
import { inspect } from "./csv.mjs";

const MAX = 5 * 1024 * 1024;
const server = http.createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && req.url === "/health") return send(200, { status: "ok" });
  if (req.method !== "POST" || req.url !== "/inspect") return send(404, { error: "Not found" });
  let size = 0;
  const chunks = [];
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX) { send(413, { error: "Too large" }); req.destroy(); return; }
    chunks.push(c);
  });
  req.on("end", () => {
    if (res.writableEnded) return;
    try { send(200, inspect(Buffer.concat(chunks).toString("utf8"))); } catch { send(400, { error: "Could not parse CSV" }); }
  });
});
const port = Number(process.env.PORT ?? 4001);
server.listen(port, () => console.log(`csv-inspector listening on :${port}`));
