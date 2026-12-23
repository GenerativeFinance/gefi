import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATASETS } from "./data-workspace.ts";
import {
  CONNECTIONS, CONNECTIONS_STATES, PROJECT_DATASET_CONNECTIONS, RECOVERY_HREF, arrivalAnnouncement, connectionCells,
  connectionRows, connectionSummary, connectionTiles, connectionsHref, parseConnectionsState,
} from "./connections.ts";

const reference = readFileSync(new URL("../../app/(workspace)/data/page.tsx", import.meta.url), "utf8");

test("counts are derived from the rows, and unknown counts are not zero", () => {
  const all = connectionSummary(CONNECTIONS);
  assert.deepEqual(all, { listed: 4, healthy: 2, needAttention: 2 });
  assert.equal(all.healthy + all.needAttention, all.listed);
  assert.deepEqual(connectionSummary([]), { listed: 0, healthy: 0, needAttention: 0 });
  assert.equal(connectionSummary(CONNECTIONS, "unavailable"), null);
  assert.equal(connectionSummary(CONNECTIONS, "loading"), null);
  assert.equal(CONNECTIONS_STATES.list.title, "4 connections · 2 healthy · 2 need attention");
  assert.equal(arrivalAnnouncement(all), "4 connections, 2 need attention");
});

test("tiles: shown with derived counts, 0 for an empty answer, absent where there is no answer", () => {
  assert.deepEqual(connectionTiles("list").map(([, v]) => v), ["4", "2", "2", "Unavailable (not connected)"]);
  assert.deepEqual(connectionTiles("empty").map(([, v]) => v), ["0", "0", "0", "Unavailable (not connected)"]);
  for (const state of ["unavailable", "loading", "denied", "offline"]) assert.equal(connectionTiles(state), null, state);
});

test("rows match the /data reference example and the shared dataset records", () => {
  for (const row of CONNECTIONS) {
    if (row.id) assert.ok(reference.includes(row.id), `${row.id} is in the reference example`);
    const dataset = DATASETS.find((d) => d.id === row.dataset.id && d.version === row.dataset.version);
    assert.ok(dataset, `${row.dataset.id} v${row.dataset.version} is a shared dataset record`);
    assert.ok(connectionCells(row).dataset.startsWith(dataset.name));
  }
  assert.ok(reference.includes("Lakeside co-op loans") && reference.includes("Offline since Nov 30"));
  assert.equal(connectionCells(CONNECTIONS[0]).dataset, "SME repayment ledger DS-0102 v3");
  assert.equal(connectionCells(CONNECTIONS[1]).dataset, "Fjord SME loan book DS-0108 v5");
  assert.deepEqual(CONNECTIONS.filter((r) => r.recoveryHref).map((r) => [r.key, r.recoveryHref]), [["CN-07", RECOVERY_HREF]]);
});

test("values the record does not state read as an em dash with a reason, never 0 or blank", () => {
  const lakeside = connectionCells(CONNECTIONS.find((r) => r.key === "lakeside"));
  assert.equal(lakeside.connection, "— · ID not recorded");
  assert.equal(lakeside.lastSuccess, "— · not recorded");
  assert.equal(connectionCells(CONNECTIONS.find((r) => r.key === "CN-07")).lastSuccess, "— · not recorded");
  assert.equal(connectionCells(CONNECTIONS.find((r) => r.key === "CN-11")).where, "— · not recorded");
  for (const row of CONNECTIONS) for (const cell of Object.values(connectionCells(row))) assert.ok(cell && cell !== "0");
});

test("state parsing and the rows each state shows", () => {
  assert.equal(parseConnectionsState(undefined), "list");
  for (const key of Object.keys(CONNECTIONS_STATES)) assert.equal(parseConnectionsState(key), key);
  assert.equal(parseConnectionsState("bogus"), null);
  assert.equal(parseConnectionsState(["list"]), null);
  assert.equal(parseConnectionsState("toString"), null);
  assert.deepEqual(connectionRows("expired").map((r) => r.key), ["CN-07"]);
  assert.deepEqual(connectionRows("unreachable").map((r) => r.key), ["CN-11"]);
  assert.equal(connectionRows("list").length, 4);
  for (const state of ["unavailable", "loading", "empty", "denied", "offline"]) assert.equal(connectionRows(state).length, 0, state);
  assert.equal(connectionsHref("list"), "/data/connections");
  assert.equal(connectionsHref("expired"), "/data/connections?state=expired");
  assert.equal(CONNECTIONS_STATES.unavailable.announce, "alert");
  assert.equal(CONNECTIONS_STATES.denied.cta.href, "/workspace/access?project=PRJ-014");
});

test("project datasets: file snapshots need no connection; unknown rights link to the rights preview", () => {
  assert.deepEqual(PROJECT_DATASET_CONNECTIONS.map((d) => [d.version, d.rights, d.connection]), [
    ["SNP-0031 Billing export", "Internal analysis", "None: file snapshot"],
    ["SNP-0029 Bank statement", "Unknown", "None: file snapshot"],
  ]);
  assert.deepEqual(PROJECT_DATASET_CONNECTIONS.filter((d) => d.rightsHref).map((d) => d.rightsHref), ["/data/rights"]);
});

test("copy is product copy, with no design commentary", () => {
  const copy = JSON.stringify([CONNECTIONS, CONNECTIONS_STATES, PROJECT_DATASET_CONNECTIONS]);
  assert.doesNotMatch(copy, /OBSERVED|PROPOSED|proposed|#\d{2,}|Priya/);
});
