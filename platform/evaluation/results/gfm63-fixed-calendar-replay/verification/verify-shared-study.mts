/** Read-only validation through the existing #73 criteria and study discovery. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { discoverRegisteredStudies } from "../../../../ci/registered-studies.mts";
import { Criterion, Metric, evaluate } from "../../../../packages/schemas/src/domain/evidence.ts";

const platform = fileURLToPath(new URL("../../../../", import.meta.url));
const discovered = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
const study = discovered.studies.find(s => s.experimentId === "GF-M63-SYN-ROLL");
assert.ok(study);
assert.equal(study.admission, "not_admitted");
assert.equal(study.outcome?.recordedStatus, "passed");
const attempt = study.attempts.find(a => a.file === "final-attempt-1.json");
assert.equal(attempt?.protocolBinding, "bound");
assert.equal(attempt?.contract?.recomputedStatus, "passed");
const raw = JSON.parse(readFileSync(new URL("../final-attempt-1.json", import.meta.url), "utf8"));
const contract = raw.contract;
contract.criteria.forEach((row: unknown) => Criterion.parse(row));
contract.metrics.forEach((row: unknown) => Metric.parse(row));
assert.equal(evaluate({ criteria: contract.criteria } as Parameters<typeof evaluate>[0], contract.metrics), "passed");
assert.deepEqual(contract, raw.evaluation.contract);
console.log(JSON.stringify({ scope: "existing_shared_criteria_projection_not_authorized_admission", study,
  criterionCount: contract.criteria.length, allCriteriaAndMetricsRuntimeValidated: true }, null, 2));
