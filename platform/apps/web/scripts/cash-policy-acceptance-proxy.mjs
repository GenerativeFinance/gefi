// Local fault-injection proxy for interactive browser acceptance. Forward actual
// owner responses; never manufacture policy terms or automate browser actions.
import { createServer, request } from "node:http";

let outage = false;
let delayMs = 0;
const observations = [];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:3890");
  if (url.pathname === "/_policy_fixture/state") {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ outage, delayMs, observations })); return;
  }
  if (req.method === "POST" && url.pathname === "/_policy_fixture/outage") {
    outage = url.searchParams.get("enabled") === "1";
    res.end(JSON.stringify({ outage })); return;
  }
  if (req.method === "POST" && url.pathname === "/_policy_fixture/delay") {
    const value = Number(url.searchParams.get("ms"));
    if (!Number.isInteger(value) || value < 1000 || value > 15000) { res.writeHead(400); res.end(); return; }
    delayMs = value; res.end(JSON.stringify({ delayMs })); return;
  }
  const policy = req.method === "GET" && url.pathname === "/api/control/v1/projects/portfolio/datasets/fixture-data";
  if (policy && outage) {
    observations.push({ state: "injected_transport_outage", at: new Date().toISOString(), path: req.url });
    res.writeHead(503, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "fixture_policy_transport_unavailable" })); return;
  }
  const held = policy ? delayMs : 0;
  if (held) { delayMs = 0; observations.push({ state: "held_request", at: new Date().toISOString(), path: req.url }); }
  const upstream = request({ host: "127.0.0.1", port: 3888, path: req.url, method: req.method, headers: { ...req.headers, host: "127.0.0.1:3888" } }, response => {
    if (policy) {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => {
        const bytes = Buffer.concat(chunks);
        const send = () => {
          observations.push({ state: held ? "held_release" : "owner_response", at: new Date().toISOString(), status: response.statusCode, clientClosed: res.destroyed, bytes: bytes.length });
          if (!res.destroyed) { res.writeHead(response.statusCode, response.headers); res.end(bytes); }
        };
        if (held) setTimeout(send, held); else send();
      });
    } else { res.writeHead(response.statusCode, response.headers); response.pipe(res); }
  });
  upstream.on("error", () => { if (!res.destroyed) { res.writeHead(502); res.end(); } });
  req.pipe(upstream);
});
server.listen(3890, "127.0.0.1", () => console.log("Local cash policy acceptance proxy: 3890 -> 3888; actual owner metadata plus explicit transport faults"));
process.on("SIGINT", () => server.close(() => process.exit()));
