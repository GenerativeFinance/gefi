import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateOwnerReferenceReport } from "../financial-owner-reference-admission.mts";
import plans from "../financial-owner-reference-plans.json";

const source = "a".repeat(40);
type Case = { id: string; input?: Record<string, unknown>; observed?: Record<string, unknown> };
// Producer version revisions declared in evaluation/s03_model_references.py (REVISIONS): the archive stays
// unchanged and the replayed report carries the current modelVersion with every other observation equal.
const REVISED: Record<string, [string, string]> = {
  "disclosure-facts-2026-12-04": ["disclosure-facts-1.0.0", "disclosure-facts-1.1.0"],
};
const revised = (profile: string, cases: Case[]) => {
  const revision = REVISED[profile];
  return revision ? cases.map(row => row.observed?.modelVersion === revision[0]
    ? { ...row, observed: { ...row.observed, modelVersion: revision[1] } } : row) : cases;
};

function envelope() {
  return { source_revision: source, profiles: plans.map(plan => ({
    profile: plan.id, producer: plan.producer, fixture_sha256: plan.fixtureSha256, status: "passed",
    scope: "public_synthetic_reference", experiment_status: "not_run", proof_status: "not_run", privacy_status: "not_run",
    protocol: { protocol_digest: plan.protocolDigest, splits: { train: [], validation: [], test: [...plan.population] }, excluded: [] },
    archived_observations_sha256: plan.archivedObservationsSha256,
    archived_differences_sha256: plan.archivedDifferencesSha256,
    experiment_id: plan.unitBinding?.experimentId,
    ...(plan.comparisonPolicy ? {
      archived_differences_sha256: plan.comparisonPolicy.archivedDifferencesSha256,
      replay_runtime: { python: "3.12 test", implementation: "CPython", os: "test", libc: ["", ""] },
    } : {}),
    observations: plan.unitBinding
      ? revised(plan.id, JSON.parse(readFileSync(new URL(
          `../../services/quant-engine/tests/reference_studies/${plan.id}-observed.json`, import.meta.url,
        ), "utf8")).cases as Case[])
      : plan.population.map<Case>(id => ({ id })),
    metrics: Object.fromEntries(Object.entries(plan.metrics).map(([name, value]) => [name, { ...value, matched: value.denominator }])),
  })) };
}

test("rejects stale producer and full-experiment claims before receipt admission", () => {
  assert.throws(() => validateOwnerReferenceReport(envelope(), "b".repeat(40)), /source_or_study_coverage/);
  const report = envelope();
  report.profiles[0].producer = "substituted";
  assert.throws(() => validateOwnerReferenceReport(report, source), /protocol_or_outcome_mismatch/);
  report.profiles[0].producer = plans[0].producer;
  report.profiles[0].experiment_status = "passed";
  assert.throws(() => validateOwnerReferenceReport(report, source), /protocol_or_outcome_mismatch/);
});

test("rejects a duplicate population member, wrong units and contradictory count", () => {
  const report = envelope();
  report.profiles[0].observations[1].id = report.profiles[0].observations[0].id;
  assert.throws(() => validateOwnerReferenceReport(report, source), /case_coverage/);
  report.profiles[0].observations[1].id = plans[0].population[1];
  const metric = report.profiles[0].metrics["period-balances"];
  metric.unit = "EUR minor units";
  assert.throws(() => validateOwnerReferenceReport(report, source), /metric_mismatch/);
  metric.unit = "USD minor units";
  metric.matched--;
  assert.throws(() => validateOwnerReferenceReport(report, source), /metric_mismatch/);
});

test("binds the allocation and reserving money contexts to the reviewed studies", () => {
  const report = envelope();
  assert.equal(validateOwnerReferenceReport(report, source).length, plans.length);
  const allocation = report.profiles.find(profile => profile.profile === "risk-parity-scaled-2026-12-03")!;
  const market = allocation.observations[0].input!.market as Record<string, unknown>;
  market.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  market.minorDigits = 2;

  const reserving = report.profiles.find(profile => profile.profile === "reserving-gap-2026-12-03")!;
  reserving.observations[0].observed!.modelVersion = "reserving-1.0.0";
  assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
  reserving.observations[0].observed!.modelVersion = "reserving-1.0.1";
  reserving.archived_observations_sha256 = "b".repeat(64);
  assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
});

test("allows declared quote tolerances and records the fresh numeric differences", () => {
  const report = envelope();
  const profile = report.profiles.find(row => row.profile === "quote-iv-2026-12-03")!;
  const sample = profile.observations.find(row => row.id === "independent-atm-call")!;
  const [quote] = sample.observed!.quotes as { mid: number; reconstructedPrice: number; priceResidual: number }[];
  quote.reconstructedPrice += 1e-12;
  quote.priceResidual = quote.reconstructedPrice - quote.mid;

  const admitted = validateOwnerReferenceReport(report, source).find(row => row.profile === profile.profile)!;
  assert.equal(admitted.numeric_differences?.length, 55);
  const check = admitted.numeric_differences!.find(row => row.caseId === sample.id && row.path === "quotes.0.reconstructedPrice")!;
  assert.equal(check.observed, quote.reconstructedPrice);
  assert.equal(check.observedMinusExpected, check.observed - check.expected);
  assert.equal(check.absoluteTolerance, 2e-9);

  quote.reconstructedPrice += 3e-9;
  quote.priceResidual = quote.reconstructedPrice - quote.mid;
  assert.throws(() => validateOwnerReferenceReport(report, source), /quote_reference_numeric_tolerance/);
});

test("rejects substituted quote criteria, unit labels and solver conditioning", () => {
  const report = envelope();
  const profile = report.profiles.find(row => row.profile === "quote-iv-2026-12-03")!;
  const first = profile.observations[0] as Case & { checks: { absoluteTolerance?: number }[] };
  first.checks[1].absoluteTolerance = 1;
  assert.throws(() => validateOwnerReferenceReport(report, source), /quote_reference_case_binding/);
  first.checks[1].absoluteTolerance = 2e-9;
  first.observed!.priceUnit = "posted_cash";
  assert.throws(() => validateOwnerReferenceReport(report, source), /quote_reference_control_outcome/);
  first.observed!.priceUnit = "currency_per_one_underlying_unit_unrounded";

  const failed = profile.observations.find(row => row.id === "declared-conditioning-threshold")!;
  const [quote] = failed.observed!.quotes as Record<string, unknown>[];
  quote.illConditioned = false;
  assert.throws(() => validateOwnerReferenceReport(report, source), /quote_reference_exact_observation|quote_reference_control_outcome/);
});

test("admits a fresh curve execution with exact definition and separately retained timing", () => {
  const report = envelope();
  const profile = report.profiles.find(row => row.profile === "black-variance-curve-2026-12-03")!;
  const sample = profile.observations.find(row => row.id === "known-constant-volatility")!;
  const observed = sample.observed!;
  observed.measuredRuntimeSeconds = 0.125;
  observed.executionArtifactSha256 = "a".repeat(64);
  const admitted = validateOwnerReferenceReport(report, source).find(row => row.profile === profile.profile)!;
  assert.equal(admitted.observations.length, 19);
  assert.equal(admitted.numeric_differences?.length, 17);
  assert.equal(admitted.observations.find(row => row.id === sample.id)!.observed!.measuredRuntimeSeconds, 0.125);
  assert.equal(admitted.observations.find(row => row.id === sample.id)!.observed!.executionArtifactSha256, "a".repeat(64));

  const unitContext = sample.input!.quoteArtifact as Record<string, unknown>;
  unitContext.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  unitContext.minorDigits = 2;

  const rejected = profile.observations.find(row => row.id === "inconsistent-term-market-rejected")!;
  rejected.observed!.curve = rejected.observed!.candidateCurve;
  assert.throws(() => validateOwnerReferenceReport(report, source), /variance_curve_reference_exact_observation|variance_curve_reference_candidate_only/);
});

test("rejects fabricated curve quote replay differences and missing blocked-execution timing", () => {
  const report = envelope();
  const profile = report.profiles.find(row => row.profile === "black-variance-curve-2026-12-03")!;
  const sample = profile.observations.find(row => row.id === "known-constant-volatility")!;
  const quote = sample.input!.quoteArtifact as { quotes: { reconstructedPrice: number }[] };
  const archived = quote.quotes[0].reconstructedPrice;
  const replayed = archived + 1e-12;
  const replay = { path: "quoteArtifact.quotes.0.reconstructedPrice", archived, replayed,
    difference: archived - replayed, absoluteTolerance: 2e-10 };
  sample.observed!.quoteArtifactReplayDifferences = [replay];
  assert.doesNotThrow(() => validateOwnerReferenceReport(report, source));
  replay.absoluteTolerance = 1;
  assert.throws(() => validateOwnerReferenceReport(report, source), /variance_curve_reference_quote_tolerance/);
  replay.absoluteTolerance = 2e-10;

  const blocked = profile.observations.find(row => row.id === "unsupported-proof")!;
  delete blocked.observed!.measuredRuntimeSeconds;
  assert.throws(() => validateOwnerReferenceReport(report, source), /variance_curve_reference_execution_identity/);
});

test("allows only the registered controlled outcome when result units are unavailable", () => {
  const report = envelope();
  const liquidity = report.profiles.find(profile => profile.profile === "liquidity-2026-12-03")!;
  const duplicate = liquidity.observations.find(row => row.id === "duplicate_capacity")!;
  duplicate.observed!.errorCode = "REPLACED";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
});

test("binds treasury to root money units and complete archived observations", () => {
  const report = envelope();
  const treasury = validateOwnerReferenceReport(report, source).find(profile => profile.profile === "treasury-2026-12-03")!;
  assert.equal(treasury.observations.length, 19);
  assert.equal(Object.values(treasury.metrics).reduce((sum, metric) => sum + metric.matched, 0), 54);

  const feasible = treasury.observations.find(row => row.id === "feasible-leap-sweep")!;
  feasible.observed!.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  feasible.observed!.minorDigits = 2;
  const [scenario] = feasible.observed!.scenarios as Record<string, unknown>[];
  scenario.closingAssetsMinor = 42;
  assert.throws(() => validateOwnerReferenceReport(report, source), /complete_observations_mismatch/);
  scenario.closingAssetsMinor = "42";

  const blocked = treasury.observations.find(row => row.id === "proof-required-blocked")!;
  blocked.observed!.computationStatus = "passed";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
});

test("binds the GF-M85/86/87/88 model identities and GF-M91 root money units", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const session02 = ["wallet-risk", "depeg-monitor", "defi-protocol-risk", "underwriting-pricing", "monte-carlo"].map(name => `${name}-2026-12-04`);
  const counts = Object.fromEntries(admitted.filter(row => session02.includes(row.profile))
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, { "wallet-risk-2026-12-04": [10, 30], "depeg-monitor-2026-12-04": [14, 37],
    "defi-protocol-risk-2026-12-04": [6, 23], "underwriting-pricing-2026-12-04": [6, 19], "monte-carlo-2026-12-04": [8, 27] });

  const mc = report.profiles.find(row => row.profile === "monte-carlo-2026-12-04")!;
  const rejected = mc.observations.find(row => row.id === "currency-rejected")!;
  rejected.observed!.errorCode = "REPLACED";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
  rejected.observed!.errorCode = "UNSUPPORTED_SIMULATION_POLICY";

  for (const profileId of ["wallet-risk-2026-12-04", "depeg-monitor-2026-12-04", "defi-protocol-risk-2026-12-04", "monte-carlo-2026-12-04"]) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model)!;
    const version = computed.observed!.modelVersion;
    computed.observed!.modelVersion = "substituted-1.0.0";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
    computed.observed!.modelVersion = version;
    const blocked = profile.observations.find(row => row.id === "proof-required-blocked");
    if (!blocked) continue;
    blocked.observed!.computationStatus = "passed";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
    blocked.observed!.computationStatus = "blocked";
  }

  const pricing = report.profiles.find(row => row.profile === "underwriting-pricing-2026-12-04")!;
  const reference = pricing.observations.find(row => row.id === "reference-experience")!;
  reference.observed!.minorDigits = 3;
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  reference.observed!.minorDigits = 2;
  const forbidden = pricing.observations.find(row => row.id === "forbidden-factor")!;
  forbidden.observed!.errorCode = "REPLACED";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
});

test("binds the Session 03 GF-M17/18, M25..M32, M38, M46..M49 and M77..M84 studies to model identity and money context", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const session03 = ["credit-memo-facts", "lp-report-facts", "scenario-comparison", "disclosure-facts", "disclosure-facts-supersession", "ecl", "irrbb",
    "deposit-behavior", "basel-rwa", "spin-off", "carve-out", "recapitalization", "purchase-allocation",
    "purchase-allocation-stepup", "growth-equity", "ipo", "startup", "financed-startup", "vc-valuation",
    "real-estate", "lease-buy", "debt", "working-capital", "runway", "regulatory-change", "esg-materiality"].map(name => `${name}-2026-12-04`);
  const counts = Object.fromEntries(admitted.filter(row => session03.includes(row.profile))
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, {
    "credit-memo-facts-2026-12-04": [8, 25], "lp-report-facts-2026-12-04": [6, 23], "scenario-comparison-2026-12-04": [6, 25],
    "disclosure-facts-2026-12-04": [5, 24], "disclosure-facts-supersession-2026-12-04": [7, 34],
    "ecl-2026-12-04": [8, 25], "irrbb-2026-12-04": [6, 22],
    "deposit-behavior-2026-12-04": [7, 23], "basel-rwa-2026-12-04": [8, 25], "spin-off-2026-12-04": [6, 24],
    "carve-out-2026-12-04": [7, 22], "recapitalization-2026-12-04": [6, 23], "purchase-allocation-2026-12-04": [7, 24],
    "purchase-allocation-stepup-2026-12-04": [7, 23], "growth-equity-2026-12-04": [7, 25], "ipo-2026-12-04": [7, 22],
    "startup-2026-12-04": [6, 19], "financed-startup-2026-12-04": [6, 24], "vc-valuation-2026-12-04": [7, 24],
    "real-estate-2026-12-04": [7, 25], "lease-buy-2026-12-04": [6, 21], "debt-2026-12-04": [7, 25],
    "working-capital-2026-12-04": [6, 23], "runway-2026-12-04": [7, 24], "regulatory-change-2026-12-04": [8, 23],
    "esg-materiality-2026-12-04": [8, 25],
  });

  // #192: the frozen disclosure-facts archive (1.0.0) is admitted only as replayed by disclosure-facts-1.1.0.
  const disclosure = report.profiles.find(row => row.profile === "disclosure-facts-2026-12-04")!;
  const replayed = disclosure.observations;
  disclosure.observations = JSON.parse(readFileSync(new URL(
    "../../services/quant-engine/tests/reference_studies/disclosure-facts-2026-12-04-observed.json", import.meta.url,
  ), "utf8")).cases;
  assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch|unitless_outcome_mismatch/);
  disclosure.observations = replayed;

  for (const profileId of session03) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model && row.observed.computationStatus !== "blocked")!;
    const version = computed.observed!.modelVersion;
    computed.observed!.modelVersion = "substituted-1.0.0";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/, profileId);
    computed.observed!.modelVersion = version;
    const rejected = profile.observations.find(row => row.observed?.errorCode)!;
    const code = rejected.observed!.errorCode;
    rejected.observed!.errorCode = "REPLACED";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/, profileId);
    rejected.observed!.errorCode = code;
  }

  // Money context is bound wherever the producer's input carries it, including nested contexts.
  for (const [profileId, context] of [["ecl-2026-12-04", (c: Case) => c.input!], ["spin-off-2026-12-04", (c: Case) => c.input!],
    ["debt-2026-12-04", (c: Case) => c.input!], ["working-capital-2026-12-04", (c: Case) => c.input!],
    ["lp-report-facts-2026-12-04", (c: Case) => c.input!.performance as Record<string, unknown>],
    ["carve-out-2026-12-04", (c: Case) => c.input!.separation as Record<string, unknown>],
    ["purchase-allocation-stepup-2026-12-04", (c: Case) => c.input!.allocation as Record<string, unknown>],
    ["financed-startup-2026-12-04", (c: Case) => c.input!.operating as Record<string, unknown>]] as const) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model && row.observed.computationStatus !== "blocked")!;
    const digits = computed.observed!.minorDigits;
    computed.observed!.minorDigits = 3;
    assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/, profileId);
    computed.observed!.minorDigits = digits;
    const money = context(computed);
    const currency = money.currency;
    money.currency = currency === "EUR" ? "USD" : "EUR";
    assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/, profileId);
    money.currency = currency;
  }
  for (const profileId of ["credit-memo-facts-2026-12-04", "ecl-2026-12-04", "basel-rwa-2026-12-04", "regulatory-change-2026-12-04",
    "esg-materiality-2026-12-04"]) {
    const blocked = report.profiles.find(row => row.profile === profileId)!.observations.find(row => row.id === "proof-required-blocked")!;
    blocked.observed!.computationStatus = "passed";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/, profileId);
    blocked.observed!.computationStatus = "blocked";
  }
  assert.deepEqual(validateOwnerReferenceReport(report, source).length, plans.length);
});

test("binds the Session 03 GF-M21, M22, M28, M49 kernel and GF-M42..M45 core studies to model identity and money context", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const names = ["merger-forecast", "merger-accrual", "accretion-forecast", "accretion-dated", "purchase-journals",
    "project-finance", "infrastructure", "renewable", "re-development", "accretion-sensitivity", "accretion-dated-sensitivity",
    "working-capital-forecast"].map(name => `${name}-2026-12-04`);
  const counts = Object.fromEntries(admitted.filter(row => names.includes(row.profile))
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, {
    "merger-forecast-2026-12-04": [7, 24], "merger-accrual-2026-12-04": [7, 22], "accretion-forecast-2026-12-04": [7, 22],
    "accretion-dated-2026-12-04": [6, 23], "purchase-journals-2026-12-04": [8, 24], "project-finance-2026-12-04": [7, 24],
    "infrastructure-2026-12-04": [7, 23], "renewable-2026-12-04": [6, 25], "re-development-2026-12-04": [7, 25],
    "accretion-sensitivity-2026-12-04": [6, 25], "accretion-dated-sensitivity-2026-12-04": [6, 24],
    "working-capital-forecast-2026-12-04": [6, 24],
  });

  for (const profileId of names) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model)!;
    const version = computed.observed!.modelVersion;
    computed.observed!.modelVersion = "substituted-1.0.0";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/, profileId);
    computed.observed!.modelVersion = version;
    const rejected = profile.observations.find(row => row.observed?.errorCode)!;
    const code = rejected.observed!.errorCode;
    rejected.observed!.errorCode = "REPLACED";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/, profileId);
    rejected.observed!.errorCode = code;
  }

  const nested = (c: Case, ...keys: string[]) => keys.reduce((value, key) => value[key] as Record<string, unknown>, c.input!);
  for (const [profileId, context] of [["merger-forecast-2026-12-04", (c: Case) => nested(c, "transaction")],
    ["accretion-forecast-2026-12-04", (c: Case) => nested(c, "forecast", "transaction")],
    ["accretion-dated-2026-12-04", (c: Case) => nested(c, "forecast", "transaction")],
    ["purchase-journals-2026-12-04", (c: Case) => nested(c, "stepup", "allocation")],
    ["project-finance-2026-12-04", (c: Case) => c.input!], ["infrastructure-2026-12-04", (c: Case) => nested(c, "project")],
    ["renewable-2026-12-04", (c: Case) => nested(c, "project")], ["re-development-2026-12-04", (c: Case) => nested(c, "debt")],
    ["accretion-sensitivity-2026-12-04", (c: Case) => nested(c, "baseForecast", "transaction")],
    ["accretion-dated-sensitivity-2026-12-04", (c: Case) => nested(c, "sensitivity", "baseForecast", "transaction")]] as const) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model)!;
    const digits = computed.observed!.minorDigits;
    computed.observed!.minorDigits = 3;
    assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/, profileId);
    computed.observed!.minorDigits = digits;
    const money = context(computed);
    const currency = money.currency;
    money.currency = currency === "EUR" ? "USD" : "EUR";
    assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/, profileId);
    money.currency = currency;
  }
  assert.deepEqual(validateOwnerReferenceReport(report, source).length, plans.length);
});

test("binds the GF-M19..GF-M24 transaction model identities and root money units", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const names = ["liquidation", "real-options", "merger", "accretion-dilution", "lbo", "mbo"].map(name => `${name}-2026-12-04`);
  const counts = Object.fromEntries(admitted.filter(row => names.includes(row.profile))
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, { "liquidation-2026-12-04": [10, 47], "real-options-2026-12-04": [10, 37], "merger-2026-12-04": [9, 45],
    "accretion-dilution-2026-12-04": [8, 33], "lbo-2026-12-04": [7, 34], "mbo-2026-12-04": [9, 27] });

  for (const profileId of names) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const computed = profile.observations.find(row => row.observed?.model)!;
    const model = computed.observed!.model;
    computed.observed!.model = "GF-M00";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
    computed.observed!.model = model;
    const rejected = profile.observations.find(row => row.observed?.errorCode)!;
    const code = rejected.observed!.errorCode;
    rejected.observed!.errorCode = "REPLACED";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
    rejected.observed!.errorCode = code;
  }

  // GF-M19/20/21 bind root money units; GF-M22 binds its nested transaction to the result root.
  for (const [profileId, caseId] of [["liquidation-2026-12-04", "reference-seniority"], ["merger-2026-12-04", "cash-deal"],
    ["real-options-2026-12-04", "zero-vol-delay"], ["accretion-dilution-2026-12-04", "stub-period-dilution"]]) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const row = profile.observations.find(item => item.id === caseId)!;
    row.observed!.currency = "EUR";
    assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
    row.observed!.currency = "USD";
  }
  validateOwnerReferenceReport(report, source);
});

test("binds the Session 06 GF-M42..M45 adapter and GF-M61..M68 trading studies to model identity", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const expected: Record<string, [number, number]> = {
    "project-finance-sensitivity-2026-12-04": [4, 17], "tariff-escalation-2026-12-04": [4, 20], "ppa-settlement-2026-12-04": [7, 13],
    "re-development-appraisal-2026-12-04": [5, 12], "merger-arbitrage-2026-12-04": [12, 36], "fx-triangular-2026-12-04": [7, 25],
    "calendar-spread-2026-12-04": [9, 20], "vol-arb-2026-12-04": [7, 18], "market-making-2026-12-04": [2, 10],
    "hft-signal-2026-12-04": [5, 19], "multifactor-ranking-2026-12-04": [9, 22], "momentum-screener-2026-12-04": [5, 24],
  };
  const counts = Object.fromEntries(admitted.filter(row => row.profile in expected)
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, expected);

  for (const profileId of Object.keys(expected)) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    // Identity only: these producers report rates, ratios, price units or nested currencies, not a root money context.
    assert.equal(plans.find(plan => plan.id === profileId)!.unitBinding!.inputPath, null);
    const computed = profile.observations.find(row => row.observed?.model)!;
    const version = computed.observed!.modelVersion;
    computed.observed!.modelVersion = "substituted-1.0.0";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/, profileId);
    computed.observed!.modelVersion = version;
    computed.observed!.experimentStatus = "passed";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/, profileId);
    computed.observed!.experimentStatus = "not_run";
    const rejected = profile.observations.find(row => row.observed?.errorCode);
    if (rejected) {
      const code = rejected.observed!.errorCode;
      rejected.observed!.errorCode = "REPLACED";
      assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/, profileId);
      rejected.observed!.errorCode = code;
    }
  }
  assert.deepEqual(validateOwnerReferenceReport(report, source).length, plans.length);
});

test("binds the Session 07 GF-M54..GF-M60 strategy studies to model identity and controlled outcomes", () => {
  const report = envelope();
  const admitted = validateOwnerReferenceReport(report, source);
  const names = ["reversal-detector", "macro-signal", "carry-trade", "stat-arb-deterministic", "pairs-trading", "convertible-arb",
    "fixed-income-arb"].map(name => `${name}-2026-12-04`);
  const counts = Object.fromEntries(admitted.filter(row => names.includes(row.profile))
    .map(row => [row.profile, [row.observations.length, Object.values(row.metrics).reduce((sum, metric) => sum + metric.matched, 0)]]));
  assert.deepEqual(counts, { "reversal-detector-2026-12-04": [4, 18], "macro-signal-2026-12-04": [3, 13], "carry-trade-2026-12-04": [4, 12],
    "stat-arb-deterministic-2026-12-04": [4, 10], "pairs-trading-2026-12-04": [3, 8], "convertible-arb-2026-12-04": [4, 7],
    "fixed-income-arb-2026-12-04": [4, 13] });
  // The failed first stat-arb receipt is retained in the study archive but never admitted.
  assert.ok(!plans.some(plan => plan.id === "stat-arb-2026-12-04"));

  for (const profileId of names) {
    const profile = report.profiles.find(row => row.profile === profileId)!;
    const blocked = profile.observations.find(row => row.id === "proof_required_blocked")!;
    const version = blocked.observed!.modelVersion;
    blocked.observed!.modelVersion = "substituted-1.0.0";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
    blocked.observed!.modelVersion = version;
    blocked.observed!.experimentStatus = "passed";
    assert.throws(() => validateOwnerReferenceReport(report, source), /model_binding_mismatch/);
    blocked.observed!.experimentStatus = "not_run";
    const rejected = profile.observations.find(row => row.observed?.errorCode);
    if (!rejected) continue;
    const code = rejected.observed!.errorCode;
    rejected.observed!.errorCode = "REPLACED";
    assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
    rejected.observed!.errorCode = code;
  }
  validateOwnerReferenceReport(report, source);
});

test("admits the supplemental NMD population with exact observations and its separate receipt", () => {
  const report = envelope();
  const profiles = validateOwnerReferenceReport(report, source);
  const original = profiles.find(row => row.profile === "irrbb-2026-12-04")!;
  const nmd = report.profiles.find(row => row.profile === "irrbb-nmd-stress-2026-12-05")!;
  assert.equal(original.observations.length, 6);
  assert.equal(nmd.observations.length, 33);
  assert.equal(nmd.experiment_status, "not_run");
  assert.equal(nmd.metrics["exact-numeric-comparisons"].matched, 1164);
  assert.equal(nmd.metrics["exact-structural-comparisons"].matched, 315);

  const differenceDigest = nmd.archived_differences_sha256;
  nmd.archived_differences_sha256 = "0".repeat(64);
  assert.throws(() => validateOwnerReferenceReport(report, source), /difference_receipt_mismatch/);
  nmd.archived_differences_sha256 = differenceDigest;

  const cases = nmd.observations;
  nmd.observations = cases.slice(1);
  assert.throws(() => validateOwnerReferenceReport(report, source), /case_coverage/);
  nmd.observations = cases;

  const blocked = cases.find(row => row.id === "proof-unavailable")!.observed!;
  blocked.computationStatus = "computed";
  assert.throws(() => validateOwnerReferenceReport(report, source), /unitless_outcome_mismatch/);
  blocked.computationStatus = "blocked";

  const observed = cases.find(row => row.id === "nonparallel-runoff")!.observed!;
  observed.currency = "EUR";
  assert.throws(() => validateOwnerReferenceReport(report, source), /numerical_unit_mismatch/);
  observed.currency = "USD";
  const results = observed.results as { niiMinor: string }[];
  results[0].niiMinor = "-226";
  assert.throws(() => validateOwnerReferenceReport(report, source), /complete_observations_mismatch/);
});
