import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CAPABILITY_TRUTH, OWNER_API_READER_EXCEPTIONS, OWNER_API_READERS } from "./capability-truth.ts";
import { CAPABILITIES } from "./capability-register.ts";

// src/lib/m8 → platform/
const platform = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const app = join(platform, "apps/web/src/app");
const GROUPS = ["(workspace)", "(services)", "(public)"];
const pageFor = (route) => GROUPS.map((g) => join(app, g, route, "page.tsx")).find(existsSync);

test("every cited route opens a page and every cited source file exists", () => {
  for (const row of CAPABILITY_TRUTH) {
    for (const route of row.routes) assert.ok(pageFor(route), `${row.capability}: no page for ${route}`);
    for (const source of row.sources) assert.ok(existsSync(join(platform, source)), `${row.capability}: missing ${source}`);
  }
});

test("each route said to read the owner API mounts the named reader", () => {
  for (const { route, page, reader } of OWNER_API_READERS) {
    assert.equal(pageFor(route), join(platform, page), route);
    assert.match(readFileSync(join(platform, page), "utf8"), new RegExp(`<${reader}[\\s/>]`), `${route} renders <${reader}>`);
  }
  const reads = CAPABILITY_TRUTH.find((r) => r.capability === "Owner API reads");
  assert.deepEqual(reads.routes, OWNER_API_READERS.map((r) => r.route));
  const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty", "Twenty-one", "Twenty-two", "Twenty-three", "Twenty-four", "Twenty-five", "Twenty-six", "Twenty-seven", "Twenty-eight", "Twenty-nine", "Thirty", "Thirty-one", "Thirty-two", "Thirty-three", "Thirty-four", "Thirty-five", "Thirty-six", "Thirty-seven", "Thirty-eight", "Thirty-nine", "Forty"];
  assert.equal(reads.status, `${words[OWNER_API_READERS.length]} routes`);
});

// #1288: one inventory (CAPABILITIES in capability-register.ts, #112) decides which routes reach the owner API;
// this list must agree with it. No second scanner and no third list.
test("OWNER_API_READERS agrees with the register's owner-endpoint routes", () => {
  const ownerRoutes = [...new Set(CAPABILITIES.filter((c) => c.endpoint !== null).map((c) => c.route))].sort();
  const listed = OWNER_API_READERS.map((r) => r.route);
  assert.equal(new Set(listed).size, listed.length, "a route is listed twice");
  assert.deepEqual(ownerRoutes.filter((route) => !listed.includes(route)), [], "register routes with an owner endpoint missing from OWNER_API_READERS");
  const registered = new Set(CAPABILITIES.map((c) => c.route));
  const unexplained = listed.filter((route) => !ownerRoutes.includes(route) && !OWNER_API_READER_EXCEPTIONS[route]);
  assert.deepEqual(unexplained, [], "listed routes with no owner-endpoint register row and no named exception");
  for (const [route, reason] of Object.entries(OWNER_API_READER_EXCEPTIONS)) {
    assert.ok(listed.includes(route), `exception ${route} is no longer listed; remove it`);
    assert.ok(!registered.has(route), `exception ${route} now has a register row; remove the exception`);
    assert.ok(reason.length > 20, `exception ${route} states its reason`);
  }
  assert.deepEqual(Object.keys(OWNER_API_READER_EXCEPTIONS), []);
});

test("the sign-in row cites the sign-in page and session module, and claims no live check", () => {
  const row = CAPABILITY_TRUTH.find((r) => r.capability === "Sign-in and sessions");
  assert.ok(row.sources.includes("apps/web/src/app/(public)/sign-in/page.tsx"));
  assert.ok(row.sources.includes("apps/web/src/lib/google-session.ts"));
  assert.doesNotMatch(row.detail, /no sign-in form/i);
  assert.match(row.detail, /No live sign-in check/);
  const session = readFileSync(join(platform, "apps/web/src/lib/google-session.ts"), "utf8");
  assert.match(session, /PRODUCTION_ORIGIN = "https:\/\/gefi\.io"/, "the row says sign-in is enabled only at https://gefi.io");
  assert.match(session, /SESSION_SECONDS = 3600;/, "the row says the session lasts one hour");
  assert.match(readFileSync(join(platform, "apps/web/src/lib/control-proxy.ts"), "utf8"), /readGoogleSession\(request, env\)/, "the proxy forwards the session");
});

test("no hard-coded revision or snapshot date returns to the capability table", () => {
  const truth = readFileSync(join(platform, "apps/web/src/lib/m8/capability-truth.ts"), "utf8");
  const programme = readFileSync(join(app, "(workspace)/programme/page.tsx"), "utf8");
  for (const [name, text] of [["capability-truth.ts", truth], ["programme/page.tsx", programme]]) {
    assert.doesNotMatch(text, /["'`][0-9a-f]{7,40}["'`]/, `${name}: a quoted commit hash`);
    // A hash written into JSX text or inside a longer string ("main 513a50c5", "checked at 513a50c5") is
    // a hand-set revision too: any 7 to 40 character hex word with both a digit and a letter.
    assert.doesNotMatch(text, /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/, `${name}: a commit hash in text`);
    assert.doesNotMatch(text, /CAPABILITY_SNAPSHOT|revision:\s*["'`]/, `${name}: a hand-set snapshot`);
    assert.doesNotMatch(text, /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}, 20\d\d/, `${name}: a hand-set date`);
    // The repository's own as-of style ("14 Dec 2026") and ISO dates count as hand-set dates as well.
    assert.doesNotMatch(text, /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* 20\d\d\b|\b20\d\d-\d\d-\d\d\b/, `${name}: a hand-set date`);
  }
  assert.match(programme, /buildIdentity\(process\.env\)/, "/programme reads the build from commitBuildId");
  assert.match(programme, /export const dynamic = "force-static"/, "evaluated once, at build time");
});

test("the unavailable states the rows describe are in the cited sources", () => {
  const contact = readFileSync(join(app, "(public)/contact/actions.ts"), "utf8");
  assert.match(contact, /if \(!endpoint\) return \{ status: "unavailable" \}/, "contact form is unavailable without a webhook");
  const proxy = readFileSync(join(platform, "apps/web/src/lib/control-proxy.ts"), "utf8");
  assert.match(proxy, /runtime_not_configured" \}, \{ status: 503, headers: \{ "cache-control": "no-store" \} \}/, "the proxy answers 503 without an API address");
});
