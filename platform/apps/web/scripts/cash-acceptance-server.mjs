// Local-only interactive acceptance fixture. Actual owner API/PostgreSQL/Python;
// synthetic identities, grants, admissions and response delays. No browser automation.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, request } from "node:http";
import { startAuthorizedCashApi, ids, tokens, burnRequest, burnInput } from "./authorized-cash-fixture.mjs";

// This interactive helper mutates grants/admissions. Refuse any destination other
// than the explicitly disposable, owned localhost fixture used in this record.
const database = new URL(process.env.GEFI_CASH_DATABASE_URL ?? "invalid:");
assert.equal(database.protocol, "postgres:");
assert.equal(database.host, "127.0.0.1:3889");
assert.equal(database.pathname, "/gefi_s03_design_cash_fresh");
const api = await startAuthorizedCashApi({ databaseUrl: database.href, python: process.env.GEFI_CASH_PYTHON });
const seeded = {};
for (const [name, months] of [["A", 6], ["B", 5]]) {
  const response = await api.app.request("/v1/financial/cash-runs", {
    method: "POST", headers: { authorization: tokens.owner[0], "content-type": "application/json", "idempotency-key": "main-acceptance-" + name },
    body: JSON.stringify(burnRequest(1, { ...burnInput, horizonMonths: months })),
  });
  assert.equal(response.status, 200, await response.clone().text());
  seeded[name] = await response.json();
}
let delay = null;
const observations = [];
const exports = [];
const webPort = Number(process.env.GEFI_CASH_WEB_PORT ?? 3886);
const proxyPort = Number(process.env.GEFI_CASH_PROXY_PORT ?? 3888);
const proxy = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:" + proxyPort);
  if (url.pathname.startsWith("/_fixture/actor/")) {
    const actor = url.pathname.split("/").at(-1);
    if (!Object.hasOwn(tokens, actor)) { res.writeHead(400); res.end(); return; }
    res.writeHead(302, { "set-cookie": `s03_fixture_actor=${actor}; Path=/; HttpOnly; SameSite=Strict`, location: "/reviews/cash" }); res.end(); return;
  }
  if (url.pathname === "/_fixture/state") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ids, seeded, delay, observations, exports })); return; }
  if (req.method === "POST" && url.pathname === "/_fixture/delay") {
    const kind = url.searchParams.get("kind"), ms = Number(url.searchParams.get("ms") ?? 8000);
    if (!["review", "decision", "export"].includes(kind) || !Number.isInteger(ms) || ms < 1000 || ms > 15000) { res.writeHead(400); res.end(); return; }
    delay = { kind, ms }; res.end(JSON.stringify(delay)); return;
  }
  if (req.method === "POST" && url.pathname === "/_fixture/admit-v2") { await api.admitBurnV2(); res.end("Disposable fixture operator admission completed"); return; }
  if (req.method === "POST" && url.pathname === "/_fixture/revoke-owner") { await api.revokeGrant(ids.owner); res.end("Disposable owner grant revoked"); return; }
  if (req.method === "POST" && url.pathname === "/_fixture/restore-owner") { await api.restoreGrant(ids.owner); res.end("Disposable owner grant restored"); return; }
  const actor = /s03_fixture_actor=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "owner";
  const headers = { ...req.headers, host: "127.0.0.1:" + webPort };
  if (url.pathname.startsWith("/api/control/") || url.pathname === "/api/workspace/access") headers.authorization = tokens[actor]?.[0] ?? "";
  const matched = delay && (delay.kind === "review" ? req.method === "POST" && /\/reviews$/.test(url.pathname) : delay.kind === "decision" ? req.method === "POST" && /\/decisions$/.test(url.pathname) : req.method === "GET" && /\/export$/.test(url.pathname));
  const held = matched ? delay : null;
  if (held) delay = null;
  if (held) observations.push({ kind: held.kind, state: "requested", at: new Date().toISOString(), path: url.pathname });
  const upstream = request({ host: "127.0.0.1", port: webPort, path: req.url, method: req.method, headers }, response => {
    const isExport = req.method === "GET" && /\/export$/.test(url.pathname);
    if (held || isExport) {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        const bytes = Buffer.concat(chunks);
        if (isExport) exports.push({ at: new Date().toISOString(), path: url.pathname, status: response.statusCode, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), headerSha256: response.headers["x-content-sha256"] ?? null });
        const send = () => { if (held) observations.push({ kind: held.kind, state: "released", at: new Date().toISOString(), path: url.pathname }); res.writeHead(response.statusCode, response.headers); res.end(bytes); };
        if (held) setTimeout(send, held.ms); else send();
      });
    } else { res.writeHead(response.statusCode, response.headers); response.pipe(res); }
  });
  upstream.on("error", error => { res.writeHead(502); res.end(error.message); });
  req.pipe(upstream);
});
proxy.listen(proxyPort, "127.0.0.1", () => console.log(JSON.stringify({ api: api.url, web: "http://127.0.0.1:" + proxyPort, identity: "synthetic fixture identity proxy; actual canonical API/Python/PostgreSQL", seeded })));
process.on("SIGINT", async () => { proxy.close(); await api.close(); process.exit(); });
