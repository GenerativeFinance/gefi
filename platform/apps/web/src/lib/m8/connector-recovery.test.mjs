import { test } from "node:test";
import assert from "node:assert/strict";
import { DATASETS } from "./data-workspace.ts";
import {
  DEFAULT_FIXTURE_KEY, DRAFT_HREF, FIXTURE_VERSIONS, PROVIDER_STATES, connectorReadiness, locationCards, parseProviderView,
  providerConnectionRows, syntheticConnectors,
} from "./connector-recovery.ts";

test("expired and restored outcomes for the current synthetic version", () => {
  const expired = connectorReadiness("SYN-LEDGER@2", "expired");
  assert.equal(expired.verdict, "credential_expired");
  assert.equal(expired.recovery.kind, "reauthorise");
  assert.match(expired.reasons[0], /SYN-CN-A has expired.*nothing is shown from cache/);
  const restored = connectorReadiness("SYN-LEDGER@2", "restored");
  assert.equal(restored.verdict, "credential_restored");
  assert.equal(restored.recovery.kind, "expire_again");
  assert.match(restored.reasons[0], /no grant, policy or roster entry changed/);
  for (const o of [expired, restored]) {
    assert.equal(o.execution, "unavailable");
    assert.equal(o.readsCache, false);
    assert.ok(Object.isFrozen(o) && Object.isFrozen(o.reasons));
  }
  assert.equal(DEFAULT_FIXTURE_KEY, "SYN-LEDGER@2");
});

test("offline connector and superseded version stay distinct from credential outcomes", () => {
  for (const credential of ["expired", "restored"]) {
    const offline = connectorReadiness("SYN-ARCHIVE@1", credential);
    assert.equal(offline.verdict, "connector_offline", credential);
    assert.equal(offline.recovery.kind, "wait_for_custodian");
    assert.doesNotMatch(offline.title, /credential/i);
    const stale = connectorReadiness("SYN-LEDGER@1", credential);
    assert.equal(stale.verdict, "stale_version", credential);
    assert.deepEqual(stale.recovery, { kind: "open_current", label: "Open the current version, SYN-LEDGER v2", target: "SYN-LEDGER@2" });
    assert.match(stale.reasons[0], /credential is not the blocker/);
  }
  assert.equal(connectorReadiness("SYN-LEDGER@9", "restored").verdict, "unknown_version");
  assert.equal(connectorReadiness("SYN-LEDGER@9", "restored").recovery.kind, "none");
});

test("the fixture never names a roster dataset or connector", () => {
  const roster = new Set(DATASETS.map((d) => `${d.id}@${d.version}`));
  for (const v of FIXTURE_VERSIONS) {
    assert.match(v.key, /^SYN-/);
    assert.match(v.connectorId, /^SYN-CN-/);
    assert.equal(roster.has(v.key), false);
  }
  assert.ok(Object.isFrozen(FIXTURE_VERSIONS));
});

const VIEWS = ["healthy", "none", "checking", "nocheck"];
const row = (rows, key) => rows.find((r) => r.key === key);

test("provider rows: an unreachable connector never reads as a credential problem", () => {
  for (const credential of [null, { key: "SYN-LEDGER@2", state: "expired" }, { key: "SYN-LEDGER@2", state: "restored" }]) {
    const b = row(providerConnectionRows("healthy", credential), "SYN-CN-B");
    assert.equal(b.reachable, "No");
    assert.equal(b.credential, "Cannot be checked");
    assert.doesNotMatch(b.credential, /expired|re-authorised/i);
  }
  const restored = row(providerConnectionRows("healthy", { key: "SYN-LEDGER@2", state: "restored" }), "SYN-CN-A");
  assert.equal(restored.credential, "Re-authorised (simulated)");
  assert.equal(restored.blocks, "Nothing for metadata; execution unavailable");
  // A restored credential belongs to one exact version only.
  assert.equal(row(providerConnectionRows("healthy", { key: "SYN-LEDGER@1", state: "restored" }), "SYN-CN-A").credential, "Expired at start");
});

test("provider rows: checking and offline never answer Yes or No", () => {
  const checking = row(providerConnectionRows("checking"), "CN-12");
  assert.deepEqual([checking.reachable, checking.credential], ["Checking", "Checking"]);
  assert.equal(checking.lastCheck, "Checking · previous check 10 Dec 2026 09:40 UTC");
  assert.equal(checking.blocks, "Not known until the check answers");
  for (const r of providerConnectionRows("nocheck")) {
    assert.deepEqual([r.reachable, r.credential, r.blocks], ["Not checked", "Not checked", "Not known while offline"], r.key);
    assert.match(r.lastCheck, /10 Dec 2026 09:40 UTC|Not checked · simulated/);
  }
  assert.equal(providerConnectionRows("none").length, 0);
});

test("provider rows: 'Nothing' only for reachable and current", () => {
  for (const view of VIEWS)
    for (const r of providerConnectionRows(view, { key: "SYN-LEDGER@2", state: "expired" }))
      assert.equal(r.blocks === "Nothing", r.reachable === "Yes" && r.credential === "Current", `${view} ${r.key}`);
  assert.equal(row(providerConnectionRows("healthy"), "CN-12").blocks, "Nothing");
  assert.equal(row(providerConnectionRows("healthy"), "CN-12").lastCheck, "10 Dec 2026 09:40 UTC");
});

test("synthetic provider rows are what FIXTURE_VERSIONS implies", () => {
  const rows = providerConnectionRows("healthy");
  for (const c of syntheticConnectors()) {
    const r = row(rows, c.connectorId);
    const versions = FIXTURE_VERSIONS.filter((v) => v.connectorId === c.connectorId);
    assert.equal(r.reachable, versions.every((v) => v.reachable) ? "Yes" : "No");
    for (const v of versions) assert.ok(r.serves.includes(v.key.split("@")[0]) && r.serves.includes(`v${v.key.split("@")[1]}`));
    assert.equal(r.action.target, versions.find((v) => !v.supersededBy).key);
  }
  assert.deepEqual(rows.map((r) => [r.connection, r.serves]), [
    ["CN-12 · provider-local", "Billing export, Bank statement"],
    ["SYN-CN-A (synthetic)", "SYN-LEDGER v2, v1"],
    ["SYN-CN-B (synthetic)", "SYN-ARCHIVE v1"],
  ]);
  assert.deepEqual(rows.map((r) => r.action?.label), ["Check CN-12 again", "Open recovery for SYN-CN-A", "Open recovery for SYN-CN-B"]);
});

test("location cards: no federated clause, no upload control, an action or a plain reason", () => {
  for (const view of VIEWS) {
    const cards = locationCards(view);
    for (const card of cards) {
      assert.notEqual(card.action === null, card.off === null, `${view} ${card.title} has exactly one of action or reason`);
      assert.doesNotMatch(JSON.stringify(card.rows), /model updates/);
    }
    const upload = cards.find((c) => c.title === "Upload permitted data");
    if (upload) assert.equal(upload.action, null);
    assert.equal(cards.find((c) => c.title === "Describe only, connect later").action.href, DRAFT_HREF);
  }
  assert.equal(locationCards("healthy")[0].action.label, "Use connection CN-12");
  for (const view of ["none", "checking", "nocheck"]) assert.equal(locationCards(view)[0].action, null, view);
});

test("provider states: spec titles, and only 'none' is chosen by address", () => {
  assert.equal(PROVIDER_STATES.healthy.title, "CN-12 is reachable and its credential is current");
  assert.equal(PROVIDER_STATES.none.title, "No connection is set up for this provider");
  assert.equal(PROVIDER_STATES.checking.title, "Checking connection CN-12…");
  assert.equal(PROVIDER_STATES.nocheck.title, "You are offline, so no connection can be checked");
  assert.equal(parseProviderView("none"), "none");
  for (const v of [undefined, "checking", "nocheck", ["none"]]) assert.equal(parseProviderView(v), "healthy");
  assert.doesNotMatch(JSON.stringify(PROVIDER_STATES), /OBSERVED|PROPOSED|proposed|#\d{2,}/);
});
