// Controlled contract fixture for manual/CUA browser acceptance, NOT deployed authentication.
// Start Next on 31395 with GEFI_MODE=demo API_INTERNAL_URL=http://127.0.0.1:31396.
// Then run this file and open 31397/__fixture. No browser automation in this harness.
import { createServer, request as httpRequest } from "node:http";
import { registry } from "./fixtures/project-model-registry.mjs";
const identities = {
  first: { organizationId: "10000000-0000-4000-8000-000000000001", userId: "20000000-0000-4000-8000-000000000001", roles: ["analyst"] },
  second: { organizationId: "10000000-0000-4000-8000-000000000002", userId: "20000000-0000-4000-8000-000000000002", roles: ["viewer"] },
};
let mode = "first";
const calls = [];
const modes = ["first", "second", "revoked", "empty", "expired", "denied", "unavailable", "malformed", "slow"];
const projects = token => token === "revoked" ? ["beta"] : token === "empty" ? [] : ["alpha", "beta", `project-${"a".repeat(120)}`];
function json(res, status, body) { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); }
createServer(async (req, res) => {
  const token = String(req.headers.authorization ?? "").replace("Bearer ", "");
  calls.push({ path: req.url, identity: modes.find(m => m === token) ?? "unknown", at: new Date().toISOString() });
  if (token === "slow") await new Promise(resolve => setTimeout(resolve, 1800));
  if (token === "expired" || !modes.includes(token)) return json(res, 401, { error: "unauthorized" });
  if (token === "denied") return json(res, 403, { error: "membership_required" });
  if (token === "unavailable") return json(res, 503, { error: "unavailable" });
  const identity = identities[token === "second" ? "second" : "first"];
  if (req.url === "/v1/auth/me") return json(res, 200, identity);
  if (req.url === "/v1/projects") return json(res, 200, { organizationId: identity.organizationId, projectIds: token === "malformed" ? ["wrong/path"] : projects(token) });
  if (req.url === "/v1/financial/cash-projects") return json(res, 200, { projectIds: projects(token) });
  const match = req.url.match(/^\/v1\/projects\/([^/]+)\/model-registry$/);
  if (match && projects(token).includes(match[1])) return json(res, 200, registry([]));
  if (req.url.startsWith("/v1/financial/cash-runs?")) return json(res, 200, { runs: [] });
  if (/\/contexts$/.test(req.url)) return json(res, 200, { contexts: [] });
  return json(res, 404, { error: "not_found" });
}).listen(31396, "127.0.0.1");
createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:31397");
  if (url.pathname === "/__fixture") {
    const nextMode = url.searchParams.get("mode");
    const selected = modes.find(candidate => candidate === nextMode);
    if (selected) mode = selected;
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
    return res.end(`<!doctype html><html lang="en"><title>Controlled workspace fixture</title><h1>Controlled contract fixture</h1><p>Synthetic identities. No deployed login, live financial result or access grant.</p><p>Current mode: <span id="current"></span></p><form><label>Response mode <select name="mode">${modes.map(m => `<option>${m}</option>`).join("")}</select></label><button>Apply response mode</button></form><a href="/workspace/access">Open project access</a><pre id="history"></pre>
<script>
  fetch("/__fixture-state").then(r => r.json()).then(state => {
    document.querySelector("#current").textContent = state.mode;
    document.querySelector("select").value = state.mode;
    document.querySelector("#history").textContent = JSON.stringify(state.calls, null, 2);
  });
</script></html>`);
  }
  if (url.pathname === "/__fixture-state") return json(res, 200, { mode, calls: calls.slice(-20) });
  if (url.pathname === "/__calls") return json(res, 200, calls);
  const headers = { ...req.headers, host: "127.0.0.1:31395" };
  // Test-only injection, limited to this loopback origin; production source is unchanged.
  if (url.pathname.startsWith("/api/")) headers.authorization = `Bearer ${mode}`;
  const upstream = httpRequest({ hostname: "127.0.0.1", port: 31395, path: req.url, method: req.method, headers }, reply => {
    res.writeHead(reply.statusCode, reply.headers); reply.pipe(res);
  });
  upstream.on("error", () => json(res, 503, { error: "local_next_unavailable" }));
  req.pipe(upstream);
}).listen(31397, "127.0.0.1", () => console.log("Controlled contract fixture http://127.0.0.1:31397/__fixture"));
