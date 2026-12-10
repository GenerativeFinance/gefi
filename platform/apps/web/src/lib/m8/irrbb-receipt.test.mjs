import { test } from "node:test";
import assert from "node:assert/strict";
import { checkExperimentReceipt } from "./experiment-receipt.ts";
import { comparisonIssue } from "./experiment-comparison.ts";
import { irrbbReceiptView } from "./irrbb-receipt.ts";

import { bundle, archived, archivedBundle, curveHash } from "../../../scripts/irrbb-receipt-fixture.mjs";

async function read(edit) { return checkExperimentReceipt(await bundle(edit)); }

test("bound context keeps EVE full runoff distinct from one-period NII", async () => {
  const view = irrbbReceiptView(await read());
  assert.equal(view.status, "bound");
  assert.equal(view.valuationDate, "2026-12-01");
  assert.equal(view.currency, "USD");
  assert.equal(view.curveSnapshotId, "curve-r1");
  assert.equal(view.behavioralPolicyRevision, "behavior-r1");
  assert.equal(view.eve, "Full runoff on a 3-period curve grid");
  assert.equal(view.nii, "1 periods · run off");
  assert.match(view.policy, /approval not assessed/);
  assert.ok(Object.isFrozen(view));
});

test("retained EVE/NII and context survive a refresh without relabeling", async () => {
  const oldBundle = await archivedBundle();
  const retained = await checkExperimentReceipt(oldBundle);
  const before = JSON.stringify(retained);
  const view = irrbbReceiptView(retained);
  const refreshedCurveDigest = await curveHash([60000, 60000, 60000]);
  const refresh = await read((body) => {
    body.parameters.irrbbReceiptContext.valuationDate = "2026-12-08";
    body.parameters.irrbbReceiptContext.curveSnapshotId = "curve-r2";
    body.parameters.irrbbReceiptContext.curveDigest = refreshedCurveDigest;
    body.parameters.irrbbReceiptContext.behavioralPolicyRevision = "behavior-r2";
    body.parameters.irrbbReceiptContext.behavioralPolicyDigest = "b".repeat(64);
    body.policies = ["b".repeat(64)];
    body.datasets[0].snapshotId = "curve-r2";
    body.datasets[0].snapshotDigest = refreshedCurveDigest;
    body.parameters.input.baseCurvePpm = [60000, 60000, 60000];
  });
  assert.notEqual(retained.manifest.manifestId, refresh.manifest.manifestId);
  assert.equal(irrbbReceiptView(refresh).curveSnapshotId, "curve-r2");
  assert.equal(refresh.result.wire.status, "not_run");
  assert.deepEqual(refresh.result.metrics, []);
  assert.equal(JSON.stringify(retained), before);
  assert.deepEqual(irrbbReceiptView(retained), view);
  assert.deepEqual(retained.result.metrics.map((m) => m.value), [777750, 77000]);
  assert.equal(archived.observed.results[0].eveMinor, "777750");
  assert.equal(archived.observed.results[0].niiMinor, "77000");
});

for (const field of ["valuationDate", "currency", "curveSnapshotId", "behavioralPolicyRevision"]) {
  test(`editing ${field} without rebuilding receipt is rejected`, async () => {
    const record = await bundle();
    record.manifest.body.parameters.irrbbReceiptContext[field] = field === "valuationDate" ? "2026-12-08" : "changed";
    await assert.rejects(checkExperimentReceipt(record), /manifest_digest_mismatch/);
  });
}
for (const [label, edit] of [
  ["wrong currency", (b) => { b.parameters.irrbbReceiptContext.currency = "EUR"; }],
  ["substituted curve digest", (b) => { b.parameters.irrbbReceiptContext.curveDigest = "a".repeat(64); }],
  ["unbound curve revision", (b) => { b.parameters.irrbbReceiptContext.curveSnapshotId = "curve-r2"; }],
  ["unbound policy digest", (b) => { b.parameters.irrbbReceiptContext.behavioralPolicyDigest = "a".repeat(64); }],
  ["unknown model version", (b) => { b.modelVersionId = "irrbb-9_0_0"; }],
  ["impossible valuation date", (b) => { b.parameters.irrbbReceiptContext.valuationDate = "2026-02-30"; }],
]) test(`${label} is unavailable even in a self-consistent manifest`, async () => {
  assert.equal(irrbbReceiptView(await read(edit)).status, "unavailable");
});
for (const change of [
  (b) => { b.parameters.irrbbReceiptContext.behavioralPolicyProfile = "unreviewed-optional-prepayment"; },
  (b) => { b.parameters.input.balanceSheetTreatment = "dynamic_balance_sheet"; },
]) test("unsupported policy withholds both financial horizon interpretations", async () => {
  const view = irrbbReceiptView(await read(change));
  assert.equal(view.status, "bound");
  assert.match(view.eve, /Unavailable: unsupported/);
  assert.match(view.nii, /Unavailable: unsupported/);
});
for (const horizon of [undefined, null, 4]) test(`NII horizon ${horizon} stays unavailable, never zero or EVE runoff`, async () => {
  const view = irrbbReceiptView(await read((b) => {
    if (horizon === undefined) delete b.parameters.input.niiHorizonPeriods;
    else b.parameters.input.niiHorizonPeriods = horizon;
  }));
  assert.equal(view.status, "bound");
  assert.match(view.nii, /^Unavailable/);
  assert.match(view.eve, /^Full runoff/);
});
test("legacy study lacks bindings; another model remains untouched", async () => {
  assert.equal(irrbbReceiptView(await read((b) => { delete b.parameters.irrbbReceiptContext; })).status, "unavailable");
  assert.equal(irrbbReceiptView(await read((b) => { b.modelDefinitionId = "another-model"; })), null);
});

test("ALM comparison permits a recorded refresh, refusing unsupported or incomparable interpretations", async () => {
  const left = await read();
  async function compare(edit) {
    const right = await read(edit);
    right.result.id = "another-result";
    return comparisonIssue(left, right);
  }
  assert.equal(await compare((b) => { b.parameters.irrbbReceiptContext.valuationDate = "2026-12-08"; }), null);
  assert.match(await compare((b) => { delete b.parameters.input.niiHorizonPeriods; }), /available NII horizon/);
  assert.match(await compare((b) => { b.parameters.irrbbReceiptContext.behavioralPolicyProfile = "unknown"; }), /supported policy/);
  assert.match(await compare((b) => { b.parameters.input.niiHorizonPeriods = 2; }), /horizon\/treatment differ/);
  assert.match(await compare((b) => { b.parameters.input.currency = b.parameters.irrbbReceiptContext.currency = "EUR"; }), /currencies/);
  assert.match(await compare((b) => { b.parameters.input.periodsPerYear = 4; }), /period frequencies/);
});
