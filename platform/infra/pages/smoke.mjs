// Read-only probes for a Pages deployment, or a local Wrangler Pages dev server.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const origin = new URL(process.argv[2]).origin;

async function request(path) {
  let url = new URL(path, origin);
  for (let i = 0; i < 6; i++) {
    assert.equal(url.origin, origin, "Pages routed a request to another origin");
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(12000) });
    if (response.status < 300 || response.status > 399) return response;
    const location = response.headers.get("location");
    assert.ok(location, "redirect has no location");
    url = new URL(location, url);
  }
  throw new Error("Too many redirects");
}

async function html(path) {
  const response = await request(path);
  assert.equal(response.status, 200, `HTTP status for ${path}`);
  assert.match(response.headers.get("content-type") || "", /text\/html/i);
  const text = await response.text();
  assert.match(text, /\/_next\/static\//, `${path} must be served by the canonical Next.js app`);
  return text;
}

async function verify() {
  const landing = await html("/");
  const dashboard = await html("/home");
  const alias = await html("/dashboard");
  const title = page => page.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  assert.ok(title(dashboard) && title(landing), "landing and dashboard need page titles");
  assert.notEqual(title(landing), title(dashboard), "dashboard resolved to the landing page");
  assert.equal(title(alias), title(dashboard), "/dashboard did not open the dashboard");
  const asset = landing.match(/<script[^>]*\ssrc="(\/_next\/static\/[^"]+\.js(?:\?[^"]*)?)"/i);
  assert.ok(asset, "landing did not include a Next.js asset");
  const js = await request(asset[1].replaceAll("&amp;", "&"));
  assert.equal(js.status, 200, "Next.js asset status");
  assert.match(js.headers.get("content-type") || "", /javascript/i, "Next.js asset has an unexpected content type");
  const ready = await request("/ready");
  assert.ok([200, 503].includes(ready.status), "unexpected readiness response");
  const body = await ready.json();
  assert.equal(body.service, "gefi-web", "expected the live Pages Function at /ready");
  assert.equal(body.ok, ready.status === 200, "readiness status and payload disagree");
  console.log(`Landing, dashboard, alias, JS and readiness handler passed at ${origin} (control API readiness HTTP ${ready.status}).`);
}

for (let attempt = 1; ; attempt++) {
  try { await verify(); break; }
  catch (error) {
    if (attempt >= 6) throw error;
    await sleep(5000);
  }
}
