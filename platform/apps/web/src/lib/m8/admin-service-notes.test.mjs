// /admin wording (#1517, #1518, #1576): every route the page names exists in the merged API source, the page calls
// none of them, and the budget note holds no amount and no control.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { ADMIN_BUDGET_LINK, ADMIN_BUDGET_NOTE, ADMIN_BUDGET_RULES, ADMIN_BUDGET_RULES_INTRO, ADMIN_BUDGET_RULES_LIMIT, ADMIN_NO_SERVICE,
  ADMIN_SERVICE_ABILITIES, ADMIN_SERVICE_ABILITIES_NOTE } from "./admin-service-notes.ts";

const web = new URL("../../../", import.meta.url);
const api = (file) => readFileSync(new URL(`../api/src/${file}`, web), "utf8");
const page = readFileSync(new URL("src/app/(workspace)/admin/page.tsx", web), "utf8");
const notes = readFileSync(new URL("src/lib/m8/admin-service-notes.ts", web), "utf8");

test("every named route is registered in the merged API source", () => {
  const source = api("member-routes.ts") + api("project-grant-routes.ts") + api("browser-sessions.ts") + api("access-changes.ts") + api("access-elevations.ts") + api("access-review.ts");
  const named = ADMIN_SERVICE_ABILITIES.flatMap((row) => row.routes);
  assert.equal(new Set(named).size, named.length);
  assert.equal(named.length, 18);
  for (const route of named) {
    const [method, path] = route.split(" ");
    const registered = `app.${method.toLowerCase()}("${path.replace(/\{(\w+)\}/g, ":$1")}"`;
    assert.ok(source.includes(registered), `${route}: ${registered} is in the API source`);
  }
  assert.match(ADMIN_SERVICE_ABILITIES_NOTE, /owner or an admin/);
  assert.match(ADMIN_SERVICE_ABILITIES_NOTE, /This page sends none of them/);
  for (const { action, page: linked } of ADMIN_SERVICE_ABILITIES) assert.ok(existsSync(new URL(`src/app/(services)${linked.href}/page.tsx`, web)) || existsSync(new URL(`src/app/(workspace)${linked.href}/page.tsx`, web)), `${action}: ${linked.href} is a page`);
  assert.match(page, /href=\{row\.page\.href\}/);
  // Without a signed-in principal the member routes answer 409 and the grant routes 503 (member-routes.ts, project-grant-routes.ts).
  assert.match(ADMIN_SERVICE_ABILITIES_NOTE, /only where it runs with signed-in identities\. A demo service without sign-in refuses them/);
  assert.match(api("member-routes.ts"), /if \(!principal\) return c\.json\(\{ error: "authenticated_mode_required" \}, 409\)/);
  // The role rule is the API's own: only an owner makes, changes or removes an owner.
  assert.match(api("member-routes.ts"), /principal\.role !== "owner" && roles\.includes\("owner"\)/);
  assert.match(ADMIN_SERVICE_ABILITIES[1].limit, /Only an owner can make someone an owner or change an owner's role/);
  assert.doesNotMatch(ADMIN_SERVICE_ABILITIES.map((row) => row.limit).join(" "), /role above your own/);
});

test("the page and its notes hold no call to the owner API relay and no stale sentence", () => {
  for (const text of [page, notes]) assert.doesNotMatch(text, /["'`]\/api\/control/);
  assert.doesNotMatch(page, /Account changes and administrative writes remain unavailable/);
  assert.doesNotMatch(page, /require their own authorized service interfaces/);
  assert.match(page, /ADMIN_SERVICE_ABILITIES\.map/);
  assert.match(page, /ADMIN_NO_SERVICE\.map/);
  assert.match(page, /Available administrative actions on this page: none\./);
});

test("each thing without a service states its reason, and nothing is called reviewed, certified or compliant", () => {
  assert.equal(new Set(ADMIN_NO_SERVICE.map((row) => row.action)).size, ADMIN_NO_SERVICE.length);
  for (const row of ADMIN_NO_SERVICE) assert.ok(row.reason.length > 20, row.action);
  for (const expected of [/second person/, /directory/, /Deleting/, /legal hold/, /exit package/])
    assert.ok(ADMIN_NO_SERVICE.some((row) => expected.test(row.action)), String(expected));
  const words = [...ADMIN_SERVICE_ABILITIES.flatMap((row) => [row.action, row.limit]), ...ADMIN_NO_SERVICE.flatMap((row) => [row.action, row.reason]), ADMIN_SERVICE_ABILITIES_NOTE].join(" ");
  assert.doesNotMatch(words, /certif|complian|access (is|has been) reviewed/i);
});

test("the budget note has no currency amount, no figure, no control and names no billing route", () => {
  const words = [...ADMIN_BUDGET_NOTE, ADMIN_BUDGET_RULES_INTRO, ...ADMIN_BUDGET_RULES, ADMIN_BUDGET_RULES_LIMIT, ADMIN_BUDGET_LINK.label].join(" ");
  assert.doesNotMatch(words, /[$€£¥]|\b(USD|EUR|GBP|CHF)\b|\d+(\.\d+)?\s?%|\/v1\/|\bbilling\.ts\b/);
  // The only digits are the date of the decision.
  assert.deepEqual(words.match(/\d+/g), ["25", "2026"]);
  assert.match(ADMIN_BUDGET_NOTE[0], /not available on this page\. The service can store a spending limit .* no page sets one and no job uses it yet/);
  assert.match(ADMIN_BUDGET_NOTE[1], /invented prices only\. The service refuses every quote until a price list is configured, and it charges nobody/);
  assert.match(ADMIN_BUDGET_RULES_INTRO, /GeFi calculates neither of them today, and counsel has not reviewed them/);
  assert.equal(ADMIN_BUDGET_RULES.length, 2);
  assert.match(ADMIN_BUDGET_RULES_LIMIT, /What a customer pays after a cancellation is a separate decision that is still open/);
  assert.equal(ADMIN_BUDGET_LINK.href, "/marketplace/billing");
  // The budget block of the page is text and one link: no button, input, meter or progress bar.
  const block = page.slice(page.indexOf('id="admin-budget"'), page.indexOf("</section>", page.indexOf('id="admin-budget"')));
  assert.ok(block.length > 100, "the page has the budget block");
  assert.doesNotMatch(block, /<(button|input|select|meter|progress|form|Form)\b/);
  assert.doesNotMatch(block, /[$€£]\s?\d/);
  // docs/spend-cap.md is the source for what the service does and what does not use it yet.
  const doc = readFileSync(new URL("../../docs/spend-cap.md", web), "utf8");
  assert.match(doc, /every quote answers `rate_card_unavailable`/);
  assert.match(doc, /and a job service that uses the stored budget/);
  assert.match(api("spend-routes.ts"), /app\.put\("\/v1\/spending-budgets\/:currency"/);
});

test("the new /admin readers are mounted above the sample sections", () => {
  const order = ["<WorkspaceAccessPanel", "<ServiceReadinessReader", "<AssistantPermissionView", "<AdminCasework", "<ModuleWorkbench"].map((tag) => page.indexOf(tag));
  assert.ok(order.every((at) => at > 0), "every section is mounted");
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});
