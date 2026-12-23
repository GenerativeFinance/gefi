import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PROVIDER_PREVIEW_DATE, RIGHTS_UNKNOWN_EXAMPLE, RightsBundleError, rightsErrorCopy, rightsPreview, rightsVerdict,
  sharingHref, verifyRightsBundle,
} from "./dataset-rights.ts";
import { REGISTERED_DATASETS } from "./provider-sharing.ts";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const provider = read("./dataset-rights-provider-example.json");
const synthetic = read("./dataset-rights-example.json");
const day = (d) => `${d}T00:00:00Z`;
const row = (preview, use, output) => preview.actions.find((a) => a.use === use && a.output === output);

test("the bundled provider example verifies and matches the shared provider records", async () => {
  const bundle = await verifyRightsBundle(provider);
  const registered = REGISTERED_DATASETS.find((d) => d.id === bundle.dataset.id);
  assert.equal(bundle.dataset.name, registered.name);
  assert.equal(bundle.snapshot.body.id, registered.snapshotId);
  assert.equal(bundle.snapshot.body.asOf.slice(0, 10), registered.asOf);
  assert.deepEqual([bundle.snapshotPolicy.id, bundle.snapshotPolicy.version], [registered.policy.id, registered.policy.version]);
  assert.equal(bundle.snapshot.body.interval.start.slice(0, 7), "2026-11");
  assert.equal(PROVIDER_PREVIEW_DATE, "2026-12-10");
});

test("permitted on 10 Dec 2026: evaluation and derived artifacts only, never a current authorization", async () => {
  const bundle = await verifyRightsBundle(provider);
  const verdict = rightsVerdict(bundle, day("2026-12-10"));
  assert.equal(verdict.key, "permitted");
  assert.equal(verdict.title, "The recorded terms permit internal analysis on 10 Dec 2026");
  assert.match(verdict.text, /^POL-0131 v1 is active on the preview date and allows evaluation and derived artifacts with aggregate metrics/);
  assert.equal(verdict.termsActive, "1 Dec 2026 to 30 Jun 2027 (UTC)");
  assert.equal(verdict.retentionEnds, "30 Nov 2027 (UTC)");
  assert.equal(verdict.rawRecords, "Stay with the provider");
  assert.equal(verdict.currentAuthorization, "Not evaluated");
  assert.equal(verdict.sharing, "/data/sharing?dataset=DS-0131@1");
  const preview = rightsPreview(bundle, day("2026-12-10"));
  const evaluation = row(preview, "evaluation", "aggregate_metrics");
  assert.deepEqual([evaluation.status, evaluation.outputAllowed], ["Permitted", "Aggregate metrics"]);
  assert.equal(evaluation.sharingMeaning, "Direct read in the workspace and aggregate outputs are eligible");
  assert.equal(row(preview, "derived_artifact", "derived_artifact").status, "Permitted");
  for (const [use, output] of [["training", "aggregate_metrics"], ["synthetic_release", "synthetic_records"], ["marketplace_redistribution", "derived_artifact"], ["derived_artifact", "raw_records"]]) {
    const r = row(preview, use, output);
    assert.deepEqual([r.status, r.outputAllowed], ["Not permitted", "None"], `${use} ${output}`);
  }
});

test("the end date is exclusive: 29 Jun 2027 is the last permitted day", async () => {
  const bundle = await verifyRightsBundle(provider);
  assert.equal(rightsVerdict(bundle, day("2027-06-29")).key, "permitted");
  for (const d of ["2027-06-30", "2027-07-15"]) assert.equal(rightsVerdict(bundle, day(d)).key, "inactive", d);
  const inactive = rightsVerdict(bundle, day("2027-07-15"));
  assert.equal(inactive.title, "The terms are not active on the date you chose");
  assert.equal(inactive.text, "On 15 Jul 2027 the recorded terms have ended (30 Jun 2027). The data is still retained until 30 Nov 2027, but no new use is permitted.");
  assert.equal(inactive.recordedTerms, "POL-0131 v1 · ended 30 Jun 2027");
  assert.match(inactive.task, /1 Dec 2026 to 29 Jun 2027/);
  assert.equal(inactive.sharing, null);
  for (const r of rightsPreview(bundle, day("2027-07-15")).actions) {
    assert.deepEqual([r.status, r.outputAllowed, r.sharingMeaning], ["Not permitted", "None", "No method may start or continue"]);
    assert.equal(r.terms, "Not permitted · Policy expired (terms ended 30 Jun 2027)");
  }
});

test("a supplied later version that revokes: every use Not permitted, no new grant", async () => {
  const revoked = structuredClone(provider);
  revoked.suppliedPolicy = { ...structuredClone(provider.snapshotPolicy), version: 2, revoked: true };
  const bundle = await verifyRightsBundle(revoked);
  const verdict = rightsVerdict(bundle, day("2026-12-10"));
  assert.equal(verdict.key, "revoked");
  assert.equal(verdict.title, "A later policy revokes these terms");
  assert.equal(verdict.recordedTerms, "POL-0131 v1 · revoked by a later version");
  assert.equal(verdict.sharing, "/data/sharing?dataset=DS-0131@1&state=revoked");
  for (const r of rightsPreview(bundle, day("2026-12-10")).actions)
    assert.deepEqual([r.status, r.outputAllowed, r.sharingMeaning], ["Not permitted", "None", "No new grant may start"]);
});

test("a wrong scope and a changed identity fail differently", async () => {
  const wrong = structuredClone(provider);
  wrong.snapshot.body.scope.projectId = "PRJ-099";
  await assert.rejects(verifyRightsBundle(wrong), (e) => e instanceof RightsBundleError && e.code === "wrong_scope");
  const tampered = structuredClone(provider);
  tampered.snapshot.snapshotDigest = "0".repeat(64);
  await assert.rejects(verifyRightsBundle(tampered), (e) => e instanceof RightsBundleError && e.code === "not_usable");
  assert.equal(rightsErrorCopy("wrong_scope", "PRJ-014", "").text, "The dataset, provider and project in the file do not belong together for PRJ-014, so no use is previewed.");
  assert.equal(rightsErrorCopy("not_usable", null, "").title, "The file could not be checked");
  // A file without the snapshot policy is not usable; it never reads as "rights unknown".
  const noPolicy = structuredClone(provider);
  delete noPolicy.snapshotPolicy;
  await assert.rejects(verifyRightsBundle(noPolicy), (e) => e.name === "ZodError");
});

test("rights unknown is a bundled record with no policy, and only a registered dataset links to sharing", () => {
  assert.equal(RIGHTS_UNKNOWN_EXAMPLE.title, "SNP-0029 Bank statement has no recorded terms");
  assert.equal(REGISTERED_DATASETS.find((d) => d.id === RIGHTS_UNKNOWN_EXAMPLE.datasetId).policy, null);
  assert.equal(sharingHref("DS-0129", "norights"), "/data/sharing?dataset=DS-0129@1&state=norights");
  assert.equal(sharingHref("DS-SYN-999"), null);
});

test("the synthetic correction example keeps its existing outcomes", async () => {
  const bundle = await verifyRightsBundle(synthetic);
  const preview = rightsPreview(bundle, bundle.snapshot.body.asOf);
  assert.equal(row(preview, "evaluation", "aggregate_metrics").reason, null);
  assert.equal(row(preview, "evaluation", "aggregate_metrics").terms, "Permitted · Compatible with supplied terms");
  assert.equal(row(preview, "derived_artifact", "raw_records").reason, "Raw records stay with the provider");
  assert.equal(rightsVerdict(bundle, bundle.snapshot.body.asOf).sharing, null);
});

test("between the policy start and the snapshot date no use is permitted, and the headline says so", async () => {
  const bundle = await verifyRightsBundle(synthetic);
  const verdict = rightsVerdict(bundle, day("2026-06-01"));
  assert.equal(verdict.key, "unavailable");
  assert.equal(verdict.title, "No listed use is permitted on 1 Jun 2026");
  assert.match(verdict.text, /was not yet available; it is dated 1 Dec 2026/);
  assert.equal(verdict.sharing, null);
  for (const r of rightsPreview(bundle, day("2026-06-01")).actions) assert.equal(r.status, "Not permitted");
});
