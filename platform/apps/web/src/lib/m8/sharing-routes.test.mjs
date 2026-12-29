import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ROUTE_ROWS, SHARING_NOT_AVAILABLE, SHARING_ROUTES_UNAVAILABLE, SMALLEST_GROUP_NOTE, readSharingRoutes } from "./sharing-routes.ts";

const committed = () => JSON.parse(readFileSync(new URL("../../../../../contracts/v1/federation-route-comparison.json", import.meta.url), "utf8"));
const unavailable = { status: "unavailable", reason: SHARING_ROUTES_UNAVAILABLE };

test("the committed record reads as three routes and the document's eight rows, as written", () => {
  const view = readSharingRoutes();
  assert.equal(view.status, "available");
  assert.deepEqual(view.routes, ["Minimal aggregate", "Customer-controlled", "Federated round"]);
  assert.deepEqual(view.rows.map((row) => row.label), [...ROUTE_ROWS]);
  assert.deepEqual(view.rows, committed().rows);
  const cells = Object.fromEntries(view.rows.map((row) => [row.label, row.cells]));
  assert.deepEqual(cells["Smallest group"], ["two, but with two each can subtract its own figure and learn the other's", "one", "three, fixed at the start"]);
  assert.deepEqual(cells["Privacy guarantee"], ["none beyond what the agreement limits", "none beyond what the institution withholds", "none can be claimed today"]);
  assert.deepEqual(cells["Ready in GeFi"], ["no product flow", "no product flow; compared in #1577", "admission, quorum and accounting code only, with synthetic tests"]);
  assert.match(view.documentStatus, /^a comparison for a decision, not a decision/);
  assert.match(view.documentStatus, /No costs were measured\.$/);
  assert.equal(view.payment, "Payment for contributions is a separate decision. Activity, data volume and uptime do not show how much a contribution was worth.");
  assert.ok(view.supply.includes("the lawful and contractual basis for each institution, confirmed by its own counsel"));
});

test("the document is read from the merged file the record names", () => {
  const view = readSharingRoutes();
  const markdown = readFileSync(new URL("../../../../../docs/federation-route-comparison.md", import.meta.url), "utf8");
  assert.equal(view.document, "platform/docs/federation-route-comparison.md");
  assert.ok(markdown.includes(`Status: ${view.documentStatus}`));
  for (const row of view.rows) assert.ok(markdown.includes(`| ${row.label} | ${row.cells.join(" | ")} |`), row.label);
});

test("the enforced cases keep their test names and unique ids", () => {
  const view = readSharingRoutes();
  assert.equal(view.enforced.rows.length, committed().enforced.length);
  assert.equal(new Set(view.enforced.rows.map((row) => row.id)).size, view.enforced.rows.length);
  assert.equal(view.enforced.rows[1].test, "contributions.test.ts: rejects zero quorum…; cannot shrink or mutate the frozen roster");
  assert.equal(view.enforced.intro, "All tests use made-up institutions. Database tests run on PostgreSQL.");
  assert.ok(view.enforced.notShown.some((line) => line.startsWith("A privacy guarantee.")));
});

test("an extra, missing, renamed or reordered row makes the record unavailable", () => {
  const extra = committed(); extra.rows.push({ label: "Cost", cells: ["low", "low", "high"] });
  assert.deepEqual(readSharingRoutes(extra), unavailable);
  const missing = committed(); missing.rows.splice(3, 1);
  assert.deepEqual(readSharingRoutes(missing), unavailable);
  const renamed = committed(); renamed.rows[6].label = "Privacy";
  assert.deepEqual(readSharingRoutes(renamed), unavailable);
  const reordered = committed(); reordered.rows.reverse();
  assert.deepEqual(readSharingRoutes(reordered), unavailable);
  const short = committed(); short.rows[0].cells.pop();
  assert.deepEqual(readSharingRoutes(short), unavailable);
});

test("an extra field, a fourth route or a status line without its limits makes the record unavailable", () => {
  assert.deepEqual(readSharingRoutes({ ...committed(), recommended: "Federated round" }), unavailable);
  const cell = committed(); cell.rows[0].selected = true;
  assert.deepEqual(readSharingRoutes(cell), unavailable);
  const fourth = committed(); fourth.routes.push("Proof method");
  assert.deepEqual(readSharingRoutes(fourth), unavailable);
  const other = committed(); other.routes[2] = "Zero-knowledge machine learning";
  assert.deepEqual(readSharingRoutes(other), unavailable);
  for (const part of ["not a decision", "No use case has been approved", "#1250 stands", "stays disabled", "No costs were measured"]) {
    const status = committed(); status.status = status.status.replace(part, "");
    assert.deepEqual(readSharingRoutes(status), unavailable, part);
  }
  for (const value of [null, [], "text", {}]) assert.deepEqual(readSharingRoutes(value), unavailable);
});

test("the owner's group size is printed apart from the document and as not enforced", () => {
  assert.match(SMALLEST_GROUP_NOTE[0], /25 Dec 2026.*three institutions.*Legal counsel has not reviewed this.*does not enforce/);
  assert.match(SMALLEST_GROUP_NOTE[1], /enforces no smallest group for a minimal aggregate/);
});

test("the section offers text only, and a proof method is one optional line, last", () => {
  const text = JSON.stringify([readSharingRoutes(), SHARING_NOT_AVAILABLE, SMALLEST_GROUP_NOTE]);
  assert.doesNotMatch(text, /https?:|href|onClick|"action"/);
  const proof = SHARING_NOT_AVAILABLE.filter((item) => /zero-knowledge/i.test(JSON.stringify(item)));
  assert.equal(proof.length, 1);
  assert.equal(SHARING_NOT_AVAILABLE.at(-1), proof[0]);
  assert.match(proof[0].reason, /^One optional method, not a route\. It is unavailable/);
  assert.equal(new Set(SHARING_NOT_AVAILABLE.map((item) => item.name)).size, SHARING_NOT_AVAILABLE.length);
});
