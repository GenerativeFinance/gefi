import { z } from "zod";
import { canonical, digest, bytesDigest, immutable, Id, Scope, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

// Existing valuation_result role and envelope; not a new result/admission schema.
export const PROJECT_SCHEDULE_ROLE = "valuation_result";
const producerDigest = "221030b2df6be12d4ca55bc6425023f40974f1283b95b5a809cfb2631b3ce3b5";
const envelope = z.object({ runId: Id, attemptId: Id, manifestId: z.string(), modelVersionId: Id, output: z.unknown() }).strict();
const date = z.iso.date();
const minor = z.string().regex(/^(0|[1-9]\d*)$/);
const grid = z.object({ periodDays: z.number().int().min(1).max(366), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6),
  periods: z.array(z.object({ startDate: date, endExclusive: date, phase: z.enum(["construction", "operation"]),
    debtActions: z.array(z.object({ facilityId: Id, drawMinor: minor })) })).min(1).max(120),
  facilities: z.array(z.object({ id: Id, maturityDate: date, openingPrincipalMinor: minor })).max(200),
});
const reported = z.object({ model: z.literal("GF-M42"), modelVersion: z.literal("project-finance-1.0.0"), currency: z.string(), minorDigits: z.number(),
  computationStatus: z.enum(["computed", "blocked_default_terms_required"]), periods: z.array(z.object({ startDate: date, endExclusive: date,
    phase: z.enum(["construction", "operation"]), debt: z.object({ facilities: z.array(z.object({ facilityId: Id, maturityDate: date })) }) })).min(1).max(120),
});
const selection = z.object({ scope: Scope, resultId: Id, modelVersionId: Id }).strict();
export type ProjectScheduleSelection = z.infer<typeof selection>;
/** Trusted server-composed adapters to current authorized shared evidence/run/
 * artifact reads. Never accept these callbacks/records from an HTTP caller.
 * This module neither grants access nor activates GF-M42. */
export type ProjectSchedulePorts = {
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, id: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, id: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const fail = (reason: string): never => { throw new Error(`project_schedule_${reason}`); };
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const days = (a: string, b: string) => (Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000;
const definitions = {
  cfadsDefinition: "revenue_minus_cash_opex_tax_wc_maintenance_capex",
  dscrDefinition: "cfads_over_due_interest_and_mandatory_principal_excludes_fees_sweep",
  llcrDefinition: "portfolio_operation_cfads_to_latest_current_loan_maturity_over_drawn_principal",
  reservePolicy: "available_for_mandatory_service_refill_before_distributions",
};
function project(raw: unknown, observedEnds: Set<string>) {
  const c = grid.parse(raw), input = raw as Record<string, unknown>;
  if (c.periods.some((p, i) => days(p.startDate, p.endExclusive) !== c.periodDays || i > 0 && p.startDate !== c.periods[i - 1].endExclusive)
      || new Set(c.facilities.map(f => f.id)).size !== c.facilities.length) fail("input_grid");
  const phases = c.periods.map((p, i) => ({ startDate: p.startDate, endExclusive: p.endExclusive, phase: p.phase,
    sourcePath: `/parameters/input/periods/${i}`, observation: observedEnds.has(p.endExclusive) ? "present_in_retained_output" : "not_in_retained_output" }));
  const firstOperation = c.periods.findIndex(p => p.phase === "operation");
  const required = [...Object.keys(definitions), "dscrMinimumPpm", "llcrMinimumPpm", "loanDiscountRatePpmPerPeriod"];
  const missing = required.filter(key => input[key] === undefined || input[key] === null || input[key] === "");
  const unsupported = Object.entries(definitions).filter(([key, value]) => input[key] != null && input[key] !== value).map(([key]) => key);
  for (const key of ["dscrMinimumPpm", "llcrMinimumPpm", "loanDiscountRatePpmPerPeriod"]) {
    if (input[key] != null && (!Number.isSafeInteger(input[key]) || typeof input[key] !== "number")) unsupported.push(key);
  }
  return {
    construction: { status: "phase_grid_only", namedMilestoneRevisions: "not_in_existing_input", periods: phases.filter(p => p.phase === "construction"),
      modeledOperationStart: firstOperation < 0 ? null : { date: c.periods[firstOperation].startDate, sourcePath: `/parameters/input/periods/${firstOperation}/startDate` },
      contractualCommercialOperationDate: "not_in_existing_input" },
    debt: { status: "recorded_facility_terms", facilities: c.facilities.map((f, i) => {
      const drawIndex = c.periods.findIndex(p => p.debtActions.some(a => a.facilityId === f.id && BigInt(a.drawMinor) > 0n));
      const drawDate = drawIndex < 0 ? null : c.periods[drawIndex].startDate;
      const actionIndex = drawIndex < 0 ? -1 : c.periods[drawIndex].debtActions.findIndex(a => a.facilityId === f.id && BigInt(a.drawMinor) > 0n);
      return { id: f.id, maturityDate: f.maturityDate, sourcePath: `/parameters/input/facilities/${i}`, maturitySourcePath: `/parameters/input/facilities/${i}/maturityDate`,
        contractualOriginationDate: "not_in_existing_input", contractualTenor: null,
        firstScheduledDraw: drawDate === null ? null : { date: drawDate, sourcePath: `/parameters/input/periods/${drawIndex}/startDate`,
          actionSourcePath: `/parameters/input/periods/${drawIndex}/debtActions/${actionIndex}/drawMinor` },
        scheduledDrawToMaturityDays: drawDate === null || f.maturityDate < drawDate ? null : days(drawDate, f.maturityDate),
        scheduledSpanStatus: drawDate === null ? "unavailable_no_scheduled_draw" : f.maturityDate < drawDate ? "unavailable_invalid_date_order" : "scheduled_span_only",
        spanMeaning: "scheduled_draw_to_maturity_not_contractual_origination_tenor" };
    }) },
    covenants: { status: missing.length ? "unavailable_missing_definition" : unsupported.length ? "unavailable_unsupported_definition" : "definitions_in_configuration_only",
      missing, unsupported, definitions: Object.fromEntries(required.map(key => [key, { value: input[key] ?? null, sourcePath: `/parameters/input/${key}` }])),
      approval: "not_established", separatePolicyRevision: "not_in_existing_input" },
    observationSchedule: { status: "modeled_period_end_schedule_only", independentLenderCalendarRevision: "not_in_existing_input",
      dates: phases.filter(p => p.phase === "operation").map(p => ({ date: p.endExclusive, sourcePath: p.sourcePath + "/endExclusive", observation: p.observation })),
      constructionPeriods: "not_tested_by_legacy_kernel", assessment: "not_performed_by_schedule_reader" },
  };
}

/** Schedule provenance only. Coverage math, debt-tail reconciliation and raw
 * policy gaps stay with #819. Candidate manifests describe unexecuted inputs. */
export async function readProjectFinanceSchedule(ports: ProjectSchedulePorts, rawSelection: ProjectScheduleSelection, candidate?: RunManifest) {
  const chosen = selection.parse(rawSelection);
  const result = ExperimentResult.parse(await ports.getResult(chosen.scope, chosen.resultId));
  if (result.id !== chosen.resultId || !same(result.scope, chosen.scope) || !result.attemptId || result.processExitCode !== 0 ||
      !["passed", "blocked"].includes(result.wire.status)) fail("result_identity");
  const run = await ports.getRun(chosen.scope, result.wire.runId), manifest = await verifyManifest(run.manifest), body = manifest.body;
  const attempt = run.attempts.map(a => Attempt.parse(a)).find(a => a.id === result.attemptId);
  if (!attempt || attempt.manifestId !== manifest.manifestId || attempt.runId !== result.wire.runId || attempt.parentAttemptId !== result.parentAttemptId ||
      result.manifestId !== manifest.manifestId || !same(body.scope, chosen.scope)) fail("lineage");
  if (body.modelDefinitionId !== "model-project-finance-modeler" || body.modelVersionId !== chosen.modelVersionId ||
      body.engine.sha256 !== producerDigest || body.engine.mediaType !== "text/x-python") fail("model_identity");
  if (result.configurationDigest !== await digest("configuration", body.parameters) || result.environmentDigest !== body.environmentDigest ||
      result.wire.sourceRevision !== body.sourceRevision || !same(result.dataVersions, body.datasets.map(d => d.snapshotId))) fail("provenance");
  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(chosen.scope, result.id, PROJECT_SCHEDULE_ROLE), receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, chosen.scope) || receipt.manifestId !== manifest.manifestId || receipt.modelVersionId !== chosen.modelVersionId ||
      receipt.runId !== result.wire.runId || receipt.attemptId !== result.attemptId || !result.artifacts.some(a => a.role === PROJECT_SCHEDULE_ROLE && a.receiptId === receipt.id)) fail("receipt_identity");
  if (bytes.byteLength > Math.min(body.ceilings.artifactBytes, 4_194_304) || receipt.artifact.bytes !== bytes.byteLength ||
      receipt.artifact.mediaType !== "application/json" || receipt.artifact.sha256 !== await bytesDigest(bytes)) fail("artifact_identity");
  const payload = envelope.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (payload.runId !== receipt.runId || payload.attemptId !== receipt.attemptId || payload.manifestId !== manifest.manifestId ||
      payload.modelVersionId !== chosen.modelVersionId) fail("artifact_binding");
  const out = reported.parse(payload.output), input = grid.parse(body.parameters.input);
  if (result.wire.status !== (out.computationStatus === "computed" ? "passed" : "blocked") || result.states.computation !== result.wire.status) fail("result_status_mapping");
  if (out.currency !== input.currency || out.minorDigits !== input.minorDigits || out.periods.length > input.periods.length) fail("output_grid");
  for (let i = 0; i < out.periods.length; i++) {
    const p = out.periods[i], expected = input.periods[i];
    if (p.startDate !== expected.startDate || p.endExclusive !== expected.endExclusive || p.phase !== expected.phase) fail("output_grid");
    const facilities = p.debt.facilities;
    if (facilities.length !== input.facilities.length || new Set(facilities.map(f => f.facilityId)).size !== facilities.length ||
        facilities.some(f => !input.facilities.some(e => e.id === f.facilityId && e.maturityDate === f.maturityDate))) fail("facility_terms");
  }
  const observed = new Set(out.periods.map(p => p.endExclusive));
  const retained = project(body.parameters.input, observed);
  let comparison = null;
  if (candidate) {
    const current = await verifyManifest(candidate);
    if (!same(current.body.scope, chosen.scope) || current.body.modelDefinitionId !== body.modelDefinitionId || current.body.modelVersionId !== body.modelVersionId) fail("candidate_identity");
    const currentProjection = project(current.body.parameters.input, new Set());
    const currentDigest = await digest("configuration", current.body.parameters);
    // Compare source input fields, not observed-result annotations or new hashes.
    const before = project(body.parameters.input, new Set());
    comparison = { manifestId: current.manifestId, configurationDigest: currentDigest,
      sourceRevision: current.body.sourceRevision, sourceDigest: current.body.sourceDigest, environmentDigest: current.body.environmentDigest, engineDigest: current.body.engine.sha256,
      status: current.manifestId === manifest.manifestId ? "same_configuration" : currentDigest !== result.configurationDigest ?
        "different_configuration_retained_result_not_current" : "different_execution_binding_retained_result_not_current",
      changedDomains: (Object.keys(before) as (keyof typeof before)[]).filter(key => !same(before[key], currentProjection[key])),
      reviewStatus: current.body.engine.sha256 !== producerDigest || current.body.engine.mediaType !== "text/x-python" ? "blocked_candidate_engine_review" : currentProjection.covenants.status === "definitions_in_configuration_only" ? "blocked_owner_policy_and_activation_review" : "blocked_covenant_definition",
      projection: currentProjection, execution: "not_established_by_candidate_manifest" };
  }
  const rechecked = ExperimentResult.parse(await ports.getResult(chosen.scope, chosen.resultId));
  if (!same(rechecked, result)) fail("result_changed_during_read");
  return immutable({ scope: "schedule_provenance_only_not_financial_acceptance", binding: { resultId: result.id, runId: receipt.runId,
    attemptId: receipt.attemptId, receiptId: receipt.id, manifestId: manifest.manifestId, configurationDigest: result.configurationDigest,
    modelDefinitionId: body.modelDefinitionId, modelVersionId: body.modelVersionId, producerVersion: out.modelVersion, sourceRevision: body.sourceRevision,
    sourceDigest: body.sourceDigest, engineDigest: body.engine.sha256, numericalSemanticsId: body.numericalSemanticsId,
    environmentDigest: body.environmentDigest, artifactSha256: receipt.artifact.sha256 }, retained, comparison,
    rawComputationStatus: out.computationStatus, rawResultStatus: result.wire.status,
    activationStatus: "not_established_by_schedule_reader", coverageAssessment: "not_performed_use_819_readback" });
}
