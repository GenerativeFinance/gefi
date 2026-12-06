// Real owner API/PostgreSQL fixture conformance, not browser acceptance.
// Requires an EMPTY disposable GEFI_CASH_DATABASE_URL and the supported GEFI_CASH_PYTHON.
// Run from platform: pnpm --filter @gefi/api exec node --import tsx ../web/scripts/cash-policy-service-check.mjs
import assert from "node:assert/strict";
import { startAuthorizedCashApi, burnRequest, ids, tokens } from "./authorized-cash-fixture.mjs";
import { readBoundCashPolicy } from "../src/lib/m8/cash-policy.ts";
import { runResponse } from "../src/lib/m8/authorized-cash.ts";
import { postgresRepository } from "../../../packages/db/src/repository.ts";
import { createProvisionedDatasetRepository } from "../../api/src/project-admission.ts";

const databaseUrl = process.env.GEFI_CASH_DATABASE_URL;
assert.ok(databaseUrl, "Set an EMPTY disposable GEFI_CASH_DATABASE_URL; the fixture seeds it.");
const api = await startAuthorizedCashApi({ databaseUrl, python: process.env.GEFI_CASH_PYTHON });
const results = [];
const request = (path, actor = "owner", init = {}) => fetch(api.url + path, {
  ...init, headers: { authorization: tokens[actor][0], "content-type": "application/json", ...init.headers },
});
let policyOwner;
try {
  const created = await request("/v1/financial/cash-runs", "owner", { method: "POST", headers: { "Idempotency-Key": "policy-run-v1" }, body: JSON.stringify(burnRequest(1)) });
  assert.equal(created.status, 200, await created.clone().text());
  const run = runResponse.parse(await created.json());
  const binding = run.manifest.body.datasets[0];
  const expected = { ...binding, scope: run.manifest.body.scope };
  const path = `/v1/projects/${ids.project}/datasets/${binding.datasetId}?snapshotId=${binding.snapshotId}`;
  const first = await request(path);
  assert.equal(first.status, 200, await first.clone().text());
  assert.match(first.headers.get("cache-control"), /no-store/);
  const metadata = await first.json();
  assert.equal((await readBoundCashPolicy(metadata, expected, new Date().toISOString())).state, "matched");
  results.push({ case: "real owner run to exact policy metadata", status: "passed", http: 200, runId: run.runId,
    snapshotDigest: binding.snapshotDigest, policyDigest: binding.policyDigest });

  for (const [name, response] of [
    ["reviewer without dataset permission", await request(path, "reviewerOne")],
    ["foreign project", await request(path.replace(`/projects/${ids.project}/`, "/projects/foreign-project/"))],
  ]) {
    assert.ok([403, 404].includes(response.status), `${name}: ${response.status}`);
    assert.equal("policy" in await response.json(), false);
    results.push({ case: name, status: "passed", http: response.status });
  }
  await api.revokeGrant(ids.owner);
  const revoked = await request(path);
  assert.ok([403, 404].includes(revoked.status));
  assert.equal("policy" in await revoked.json(), false);
  results.push({ case: "grant revoked before metadata consumption", status: "passed", http: revoked.status });
  await api.restoreGrant(ids.owner);
  const restored = await request(path);
  assert.equal(restored.status, 200);
  assert.equal((await readBoundCashPolicy(await restored.json(), expected, new Date().toISOString())).state, "matched");
  results.push({ case: "restored current grant recovers same bound policy", status: "passed", http: 200 });

  // Explicit owner fixture arrangement through the accepted repository, not a UI capability or migration.
  policyOwner = postgresRepository(databaseUrl);
  const policies = createProvisionedDatasetRepository(policyOwner, { organizationId: ids.org, subject: tokens.owner[1] });
  const { policyDigest: previousDigest, ...previous } = metadata.policy;
  await policies.policy({ ...previous, version: previous.version + 1, permittedUses: ["training"] });
  const changed = await request(path);
  assert.equal(changed.status, 200);
  const observation = await readBoundCashPolicy(await changed.json(), expected, new Date().toISOString());
  assert.equal(observation.state, "changed");
  assert.equal("policy" in observation, false);
  results.push({ case: "genuine changed policy cannot replace historical terms", status: "passed", http: 200, previousDigest });
  console.log(JSON.stringify({ kind: "real HTTP owner API + PostgreSQL; fixture identities", node: process.versions.node,
    cases: results.length, results, browserAcceptance: "not_run" }, null, 2));
} finally {
  await policyOwner?.close();
  await api.close();
}
