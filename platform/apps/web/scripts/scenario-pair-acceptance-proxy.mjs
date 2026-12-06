// Local-only transport fault fixture; no credentials, personal profile or owner API.
import http from "node:http";
import { readFileSync, appendFileSync } from "node:fs";
const modeFile = "/private/tmp/s03-scenario-pair-mode.txt";
const traceFile = "/private/tmp/s03-scenario-pair-trace.jsonl";
http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:4037");
  if (url.pathname.startsWith("/api/")) { res.writeHead(403); res.end("Owner API disabled in this acceptance fixture"); return; }
  let mode = "pass";
  try { mode = readFileSync(modeFile, "utf8").trim(); } catch {}
  const target = url.pathname === "/scenario-stress-worked-pair.json";
  const record = status => { if (target) appendFileSync(traceFile, JSON.stringify({ time: new Date().toISOString(), method: req.method, path: url.pathname, mode, status }) + "\n"); };
  if (target && mode === "missing") { record(503); res.writeHead(503, { "Content-Type": "text/plain", "Cache-Control": "no-store" }); res.end("Labelled local transport fault"); return; }
  const upstream = http.request({ hostname: "127.0.0.1", port: 4036, path: req.url, method: req.method, headers: { ...req.headers, host: "127.0.0.1:4036", "accept-encoding": "identity" } }, response => {
    if (target && mode === "altered") {
      const chunks = []; response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => { const body = Buffer.concat([...chunks, Buffer.from("\n")]); record(response.statusCode); res.writeHead(response.statusCode, { "Content-Type": "application/json", "Content-Length": body.length, "Cache-Control": "no-store" }); res.end(body); });
    } else { record(response.statusCode); res.writeHead(response.statusCode, response.headers); response.pipe(res); }
  });
  upstream.on("error", () => { record(502); res.writeHead(502); res.end("Local build unavailable"); });
  req.pipe(upstream);
}).listen(4037, "127.0.0.1", () => process.stdout.write("Local scenario-pair fixture4037→4036; no owner API\n"));
