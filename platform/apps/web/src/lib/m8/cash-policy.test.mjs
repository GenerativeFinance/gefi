import { test } from "node:test";
import assert from "node:assert/strict";
import { digest } from "@gefi/schemas/domain/common";
import { readBoundCashPolicy } from "./cash-policy.ts";

const scope = { tenantId: "tenant-a", projectId: "project-a" };
const policy = { schemaVersion: "gefi.domain.v1", id: "policy-a", datasetId: "data-a", scope, providerId: "provider-a", version: 1,
  validFrom: "2026-01-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", revoked: false,
  permittedUses: ["evaluation", "derived_artifact"], permittedOutputs: ["derived_artifact"],
  existingArtifactAction: "require_review", retentionUntil: "2027-02-01T00:00:00Z" };
async function fixture(p = policy) {
  p = structuredClone(p);
  const policyDigest = await digest("data-policy", p);
  const expected = { scope, datasetId: "data-a", snapshotId: "snapshot-a", snapshotDigest: "a".repeat(64), policyDigest };
  return { expected, response: {
    dataset: { schemaVersion: "gefi.domain.v1", id: "data-a", scope, providerId: "provider-a", name: "Synthetic cash fixture",
      storageBoundary: "tenant", fields: [{ name: "cash", type: "number", unit: "USD minor units" }] },
    snapshot: { id: "snapshot-a", datasetId: "data-a", snapshotDigest: expected.snapshotDigest, policyDigest },
    policy: { ...p, policyDigest },
  } };
}
const now = "2026-12-06T00:00:00Z";

test("accepted domain digest binds actual permitted uses without implying training executed", async () => {
  const f = await fixture();
  const read = await readBoundCashPolicy(f.response, f.expected, now);
  assert.equal(read.state, "matched");
  assert.deepEqual(read.policy.permittedUses, ["evaluation", "derived_artifact"]);
  assert.equal(read.policy.permittedUses.includes("training"), false);
  assert.equal(read.observedAt, now);
  assert.equal(read.storageBoundary, f.response.dataset.storageBoundary);
});

test("substituted tenant, project, dataset, provider or snapshot does not disclose terms", async () => {
  const mutations = [
    f => f.response.dataset.scope = { ...scope, tenantId: "other" },
    f => f.response.dataset.scope = { ...scope, projectId: "other" },
    f => f.response.dataset.id = "other",
    f => f.response.dataset.providerId = "other",
    f => f.response.snapshot.id = "other",
    f => f.response.snapshot.datasetId = "other",
    f => f.response.snapshot.snapshotDigest = "b".repeat(64),
    f => f.response.snapshot.policyDigest = "b".repeat(64),
  ];
  for (const mutate of mutations) {
    const f = await fixture(); mutate(f);
    const read = await readBoundCashPolicy(f.response, f.expected, now);
    assert.equal(read.state, "mismatch"); assert.equal("policy" in read, false);
  }
});

test("tampered permitted uses and forged policy digest fail the accepted digest check", async () => {
  const f = await fixture(); f.response.policy.permittedUses.push("training");
  const read = await readBoundCashPolicy(f.response, f.expected, now);
  assert.equal(read.state, "mismatch"); assert.equal("policy" in read, false);
});

test("a valid changed policy cannot replace the historical bound version", async () => {
  const f = await fixture();
  const changed = { ...policy, version: 2, permittedUses: ["training"] };
  f.response.policy = { ...changed, policyDigest: await digest("data-policy", changed) };
  const read = await readBoundCashPolicy(f.response, f.expected, now);
  assert.equal(read.state, "changed"); assert.equal("policy" in read, false);
});

test("matching revoked, expired, retention-ended and future policies remain restricted", async () => {
  for (const [p, expectedState] of [
    [{ ...policy, revoked: true }, "revoked"],
    [{ ...policy, expiresAt: now }, "expired"],
    [{ ...policy, retentionUntil: now }, "expired"],
    [{ ...policy, validFrom: "2026-12-07T00:00:00Z" }, "not_yet_valid"],
  ]) {
    const f = await fixture(p);
    assert.equal((await readBoundCashPolicy(f.response, f.expected, now)).state, expectedState);
  }
});

test("missing and malformed metadata stay unavailable, then a fresh valid read recovers", async () => {
  const f = await fixture();
  for (const response of [null, {}, { ...f.response, policy: null }, { ...f.response, policy: { ...f.response.policy, version: "1" } }]) {
    const read = await readBoundCashPolicy(response, f.expected, now);
    assert.equal(read.state, "unavailable"); assert.equal("policy" in read, false);
  }
  assert.equal((await readBoundCashPolicy(f.response, f.expected, "invalid")).state, "unavailable");
  assert.equal((await readBoundCashPolicy(f.response, f.expected, now)).state, "matched");
});
