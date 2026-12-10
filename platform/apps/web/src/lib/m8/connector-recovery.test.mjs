import { test } from "node:test";
import assert from "node:assert/strict";
import { DATASETS } from "./data-workspace.ts";
import { DEFAULT_FIXTURE_KEY, FIXTURE_VERSIONS, connectorReadiness } from "./connector-recovery.ts";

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
