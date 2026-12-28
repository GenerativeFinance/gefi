import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION } from "../service-contracts";
import { DOMAIN_VERSION, bytesDigest, canonical, digest } from "./common";
import { EVIDENCE_ITEMS, EvidenceBundle, type EvidenceRecords, ReviewScope, buildEvidenceBundle, verifyEvidenceBundle } from "./evidence-bundle";
import { artifact, createdAt, manifestBody } from "./fixtures";
import { MANIFEST_V2, buildManifestV2 } from "./manifests";
import type { ReplayReceipt } from "./replay";

const platform = new URL("../../../../", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, platform)));
const json = (path: string) => JSON.parse(new TextDecoder().decode(read(path)));
const bytes = (text: string) => new TextEncoder().encode(text);
const hex = (character: string) => character.repeat(64);

type Changes = { parameters?: Record<string, unknown>; snapshotDigest?: string; split?: string; cutoff?: string | null; environmentDigest?: string;
  criterion?: string; attemptAt?: string; receiptAt?: string; output?: string; limitation?: string };

/** One synthetic cash run whose records agree with each other, whatever is changed. */
async function cashRun(changes: Changes = {}): Promise<EvidenceRecords> {
  const dataset = { datasetId: "dataset-a", snapshotId: "snapshot-a", snapshotDigest: changes.snapshotDigest ?? hex("1"), schemaDigest: hex("2"), policyDigest: hex("3") };
  const parameters = changes.parameters ?? { openingCashMinor: "100" };
  const environmentDigest = changes.environmentDigest ?? manifestBody.environmentDigest;
  const manifest = await buildManifestV2({ ...manifestBody, manifestVersion: MANIFEST_V2, environmentDigest, parameters, datasets: [dataset],
    protocol: { id: "protocol-a", version: "v1", sha256: hex("4") }, cutoff: changes.cutoff === undefined ? createdAt : changes.cutoff, split: { sha256: changes.split ?? hex("5") },
    randomness: { kind: "deterministic" }, dependencies: { kind: "lockfile", sha256: hex("6") },
    runtimeProfile: { interpreter: "Python 3.12", executableSha256: hex("7"), arch: "x64", platform: "linux", imageDigest: null },
    inputs: [{ name: "source", origin: "source_snapshot", sha256: hex("8"), asOf: createdAt, dataset }] }, { datedInputs: ["source"] });
  const { manifestId, body: { scope, modelVersionId, sourceRevision } } = manifest;
  const plan = { schemaVersion: DOMAIN_VERSION, id: "run-1", version: "cashflow-v1", scope, manifestId, requiredArtifactRoles: ["cash_result"], requiredSuite: false,
    criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: changes.criterion ?? "Typed output matched" }] };
  const attempt = { id: "attempt-1", runId: "run-1", manifestId, parentAttemptId: null, createdAt: changes.attemptAt ?? createdAt };
  const output = bytes(changes.output ?? "cash output");
  const receipt = { id: "receipt-1", scope, runId: "run-1", attemptId: "attempt-1", manifestId, modelVersionId,
    artifact: { ...artifact, sha256: await bytesDigest(output), bytes: output.length }, createdAt: changes.receiptAt ?? createdAt };
  const result = { schemaVersion: DOMAIN_VERSION, id: "result-1", experimentId: "run-1", experimentVersion: "cashflow-v1", scope,
    wire: { schemaVersion: CONTRACT_VERSION, runId: "run-1", status: "passed", sourceRevision }, attemptId: "attempt-1", parentAttemptId: null, manifestId,
    environmentDigest, dataVersions: ["snapshot-a"], configurationDigest: await digest("configuration", parameters), criteriaDigest: await digest("criteria", plan.criteria),
    metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }], artifacts: [{ role: "cash_result", receiptId: "receipt-1" }],
    suite: null, processExitCode: 0, startedAt: createdAt, completedAt: createdAt,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" }, limitations: [changes.limitation ?? "Synthetic fixture only"] };
  return { kind: "cash_run", createdBy: "creator", manifest, plan, attempt, result, receipt, artifact: output, protocol: null,
    reproduction: { replayClass: "exact_replay", command: "POST /v1/financial/cash-runs/run-1/replays" }, reviews: [], replays: [] };
}

/** The recorded GF-M32 API run (docs/financial/examples). Its response omits the plan, whose criteria digest the result binds. */
async function valuationRun(): Promise<EvidenceRecords> {
  const response = json("docs/financial/examples/valuation-api/GF-M32-response.json");
  const { manifest, attempt, result, receipt } = response;
  const plan = { schemaVersion: DOMAIN_VERSION, id: result.experimentId, version: result.experimentVersion, scope: result.scope, manifestId: manifest.manifestId,
    requiredArtifactRoles: ["valuation_result"], requiredSuite: false, criteria: [{ id: "valuation_artifact", metricId: "artifact_valid", unit: "boolean",
      operator: "eq", threshold: 1, description: "The pinned producer returned a bounded artifact with matching model and money context." }] };
  return { kind: "valuation_run", createdBy: "e4110000-0000-4000-8000-000000000002", manifest, plan, attempt, result, receipt,
    protocol: null, reproduction: null, reviews: [], replays: [] };
}

/** The pinned GF-M31 admission bundle, exported by the financial tier, with its registered protocol. */
function gfmExperiment(id = "GF-M31", protocol = `${id}.json`): EvidenceRecords {
  const { manifest, plan, attempt, result, receipt, report } = json(`ci/fixtures/gfm-admission-${id}.json`);
  return { kind: "gfm_experiment", createdBy: "financial-conformance", manifest, plan, attempt, result, receipt, artifact: bytes(report.content),
    protocol: read(`evaluation/gfm_protocols/${protocol}`), reproduction: { replayClass: "exact_replay", command: "python3 ci/run.py financial" }, reviews: [], replays: [] };
}

const absentItems = (bundle: EvidenceBundle) => Object.fromEntries(EVIDENCE_ITEMS.flatMap((name) => {
  const item = bundle.items[name];
  return "absent" in item ? [[name, item.absent.reason]] : [];
}));
const review = (subjectDigest: string, changes: Record<string, unknown> = {}) => ({ id: "review-1", scope: "numerical_validation", decision: "approve",
  reason: "Recomputed by hand", reviewerId: "reviewer", requestedBy: "requester", subjectDigest, decidedAt: createdAt, ...changes });
const replay = (changes: Partial<ReplayReceipt> = {}): ReplayReceipt => ({ mode: "exact_replay", status: "passed", requestAttemptId: "replay-1", originalReceiptId: "receipt-1",
  originalAttemptId: "attempt-1", newAttemptId: "replay-1", manifestId: hex("a"), engineDigest: hex("b"), inputMatch: true, outputMatch: true, outputDigest: hex("c"),
  reason: "exact_output_digest_match", limitations: ["Synthetic"], ...changes });

describe("evidence bundle for each run kind", () => {
  it("binds a cash run and names what it lacks", async () => {
    const bundle = await buildEvidenceBundle(await cashRun());
    expect(absentItems(bundle)).toEqual({ logs: "logs_not_recorded", baseline: "baseline_not_recorded", review: "not_reviewed" });
    expect(bundle.items.datasets).toEqual({ bound: [{ kind: "dataset_snapshot", id: "snapshot-a", sha256: hex("1") }, { kind: "dataset_policy", id: "dataset-a", sha256: hex("3") }] });
    expect(bundle).toMatchObject({ complete: false, subject: { kind: "cash_run", status: "passed", runId: "run-1" } });
    expect(await verifyEvidenceBundle(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle);
  });

  it("binds the recorded GF-M32 valuation run", async () => {
    const bundle = await buildEvidenceBundle(await valuationRun());
    expect(absentItems(bundle)).toEqual({ datasets: "no_dataset_input", cutoffAndSplit: "cutoff_or_split_not_recorded", randomness: "randomness_not_declared",
      logs: "logs_not_recorded", baseline: "baseline_not_recorded", review: "not_reviewed", reproduction: "reproduction_not_available" });
  });

  it("binds the admitted GF-M31 result with its protocol and baseline", async () => {
    const bundle = await buildEvidenceBundle(gfmExperiment());
    expect(absentItems(bundle)).toEqual({ datasets: "no_dataset_input", randomness: "randomness_not_declared", logs: "logs_not_recorded", review: "not_reviewed" });
    const protocol = json("evaluation/gfm_protocols/GF-M31.json");
    expect(bundle.items.cutoffAndSplit).toEqual({ bound: [{ kind: "protocol", id: "GF-M31", sha256: await bytesDigest(read("evaluation/gfm_protocols/GF-M31.json")) }] });
    expect(bundle.items.baseline).toEqual({ bound: [{ kind: "baseline", id: "GF-M31", sha256: await bytesDigest(bytes(canonical(protocol.baseline))) }] });
  });

  it("binds the closed protocol of a later version, and its baselines", async () => {
    const { items } = await buildEvidenceBundle(gfmExperiment("GF-M65", "v2.GF-M65.json"));
    const file = "evaluation/gfm_protocols/v2.GF-M65.json";
    expect(items.cutoffAndSplit).toEqual({ bound: [{ kind: "protocol", id: "GF-M65", sha256: await bytesDigest(read(file)) }] });
    expect(items.baseline).toEqual({ bound: [{ kind: "baseline", id: "GF-M65", sha256: await bytesDigest(bytes(canonical(json(file).baselines))) }] });
    await expect(buildEvidenceBundle(gfmExperiment("GF-M65"))).rejects.toThrow("evidence_bundle_protocol_digest");
  });

  it("does not bind a split without a cutoff, and shows changed limitations in the outcome", async () => {
    expect((await buildEvidenceBundle(await cashRun({ cutoff: null }))).items.cutoffAndSplit).toEqual({ absent: { reason: "cutoff_or_split_not_recorded" } });
    const [before, after] = [await buildEvidenceBundle(await cashRun()), await buildEvidenceBundle(await cashRun({ limitation: "Another" }))];
    expect(after.items.outcome).not.toEqual(before.items.outcome);
  });

  it("binds a blocked run that produced no output, with its status", async () => {
    const run = await cashRun();
    const result = { ...(run.result as Record<string, unknown>), wire: { ...(run.result as { wire: object }).wire, status: "blocked", reason: "UNSUPPORTED_CAPABILITY" },
      metrics: [], artifacts: [], processExitCode: null, states: { computation: "blocked", proof: "blocked", privacy: "not_run", review: "unreviewed" } };
    const bundle = await buildEvidenceBundle({ ...run, result, receipt: null, artifact: undefined });
    expect(bundle.subject.status).toBe("blocked");
    expect(JSON.stringify(bundle.items.validation)).not.toContain("receipt");
  });
});

describe("complete", () => {
  const all = async () => {
    const bundle = structuredClone(await buildEvidenceBundle(await cashRun())) as EvidenceBundle;
    const present = { bound: [{ kind: "configuration" as const, id: "any", sha256: hex("9") }] };
    for (const name of EVIDENCE_ITEMS) if ("absent" in bundle.items[name]) bundle.items[name] = present;
    return { ...bundle, complete: true };
  };
  it("has twelve items and is true only with all of them", async () => {
    expect(EVIDENCE_ITEMS).toHaveLength(12);
    expect(EvidenceBundle.safeParse(await all()).success).toBe(true);
    expect(EvidenceBundle.safeParse({ ...await all(), complete: false }).success).toBe(false);
  });
  it.each(EVIDENCE_ITEMS)("is refused as true when %s is absent", async (name) => {
    const bundle = await all();
    bundle.items[name] = { absent: { reason: "logs_not_recorded" } };
    expect(EvidenceBundle.safeParse(bundle).error?.issues.map((issue) => issue.message)).toEqual(["evidence_bundle_complete"]);
    expect(EvidenceBundle.safeParse({ ...bundle, complete: false }).success).toBe(true);
  });
  it("refuses an empty reference list and an unknown reason", async () => {
    const bundle = await all();
    expect(EvidenceBundle.safeParse({ ...bundle, items: { ...bundle.items, logs: { bound: [] } } }).success).toBe(false);
    expect(EvidenceBundle.safeParse({ ...bundle, complete: false, items: { ...bundle.items, logs: { absent: { reason: "later" } } } }).success).toBe(false);
  });
});

describe("digests", () => {
  const changes: Record<string, Changes> = {
    parameters: { parameters: { openingCashMinor: "101" } }, dataset: { snapshotDigest: hex("d") }, split: { split: hex("d") },
    cutoff: { cutoff: "2026-01-01T00:00:00Z" }, environment: { environmentDigest: hex("d") }, plan: { criterion: "Typed output matcheD" },
    attempt: { attemptAt: "2026-01-01T00:00:00Z" }, receipt: { receiptAt: "2099-01-01T00:00:00Z" }, output: { output: "cash outpuT" }, limitation: { limitation: "Synthetic fixture onlY" },
  };
  it.each(Object.keys(changes))("change when the %s changes", async (name) => {
    const [before, after] = [await buildEvidenceBundle(await cashRun()), await buildEvidenceBundle(await cashRun(changes[name]))];
    expect(after.subjectDigest).not.toBe(before.subjectDigest);
    expect(after.bundleDigest).not.toBe(before.bundleDigest);
  });

  it("keep the subject and change the bundle when a review or a replay is added or changed", async () => {
    const run = await cashRun();
    const base = await buildEvidenceBundle(run);
    const variants = await Promise.all([
      { reviews: [review(base.subjectDigest)] }, { reviews: [review(base.subjectDigest, { reason: "Recomputed by hanD" })] },
      { reviews: [review(base.subjectDigest, { decision: "reject" })] },
      { replays: [replay()] }, { replays: [replay({ status: "failed", outputMatch: false, reason: "output_digest_mismatch" })] },
    ].map((extra) => buildEvidenceBundle({ ...run, ...extra })));
    expect(new Set(variants.map((b) => b.subjectDigest))).toEqual(new Set([base.subjectDigest]));
    expect(new Set([base, ...variants].map((b) => b.bundleDigest)).size).toBe(6);
  });

  it("do not depend on the order of reviews or replays", async () => {
    const run = await cashRun();
    const { subjectDigest } = await buildEvidenceBundle(run);
    const reviews = [review(subjectDigest), review(subjectDigest, { id: "review-2", scope: "research_use" })];
    const replays = [replay(), replay({ requestAttemptId: "replay-2" })];
    const forward = await buildEvidenceBundle({ ...run, reviews, replays });
    expect(await buildEvidenceBundle({ ...run, reviews: [...reviews].reverse(), replays: [...replays].reverse() })).toEqual(forward);
  });

  it("are recomputed when a stored bundle is read", async () => {
    const run = await cashRun();
    const { subjectDigest } = await buildEvidenceBundle(run);
    const stored = JSON.parse(JSON.stringify(await buildEvidenceBundle({ ...run, reviews: [review(subjectDigest)], replays: [replay()] })));
    const tampered = (edit: (bundle: typeof stored) => void) => { const copy = structuredClone(stored); edit(copy); return verifyEvidenceBundle(copy); };
    await expect(tampered((b) => { b.subject.status = "failed"; })).rejects.toThrow("evidence_bundle_subject_digest");
    await expect(tampered((b) => { b.items.outcome.bound[0].sha256 = hex("0"); })).rejects.toThrow("evidence_bundle_subject_digest");
    await expect(tampered((b) => { b.items.review.bound[0].sha256 = hex("0"); })).rejects.toThrow("evidence_bundle_bundle_digest");
    await expect(tampered((b) => { b.replays = []; })).rejects.toThrow("evidence_bundle_bundle_digest");
  });
});

describe("review item", () => {
  it("records the scope of each current decision, including a rejection", async () => {
    const run = await cashRun();
    const { subjectDigest } = await buildEvidenceBundle(run);
    const reviews = ReviewScope.options.map((scope, i) => review(subjectDigest, { id: `review-${i}`, scope, decision: i ? "approve" : "reject" }));
    const { items } = await buildEvidenceBundle({ ...run, reviews });
    expect("bound" in items.review && items.review.bound.map((r) => r.kind)).toEqual(ReviewScope.options.map((scope) => `review.${scope}`));
  });

  it("refuses the creator or the requester as reviewer, and a live scope", async () => {
    const run = await cashRun();
    const { subjectDigest } = await buildEvidenceBundle(run);
    const build = (changes: Record<string, unknown>) => buildEvidenceBundle({ ...run, reviews: [review(subjectDigest, changes)] });
    await expect(build({ reviewerId: "creator" })).rejects.toThrow("evidence_bundle_review_not_independent");
    await expect(build({ reviewerId: "requester" })).rejects.toThrow("evidence_bundle_review_not_independent");
    await expect(build({ scope: "live_use" })).rejects.toThrow();
    await expect(buildEvidenceBundle({ ...run, reviews: [review(subjectDigest), review(subjectDigest)] })).rejects.toThrow("evidence_bundle_duplicate_review");
  });

  it("does not count a review of other evidence, or one recorded without a scope", async () => {
    const run = await cashRun();
    const { subjectDigest } = await buildEvidenceBundle(await cashRun({ limitation: "Earlier evidence" }));
    expect((await buildEvidenceBundle({ ...run, reviews: [review(subjectDigest)] })).items.review).toEqual({ absent: { reason: "review_stale" } });
    expect((await buildEvidenceBundle({ ...run, hasUnscopedReview: true })).items.review).toEqual({ absent: { reason: "review_scope_not_recorded" } });
  });
});

describe("records that do not belong together are refused", () => {
  const cases: [string, (run: EvidenceRecords) => Partial<EvidenceRecords>][] = [
    ["subject_kind", () => ({ kind: "gfm_experiment" })],
    ["subject_kind", () => ({ protocol: bytes("{}") })],
    ["subject_kind", () => ({ kind: "gfm_experiment", protocol: bytes("{}") })],
    ["lineage", (run) => ({ attempt: { ...(run.attempt as object), runId: "run-2" } })],
    ["lineage", (run) => ({ attempt: { ...(run.attempt as object), id: "attempt-2" } })],
    ["lineage", (run) => ({ plan: { ...(run.plan as object), scope: { tenantId: "tenant-b", projectId: "project-a" } } })],
    ["result_identity", (run) => ({ plan: { ...(run.plan as { criteria: object[] }), criteria: [{ ...(run.plan as { criteria: object[] }).criteria[0], threshold: 0 }] } })],
    ["receipt", () => ({ receipt: null, artifact: undefined })],
    ["receipt", (run) => ({ receipt: { ...(run.receipt as object), id: "receipt-2" } })],
    ["artifact_bytes", () => ({ artifact: bytes("cash outpuT") })],
    ["outcome", (run) => ({ result: { ...(run.result as object), metrics: [{ id: "valid", value: 0, unit: "boolean", denominator: null, interval: null }] } })],
    ["replay_lineage", () => ({ replays: [replay({ originalReceiptId: "receipt-2" })] })],
    ["duplicate_replay", () => ({ replays: [replay(), replay()] })],
  ];
  it.each(cases)("%s (%#)", async (reason, change) => {
    const run = await cashRun();
    await expect(buildEvidenceBundle({ ...run, ...change(run) })).rejects.toThrow(`evidence_bundle_${reason}`);
  });
  it("refuses a changed GF-M protocol", async () => {
    const run = gfmExperiment();
    await expect(buildEvidenceBundle({ ...run, protocol: bytes(new TextDecoder().decode(run.protocol!) + " ") })).rejects.toThrow("evidence_bundle_protocol_digest");
  });
});
