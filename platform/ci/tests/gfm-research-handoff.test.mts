import assert from "node:assert/strict";
import test from "node:test";
import { DatasetRepository } from "../../packages/schemas/src/domain/datasets.ts";
import { studyFromHandoff } from "../gfm-research-handoff.mts";
import { RESEARCH_CONTEXT, admitResearchStudy, registerStudySnapshot, type ResearchStudy } from "../gfm-research-study.mts";

/**
 * The actual ENG-28 snapshot handoff (#426). Its record file is regenerated, not committed, so this suite runs when
 * ENG28_HANDOFF_ROOT names the `platform/` directory of a checkout where
 * `PYTHONPATH=evaluation:services/quant-engine python3 evaluation/eng28_handoff.py` has been run.
 */
const root = process.env.ENG28_HANDOFF_ROOT;
const NOW = "2026-12-05T00:00:00Z";
type Split = { snapshotDigest: string; origins: { unitId: string; stage: string; originAt: string; history: string[] }[]; validation: string[];
  context: string[]; prior?: unknown };
const load = async (change: (s: ResearchStudy & { split: Split }) => void = () => {}) => {
  const study = await studyFromHandoff(root!, { now: NOW }) as ResearchStudy & { split: Split };
  change(study);
  return study;
};
const rebind = async (study: ResearchStudy & { split: Split }) => {
  study.split.snapshotDigest = (await registerStudySnapshot(RESEARCH_CONTEXT, study, new DatasetRepository())).snapshot.snapshotDigest;
  return study;
};

test("ENG-28: the handoff is admitted with explicit origins, every retained attempt and its registered outcome", { skip: !root }, async () => {
  const admitted = await admitResearchStudy(RESEARCH_CONTEXT, await load());
  assert.equal(admitted.result.wire.status, "passed");
  assert.equal(admitted.snapshot.body.contentDigest, "0906214c676d8eba02427b40e7a3b0ad54c2e0188ab362ba0ab2e12fd45486c2");
  assert.deepEqual(admitted.split.counts, { train: 0, validation: 5450, test: 3426, context: 11506, excluded: 2587,
    origins: { development: 419, final: 976, historyReads: 101252 } });
  assert.deepEqual(admitted.retained.map(a => [a.id, a.registeredStatus]), [["development-attempt-1", "incomplete"],
    ["development-attempt-2", "failed"], ["development-attempt-3", "failed"], ["development-attempt-4", "passed"], ["final-attempt-1", "passed"]]);
  assert.equal(admitted.manifest.body.modelVersionId, "cashflow-generator-1_3_0");
  assert.equal(admitted.manifest.body.sourceRevision, "5d0a743ea2c853b4d50d6523bdd8b4f07b135035");
});

test("ENG-28: altered evidence fails for its actual reason", { skip: !root }, async () => {
  const refuses = async (study: Promise<ResearchStudy>, reason: RegExp) =>
    assert.rejects(async () => admitResearchStudy(RESEARCH_CONTEXT, await study), reason);
  // A final origin moved before its latest history record was reported.
  await refuses(load(s => {
    const unit = s.split.origins.find(o => o.stage === "final")!;
    unit.originAt = new Date(Date.parse(unit.originAt) - 86_400_000).toISOString();
  }), /^Error: research_history_unavailable:ENG-28:/);
  // A held-out entity's history moved into selection.
  await refuses(load(s => {
    const id = s.split.context[0];
    s.split.context = s.split.context.slice(1);
    s.split.validation.push(id);
  }).then(rebind), /^Error: research_entity_leak:ENG-28:/);
  // Substituted rows.
  await refuses(load(s => { s.snapshot.rows = Buffer.concat([s.snapshot.rows, Buffer.from("\n")]); }), /^Error: research_dataset_digest_mismatch/);
  // Rights withdrawn before admission.
  await refuses(load(s => { s.rights.revoked = true; }).then(rebind), /^Error: research_rights_blocked/);
  // An earlier protocol version scored these final observations without declaring it.
  await refuses(load(s => { s.prior = [{ experimentVersion: "v0", snapshotId: "eng28-synthetic-cashflow-seed87-v1", test: ["e080-2025-07"] }]; }),
    /^Error: research_test_reuse_undeclared/);
  // Incomplete evidence: the primary criterion's metric is missing.
  await refuses(load(s => { s.final.metrics = s.final.metrics.filter(m => m.id !== "scaled-crps-difference"); }),
    /^Error: research_metric_missing:ENG-28:scaled-crps-difference/);
});
