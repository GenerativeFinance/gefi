import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { attemptsResponse, verifyDocument } from "./grounded-document.ts";
import { compareMemoRevisions } from "./memo-revision-comparison.ts";

const fixture = JSON.parse(readFileSync(new URL("../../../scripts/fixtures/gfm77-memo-revision-readback.json", import.meta.url), "utf8"));
const verify = row => verifyDocument(row, { id: row.id, projectId: fixture.project, organizationId: fixture.tenant });
const attempts = attemptsResponse.parse(fixture.history);

test("accepted correction binds each changed claim to its own saved source", async () => {
  const [before, after] = await Promise.all([verify(fixture.before), verify(fixture.after)]);
  const changes = compareMemoRevisions(before, after, attempts);
  const leverage = changes.find(row => row.earlier?.fact.id === "covenant-max-leverage");
  assert.deepEqual([leverage.earlier.fact.value, leverage.later.fact.value], ["4", "3"]);
  assert.deepEqual([leverage.earlier, leverage.later].map(row => row.source.manifest.body.parameters.fixtureRevision),
    ["financial-v1", "financial-v2"]);
  assert.notEqual(leverage.earlier.fact.artifactDigest, leverage.later.fact.artifactDigest);
  assert.equal(leverage.later.fact.artifactDigest, leverage.later.source.receipt.artifact.sha256);
  assert.equal(fixture.before.status, "approved");
  assert.equal(fixture.after.status, "approved");
});

test("the reader refuses reversed, unrelated and crossed reporting-period comparisons", async () => {
  const [before, after] = await Promise.all([verify(fixture.before), verify(fixture.after)]);
  const missing = await verify(fixture.missing);
  assert.throws(() => compareMemoRevisions(after, before, attempts), /memo_revision_pair_mismatch/);
  assert.throws(() => compareMemoRevisions(missing, after, attempts), /memo_revision_pair_mismatch/);
  assert.throws(() => compareMemoRevisions(before, after, []), /memo_revision_pair_mismatch/);
  const crossed = structuredClone(before);
  crossed.data.context.period.start = "2025-01-01";
  assert.throws(() => compareMemoRevisions(crossed, after, attempts), /memo_revision_pair_mismatch/);
  assert.equal(missing.data.draft.facts.find(row => row.id === "valuation-page-7")?.value, null);
});
