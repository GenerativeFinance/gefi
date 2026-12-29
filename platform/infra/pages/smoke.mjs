// Read-only probes for a Pages deployment, or a local Wrangler Pages dev server.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const origin = new URL(process.argv[2]).origin;
// Where each probed route must end. A dashboard route that lands on a sign-in or unavailable page is not a dashboard.
// The evidence pages share their address with a directory of public files. A rule for that whole directory once made Pages
// answer all five with an empty 404, so each is opened, and one of the files is read. test_pages_smoke.py pins the list.
const EVIDENCE = ["/evidence", "/evidence/execution", "/evidence/experiment", "/evidence/operation", "/evidence/proof-profile"];
const EVIDENCE_FILE = "/evidence/renewable/operation-on-time.json";
const ROUTES = { "/": ["/"], "/home": ["/home"], "/dashboard": ["/home", "/dashboard"], ...Object.fromEntries(EVIDENCE.map(path => [path, [path]])) };
// The skip-link target of the workspace shell (apps/web/src/components/m8/shell.tsx); test_pages_smoke.py pins it there.
const WORKSPACE = /\sid="workspace-main"/;
// Budgets for content a pull request controls. The canonical build's three pages reference 17 scripts, the largest 174 kB.
const MAX_SCRIPTS = 100, MAX_BYTES = 8 * 1024 ** 2, ATTEMPT_MS = 75000;

async function request(path, deadline) {
  let url = new URL(path, origin);
  for (let i = 0; i < 6; i++) {
    assert.equal(url.origin, origin, "Pages routed a request to another origin");
    // 12 s for one response and its body, and never past this attempt's deadline.
    const signal = AbortSignal.timeout(Math.max(1, Math.min(12000, deadline - Date.now())));
    const response = await fetch(url, { redirect: "manual", signal });
    if (response.status < 300 || response.status > 399) return { response, route: url.pathname.replace(/(.)\/$/, "$1") };
    const location = response.headers.get("location");
    assert.ok(location, "redirect has no location");
    url = new URL(location, url);
  }
  throw new Error("Too many redirects");
}

async function read(response, what) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    assert.ok(size <= MAX_BYTES, `${what} is larger than ${MAX_BYTES} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function html(path, deadline) {
  const { response, route } = await request(path, deadline);
  assert.equal(response.status, 200, `HTTP status for ${path}`);
  assert.ok(ROUTES[path].includes(route), `${path} ended at ${route}`);
  assert.match(response.headers.get("content-type") || "", /text\/html/i);
  const text = (await read(response, path)).toString();
  assert.match(text, /\/_next\/static\//, `${path} must be served by the canonical Next.js app`);
  return text;
}

function scripts(page, name) {
  const found = [...page.matchAll(/<script\b[^>]*?\ssrc="(\/_next\/static\/[^"]+\.js(?:\?[^"]*)?)"/gi)];
  assert.ok(found.length, `${name} did not include a Next.js asset`);
  return found.map(match => match[1].replaceAll("&amp;", "&"));
}

async function script(path, deadline) {
  const { response } = await request(path, deadline);
  assert.equal(response.status, 200, `Next.js asset status for ${path}`);
  assert.match(response.headers.get("content-type") || "", /javascript/i, `Next.js asset has an unexpected content type: ${path}`);
  assert.ok((await read(response, path)).length, `Next.js asset is empty: ${path}`);
}

async function verify() {
  const deadline = Date.now() + ATTEMPT_MS;
  const landing = await html("/", deadline);
  const dashboard = await html("/home", deadline);
  const alias = await html("/dashboard", deadline);
  const title = page => page.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  assert.ok(title(dashboard) && title(landing), "landing and dashboard need page titles");
  assert.notEqual(title(landing), title(dashboard), "dashboard resolved to the landing page");
  assert.equal(title(alias), title(dashboard), "/dashboard did not open the dashboard");
  assert.match(dashboard, WORKSPACE, "/home did not render the workspace");
  assert.match(alias, WORKSPACE, "/dashboard did not render the workspace");
  const evidence = await Promise.all(EVIDENCE.map(path => html(path, deadline)));
  const { response: file } = await request(EVIDENCE_FILE, deadline);
  assert.equal(file.status, 200, `HTTP status for ${EVIDENCE_FILE}`);
  assert.match(file.headers.get("content-type") || "", /application\/json/i, `${EVIDENCE_FILE} was not served as a file`);
  JSON.parse((await read(file, EVIDENCE_FILE)).toString());
  // Every script each screen loads, not only the first one on the landing page: a screen without its own chunk is broken.
  const assets = [...new Set([...scripts(landing, "landing"), ...scripts(dashboard, "dashboard"), ...scripts(alias, "/dashboard"),
    ...evidence.flatMap((page, i) => scripts(page, EVIDENCE[i]))])];
  assert.ok(assets.length <= MAX_SCRIPTS, `more than ${MAX_SCRIPTS} scripts to check`);
  for (let i = 0; i < assets.length; i += 8) await Promise.all(assets.slice(i, i + 8).map(path => script(path, deadline)));
  const { response: ready } = await request("/ready", deadline);
  assert.ok([200, 503].includes(ready.status), "unexpected readiness response");
  const body = JSON.parse((await read(ready, "/ready")).toString());
  assert.equal(body.service, "gefi-web", "expected the live Pages Function at /ready");
  assert.equal(body.ok, ready.status === 200, "readiness status and payload disagree");
  console.log(`Landing, dashboard, alias, ${EVIDENCE.length} evidence pages, ${assets.length} scripts and readiness handler passed at ${origin} (control API readiness HTTP ${ready.status}).`);
}

for (let attempt = 1; ; attempt++) {
  try { await verify(); break; }
  catch (error) {
    if (attempt >= 6) throw error;
    await sleep(5000);
  }
}
