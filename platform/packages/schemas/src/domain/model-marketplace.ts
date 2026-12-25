/** Offline reference for #1540 and #1546: compare builds on matched blocks, decide appeals, and admit, recall or retire
 * a contributed build. A listing grants no data or execution rights, and nothing here is installed or paid. */
import { z } from "zod";
import { Digest, Id, Timestamp, digest, immutable } from "./common";

const Text = z.string().min(1).max(1000);
export const ProviderProfile = z.strictObject({ providerId: Id, version: z.number().int().positive(), coverage: Text, medianDelayHours: z.number().nonnegative(), revisionPolicy: Text, outagesLastYear: z.number().int().nonnegative(), permittedUses: z.array(Id), regions: z.array(Id).min(1), sponsored: z.boolean() });
export const DeveloperListing = z.strictObject({ developerId: Id, version: z.number().int().positive(), maintainerId: Id, buildDigest: Digest, intendedScope: Text, dependencies: z.array(Text), support: z.enum(["supported", "ending", "unsupported"]), sponsored: z.boolean(), selfDeclaredStatus: Text.nullable() });

/* ---------- Matched comparison (#1540) ---------- */

export const Observation = z.strictObject({
  blockId: Id, feedId: Id, feedRevision: Id, buildId: Id, attempt: z.number().int().positive(), runtime: Id, period: Id, universe: Id, target: Id, cutoff: Timestamp, outcomeClass: Id,
  status: z.enum(["completed", "failed"]), failureLayer: z.enum(["feed", "build", "runtime", "unknown"]).nullable(),
  /** Lower is better. Null when the attempt failed. */
  error: z.number().nonnegative().nullable(), latencyMs: z.number().int().nonnegative(), costMinor: z.number().int().nonnegative(),
}).refine(o => (o.status === "completed") === (o.error !== null) && (o.status === "failed") === (o.failureLayer !== null), "status, error and failure layer disagree");
export type Observation = z.infer<typeof Observation>;
const Plan = z.strictObject({ studyId: Id, feeds: z.tuple([Id, Id]), builds: z.tuple([Id, Id]), minimumBlocks: z.number().int().positive(), alpha: z.number().positive().max(0.2) });
export type StudyPlan = z.infer<typeof Plan>;

/** Exact two-sided sign test. Ties carry no direction and are left out. */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses;
  let term = 0.5 ** n, tail = 0;
  for (let k = 0; k <= Math.min(wins, losses); k++) { tail += term; term = term * (n - k) / (k + 1); }
  return n === 0 ? 1 : Math.min(1, 2 * tail);
}

export type Cohort = { feedId: string; buildId: string; attempts: number; failures: Record<"feed" | "build" | "runtime" | "unknown", number>; failureRate: number; meanError: number | null; meanLatencyMs: number; totalCostMinor: number };
export type Study = { plan: StudyPlan; inputDigest: string; blocks: number; cohorts: Cohort[]; paired: { feedId: string; firstWins: number; secondWins: number; ties: number; signTestP: number }[];
  ranking: { order: string[]; withheld: null } | { order: null; withheld: string[] }; supersedes: string | null };

/** Two feeds by two builds on the same blocks. A block counts once however often it was delivered. */
export async function compareBuilds(planInput: unknown, input: unknown, supersedes: string | null = null): Promise<Study> {
  const plan = Plan.parse(planInput), rows = z.array(Observation).parse(input), withheld = new Set<string>();
  if (rows.some(o => !plan.feeds.includes(o.feedId) || !plan.builds.includes(o.buildId))) throw new Error("outside_plan");
  if (plan.feeds[0] === plan.feeds[1] || plan.builds[0] === plan.builds[1]) throw new Error("plan_invalid");
  const id = (o: Observation) => `${o.blockId}|${o.feedId}|${o.buildId}`, results = new Map<string, Observation>();
  if (new Set(rows.map(o => `${id(o)}|${o.attempt}`)).size !== rows.length) throw new Error("attempt_duplicate");
  for (const o of rows.filter(r => r.status === "completed")) {
    const first = results.get(id(o));
    if (first && first.error !== o.error) throw new Error(`retry_changed_result:${id(o)}`);
    results.set(id(o), o);
  }
  if (["runtime", "period", "universe", "target"].some(f => new Set(rows.map(o => o[f as "runtime"])).size > 1)) withheld.add("conditions_differ");
  if (new Set(rows.map(o => o.outcomeClass)).size > 1) withheld.add("classes_differ");
  if (plan.feeds.some(f => new Set(rows.filter(o => o.feedId === f).map(o => o.feedRevision)).size > 1)) withheld.add("feed_revisions_mixed");
  const cell = (b: string, f: string, d: string) => results.get(`${b}|${f}|${d}`);
  const ids = [...new Set(rows.map(o => o.blockId))].sort();
  if (ids.some(b => new Set(rows.filter(o => o.blockId === b).map(o => o.cutoff)).size > 1)) withheld.add("cutoffs_differ");
  const complete = ids.filter(b => plan.feeds.every(f => plan.builds.every(d => cell(b, f, d))));
  if (complete.length < plan.minimumBlocks) withheld.add("too_few_blocks");
  const paired = plan.feeds.map(feedId => {
    const signs = complete.map(b => Math.sign(cell(b, feedId, plan.builds[0])!.error! - cell(b, feedId, plan.builds[1])!.error!));
    const firstWins = signs.filter(s => s < 0).length, secondWins = signs.filter(s => s > 0).length;
    return { feedId, firstWins, secondWins, ties: signs.length - firstWins - secondWins, signTestP: signTest(firstWins, secondWins) };
  });
  const direction = paired.map(p => Math.sign(p.firstWins - p.secondWins));
  if (direction[0] !== direction[1]) withheld.add("winner_changes_with_feed");
  if (paired.some(p => p.signTestP > plan.alpha)) withheld.add("difference_not_distinguishable");
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const cohorts = plan.feeds.flatMap(feedId => plan.builds.map((buildId): Cohort => {
    const own = rows.filter(o => o.feedId === feedId && o.buildId === buildId), failed = own.filter(o => o.status === "failed"), errors = complete.map(b => cell(b, feedId, buildId)!.error!);
    const failures = { feed: 0, build: 0, runtime: 0, unknown: 0 };
    failed.forEach(o => { failures[o.failureLayer!]++; });
    return { feedId, buildId, attempts: own.length, failures, failureRate: own.length ? failed.length / own.length : 0, meanError: errors.length ? mean(errors) : null, meanLatencyMs: own.length ? mean(own.map(o => o.latencyMs)) : 0, totalCostMinor: own.reduce((n, o) => n + o.costMinor, 0) };
  }));
  const ordered = [...rows].sort((a, b) => `${id(a)}|${a.attempt}` < `${id(b)}|${b.attempt}` ? -1 : 1);
  return immutable({ plan, inputDigest: await digest("matched-study", { plan, rows: ordered }), blocks: complete.length, cohorts, paired, supersedes,
    ranking: withheld.size ? { order: null, withheld: [...withheld].sort() } : { order: direction[0]! > 0 ? [...plan.builds] : [plan.builds[1], plan.builds[0]], withheld: null } }) as Study;
}

const Appeal = z.strictObject({ id: Id, studyDigest: Digest, filedBy: Id, blockIds: z.array(Id).min(1), ground: Text, evidenceDigest: Digest, deciderId: Id, deciderConflict: Text.nullable(), outcome: z.enum(["upheld", "refused"]), rationale: Text });
/** An upheld appeal produces a new study without the disputed blocks. The first study is unchanged. */
export async function decideAppeal(study: Study, rows: readonly Observation[], input: unknown, interestedParties: readonly string[]): Promise<{ appeal: z.infer<typeof Appeal>; study: Study }> {
  const appeal = Appeal.parse(input);
  if (appeal.studyDigest !== study.inputDigest) throw new Error("study_mismatch");
  if (appeal.deciderConflict !== null || appeal.deciderId === appeal.filedBy || interestedParties.includes(appeal.deciderId)) throw new Error("decision_not_independent");
  if (appeal.blockIds.some(b => !rows.some(o => o.blockId === b))) throw new Error("block_unknown");
  if ((await compareBuilds(study.plan, rows, study.supersedes)).inputDigest !== study.inputDigest) throw new Error("rows_mismatch");
  return { appeal, study: appeal.outcome === "refused" ? study : await compareBuilds(study.plan, rows.filter(o => !appeal.blockIds.includes(o.blockId)), study.inputDigest) };
}

/* ---------- Contributions (#1546) ---------- */

export const approvedFormats = ["onnx", "safetensors", "json_declaration"] as const;
export const Contribution = z.strictObject({
  id: Id, version: Id, need: Text, sponsorId: Id, maintainerId: Id, backupMaintainerId: Id, authorIds: z.array(Id).min(1), ownershipChain: z.array(Id).min(1), conflicts: z.array(Text), supportUntil: z.iso.date(),
  artifact: z.strictObject({ digest: Digest, signedBy: Id, signatureVerified: z.boolean(), rebuildDigests: z.array(Digest), format: z.string(), runsCode: z.boolean() }),
  dependencies: z.array(z.strictObject({ name: Text, version: Id, sha256: Digest, licence: Text.nullable() })), observedDependencies: z.array(Text),
  datasetRights: z.array(z.strictObject({ datasetId: Id, decision: z.enum(["permitted", "denied", "unknown"]) })),
  resources: z.strictObject({ memoryMb: z.number().int().positive(), seconds: z.number().int().positive(), network: z.boolean() }),
  benchmark: z.strictObject({ validatorId: Id, artifactDigest: Digest, protocolId: Id, passed: z.boolean() }).nullable(),
});
export type Contribution = z.infer<typeof Contribution>;
export const AdmissionPolicy = z.strictObject({ revision: Id, licences: z.array(Text), maximumMemoryMb: z.number().int().positive(), maximumSeconds: z.number().int().positive(), catalogueHold: z.boolean() });
const Signoff = z.strictObject({ role: z.enum(["rights_reviewer", "validator", "release_authority"]), actorId: Id, artifactDigest: Digest, decision: z.enum(["accept", "refuse"]), reason: Text, conditions: z.array(Text) });
export type Signoff = z.infer<typeof Signoff>;

/** Check the metadata before anything is installed. An accepted version is accepted for this artifact digest only. */
export function admitContribution(input: unknown, policyInput: unknown, signoffInput: unknown, today: string) {
  const c = Contribution.parse(input), policy = AdmissionPolicy.parse(policyInput), signoffs = z.array(Signoff).parse(signoffInput), a = c.artifact, reasons: string[] = [];
  z.iso.date().parse(today);
  if (policy.catalogueHold) reasons.push("catalogue_hold");
  if (!a.signatureVerified || !c.authorIds.concat(c.maintainerId).includes(a.signedBy)) reasons.push("signature_invalid");
  if (a.rebuildDigests.length < 2 || a.rebuildDigests.some(d => d !== a.digest)) reasons.push("build_not_reproduced");
  if (!(approvedFormats as readonly string[]).includes(a.format)) reasons.push("format_not_approved");
  if (a.runsCode) reasons.push("code_execution");
  for (const name of c.observedDependencies) if (!c.dependencies.some(d => d.name === name)) reasons.push(`dependency_undeclared:${name}`);
  for (const d of c.dependencies) if (d.licence === null || !policy.licences.includes(d.licence)) reasons.push(`licence_not_approved:${d.name}`);
  for (const d of c.datasetRights) if (d.decision !== "permitted") reasons.push(`dataset_not_permitted:${d.datasetId}`);
  if (c.resources.memoryMb > policy.maximumMemoryMb || c.resources.seconds > policy.maximumSeconds || c.resources.network) reasons.push("resource_limit");
  if (c.backupMaintainerId === c.maintainerId) reasons.push("backup_maintainer_missing");
  if (c.supportUntil <= today) reasons.push("support_ended");
  if (!c.benchmark || !c.benchmark.passed || c.benchmark.artifactDigest !== a.digest) reasons.push("benchmark_missing");
  const insiders = new Set([...c.authorIds, c.maintainerId, c.sponsorId]), people = signoffs.map(s => s.actorId);
  if (c.benchmark && insiders.has(c.benchmark.validatorId)) reasons.push("benchmark_not_independent");
  if (people.some(p => insiders.has(p)) || new Set(people).size !== people.length) reasons.push("roles_not_separate");
  for (const role of ["rights_reviewer", "validator", "release_authority"] as const) {
    const own = signoffs.filter(s => s.role === role && s.artifactDigest === a.digest);
    if (own.length !== 1) reasons.push(`signoff_missing:${role}`); else if (own[0]!.decision === "refuse") reasons.push(`refused_by:${role}`);
  }
  const conditions = signoffs.flatMap(s => s.conditions);
  return { contributionId: c.id, version: c.version, artifactDigest: a.digest, policyRevision: policy.revision, outcome: reasons.length ? "refused" as const : conditions.length ? "accepted_with_conditions" as const : "accepted" as const, reasons: reasons.sort(), conditions,
    signoffs: signoffs.map(({ role, decision, reason }) => ({ role, decision, reason })) };
}
/** The public listing. It names no dataset, agreement, person or dependency. */
export const publicListing = (c: Contribution) => ({ id: c.id, version: c.version, need: c.need, supportUntil: c.supportUntil, format: c.artifact.format });

const LifecycleEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("maintainer_left"), at: Timestamp }), z.strictObject({ kind: z.literal("licence_disputed"), at: Timestamp, reason: Text }),
  z.strictObject({ kind: z.literal("dispute_settled"), at: Timestamp, decidedBy: Id }), z.strictObject({ kind: z.literal("recalled"), at: Timestamp, reason: Text }), z.strictObject({ kind: z.literal("retired"), at: Timestamp }),
]);
/** What may still happen with an admitted build, and which runs used it. History is kept in every state. */
export function lifecycle(c: Contribution, eventInput: unknown, runs: readonly { runId: string; artifactDigest: string; at: string }[], today: string) {
  const events = z.array(LifecycleEvent).parse(eventInput), has = (kind: string) => events.some(e => e.kind === kind), kinds: string[] = events.map(e => e.kind), last = (kind: string) => kinds.lastIndexOf(kind);
  if (events.some((e, i) => i > 0 && Date.parse(e.at) < Date.parse(events[i - 1]!.at))) throw new Error("event_out_of_order");
  const disputed = last("licence_disputed") > last("dispute_settled"), stopped = has("recalled") || disputed, ended = has("retired") || c.supportUntil <= today;
  const affected = runs.filter(r => r.artifactDigest === c.artifact.digest).map(r => r.runId).sort();
  return { state: has("recalled") ? "recalled" as const : disputed ? "disputed" as const : ended ? "retired" as const : "active" as const, newInstalls: !stopped && !ended, newRuns: !stopped,
    affectedRuns: stopped ? affected : [], historyRetained: true as const, maintainerId: has("maintainer_left") ? c.backupMaintainerId : c.maintainerId,
    supportNotice: stopped || ended || has("maintainer_left") ? `Support for ${c.id} ${c.version} has changed.` : null };
}
/** Support effort for each request that asked for the capability. Unknown demand gives no ratio. */
export const supportPerRequest = (minutes: number, requests: number) => requests > 0 && minutes >= 0 ? minutes / requests : null;
