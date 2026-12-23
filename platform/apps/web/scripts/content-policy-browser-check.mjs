// #1524: every page of the built Pages bundle with the content security policy enforced, not only reported.
// Build first (`pnpm run build:pages`), then: CHROMIUM_EXECUTABLE_PATH=... node scripts/content-policy-browser-check.mjs [report.json]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { join, relative } from "node:path";
import { chromium } from "playwright";
import { contentSecurityPolicy, websiteHeaders } from "../pages-headers.mjs";

const REPORT_ONLY = "content-security-policy-report-only";
const pages = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? pages(join(directory, entry.name)) : entry.name === "page.tsx" ? [directory] : []);
const routes = [...new Set(pages("src/app").map((path) => "/" + relative("src/app", path).split("/").filter((part) => !/^\(.*\)$/.test(part)).join("/")))].sort();
// A path with a parameter needs a real identifier. Each one still renders a page, if only "not found".
const paths = routes.map((route) => route.replace(/\[\[?(?:\.\.\.)?[^\]]+\]?\]/g, "example"));

const port = await new Promise((done) => { const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)); }); });
const origin = `http://127.0.0.1:${port}`;
const { compatibility_date, compatibility_flags } = JSON.parse(readFileSync("wrangler.build.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
const server = spawn("node_modules/.bin/wrangler", ["pages", "dev", ".pages", "--ip", "127.0.0.1", "--port", String(port), "--compatibility-date", compatibility_date,
  ...compatibility_flags.flatMap((flag) => ["--compatibility-flag", flag]), "--binding", "GEFI_MODE=demo"], { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } });
// Another site, which records what reaches it.
const reached = [];
const other = createHttpServer((request, response) => {
  reached.push(request.url);
  response.setHeader("content-type", "text/html");
  response.end(request.url === "/framing" ? `<iframe src="${origin}/sign-in"></iframe>` : "");
});
await new Promise((done) => other.listen(0, "127.0.0.1", done));
const otherOrigin = `http://127.0.0.1:${other.address().port}`;
let log = "";
for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk) => { log += chunk; });
const stop = () => { try { process.kill(-server.pid); } catch { /* already stopped */ } };

const report = { policy: contentSecurityPolicy, routes: paths.length, violations: [], errors: [], intermittent: [], blocked: [] };
let browser;
try {
  for (let n = 0; ; n++) {
    if (server.exitCode !== null || n > 120) throw new Error(`Pages server did not start\n${log.slice(-2000)}`);
    if (await fetch(origin + "/").then((response) => response.ok, () => false)) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  // The headers on a page, a missing page, a refused API call and a file that Pages serves without the function.
  const asset = (await (await fetch(origin + "/")).text()).match(/\/_next\/static\/[^"]+\.js/)[0];
  for (const [path, status] of [["/", 200], ["/no-such-page", 404], ["/api/control/v2/x", 400], [asset, 200]]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, status, path);
    for (const [name, value] of Object.entries(websiteHeaders)) assert.equal(response.headers.get(name), value, `${name} on ${path}`);
  }

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  const context = await browser.newContext();
  await context.exposeBinding("recordViolation", (_source, violation) => { report.violations.push(violation); });
  await context.addInitScript(() => document.addEventListener("securitypolicyviolation", (event) =>
    window.recordViolation({ page: location.pathname, directive: event.effectiveDirective, blocked: event.blockedURI, disposition: event.disposition, source: event.sourceFile })));
  // Serve the same document with the policy switched from "report" to "enforce".
  await context.route((url) => url.origin === origin, async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch({ maxRedirects: 0 }), headers = response.headers();
    assert.equal(headers[REPORT_ONLY], contentSecurityPolicy, route.request().url());
    delete headers[REPORT_ONLY];
    return route.fulfill({ response, headers: { ...headers, "content-security-policy": contentSecurityPolicy } });
  });
  const queue = [...paths];
  await Promise.all(Array.from({ length: 3 }, async () => {
    const page = await context.newPage();
    page.on("pageerror", (error) => report.errors.push({ page: new URL(page.url()).pathname, error: String(error).slice(0, 200) }));
    for (let path; (path = queue.shift());) {
      const response = await page.goto(origin + path, { waitUntil: "load" });
      assert.ok(response.status() < 500, `${path} answered ${response.status()}`);
      // React attaches its own properties once the page's scripts have run.
      // (`waitForFunction` would itself call `eval` in the page, which the policy refuses.)
      const started = () => page.evaluate(() => [...document.querySelectorAll("body *")].some((node) => Object.keys(node).some((key) => key.startsWith("__react"))));
      for (let n = 0; !await started(); n++) { assert.ok(n < 150, `${path} did not start`); await page.waitForTimeout(100); }
    }
    await page.close();
  }));
  // Zod asks once whether it may compile code, and uses its slower parser when refused. A page that really needed `eval` would fail.
  report.refusedEval = report.violations.filter(({ blocked }) => blocked === "eval").length;
  assert.deepEqual(report.violations.filter(({ blocked }) => blocked !== "eval"), [], "the policy blocks something that a page needs");
  // An error that the policy causes happens on every load. One that does not come back in three more loads is reported as intermittent.
  const failed = report.errors.splice(0), again = await context.newPage();
  let repeated = 0;
  again.on("pageerror", () => { repeated += 1; });
  for (const failure of failed) {
    repeated = 0;
    for (let n = 0; n < 3; n++) { await again.goto(origin + failure.page, { waitUntil: "load" }); await again.waitForTimeout(500); }
    report[repeated > 0 ? "errors" : "intermittent"].push(failure);
  }
  await again.close();
  assert.deepEqual(report.errors, [], "a page failed");

  // What the policy has to stop. Each attempt runs inside a page, as injected markup would.
  const page = await context.newPage();
  await page.goto(origin + "/");
  report.violations.length = 0;
  await page.evaluate((attacker) => {
    const add = (name, properties) => document.body.append(Object.assign(document.createElement(name), properties));
    add("script", { src: attacker + "/script" });
    add("img", { src: attacker + "/image" });
    add("iframe", { src: attacker + "/frame" });
    add("object", { data: attacker + "/object" });
    document.head.append(Object.assign(document.createElement("base"), { href: attacker + "/base/" }));
    fetch(attacker + "/fetch").catch(() => undefined);
    const form = Object.assign(document.createElement("form"), { action: attacker + "/form", method: "post" });
    document.body.append(form);
    form.submit();
  }, otherOrigin);
  await page.waitForTimeout(1_000);
  report.blocked = [...new Set(report.violations.splice(0).filter(({ blocked }) => blocked !== "eval").map(({ directive }) => directive))].sort();
  assert.deepEqual(report.blocked, ["base-uri", "connect-src", "form-action", "frame-src", "img-src", "object-src", "script-src-elem"]);

  assert.deepEqual(reached, [], "a blocked request still reached the other site");

  // Another page cannot frame this one.
  const outer = await context.newPage();
  await outer.goto(otherOrigin + "/framing");
  await outer.waitForTimeout(1_000);
  const framed = await Promise.all(outer.frames().slice(1).map((frame) => frame.locator("form, main").count().catch(() => 0)));
  assert.deepEqual(framed, [0], "the sign-in page was framed");
  console.log(`${paths.length} pages rendered with the policy enforced. Blocked: ${report.blocked.join(", ")}, framing.`);
  if (report.intermittent.length > 0) console.log("Errors seen once and not again:", JSON.stringify(report.intermittent));
} catch (error) {
  console.error(JSON.stringify({ violations: report.violations.slice(0, 40), errors: report.errors.slice(0, 20) }, null, 1));
  throw error;
} finally {
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 2) + "\n");
  await browser?.close();
  other.close();
  stop();
}
