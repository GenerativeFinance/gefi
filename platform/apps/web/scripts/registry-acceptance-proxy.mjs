// Local-only interactive acceptance of the real owner API. Synthetic identity
// setup and explicit transport faults; no fake successful registry responses.
import { createServer, request } from "node:http";
let fault = "normal";
let delayMs = 0;
const observations = [];
const tokens = { owner: "gho_cashowner", reviewerOne: "gho_reviewerone", readOnly: "gho_readonly", signedOut: null };
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:3898");
  if (url.pathname.startsWith("/_registry_fixture/actor/")) {
    const who = url.pathname.split("/").at(-1);
    if (!Object.hasOwn(tokens, who)) { res.writeHead(400); res.end(); return; }
    res.writeHead(302, { "set-cookie": `s03_registry_actor=${who}; Path=/; HttpOnly; SameSite=Strict`, location: "/workspace/models" }); res.end(); return;
  }
  if (url.pathname === "/_registry_fixture/state") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ fault, delayMs, observations })); return; }
  if (req.method === "POST" && url.pathname === "/_registry_fixture/fault") {
    const next = url.searchParams.get("mode");
    if (!["normal", "unavailable", "malformed"].includes(next)) { res.writeHead(400); res.end(); return; }
    fault = next; res.end(JSON.stringify({ fault })); return;
  }
  if (req.method === "POST" && url.pathname === "/_registry_fixture/delay") {
    const value = Number(url.searchParams.get("ms"));
    if (!Number.isInteger(value) || value < 1000 || value > 15000) { res.writeHead(400); res.end(); return; }
    delayMs = value; res.end(JSON.stringify({ delayMs })); return;
  }
  const registry = url.pathname.includes("/model-registry");
  if (registry && fault !== "normal") {
    observations.push({ at: new Date().toISOString(), path: req.url, method: req.method, injected: fault });
    res.writeHead(fault === "unavailable" ? 503 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(fault === "unavailable" ? { error: "fixture_transport_unavailable" } : { versions: "invalid fixture shape" })); return;
  }
  const who = /s03_registry_actor=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "owner";
  const headers = { ...req.headers, host: "127.0.0.1:3896" };
  if (url.pathname.startsWith("/api/")) {
    delete headers.authorization;
    if (tokens[who]) headers.authorization = "Bearer " + tokens[who];
  }
  const held = registry && /\/model-registry\//.test(url.pathname) ? delayMs : 0;
  if (held) { delayMs = 0; observations.push({ at: new Date().toISOString(), state: "held_request", path: req.url }); }
  const upstream = request({ host: "127.0.0.1", port: 3896, path: req.url, method: req.method, headers }, response => {
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        const send = () => {
          observations.push({ at: new Date().toISOString(), path: req.url, method: req.method, status: response.statusCode, state: held ? "held_release" : "owner_response", clientClosed: res.destroyed });
          if (!res.destroyed) { res.writeHead(response.statusCode, response.headers); res.end(Buffer.concat(chunks)); }
        };
        if (held) setTimeout(send, held); else send();
      });
    } else { res.writeHead(response.statusCode, response.headers); response.pipe(res); }
  });
  upstream.on("error", () => { if (!res.destroyed) { res.writeHead(502); res.end(); } });
  req.pipe(upstream);
});
server.listen(3898, "127.0.0.1", () => console.log("Local registry acceptance: 3898 -> Next3896 -> actual owner3887; synthetic identities only"));
process.on("SIGINT", () => server.close(() => process.exit()));
