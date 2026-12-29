// #1543: the model-use register on PostgreSQL, through the application role without BYPASSRLS. Synthetic data only.
// scripts/test-model-use.sh runs this file, restarts the server and runs model-use-restart.test.ts on what it left.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ModelVersion } from "../../schemas/src/domain/models.js";
import { createApp } from "../../../apps/api/src/index.js";
import { valuationAvailability } from "../../../apps/api/src/valuation-runs.js";
import type { ValuationProducers } from "../../../apps/api/src/valuation-producer.js";
import { Presented, Use, Uses } from "../../../apps/web/src/lib/m8/model-uses.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import {
  activationsAs, admitVersion, definitionOf, hash, INSURER, LENDER, observation, personId, predictiveThresholds, PROJECT, provision, reconciliationThresholds,
  scopeOf, principal, strategyThresholds, testClock, useRequest, usesAs, type Overrides, type Person,
} from "./model-use-fixture.js";

const url = process.env.TEST_MODEL_USE_DATABASE_URL;
const LENDING = "Rank synthetic loan applications for manual review", PRICING = "Estimate synthetic claim frequency";
const lender = scopeOf(LENDER), insurer = scopeOf(INSURER);
const reason = (value: Promise<unknown>) => value.then(() => "accepted", error => (error as { reason?: string }).reason ?? (error as Error).message);

describe.skipIf(!url)("model-use register on PostgreSQL", () => {
  let admin: postgres.Sql, repository: Repository, other: Repository;
  const clock = testClock();
  const as = (person: Person, organizationId = LENDER, repo = repository) => usesAs(repo, clock, organizationId, person);
  const scope = (organizationId: string) => organizationId === LENDER ? lender : insurer;
  const thresholds: Record<string, string> = {};

  const validity = (days = 30) => ({ evidenceExpiresAt: clock.at(days * 24), nextReviewAt: clock.at(days * 12), statement: "Synthetic decision" });
  async function observe(useId: string, overrides: Overrides = {}, organizationId = LENDER) {
    clock.advance(3);
    return as("monitor", organizationId).observe(scope(organizationId), useId, randomUUID(), observation(clock, overrides));
  }
  async function validate(useId: string, organizationId = LENDER, days = 30) {
    const { observationId, outcome } = await observe(useId, {}, organizationId);
    expect(outcome).toBe("within_thresholds");
    return as("validator", organizationId).validate(scope(organizationId), useId, { observationId, ...validity(days) });
  }
  /** Admit a version, register a use of it and validate that use. */
  async function liveUse(versionId: string, options: Parameters<typeof useRequest>[4] & { set?: string; days?: number } = {}) {
    const { set = "predictive", days, ...overrides } = options;
    const version = await admitVersion(repository, LENDER, versionId, [LENDING, PRICING]);
    const use = await as("developer").register(lender, `${versionId}-use`, useRequest(LENDER, versionId, thresholds[set]!, [LENDING], overrides));
    await validate(use.useId, LENDER, days);
    return { ...version, useId: use.useId };
  }
  const schedule = (use: { useId: string; receiptId: string }, claim: string, hours = 0, organizationId = LENDER) => as("admin", organizationId)
    .scheduleRelease(scope(organizationId), use.useId, randomUUID(), { receiptId: use.receiptId, claim, scheduledFor: clock.at(hours) });
  async function publish(use: { useId: string; receiptId: string }, claim: string, organizationId = LENDER) {
    const { releaseId } = await schedule(use, claim, 0, organizationId);
    expect(await as("admin", organizationId).release(scope(organizationId), releaseId)).toMatchObject({ status: "released" });
    return releaseId;
  }
  const present = (useId: string, requestedUse = LENDING, person: Person = "viewer", organizationId = LENDER) =>
    as(person, organizationId).present(scope(organizationId), useId, { requestedUse });
  const detail = async (useId: string, organizationId = LENDER) => (await as("owner", organizationId).inspect(scope(organizationId), useId)).detail!;

  beforeAll(async () => {
    admin = postgres(url!, { max: 2, onnotice: () => {} });
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
    await provision(admin);
    // Two pools stand for two API processes. Both connect as the application role.
    process.env.PGUSER = DATABASE_ROLES.application;
    repository = postgresRepository(url!); other = postgresRepository(url!);
    for (const [name, set] of [["predictive", predictiveThresholds], ["strategy", strategyThresholds], ["reconciliation", reconciliationThresholds]] as const) {
      thresholds[name] = (await as("developer").registerThresholds(lender, set)).thresholdSetId;
    }
    thresholds.insurer = (await as("developer", INSURER).registerThresholds(insurer, predictiveThresholds)).thresholdSetId;
  }, 120_000);
  afterAll(async () => {
    if (process.env.TEST_MODEL_USE_HANDOFF) writeFileSync(process.env.TEST_MODEL_USE_HANDOFF, JSON.stringify(handoff));
    await Promise.all([repository?.close(), other?.close(), admin?.end()]);
  });
  const handoff: Record<string, unknown> = {};

  it("runs as an application role that cannot bypass row-level security", async () => {
    const app = postgres(url!, { max: 1 });
    try {
      expect(await app`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`)
        .toEqual([{ name: "gefi_app", rolsuper: false, rolbypassrls: false }]);
    } finally { await app.end(); }
  });

  it("records the people, limits, exceptions, dependencies and review dates of a use and flags out-of-scope use without restricted details", async () => {
    await admitVersion(repository, LENDER, "recorded", [LENDING]);
    const request = useRequest(LENDER, "recorded", thresholds.predictive!, [LENDING], {
      exceptions: [{ id: "short-history", statement: "Two synthetic years only", approvedBy: personId(LENDER, "owner"), expiresAt: clock.at(24 * 300) }] });
    const register = (key: string, change: object = {}) => as("developer").register(lender, key, { ...request, ...change });
    expect(await reason(register("not-activated", { approvedUses: [PRICING] }))).toBe("use_outside_activation");
    expect(await reason(register("self-validated", { validator: personId(LENDER, "developer") }))).toBe("validator_not_independent");
    expect(await reason(register("stranger", { decisionOwner: personId(INSURER, "owner") }))).toBe("person_not_a_member");
    const use = await register("recorded");
    expect(use).toMatchObject({ status: "pending_validation", detail: { validatedAt: null } });
    expect((await register("recorded")).useId).toBe(use.useId);
    expect(await reason(register("recorded", { approvedUses: [LENDING, "x"] }))).toBe("idempotency_conflict");
    expect(await present(use.useId)).toEqual({ status: "withheld", reason: "pending_validation" });

    const { observationId } = await observe(use.useId);
    expect(await reason(as("second").validate(lender, use.useId, { observationId, ...validity() }))).toBe("named_validator_required");
    expect(await reason(as("validator").validate(lender, use.useId, { observationId, ...validity(), evidenceExpiresAt: clock.at(-1) }))).toBe("validity_dates_invalid");
    const dates = validity();
    const validated = await as("validator").validate(lender, use.useId, { observationId, ...dates });
    expect(validated).toMatchObject({ status: "active", evidenceExpiresAt: dates.evidenceExpiresAt, detail: {
      validatedBy: personId(LENDER, "validator"), validatedAt: expect.any(String), nextReviewAt: dates.nextReviewAt, reviewOverdue: false,
      record: { materiality: request.materiality, restrictions: request.restrictions, decisionOwner: personId(LENDER, "owner"),
        developer: personId(LENDER, "developer"), validator: personId(LENDER, "validator"), exceptions: request.exceptions, dependencies: request.dependencies } } });

    const flagged = await present(use.useId, "Set synthetic retail prices");
    expect(flagged).toEqual({ status: "out_of_scope", flagId: expect.any(String) });
    expect(await present(use.useId, "Set synthetic retail prices")).toEqual(flagged);
    // The viewer sees that something was flagged. The restriction, the people and the approved scope stay hidden.
    const seen = await as("viewer").inspect(lender, use.useId);
    expect(seen).toMatchObject({ status: "active", outOfScopeFlags: 1, detail: null });
    // The screen reads exactly what the register sends.
    const sent = (value: unknown) => JSON.parse(JSON.stringify(value));
    Uses.parse(sent({ uses: await as("viewer").list(lender) }));
    for (const value of [seen, await as("risk").inspect(lender, use.useId)]) Use.parse(sent(value));
    Presented.parse(sent(flagged));
    const disclosed = JSON.stringify([flagged, seen, await as("viewer").list(lender)]);
    for (const secret of ["RESTRICTED", LENDING, "Two synthetic years", personId(LENDER, "owner"), personId(LENDER, "validator")]) expect(disclosed).not.toContain(secret);
    expect((await detail(use.useId)).history).toContainEqual(expect.objectContaining({ eventId: (flagged as { flagId: string }).flagId, kind: "out_of_scope",
      actorId: personId(LENDER, "viewer"), body: { requestedUse: "Set synthetic retail prices" } }));
  });

  it("registers thresholds per class before observations and separates absent labels, small samples, stale inputs and deterioration", async () => {
    const again = await as("risk").registerThresholds(lender, predictiveThresholds);
    expect(again).toMatchObject({ thresholdSetId: thresholds.predictive, setVersion: 1 });
    await admitVersion(repository, LENDER, "outcomes", [LENDING]);
    const { useId } = await as("developer").register(lender, "outcomes", useRequest(LENDER, "outcomes", thresholds.predictive!, [LENDING]));
    const early = { ...observation(clock), window: { from: new Date(Date.now() - 48 * 3_600_000).toISOString(), to: clock.at(0) } };
    expect(await reason(as("monitor").observe(lender, useId, "early", early))).toBe("thresholds_registered_after_observation");

    const outcomes: Record<string, string> = {};
    for (const [name, overrides] of Object.entries({
      absent: { labelCount: 0 }, fewLabels: { labelCount: 49 }, fewRows: { sampleSize: 99 }, stale: { asOf: clock.at(-100) },
      deteriorated: { metrics: { "relative-error": "0.90001" } }, atLimit: { metrics: { "relative-error": "0.9" } },
    } satisfies Record<string, Overrides>)) outcomes[name] = (await observe(useId, overrides)).outcome;
    expect(outcomes).toEqual({ absent: "labels_absent", fewLabels: "insufficient_sample", fewRows: "insufficient_sample", stale: "stale_inputs",
      deteriorated: "deteriorated", atLimit: "within_thresholds" });
    // None of the four can support a validation, and each refusal names its own reason.
    for (const [overrides, refusal] of [[{ labelCount: 0 }, "evidence_labels_absent"], [{ sampleSize: 1 }, "evidence_insufficient_sample"],
      [{ asOf: clock.at(-100) }, "evidence_stale_inputs"], [{ metrics: { "relative-error": "2" } }, "evidence_deteriorated"]] as const) {
      const { observationId } = await observe(useId, overrides);
      expect(await reason(as("validator").validate(lender, useId, { observationId, ...validity() }))).toBe(refusal);
    }
    expect((await detail(useId)).observations).toHaveLength(10);
  });

  it("gives an arithmetic reconciliation no predictive approval", async () => {
    const version = await admitVersion(repository, LENDER, "reconciler", [LENDING], "deterministic");
    const register = (key: string, claim: "arithmetic" | "predictive", set: string, capability: "deterministic" | "prediction" = "deterministic") => as("developer").register(lender, key,
      useRequest(LENDER, "reconciler", thresholds[set]!, [LENDING], { claim, capability }));
    expect(await reason(register("a", "predictive", "reconciliation"))).toBe("claim_not_supported");
    expect(await reason(register("b", "predictive", "predictive"))).toBe("claim_not_supported");
    expect(await reason(register("c", "predictive", "predictive", "prediction"))).toBe("activation_unavailable");
    const { useId } = await register("d", "arithmetic", "reconciliation");
    const exact = await observe(useId, { labelCount: 0, metrics: { residual: "0" } });
    expect(exact.outcome).toBe("within_thresholds");
    await as("validator").validate(lender, useId, { observationId: exact.observationId, ...validity() });
    await publish({ useId, receiptId: version.receiptId }, "Synthetic balances reconcile exactly");
    expect(await present(useId)).toMatchObject({ status: "current", valueKind: "calculated" });

    // Under predictive thresholds an exact residual is not evidence of prediction.
    await admitVersion(repository, LENDER, "only-arithmetic", [LENDING]);
    const predictive = await as("developer").register(lender, "only-arithmetic", useRequest(LENDER, "only-arithmetic", thresholds.predictive!, [LENDING]));
    const residual = await observe(predictive.useId, { metrics: { "relative-error": undefined, "coverage-gap": undefined, "population-shift": undefined,
      "override-rate": undefined, "interval-width": undefined, residual: "0" } });
    expect(residual).toMatchObject({ outcome: "inconclusive" });
    expect(await reason(as("validator").validate(lender, predictive.useId, { observationId: residual.observationId, ...validity() }))).toBe("evidence_inconclusive");
  });

  it("opens a traceable case for delayed labels, distribution shift, a revised feed and a breached loss limit and shows a fallback or nothing", async () => {
    const fallback = await liveUse("fallback");
    await publish(fallback, "Synthetic fallback ranking");
    const interventions: [string, string, Overrides, boolean, Record<string, unknown>][] = [
      ["delayed-labels", "labels_delayed", { labelCount: 0 }, true, { dueAt: expect.any(String) }],
      ["distribution-shift", "distribution_shift", { metrics: { "population-shift": "0.31" } }, false, { metricId: "population-shift", observed: "0.31", limit: "0.2" }],
      ["revised-feed", "revised_feed", { baselineSha256: hash("restated feed") }, true, { registeredSha256: hash("baseline feed"), observedSha256: hash("restated feed") }],
      ["loss-limit", "loss_limit_breached", { metrics: { "realized-loss": "1000001" } }, false, { observed: "1000001", limit: "1000000", unit: "usd_minor" }],
    ];
    for (const [versionId, kind, overrides, hasFallback, trace] of interventions) {
      const use = await liveUse(versionId, { set: kind === "loss_limit_breached" ? "strategy" : "predictive", fallbackUseId: hasFallback ? fallback.useId : null });
      await publish(use, `Synthetic ${versionId} result`);
      expect(await present(use.useId)).toMatchObject({ status: "current", claim: `Synthetic ${versionId} result`, valueKind: "estimated", provenance: { versionId } });
      let observed = await observe(use.useId, overrides);
      if (kind === "labels_delayed") {
        // Not late yet: the absence is recorded and nothing is suspended. Then the delay runs out with nobody watching.
        expect(observed).toMatchObject({ outcome: "labels_absent", caseId: null });
        expect(await present(use.useId)).toMatchObject({ status: "current" });
        clock.advance(73);
        await present(use.useId);
      } else {
        expect(observed.caseId).not.toBeNull();
      }
      const seen = await detail(use.useId), opened = seen.history.find(event => event.kind === "suspended")!;
      observed = { ...observed, caseId: opened.eventId };
      expect(opened).toMatchObject({ caseId: opened.eventId, observationId: kind === "labels_delayed" ? null : observed.observationId,
        body: { relation: "origin", originUseId: use.useId, triggers: [{ kind, detail: trace }] } });
      const shown = await present(use.useId);
      if (hasFallback) expect(shown).toMatchObject({ status: "fallback", reason: "suspended", replacedUseId: use.useId, claim: "Synthetic fallback ranking",
        provenance: { useId: fallback.useId, versionId: "fallback", artifactSha256: expect.stringMatching(/^[0-9a-f]{64}$/), observationId: expect.any(String) } });
      else expect(shown).toEqual({ status: "withheld", reason: "suspended" });
      expect(await reason(schedule(use, "New result while suspended"))).toBe("use_not_active");
    }
    // A fallback that is itself suspended is no fallback.
    await as("risk").suspend(lender, fallback.useId, { reason: "Synthetic withdrawal" });
    const replaced = (await as("owner").list(lender)).find(row => row.versionId === "revised-feed")!;
    expect(await present(replaced.useId)).toEqual({ status: "withheld", reason: "suspended" });
  });

  it("invalidates every waiting release of a suspended version and its dependents and keeps released history and dissent", async () => {
    const main = await liveUse("scheduled");
    const sibling = await as("developer").register(lender, "scheduled-sibling", useRequest(LENDER, "scheduled", thresholds.predictive!, [PRICING]));
    await validate(sibling.useId);
    const dependent = await liveUse("dependent", { dependencies: { upstreamUseIds: [main.useId], downstream: [] } });
    const unrelated = await liveUse("unrelated");
    const released = await publish(main, "Released before the fault");
    await as("second").dissent(lender, main.useId, { statement: "Synthetic objection: the window is too short" });
    expect(await present(main.useId)).toMatchObject({ provenance: { dissentCount: 1 } });
    const waiting = { main: await schedule(main, "Waiting", 24), sibling: await schedule({ useId: sibling.useId, receiptId: main.receiptId }, "Waiting", 24),
      dependent: await schedule(dependent, "Waiting", 24), unrelated: await schedule(unrelated, "Waiting", 24) };
    expect(await reason(as("admin").release(lender, waiting.main.releaseId))).toBe("release_not_due");
    const before = await detail(main.useId);

    const { caseId } = await observe(main.useId, { metrics: { "population-shift": "0.5" } });
    clock.advance(25);
    for (const [name, status] of [["main", "invalidated"], ["sibling", "invalidated"], ["dependent", "invalidated"], ["unrelated", "released"]] as const) {
      expect(await as("admin").release(lender, waiting[name].releaseId)).toMatchObject({ status });
    }
    for (const [useId, relation] of [[sibling.useId, "same_version"], [dependent.useId, "depends_on"]] as const) {
      expect((await detail(useId)).history.at(-1)).toMatchObject({ kind: "suspended", actorId: null, body: { relation, originUseId: main.useId, originCaseId: caseId } });
    }
    const after = await detail(main.useId);
    expect(after.history.slice(0, before.history.length)).toEqual(before.history);
    expect(after.history).toContainEqual(expect.objectContaining({ kind: "dissent", actorId: personId(LENDER, "second") }));
    expect(after.releases.map(row => [row.releaseId, row.status])).toEqual([[released, "released"], [waiting.main.releaseId, "invalidated"]]);
    expect(after.observations.slice(0, before.observations.length)).toEqual(before.observations);
    Object.assign(handoff, { suspended: main.useId, sibling: sibling.useId, dependent: dependent.useId, caseId, detail: after, waiting: waiting.main.releaseId });
  });

  it("reinstates only after remediation, new evidence and a separate validator", async () => {
    const use = await liveUse("repaired");
    const old = (await detail(use.useId)).observations.at(-1)!.observationId;
    const waiting = await schedule(use, "Waiting", 1);
    await observe(use.useId, { baselineSha256: hash("restated feed") });
    const reinstate = (person: Person, observationId: string) => as(person).reinstate(lender, use.useId, { observationId, ...validity() });
    expect(await reason(as("validator").validate(lender, use.useId, { observationId: old, ...validity() }))).toBe("reinstatement_required");
    expect(await reason(reinstate("second", old))).toBe("remediation_required");
    // The restated feed still differs from the registered one until a remediation accepts it.
    const unremediated = await observe(use.useId, { baselineSha256: hash("restated feed") });
    expect(unremediated).toMatchObject({ outcome: "revised_inputs", caseId: expect.any(String) });
    await as("risk").remediate(lender, use.useId, { statement: "Synthetic: restated history reviewed and refitted", sourceBaselines: [{ id: "feed", sha256: hash("restated feed") }] });
    expect(await reason(reinstate("second", old))).toBe("new_evidence_required");
    const failed = await observe(use.useId, { baselineSha256: hash("restated feed"), metrics: { "relative-error": "1.5" } });
    expect(await reason(reinstate("second", failed.observationId))).toBe("remediation_required");
    await as("risk").remediate(lender, use.useId, { statement: "Synthetic: error term corrected", sourceBaselines: [] });
    const fresh = await observe(use.useId, { baselineSha256: hash("restated feed") });
    expect(fresh.outcome).toBe("within_thresholds");
    for (const person of ["developer", "owner", "validator", "risk", "monitor"] as const) {
      expect([person, await reason(reinstate(person, fresh.observationId))]).toEqual([person, "separate_validator_required"]);
    }
    const reinstated = await reinstate("second", fresh.observationId);
    expect(reinstated).toMatchObject({ status: "active", detail: { validatedBy: personId(LENDER, "second") } });
    expect(reinstated.detail!.history.map(event => event.kind)).toEqual(["validated", "suspended", "trigger_added", "remediated", "trigger_added", "remediated", "reinstated"]);
    // Reinstatement revives no release: the result has to be scheduled again.
    clock.advance(2);
    expect(await as("admin").release(lender, waiting.releaseId)).toMatchObject({ status: "invalidated" });
    await publish(use, "Scheduled again");
    expect(await present(use.useId)).toMatchObject({ status: "current", claim: "Scheduled again" });
  });

  it("suspends a claim whose evidence or exception has expired or whose activation was revoked", async () => {
    const expiring = await liveUse("expiring", { days: 2 });
    await publish(expiring, "Valid for two days");
    const waiting = await schedule(expiring, "Too late", 72);
    const excepted = await liveUse("excepted", { exceptions: [{ id: "waiver", statement: "Synthetic waiver", approvedBy: personId(LENDER, "owner"), expiresAt: clock.at(60) }] });
    const revoked = await liveUse("revoked");
    await publish(revoked, "Before revocation");
    clock.advance(73);
    // The refused write still keeps the suspension that time made due.
    expect(await reason(schedule(expiring, "After expiry"))).toBe("use_not_active");
    const stored = await admin`select kind, actor_id from domain_model_use_events where use_id = ${expiring.useId} order by sequence`;
    expect(stored.at(-1)).toEqual({ kind: "suspended", actor_id: null });
    expect(await present(expiring.useId)).toEqual({ status: "withheld", reason: "suspended" });
    expect(await as("admin").release(lender, waiting.releaseId)).toMatchObject({ status: "invalidated" });
    expect((await detail(expiring.useId)).history.at(-1)!.body).toMatchObject({ triggers: [{ kind: "evidence_expired" }, { kind: "review_missed" }] });
    expect((await detail(excepted.useId)).history.at(-1)!.body).toMatchObject({ triggers: [{ kind: "exception_expired", detail: { exceptionId: "waiver" } }] });

    await activationsAs(repository, LENDER).revoke(lender, "revoked", revoked.activation.activationId, { reason: "Synthetic revocation" });
    expect(await present(revoked.useId)).toEqual({ status: "withheld", reason: "suspended" });
    expect((await detail(revoked.useId)).history.at(-1)!.body).toMatchObject({ triggers: [{ kind: "activation_inactive", detail: { reason: "activation_revoked" } }] });
    await as("risk").remediate(lender, revoked.useId, { statement: "Synthetic", sourceBaselines: [] });
    const { observationId } = await observe(revoked.useId);
    const reinstate = () => as("second").reinstate(lender, revoked.useId, { observationId, ...validity() });
    expect(await reason(reinstate())).toBe("activation_unavailable");
    const renewed = await revoked.activate("renewed");
    expect((await reinstate()).detail!.history.at(-1)!.body).toMatchObject({ activationId: renewed.activationId });

    // Renewal before expiry needs evidence of its own.
    const renewal = { observationId, ...validity(60) };
    expect(await reason(as("validator").validate(lender, revoked.useId, renewal))).toBe("evidence_already_used");
    await validate(revoked.useId, LENDER, 60);
  });

  it("starts no new run of a version that the register has suspended, or whose approved uses have all lapsed", async () => {
    // The names of three versions that the valuation API runs, on the synthetic build of this file.
    const [faulty, dated, spare] = ["liquidation-1_0_0", "real-options-1_0_0", "spin-off-1_0_0"];
    const run = (versionId: string, organizationId = LENDER) => repository.transaction(organizationId, async state => {
      const { projectId, tenantId } = scope(organizationId);
      const row = state.registryModelVersions.find(item => item.projectId === projectId && item.organizationId === tenantId && item.id.endsWith(`:${versionId}`))!;
      const version = ModelVersion.parse(row.body);
      const producers = new Map([[versionId, { definitionId: version.definitionId, tag: version.version, configuration: version.configuration, engine: version.engine }]]);
      const answer = await valuationAvailability(state, scope(organizationId), version, definitionOf(version.definitionId), producers as unknown as ValuationProducers, clock.now());
      return answer.status === "blocked" ? answer.reason : answer.status;
    });
    const deterministic = { capability: "deterministic", claim: "arithmetic", set: "reconciliation" } as const;
    const register = async (versionId: string, key: string, days?: number) => {
      const use = await as("developer").register(lender, key, useRequest(LENDER, versionId, thresholds.reconciliation!, [LENDING], { capability: "deterministic", claim: "arithmetic" }));
      expect(await run(versionId)).toBe("available"); // Nobody has validated this use yet, so it decides nothing.
      await check(use.useId, days);
      return use.useId;
    };
    const steady = { labelCount: 0, metrics: { "relative-error": undefined, "coverage-gap": undefined, "population-shift": undefined, "override-rate": undefined,
      "interval-width": undefined, "realized-loss": undefined, residual: "0" } };
    const check = async (useId: string, days?: number) => {
      const { observationId, outcome } = await observe(useId, steady);
      expect(outcome).toBe("within_thresholds");
      await as("validator").validate(lender, useId, { observationId, ...validity(days) });
    };
    for (const versionId of [faulty, dated, spare]) await admitVersion(repository, LENDER, versionId, [LENDING], deterministic.capability);
    await admitVersion(repository, INSURER, faulty, [PRICING], "deterministic");
    const main = await register(faulty, "run-gate-main"), short = await register(dated, "run-gate-short", 4);
    expect([await run(faulty), await run(dated), await run(spare)]).toEqual(["available", "available", "available"]);

    // A fault of the version stops its runs here, not those of another version or of the other institution.
    await as("risk").suspend(lender, main, { reason: "Synthetic finding" });
    expect([await run(faulty), await run(spare), await run(faulty, INSURER)]).toEqual(["model_version_suspended", "available", "available"]);
    await as("risk").remediate(lender, main, { statement: "Synthetic correction", sourceBaselines: [] });
    expect(await run(faulty)).toBe("model_version_suspended");
    const { observationId } = await observe(main, steady);
    await as("second").reinstate(lender, main, { observationId, ...validity() });
    expect(await run(faulty)).toBe("available");

    // The review date passes and nobody opens the register: the run is refused all the same. Another current use is enough.
    const long = await register(dated, "run-gate-long");
    clock.advance(49);
    expect(await run(dated)).toBe("available");
    await as("viewer").present(lender, short, { requestedUse: LENDING });
    expect((await detail(short)).history.at(-1)).toMatchObject({ kind: "suspended", body: { triggers: [{ kind: "review_missed" }] } });
    expect(await run(dated)).toBe("available");
    clock.advance(24 * 14);
    expect((await admin`select count(*)::int as n from domain_model_use_events where use_id = ${long} and kind = 'suspended'`)[0]!.n).toBe(0);
    expect([await run(dated), await run(spare)]).toEqual(["model_use_not_current", "available"]);
  });

  it("suspends one use on its review date, keeps other uses of the version and needs a new reviewer to bring it back", async () => {
    const use = await liveUse("late-review", { days: 4 });
    const request = useRequest(LENDER, "late-review", thresholds.predictive!, [PRICING]);
    const other = await as("developer").register(lender, "late-review-other", request);
    await validate(other.useId, LENDER, 30);
    await publish(use, "Before the review date");
    const due = (await detail(use.useId)).nextReviewAt!, hours = (Date.parse(due) - clock.now().getTime()) / 3_600_000;
    clock.advance(hours - 1);
    expect(await present(use.useId)).toMatchObject({ status: "current", claim: "Before the review date" });
    clock.advance(1);
    expect(await present(use.useId)).toEqual({ status: "withheld", reason: "suspended" });
    const late = await detail(use.useId);
    expect(late.reviewOverdue).toBe(true);
    expect(late.history.at(-1)).toMatchObject({ kind: "suspended", actorId: null, body: { relation: "origin", triggers: [{ kind: "review_missed", detail: { dueAt: due } }] } });
    // A missed date says nothing about the version, so its other use keeps its own claim.
    expect((await detail(other.useId)).history.at(-1)!.kind).toBe("validated");

    const { observationId } = await observe(use.useId);
    expect(await reason(as("validator").validate(lender, use.useId, { observationId, ...validity() }))).toBe("reinstatement_required");
    await as("risk").remediate(lender, use.useId, { statement: "Synthetic late review", sourceBaselines: [] });
    const { observationId: fresh } = await observe(use.useId);
    const reinstate = (person: Person) => as(person).reinstate(lender, use.useId, { observationId: fresh, ...validity() });
    expect(await reason(reinstate("validator"))).toBe("separate_validator_required");
    expect((await reinstate("second")).status).toBe("active");
  });

  it("keeps two institutions that use the same build for different purposes apart", async () => {
    const lending = await liveUse("shared-build");
    const version = await admitVersion(repository, INSURER, "shared-build", [PRICING]);
    const { useId } = await as("developer", INSURER).register(insurer, "shared-build", useRequest(INSURER, "shared-build", thresholds.insurer!, [PRICING]));
    const pricing = { useId, receiptId: version.receiptId };
    await validate(useId, INSURER);
    await publish(lending, "Lender claim");
    await publish(pricing, "Insurer claim", INSURER);
    const lenderClaim = await present(lending.useId), insurerClaim = await present(useId, PRICING, "viewer", INSURER);
    expect((lenderClaim as { provenance: { engineSha256: string } }).provenance.engineSha256)
      .toBe((insurerClaim as { provenance: { engineSha256: string } }).provenance.engineSha256);
    const waiting = await schedule(pricing, "Insurer next", 1, INSURER);
    const before = [await detail(useId, INSURER), await as("owner", INSURER).list(insurer)];

    await observe(lending.useId, { metrics: { "population-shift": "0.9" } });
    expect(await present(lending.useId)).toEqual({ status: "withheld", reason: "suspended" });
    expect([await detail(useId, INSURER), await as("owner", INSURER).list(insurer)]).toEqual(before);
    expect(await present(useId, PRICING, "viewer", INSURER)).toEqual(insurerClaim);
    clock.advance(2);
    expect(await as("admin", INSURER).release(insurer, waiting.releaseId)).toMatchObject({ status: "released" });
    // The other institution's use answers exactly like one that does not exist, in either scope.
    for (const id of [lending.useId, randomUUID()]) expect(await reason(as("owner", INSURER).inspect(insurer, id))).toBe("not_found");
    expect(await reason(as("owner", INSURER).inspect(lender, lending.useId))).toBe("not_found");
    expect(await reason(as("risk", INSURER).suspend(insurer, lending.useId, { reason: "x" }))).toBe("not_found");
    // Purposes do not cross either: the lender's purpose is out of scope for the insurer.
    expect(await present(useId, LENDING, "viewer", INSURER)).toMatchObject({ status: "out_of_scope" });
    expect(JSON.stringify(await admin`select payload from audit_events where organization_id = ${INSURER}`)).not.toContain(lending.useId);
    Object.assign(handoff, { insurerUse: useId });
  });

  it("settles races between suspension, reinstatement and release without losing either side", async () => {
    const race = await liveUse("race");
    // Two processes report the same fault: one case, the second report added to it.
    clock.advance(3);
    const breach = observation(clock, { metrics: { "population-shift": "0.6" } });
    const [first, second] = await Promise.all([as("monitor").observe(lender, race.useId, "race-1", breach), as("monitor", LENDER, other).observe(lender, race.useId, "race-2", breach)]);
    expect(first.caseId).toBe(second.caseId);
    const [again, same] = await Promise.all([as("monitor").observe(lender, race.useId, "race-1", breach), as("monitor", LENDER, other).observe(lender, race.useId, "race-1", breach)]);
    expect(again).toEqual(same);

    for (let round = 0; round < 4; round++) {
      await as("risk").remediate(lender, race.useId, { statement: `Synthetic round ${round}`, sourceBaselines: [] });
      const { observationId } = await observe(race.useId);
      const decision = { observationId, ...validity() };
      const [reinstated, suspended, twice] = await Promise.allSettled([
        as("second").reinstate(lender, race.useId, decision), as("risk", LENDER, other).suspend(lender, race.useId, { reason: `Synthetic withdrawal ${round}` }),
        as("second", LENDER, other).reinstate(lender, race.useId, decision)]);
      // Whichever came first, the withdrawal stands and at most one reinstatement was recorded.
      expect(suspended.status).toBe("fulfilled");
      expect([reinstated, twice].filter(result => result.status === "fulfilled").length).toBeLessThanOrEqual(1);
      expect(await present(race.useId)).toEqual({ status: "withheld", reason: "suspended" });
    }
    const events = (await detail(race.useId)).history;
    expect(events.map(event => event.sequence)).toEqual(events.map((_, index) => index + 1));

    const contested = await liveUse("contested");
    for (let round = 0; round < 4; round++) {
      const { releaseId } = await schedule(contested, `Contested ${round}`);
      const [release] = await Promise.allSettled([as("admin").release(lender, releaseId), as("risk", LENDER, other).suspend(lender, contested.useId, { reason: "Synthetic" })]);
      const stored = await admin`select o.outcome, o.created_at as decided, (select max(created_at) from domain_model_use_events e where e.use_id = ${contested.useId} and kind = 'suspended') as suspended
        from domain_model_use_release_outcomes o where release_id = ${releaseId}`;
      expect(stored).toHaveLength(1);
      expect(release).toMatchObject({ status: "fulfilled", value: { status: stored[0]!.outcome } });
      if (stored[0]!.outcome === "released") expect(Date.parse(stored[0]!.decided)).toBeLessThan(Date.parse(stored[0]!.suspended));
      await as("risk").remediate(lender, contested.useId, { statement: "Synthetic", sourceBaselines: [] });
      const { observationId } = await observe(contested.useId);
      await as("second").reinstate(lender, contested.useId, { observationId, ...validity() });
    }
  });

  it("carries one use over HTTP from its thresholds to a shown result and a withdrawn one, with the same rules and no leaked detail", async () => {
    const wall = testClock(); // the routes run on the server's own clock
    const app = createApp(repository, LENDER, { mode: "authenticated", identityEnvironment: "dev", audience: "canonical:test", verifyIdentity: async request => ({ active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: principal(LENDER, (request.headers.get("authorization") ?? "").slice("Bearer gho_".length) as Person).subject,
        aud: "canonical:test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) });
    const call = async (person: Person, method: string, path: string, body?: unknown, key: string | null = randomUUID()) => {
      const response = await app.request(`/v1/projects/${PROJECT}/model-uses${path}`, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() as Record<string, any> };
    };
    const version = await admitVersion(repository, LENDER, "over-http", [LENDING]);
    const set = await call("developer", "POST", "/thresholds", { ...predictiveThresholds, rationale: "Synthetic limits for the HTTP case" });
    expect(set).toMatchObject({ status: 201, cache: "private, no-store" });
    const asked = useRequest(LENDER, "over-http", set.body.thresholdSetId, [LENDING]);
    expect(await call("developer", "POST", "", asked, null)).toMatchObject({ status: 400, body: { error: "idempotency_key_required" } });
    const registered = await call("developer", "POST", "", asked, "http-use"), path = `/${registered.body.useId}`;
    expect(registered).toMatchObject({ status: 201, body: { status: "pending_validation" } });
    // A lost answer is asked for again; the same key with another request is refused.
    expect((await call("developer", "POST", "", asked, "http-use")).body.useId).toBe(registered.body.useId);
    expect(await call("developer", "POST", "", { ...asked, materiality: { level: "low", rationale: "Changed" } }, "http-use")).toMatchObject({ status: 409, body: { error: "idempotency_conflict" } });
    expect(await call("viewer", "POST", "", asked)).toMatchObject({ status: 404 });

    await new Promise(resolve => setTimeout(resolve, 5));
    const from = new Date(Date.now() - 1).toISOString();
    const seen = { ...observation(wall), window: { from, to: new Date().toISOString() } };
    const measured = await call("monitor", "POST", `${path}/observations`, seen);
    expect(measured).toMatchObject({ status: 201, body: { outcome: "within_thresholds" } });
    const decision = { observationId: measured.body.observationId, evidenceExpiresAt: wall.at(240), nextReviewAt: wall.at(120), statement: "Synthetic decision" };
    expect(await call("second", "POST", `${path}/validations`, decision)).toMatchObject({ status: 409, body: { reason: "named_validator_required" } });
    expect(await call("validator", "POST", `${path}/validations`, decision)).toMatchObject({ status: 201, body: { status: "active" } });
    const planned = await call("admin", "POST", `${path}/releases`, { receiptId: version.receiptId, claim: "Synthetic ranking", scheduledFor: new Date().toISOString() });
    expect(await call("admin", "POST", `/releases/${planned.body.releaseId}/issue`)).toMatchObject({ status: 200, body: { status: "released" } });

    const shown = () => call("viewer", "POST", `${path}/presentations`, { requestedUse: LENDING });
    expect(await shown()).toMatchObject({ status: 200, body: { status: "current", claim: "Synthetic ranking", valueKind: "estimated" } });
    expect((await call("viewer", "POST", `${path}/presentations`, { requestedUse: "Set synthetic retail prices" })).body).toEqual({ status: "out_of_scope", flagId: expect.any(String) });
    const read = [await call("viewer", "GET", path), await call("viewer", "GET", "")];
    expect(read[0]).toMatchObject({ status: 200, body: { status: "active", outOfScopeFlags: 1, detail: null } });
    for (const secret of ["RESTRICTED", personId(LENDER, "validator")]) expect(JSON.stringify(read)).not.toContain(secret);

    expect(await call("developer", "POST", `${path}/suspensions`, { reason: "Synthetic withdrawal" })).toMatchObject({ status: 201, body: { status: "suspended" } });
    expect((await shown()).body).toEqual({ status: "withheld", reason: "suspended" });
    expect(await call("second", "POST", `${path}/reinstatements`, decision)).toMatchObject({ status: 409, body: { reason: "remediation_required" } });
    expect(await call("developer", "POST", `${path}/remediations`, { statement: "Synthetic fix", sourceBaselines: [] })).toMatchObject({ status: 201 });
    expect(await call("owner", "POST", `${path}/dissents`, { statement: "Synthetic objection" })).toMatchObject({ status: 201 });
    expect(await call("developer", "POST", `${path}/suspensions`, { reason: "x", status: "active" })).toMatchObject({ status: 400 });
    expect(await call("developer", "GET", `/${randomUUID()}`)).toMatchObject({ status: 404 });
  });

  it("refuses edits, cross-tenant rows and writes that skip the rules, from the application role itself", async () => {
    const use = await liveUse("direct");
    const pending = await as("developer").register(lender, "direct-pending", useRequest(LENDER, "direct", thresholds.predictive!, [PRICING]));
    const waiting = await schedule(use, "Direct");
    const passing = (await detail(use.useId)).observations[0]!;
    const app = postgres(url!, { max: 2 });
    const attempt = (organizationId: string | null, work: (sql: postgres.TransactionSql) => Promise<unknown>) => app.begin(async sql => {
      if (organizationId) await sql`select set_config('gefi.organization_id', ${organizationId}, true)`;
      return work(sql);
    }).then(() => "accepted", error => (error as { code?: string; message: string }).code === "42501" ? "row_level_security" : (error as Error).message);
    const event = (sql: postgres.TransactionSql, row: Record<string, unknown>) => sql`insert into domain_model_use_events ${sql({ id: randomUUID(), organization_id: LENDER,
      project_id: PROJECT, use_id: use.useId, sequence: 2, kind: "dissent", case_id: null, actor_id: personId(LENDER, "risk"), observation_id: null, body: sql.json({}), created_at: clock.now(), ...row } as never)}`;
    const recordDigest = (await detail(use.useId)).recordDigest;
    try {
      const tables = ["domain_model_use_thresholds", "domain_model_uses", "domain_model_use_observations", "domain_model_use_events", "domain_model_use_releases", "domain_model_use_release_outcomes"];
      for (const table of tables) {
        expect((await app`select count(*)::int as n from ${app(table)}`)[0]!.n).toBe(0);
        await app.begin(async sql => {
          await sql`select set_config('gefi.organization_id', ${INSURER}, true)`;
          expect((await sql`select count(*)::int as n from ${sql(table)} where organization_id = ${LENDER}`)[0]!.n).toBe(0);
        });
        for (const change of [(sql: postgres.TransactionSql) => sql`update ${sql(table)} set project_id = 'other'`, (sql: postgres.TransactionSql) => sql`delete from ${sql(table)}`]) {
          expect(await attempt(LENDER, change)).toContain("append-only");
        }
      }
      expect(await attempt(null, sql => event(sql, {}))).not.toBe("accepted");
      expect(await attempt(INSURER, sql => event(sql, {}))).not.toBe("accepted");
      expect(await attempt(LENDER, sql => event(sql, { sequence: 7 }))).toBe("model use history is sequential");
      expect(await attempt(LENDER, sql => event(sql, { use_id: pending.useId, sequence: 1, kind: "validated", actor_id: personId(LENDER, "validator"), body: sql.json({ recordDigest }) })))
        .toBe("model use decision needs the latest observation, within thresholds");
      const reused = { kind: "validated", observation_id: passing.observationId, actor_id: personId(LENDER, "validator") };
      expect(await attempt(LENDER, sql => event(sql, { ...reused, body: sql.json({}) }))).toBe("model use decision names another record");
      expect(await attempt(LENDER, sql => event(sql, { ...reused, body: sql.json({ recordDigest }) }))).toBe("model use evidence was already used");
      expect(await attempt(LENDER, sql => event(sql, { kind: "remediated", case_id: randomUUID() }))).toBe("model use case is not open");
      expect(await attempt(LENDER, async sql => {
        const id = randomUUID();
        await event(sql, { id, kind: "suspended", case_id: id });
        await event(sql, { sequence: 3, kind: "reinstated", case_id: id, observation_id: passing.observationId, actor_id: personId(LENDER, "second"), body: sql.json({ recordDigest }) });
      })).toBe("model use evidence was already used");
      expect(await attempt(LENDER, async sql => {
        const id = randomUUID();
        await event(sql, { id, kind: "suspended", case_id: id });
        await sql`insert into domain_model_use_release_outcomes(id, organization_id, project_id, release_id, outcome, actor_id, created_at)
          values (${randomUUID()}, ${LENDER}, ${PROJECT}, ${waiting.releaseId}, 'released', ${personId(LENDER, "admin")}, ${clock.now()})`;
      })).toBe("model use release is not due or its model use was suspended");
      expect(await attempt(LENDER, sql => sql`insert into domain_model_use_thresholds(id, organization_id, project_id, model_class, set_version, record, record_digest, registered_by, created_at)
        values (${randomUUID()}, ${LENDER}, ${PROJECT}, 'predictive_evaluation', 9, '{}', ${"0".repeat(64)}, ${personId(LENDER, "developer")}, '2020-01-01')`))
        .toBe("model use thresholds are registered at the current time");
      expect(await attempt(LENDER, sql => sql`insert into domain_model_uses select ${randomUUID()}, organization_id, project_id, version_id, activation_id, capability, threshold_set_id,
        model_class, 'predictive', materiality, decision_owner, developer, validator, record, record_digest, registered_by, 'arithmetic-as-prediction', input_hash, created_at
        from domain_model_uses where model_class = 'financial_reconciliation'`)).toContain("domain_model_use_claim");
      expect((await detail(use.useId)).history).toHaveLength(1);

      // Two writers that skip the repository's tenant lock: the release waits for the open suspension and is then refused.
      let release: Promise<string> | undefined;
      expect(await attempt(LENDER, async sql => {
        const id = randomUUID();
        await event(sql, { id, kind: "suspended", case_id: id });
        release = attempt(LENDER, inner => inner`insert into domain_model_use_release_outcomes(id, organization_id, project_id, release_id, outcome, actor_id, created_at)
          values (${randomUUID()}, ${LENDER}, ${PROJECT}, ${waiting.releaseId}, 'released', ${personId(LENDER, "admin")}, ${clock.now()})`);
        expect(await Promise.race([release, new Promise(resolve => setTimeout(resolve, 300, "waiting"))])).toBe("waiting");
      })).toBe("accepted");
      expect(await release).toBe("model use release is not due or its model use was suspended");
    } finally { await app.end(); }
    Object.assign(handoff, { aheadMs: clock.aheadMs });
  });
});
