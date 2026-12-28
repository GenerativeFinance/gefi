import { describe, expect, it } from "vitest";
import { admitContribution, compareBuilds, decideAppeal, DeveloperListing, lifecycle, ProviderProfile, publicListing, signTest, supportPerRequest, type Contribution, type Observation, type Signoff } from "./model-marketplace";

const hash = (c: string) => c.repeat(64);
const plan = { studyId: "study-1", feeds: ["feed-a", "feed-b"], builds: ["build-x", "build-y"], minimumBlocks: 29, alpha: 0.05 };
const obs = (block: number, feedId: string, buildId: string, error: number, change: Partial<Observation> = {}): Observation => ({ blockId: `block-${block}`, feedId, feedRevision: "r1", buildId, attempt: 1, runtime: "cpu-1", period: "2027-q1", universe: "u1", target: "cash",
  cutoff: `2027-01-${String(block).padStart(2, "0")}T00:00:00Z`, outcomeClass: "forecast", status: "completed", failureLayer: null, error, latencyMs: 100, costMinor: 2, ...change });
/** build-x is better on every block unless `reverse` flips it for feed-b. */
const study = (blocks: number, reverse = false) => Array.from({ length: blocks }, (_, i) => i + 1).flatMap(b => [obs(b, "feed-a", "build-x", 1), obs(b, "feed-a", "build-y", 2), obs(b, "feed-b", "build-x", reverse ? 3 : 1), obs(b, "feed-b", "build-y", 2)]);
const swap = (rows: Observation[], index: number, change: Partial<Observation>) => rows.map((r, i) => i === index ? { ...r, ...change } : r);

describe("matched comparison", () => {
  it("counts 29 blocks and one retry as 29", async () => {
    const rows = [...study(29), obs(1, "feed-a", "build-x", 1, { attempt: 2 })];
    const result = await compareBuilds(plan, rows);
    expect(result).toMatchObject({ blocks: 29, ranking: { order: ["build-x", "build-y"], withheld: null }, paired: [{ firstWins: 29, secondWins: 0 }, { firstWins: 29 }] });
    expect(await compareBuilds({ ...plan, minimumBlocks: 30 }, rows)).toMatchObject({ blocks: 29, ranking: { order: null, withheld: ["too_few_blocks"] } });
    const redelivered = [...study(29), ...study(1).map(r => ({ ...r, attempt: 2 }))];
    expect((await compareBuilds({ ...plan, minimumBlocks: 30 }, redelivered)).ranking.withheld).toEqual(["too_few_blocks"]);
    expect((await compareBuilds(plan, [...rows].reverse())).inputDigest).toBe(result.inputDigest);
    await expect(compareBuilds(plan, [...study(29), obs(1, "feed-a", "build-x", 0.5, { attempt: 2 })])).rejects.toThrow("retry_changed_result");
    await expect(compareBuilds(plan, [...study(29), rows[0]])).rejects.toThrow("attempt_duplicate");
  });

  it("puts the lower error first whichever build is listed first", async () => {
    expect((await compareBuilds({ ...plan, builds: ["build-y", "build-x"] }, study(29))).ranking.order).toEqual(["build-x", "build-y"]);
  });

  it("withholds a rank for each kind of unmatched evidence", async () => {
    const withheld = async (rows: Observation[]) => (await compareBuilds(plan, rows)).ranking.withheld;
    expect(await withheld(study(29, true))).toEqual(["winner_changes_with_feed"]);
    expect(await withheld(swap(study(29), 0, { cutoff: "2027-01-09T00:00:00Z" }))).toEqual(["cutoffs_differ"]);
    expect(await withheld(swap(study(29), 0, { outcomeClass: "ranking" }))).toEqual(["classes_differ"]);
    expect(await withheld(swap(study(29), 0, { runtime: "gpu-1" }))).toEqual(["conditions_differ"]);
    expect(await withheld(swap(study(29), 0, { feedRevision: "r2" }))).toEqual(["feed_revisions_mixed"]);
    expect(await withheld(study(29).map(r => ({ ...r, error: 1 })))).toEqual(["difference_not_distinguishable"]);
  });

  it("assigns failures to a layer and drops the incomplete block", async () => {
    const result = await compareBuilds(plan, swap(study(29), 0, { status: "failed", error: null, failureLayer: "feed" }));
    expect(result.blocks).toBe(28);
    expect(result.cohorts[0]).toMatchObject({ attempts: 29, failures: { feed: 1, build: 0 }, failureRate: 1 / 29, totalCostMinor: 58 });
    await expect(compareBuilds(plan, [{ ...study(1)[0]!, status: "failed", error: null }])).rejects.toThrow();
  });

  it("matches known sign test values", () => {
    expect([signTest(5, 0), signTest(8, 2), signTest(3, 3), signTest(0, 0)]).toEqual([0.0625, 0.109375, 1, 1]);
  });

  it("has no place for sponsored or self-declared status in a score", async () => {
    await expect(compareBuilds(plan, [{ ...study(1)[0], sponsored: true }])).rejects.toThrow();
    expect(ProviderProfile.parse({ providerId: "p", version: 1, coverage: "Fictional", medianDelayHours: 1, revisionPolicy: "Versioned", outagesLastYear: 0, permittedUses: [], regions: ["CA"], sponsored: true }).sponsored).toBe(true);
    expect(() => DeveloperListing.parse({ developerId: "d", version: 1, maintainerId: "m", buildDigest: hash("a"), intendedScope: "x", dependencies: [], support: "supported", sponsored: false, selfDeclaredStatus: null, canExecute: true })).toThrow();
  });
});

describe("appeals", () => {
  const rows = study(30), appeal = async (change = {}) => ({ id: "ap-1", studyDigest: (await compareBuilds(plan, rows)).inputDigest, filedBy: "build-y-owner", blockIds: ["block-3"], ground: "Late feed revision", evidenceDigest: hash("e"), deciderId: "arbiter", deciderConflict: null, outcome: "upheld", rationale: "Confirmed", ...change });
  it("recomputes beside the first study and never rewrites it", async () => {
    const first = await compareBuilds(plan, rows), decided = await decideAppeal(first, rows, await appeal(), ["build-x-owner", "build-y-owner"]);
    expect(decided.study).toMatchObject({ blocks: 29, supersedes: first.inputDigest });
    expect(first).toMatchObject({ blocks: 30, supersedes: null });
    expect((await decideAppeal(first, rows, await appeal({ outcome: "refused" }), [])).study).toBe(first);
  });

  it.each([[{ deciderConflict: "Shares an employer" }, "decision_not_independent"], [{ deciderId: "build-y-owner" }, "decision_not_independent"], [{ deciderId: "build-x-owner" }, "decision_not_independent"], [{ blockIds: ["block-99"] }, "block_unknown"], [{ studyDigest: hash("0") }, "study_mismatch"]])("refuses %o", async (change, message) => {
    await expect(decideAppeal(await compareBuilds(plan, rows), rows, await appeal(change), ["build-x-owner"])).rejects.toThrow(message);
  });

  it("refuses rows that are not the study's rows", async () => {
    await expect(decideAppeal(await compareBuilds(plan, rows), rows.slice(4), await appeal(), [])).rejects.toThrow("rows_mismatch");
  });
});

const contribution = (change: Partial<Contribution> = {}): Contribution => ({ id: "harbour-fee", version: "v1", need: "Fictional harbour fees", sponsorId: "sponsor", maintainerId: "maintainer", backupMaintainerId: "backup", authorIds: ["author"], ownershipChain: ["author"], conflicts: [], supportUntil: "2028-01-01",
  artifact: { digest: hash("a"), signedBy: "author", signatureVerified: true, rebuildDigests: [hash("a"), hash("a")], format: "onnx", runsCode: false }, dependencies: [{ name: "numpy", version: "v2", sha256: hash("b"), licence: "BSD-3-Clause" }], observedDependencies: ["numpy"],
  datasetRights: [{ datasetId: "PRIVATE-set", decision: "permitted" }], resources: { memoryMb: 512, seconds: 30, network: false }, benchmark: { validatorId: "validator", artifactDigest: hash("a"), protocolId: "protocol-1", passed: true }, ...change });
const policy = { revision: "p1", licences: ["BSD-3-Clause", "MIT"], maximumMemoryMb: 1024, maximumSeconds: 60, catalogueHold: false };
const signoffs = (change: Partial<Signoff> = {}): Signoff[] => (["rights_reviewer", "validator", "release_authority"] as const).map((role, i) => ({ role, actorId: ["counsel", "validator", "release"][i]!, artifactDigest: hash("a"), decision: "accept", reason: "Checked", conditions: [], ...(i === 0 ? change : {}) }));
const admit = (c = contribution(), s = signoffs(), p = policy) => admitContribution(c, p, s, "2027-02-01");

describe("contribution admission", () => {
  it("accepts one exact artifact and keeps every reason", () => {
    expect(admit()).toMatchObject({ outcome: "accepted", reasons: [], artifactDigest: hash("a"), policyRevision: "p1" });
    expect(admit(contribution(), signoffs({ conditions: ["Annual review"] }))).toMatchObject({ outcome: "accepted_with_conditions", conditions: ["Annual review"] });
    expect(admit(contribution(), signoffs({ decision: "refuse", reason: "Chain of title is incomplete" }))).toMatchObject({ outcome: "refused", reasons: ["refused_by:rights_reviewer"], signoffs: [{ reason: "Chain of title is incomplete" }, {}, {}] });
  });

  const artifact = (change: object) => ({ artifact: { ...contribution().artifact, ...change } });
  it.each([
    [artifact({ signatureVerified: false }), ["signature_invalid"]], [artifact({ signedBy: "stranger" }), ["signature_invalid"]], [artifact({ rebuildDigests: [hash("a"), hash("c")] }), ["build_not_reproduced"]], [artifact({ rebuildDigests: [hash("a")] }), ["build_not_reproduced"]],
    [artifact({ format: "pickle" }), ["format_not_approved"]], [artifact({ runsCode: true }), ["code_execution"]], [{ observedDependencies: ["numpy", "leftpad"] }, ["dependency_undeclared:leftpad"]], [{ dependencies: [{ ...contribution().dependencies[0]!, licence: null }] }, ["licence_not_approved:numpy"]],
    [{ datasetRights: [{ datasetId: "d", decision: "unknown" }] }, ["dataset_not_permitted:d"]], [{ resources: { memoryMb: 512, seconds: 30, network: true } }, ["resource_limit"]], [{ backupMaintainerId: "maintainer" }, ["backup_maintainer_missing"]], [{ supportUntil: "2027-02-01" }, ["support_ended"]],
    [{ benchmark: null }, ["benchmark_missing"]], [{ benchmark: { ...contribution().benchmark!, validatorId: "author" } }, ["benchmark_not_independent"]],
    [artifact({ digest: hash("c"), rebuildDigests: [hash("c"), hash("c")] }), ["benchmark_missing", "signoff_missing:release_authority", "signoff_missing:rights_reviewer", "signoff_missing:validator"]],
  ] as [Partial<Contribution>, string[]][])("refuses %o", (change, reasons) => { expect(admit(contribution(change))).toMatchObject({ outcome: "refused", reasons }); });

  it("separates roles and respects the catalogue hold", () => {
    expect(admit(contribution(), signoffs({ actorId: "author" })).reasons).toEqual(["roles_not_separate"]);
    expect(admit(contribution(), signoffs({ actorId: "release" })).reasons).toEqual(["roles_not_separate"]);
    expect(admit(contribution(), signoffs(), { ...policy, catalogueHold: true }).reasons).toEqual(["catalogue_hold"]);
    expect(JSON.stringify(publicListing(contribution()))).not.toMatch(/PRIVATE|author|numpy/);
  });
});

describe("lifecycle", () => {
  const runs = [{ runId: "run-2", artifactDigest: hash("a"), at: "2027-02-02T00:00:00Z" }, { runId: "run-1", artifactDigest: hash("a"), at: "2027-02-01T00:00:00Z" }, { runId: "other", artifactDigest: hash("f"), at: "2027-02-01T00:00:00Z" }];
  const at = "2027-03-01T00:00:00Z", state = (events: object[], today = "2027-03-02") => lifecycle(contribution(), events, runs, today);
  it("rehearses a departure, a disputed licence, a recall and an end of support", () => {
    expect(state([])).toMatchObject({ state: "active", newInstalls: true, affectedRuns: [], supportNotice: null });
    expect(state([{ kind: "maintainer_left", at }])).toMatchObject({ state: "active", maintainerId: "backup", supportNotice: "Support for harbour-fee v1 has changed." });
    const dispute = { kind: "licence_disputed", at, reason: "Claimed by a former employer" };
    expect(state([dispute])).toMatchObject({ state: "disputed", newInstalls: false, newRuns: false, affectedRuns: ["run-1", "run-2"] });
    expect(state([dispute, { kind: "dispute_settled", at, decidedBy: "counsel" }])).toMatchObject({ state: "active", newInstalls: true });
    expect(state([{ kind: "recalled", at, reason: "Wrong sign" }])).toMatchObject({ state: "recalled", newInstalls: false, affectedRuns: ["run-1", "run-2"], historyRetained: true });
    expect(state([], "2028-01-01")).toMatchObject({ state: "retired", newInstalls: false, newRuns: true });
    expect(() => state([dispute, { kind: "retired", at: "2027-02-01T00:00:00Z" }])).toThrow("event_out_of_order");
    expect([supportPerRequest(90, 3), supportPerRequest(90, 0)]).toEqual([30, null]);
  });
});
