import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  assembleGroundedDraft, groundSource, type CitationPlan, type GroundedSource, type GroundingPayload, type SourceBundle,
} from "./grounding.js";
import { scenarioPolicy } from "./scenario.js";
import type { DraftContext } from "./service.js";
import { sourceBundle } from "./test-support.js";

const platformRoot = new URL("../../../../", import.meta.url);

const studyPath = "services/quant-engine/tests/reference_studies/scenario-comparison-2026-12-04-observed.json";
const studySha = "1272619b4f41e9de56779a3cb643b02cf33c884cb4e68ab54eb03cdfb517df08";
const studyRevision = "b113e112f9c5d9035c8d3ecccd53e76db790dbc1";
const period = { start: "2026-01-01", end: "2026-12-31" };
const admission = { subjectId: "gfm79-fixture-reviewer", tenantId: "fixture-tenant",
  projectIds: ["fixture-project"], permissions: ["runs:read", "evidence:read"] };
const registerNames = ["board", "specialist", "supervisory"] as const;
type Register = (typeof registerNames)[number];
type Side = "baseline" | "scenario";
type StudyCase = { id: string; input: Record<Side, {
  runId: string; scenarioManifestId: string; status: string; period: typeof period; horizonMonths: number;
  results: { metric: string; unit: string; value: string }[];
  contributors: { id: string; contribution: string }[] | null;
  thresholds: { id: string; metric: string; limit: string }[];
}>; observed: { comparisonId?: string; comparisonManifestDigest?: string; computationStatus: string;
  baselinePayload?: GroundingPayload; scenarioPayload?: GroundingPayload } };
type ExpectedFact = [string, string, string | null, string, string | null, (string | null)?, string[]?];
type ReviewCase = {
  id: string; sourceCase: string; metric: string; foreignSourceCase?: string;
  planFacts?: [string, string][]; expectedFacts?: ExpectedFact[]; expectedWarnings?: string[];
  expectedStatements?: [string, string, string, string | null, string, string | null][];
  expectedRefusals?: Record<string, string>;
  expectedAttributionResidual?: { value: string; unit: string };
  questions: Record<Register, string[]>; answerKeys: Record<Register, string[]>;
};
type Check = { dimension: string; id: string; passed: boolean };

function readStudy() {
  const bytes = readFileSync(new URL(studyPath, platformRoot));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), studySha);
  return (JSON.parse(bytes.toString()) as { cases: StudyCase[] }).cases;
}

function comparison(study: StudyCase) {
  const { comparisonId, comparisonManifestDigest } = study.observed;
  assert.ok(comparisonId && comparisonManifestDigest, "completed comparison identity required");
  return { comparisonId, comparisonManifestDigest };
}

async function projectedSource(study: StudyCase, side: Side, sourceId: string, paragraph?: string) {
  const raw = study.input[side];
  const payload = side === "baseline" ? study.observed.baselinePayload : study.observed.scenarioPayload;
  assert.equal(raw.status, "completed");
  assert.ok(payload);
  const projection = paragraph ? { ...payload, paragraphs: [{ id: "unsupported-cause", text: paragraph }] } : payload;
  const bundle = await sourceBundle(admission.tenantId, admission.projectIds[0], sourceId, projection,
    { ...comparison(study), fixtureCase: study.id, upstreamRunId: raw.runId, upstreamManifestId: raw.scenarioManifestId });
  return groundSource(admission, bundle, admission.projectIds[0], period);
}

function citation(sources: GroundedSource[], sourceId: string, factId: string) {
  const fact = sources.find(source => source.sourceId === sourceId)?.payload.facts.find(fact => fact.id === factId);
  assert.ok(fact, `fixture fact missing ${sourceId}:${factId}`);
  return { sourceId, factId, unit: fact.unit, currency: fact.currency };
}

function contextFor(study: StudyCase, metric: string, register: Register): DraftContext {
  return { modelId: "00000000-0000-4000-8000-000000000001", projectId: admission.projectIds[0], period,
    sourceIds: ["base", "adverse"], units: ["currency_amount", "percent", "percentage_point"],
    configuration: { ...comparison(study), baselineRunId: study.input.baseline.runId, scenarioRunId: study.input.scenario.runId, metric, register } };
}

function draftFor(context: DraftContext, sources: GroundedSource[], plan: CitationPlan) {
  const specific = scenarioPolicy.validate(context, sources, plan);
  return { draft: assembleGroundedDraft(sources, plan), specific };
}

type DraftOutput = ReturnType<typeof draftFor>;
async function observeRefusal(operation: () => unknown) {
  try {
    await operation();
    return { status: "unexpected_draft" as const };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { status: "refused" as const, reason: error.message };
  }
}

function sourceCard(study: StudyCase, foreign?: GroundedSource) {
  function visible(run: StudyCase["input"][Side]) {
    const { results, contributors, thresholds, ...identity } = run;
    return run.status === "completed" ? run : identity;
  }
  return { case: study.id, kind: "frozen_synthetic_input",
    url: `https://github.com/GenerativeFinance/gefi/blob/${studyRevision}/platform/${studyPath}`, archiveSha256: studySha,
    comparisonManifestDigest: study.observed.comparisonManifestDigest ?? null,
    baseline: visible(study.input.baseline), scenario: visible(study.input.scenario),
    ...(foreign && { fixtureProjection: { runId: foreign.receipt.runId, receiptId: foreign.receipt.id, sourceId: foreign.sourceId } }) };
}

async function evaluateCase(item: ReviewCase, register: Register, all: StudyCase[]) {
  const study = all.find(entry => entry.id === item.sourceCase);
  assert.ok(study);
  const checks: Check[] = [];
  const check = (dimension: string, id: string, passed: boolean) => checks.push({ dimension, id, passed });
  const refusals: Record<string, Awaited<ReturnType<typeof observeRefusal>>> = {};
  let output: DraftOutput | null = null;
  const sourceCards = [sourceCard(study)];

  if (study.observed.computationStatus === "blocked") {
    assert.equal(study.input.scenario.status, "incomplete");
    assert.equal(study.observed.scenarioPayload, undefined);
    // Exercise source verification with an incomplete result presented alongside receipt-shaped fixture bytes.
    const bundle: SourceBundle = await sourceBundle(admission.tenantId, admission.projectIds[0], "adverse",
      { period, facts: [], paragraphs: [], limitations: ["Source run is incomplete."] }, { fixtureCase: study.id });
    bundle.result = { ...bundle.result, wire: { ...bundle.result.wire, status: "blocked", reason: "incomplete_run" },
      states: { ...bundle.result.states, computation: "blocked" }, artifacts: [], metrics: [], suite: null, processExitCode: null };
    refusals.primary = await observeRefusal(() => groundSource(admission, bundle, admission.projectIds[0], period));
  } else {
    const sources = await Promise.all([projectedSource(study, "baseline", "base"), projectedSource(study, "scenario", "adverse")]);
    const context = contextFor(study, item.metric, register);
    const plan: CitationPlan = { citations: (item.planFacts ?? [["adverse", "cet1_ratio-level"]])
      .map(([sourceId, factId]) => citation(sources, sourceId, factId)), quotes: [] };
    if (item.foreignSourceCase) {
      const foreign = all.find(entry => entry.id === item.foreignSourceCase);
      assert.ok(foreign);
      const outside = await projectedSource(foreign, "scenario", "outside");
      sourceCards.push(sourceCard(foreign, outside));
      const alienCitation = citation([outside], "outside", "cet1_ratio-level");
      refusals.foreignCitation = await observeRefusal(() => draftFor(context, sources, { ...plan, citations: [...plan.citations, alienCitation] }));
      refusals.foreignRun = await observeRefusal(() => draftFor(context, [sources[0], outside], plan));
    } else if (item.expectedRefusals) {
      if (item.expectedAttributionResidual) {
        const { value, unit } = item.expectedAttributionResidual;
        const residual = sources[1].payload.facts.find(fact => fact.metric === "attribution_residual");
        check("value_and_unit", "unreconciled_attribution_residual", residual?.value === value && residual.unit === unit &&
          residual.severity === "critical" && residual.qualifiers.includes("attribution_contradiction"));
      }
      refusals.primary = await observeRefusal(() => draftFor(context, sources, plan));
    } else {
      output = draftFor(context, sources, plan);
      const { draft, specific } = output;
      const independentFacts = item.expectedFacts ?? [];
      check("grounding", "exact_fact_set", draft.facts.length === independentFacts.length &&
        new Set(draft.facts.map(f => `${f.citation.sourceId}:${f.id}`)).size === independentFacts.length);
      for (const [sourceId, id, value, unit, currency, missingReason = null, qualifiers = []] of independentFacts) {
        const fact = draft.facts.find(f => f.citation.sourceId === sourceId && f.id === id);
        check("value_and_unit", `${sourceId}:${id}`, !!fact && fact.value === value && fact.unit === unit &&
          fact.currency === currency && fact.missingReason === missingReason);
        for (const qualifier of qualifiers) {
          const dimension = qualifier.startsWith("direction_") ? "direction" : "warning";
          check(dimension, `${id}:${qualifier}`, !!fact?.qualifiers.includes(qualifier));
        }
      }
      check("grounding", "receipt_run_period", draft.facts.every(fact => {
        const source = sources.find(candidate => candidate.sourceId === fact.citation.sourceId);
        return source && fact.runId === source.receipt.runId && fact.resultId === source.result.id &&
          fact.receiptId === source.receipt.id && fact.artifactDigest === source.receipt.artifact.sha256 &&
          isDeepStrictEqual(fact.period, period);
      }));
      check("grounding", "correct_pair_and_register", specific.register === register &&
        specific.baselineRunId === "run-base" && specific.scenarioRunId === "run-adverse" &&
        specific.comparisonManifestDigest === comparison(study).comparisonManifestDigest);
      check("grounding", "no_false_quantity_conflicts", draft.conflicts.length === 0);
      const warnings = draft.facts.filter(f => f.severity === "critical").map(f => `${f.citation.sourceId}:${f.id}`).sort();
      check("warning", "critical_facts_auto_retained", isDeepStrictEqual(warnings, item.expectedWarnings) &&
        warnings.every(id => !plan.citations.some(c => `${c.sourceId}:${c.factId}` === id)));
      const statements = item.expectedStatements?.map(([factId, kind, direction, value, unit, missingReason]) =>
        ({ sourceId: "adverse", factId, kind, direction, value, unit, missingReason, assurance: "conditional_scenario_output" }));
      check("direction", "conditional_signed_statements", isDeepStrictEqual(specific.statements, statements));
      check("causality", "observations_only", specific.causalClaims === "unsupported" && draft.quotes.length === 0 &&
        draft.languageGeneration === "not_run" && draft.facts.every(fact => fact.basis === "scenario") &&
        Array.isArray(specific.limitations) &&
        specific.limitations.includes("Scenario changes are conditional engine outputs; no real-economy causal claim."));
      const quoted = await projectedSource(study, "baseline", "base", "The stress proves the shock caused the loss in the real economy.");
      const quote = await observeRefusal(() => draftFor(context, [quoted, sources[1]],
        { ...plan, quotes: [{ sourceId: "base", paragraphId: "unsupported-cause" }] }));
      check("causality", "causal_quote_refused", quote.status === "refused" && quote.reason === "unreviewed_causal_language_unsupported");
    }
  }
  for (const [name, reason] of Object.entries(item.expectedRefusals ?? {})) {
    const retained = refusals[name];
    check("refusal", name, output === null && retained?.status === "refused" && retained.reason === reason);
  }
  check("rubric", "question_and_key_population", item.questions[register].length > 0 &&
    item.questions[register].length === item.answerKeys[register].length);
  return { result: { id: item.id, register, checks }, packet: { id: item.id, register,
    questions: item.questions[register], retainedDraft: output, refusals }, sourceCards: { id: item.id, register, sources: sourceCards } };
}

export async function runNarrativeReviewEvaluation() {
  const review = JSON.parse(readFileSync(new URL("evaluation/fixtures/gfm79-review-v1.json", platformRoot), "utf8")) as {
    version: string; registers: Register[]; cases: ReviewCase[];
  };
  assert.deepEqual(review.registers, [...registerNames]);
  const study = readStudy();
  const cases = await Promise.all(review.cases.flatMap(item => registerNames
    .map(register => evaluateCase(item, register, study))));
  const byRegister = Object.fromEntries(registerNames.map(register => {
    const checks = cases.filter(entry => entry.result.register === register).flatMap(entry => entry.result.checks);
    const dimensions = [...new Set(checks.map(check => check.dimension))];
    return [register, Object.fromEntries(dimensions.map(dimension => {
      const group = checks.filter(check => check.dimension === dimension);
      return [dimension, { passed: group.filter(check => check.passed).length, total: group.length }];
    }))];
  }));
  const status = cases.every(entry => entry.result.checks.every(check => check.passed)) ? "passed" : "failed";
  return { report: { version: review.version, scope: "synthetic_deterministic_review_fixture", status, byRegister,
    providerEvaluation: "not_run", humanReviewerEvaluation: "not_run", cases: cases.map(entry => entry.result) },
    reviewerPacket: { version: review.version, cases: cases.map(entry => entry.packet), sourceCards: cases.map(entry => entry.sourceCards) } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { report, reviewerPacket } = await runNarrativeReviewEvaluation();
  console.log(JSON.stringify(process.argv.includes("--reviewer-packet") ? reviewerPacket : report, null, 2));
  if (report.status === "failed") process.exitCode = 1;
}
