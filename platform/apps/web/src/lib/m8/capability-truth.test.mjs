import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CAPABILITY_TRUTH, OWNER_API_READERS } from "./capability-truth.ts";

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
  assert.equal(OWNER_API_READERS.length, 6);
  for (const { route, page, reader } of OWNER_API_READERS) {
    assert.equal(pageFor(route), join(platform, page), route);
    assert.match(readFileSync(join(platform, page), "utf8"), new RegExp(`<${reader}[\\s/>]`), `${route} renders <${reader}>`);
  }
  const reads = CAPABILITY_TRUTH.find((r) => r.capability === "Owner API reads");
  assert.deepEqual(reads.routes, OWNER_API_READERS.map((r) => r.route));
  assert.equal(reads.status, `${["", "One", "Two", "Three", "Four", "Five", "Six"][OWNER_API_READERS.length]} routes`);
});

test("the unavailable states the rows describe are in the cited sources", () => {
  const contact = readFileSync(join(app, "(public)/contact/actions.ts"), "utf8");
  assert.match(contact, /if \(!endpoint\) return \{ status: "unavailable" \}/, "contact form is unavailable without a webhook");
  const proxy = readFileSync(join(platform, "apps/web/src/lib/control-proxy.ts"), "utf8");
  assert.match(proxy, /runtime_not_configured" \}, \{ status: 503 \}/, "the proxy answers 503 without an API address");
});
