import { z } from "zod";
import { bytesDigest, immutable } from "@gefi/schemas/domain/common";

const METHODS = ["all", "correlation_top4", "raw_alpha", "bonferroni", "bh", "by"] as const;
const ARMS = [...METHODS, "all_fixed_0.75", "no_position"] as const;
const count = z.number().int().nonnegative().max(1_000_000);
const finite = z.number().finite();
const id = z.string().min(1).max(128);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const range = z.tuple([count, count]);
const familySchema = z.object({ range, declaredCandidateCount: count,
  eligible: z.array(z.object({ id, assets: z.array(id).length(2), statistic: finite,
    pNumerator: count, pDenominator: count.positive(), pvalue: finite.min(0).max(1) }).passthrough()).max(16),
  excluded: z.array(z.object({ id, reason: id }).strict()).max(16), nullDistributionSha256: hash }).passthrough();
const stability = z.object({ id, observedBars: count, requestedBars: count,
  coverage: z.enum(["complete", "delisting_truncated"]), ar1: finite.nullable(), stdRatio: finite.nullable(),
  training3SigmaExceedanceFraction: finite.min(0).max(1).nullable() }).strict();
const decision = z.object({ innerSelected: z.array(id).max(16), selected: z.array(id).max(16),
  thresholdScores: z.array(z.object({ threshold: finite, validationNetPnl: finite }).strict()).max(3), threshold: finite.nullable() }).strict();
const summary = z.object({ observations: count, netPnlFractionOfInitialCapital: finite, sampleMeanPerBar: finite,
  sampleStdPerBar: finite.nonnegative(), annualizedVolatilityIIDDiagnostic: finite.nonnegative(),
  annualizedSharpeToZeroIIDDiagnostic: finite.nullable(), maxDrawdownFractionOfInitialCapital: finite.nonnegative() }).passthrough();
const arm = z.object({ summary: summary.nullable(), selectedPairCount: count.optional(),
  selectedUnrelated: z.array(id).optional(), falseDiscoveryProportion: finite.min(0).max(1).optional(),
  spreadStability: z.array(stability).max(16).optional() }).passthrough();
const protocolSchema = z.object({ id: z.literal("GF-M57-SYN-SELECT1"), version: z.literal("v1"), issue: z.literal(169),
  scope: z.literal("public_authored_synthetic_selection_diagnostic"), fullModelExperimentStatus: z.literal("not_run"),
  seeds: z.array(count).min(1).max(5), bars: count.positive(),
  pairs: z.object({ stable: count.max(16), unrelated: count.max(16), break: count.max(16), delist: count.max(16) }).strict(),
  splits: z.array(z.object({ train: range, test: range }).strict()).min(1).max(3),
  inner: z.object({ validationBars: count, embargoBars: count }).passthrough(), screenMethods: z.array(z.enum(METHODS)).length(6),
  alpha: z.string().regex(/^0\.[0-9]+$/), diagnostic: z.object({ family: id.max(1024), controls: z.string().min(1),
    null: z.string().min(1), pvalue: z.string().min(1), limitation: z.string().min(1) }).passthrough(),
  ledger: z.object({ producer: z.literal("stat-arb-causal-1.0.0"), sha256: hash, units: z.string().min(1) }).passthrough(),
  performanceAcceptance: z.string().min(1) }).passthrough();
const reportSchema = z.object({ scope: z.literal("public_authored_synthetic_selection_diagnostic"), studyId: z.literal("GF-M57-SYN-SELECT1"),
  fullModelExperimentStatus: z.literal("not_run"), mechanicalStatus: z.enum(["passed", "failed", "inconclusive"]),
  admissionStatus: z.literal("not_admitted"), sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), protocolSha256: hash,
  counts: z.object({ panels: count, folds: count, uniqueFormationHypotheses: count, innerThresholdTrials: count }).passthrough(),
  sources: z.record(z.string(), hash), limitations: z.array(z.string()),
  folds: z.array(z.object({ seed: count, fold: count, split: z.object({ train: range, test: range }).strict(),
    freeze: z.object({ inner: familySchema, outer: familySchema, innerValidation: range,
      decisions: z.record(z.string(), decision) }).passthrough(),
    allCandidateHeldoutStability: z.array(stability).max(16), arms: z.record(z.string(), arm) }).passthrough()).max(15),
}).passthrough();

export type StatArbArtifact = { bytes: Uint8Array; sha256: string };
const fail = (code: string): never => { throw new Error(`stat_arb_readback_${code}`); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const unique = (xs: string[]) => new Set(xs).size === xs.length;
const correction = { all: "none", correlation_top4: "none_correlation_ranking_baseline", raw_alpha: "uncorrected_alpha",
  bonferroni: "bonferroni", bh: "benjamini_hochberg", by: "benjamini_yekutieli", all_fixed_0_75: "none_fixed_threshold_baseline",
  no_position: "not_applicable_no_position_baseline" } as const;
async function json(artifact: StatArbArtifact, limit: number) {
  // Snapshot before awaiting WebCrypto: callers/cache buffers may be mutable.
  // The verified digest and parsed bytes must describe the same evidence.
  const input = artifact.bytes, expected = artifact.sha256;
  hash.parse(expected);
  if (input.byteLength > limit) fail("artifact_identity");
  const bytes = new Uint8Array(input);
  if (await bytesDigest(bytes) !== expected) fail("artifact_identity");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/** Typed projection of ALREADY retrieved evidence. The expected artifact digests
 * must come from the trusted retained record, not a permission-granting HTTP
 * caller. This grants no access/admission, runs no producer and computes no
 * candidate score, fit, correction membership, threshold or confidence interval.
 */
export async function statArbSelection(protocolArtifact: StatArbArtifact, resultArtifact: StatArbArtifact | null) {
  const p = protocolSchema.parse(await json(protocolArtifact, 32768));
  if (!same(p.screenMethods, METHODS) || !unique(p.seeds.map(String))) fail("protocol_population");
  const declared = Object.entries(p.pairs).flatMap(([kind, n]) => Array.from({ length: n }, (_, i) => `${kind}-${i}`));
  if (declared.length > 16 || !declared.length) fail("declared_family");
  const expected = p.seeds.flatMap(seed => p.splits.map((split, fold) => ({ seed, fold, split })));
  const population = { seeds: p.seeds, barsPerPanel: p.bars, pairClasses: p.pairs, pairsPerPanel: declared.length,
    expectedOuterWindows: expected.length, candidateCountUnit: "eligible_pair_per_formation" as const,
    repeatedHypothesisCountUnit: "inner_and_outer_pair_formation_records_not_global_correction_family" as const };
  const provenance = { protocolSha256: protocolArtifact.sha256, reportSha256: resultArtifact?.sha256 ?? null,
    producer: p.ledger.producer, producerSha256: p.ledger.sha256 };
  const uncertainty = { confidenceInterval: null, confidenceLevel: null,
    status: "not_recorded" as const,
    reason: "No per-window confidence interval was registered or retained; spread coverage/std/AR1 and IID volatility are descriptive diagnostics, not interval estimates." };
  if (!resultArtifact) return immutable({ availability: "unavailable_missing_result" as const, studyId: p.id,
    fullModelExperimentStatus: p.fullModelExperimentStatus, admission: "not_admitted" as const, mechanicalStatus: null,
    provenance, population: { ...population, recordedCounts: null },
    correctionFamilyRule: p.diagnostic.family, correctionControls: p.diagnostic.controls, alpha: p.alpha,
    windows: expected.map(w => ({ ...w, availability: "unavailable_missing_result", families: null,
      methods: null, uncertainty: { ...uncertainty, status: "unavailable_missing_result" } })), scope: p.scope });
  const r = reportSchema.parse(await json(resultArtifact, 4 * 1024 * 1024));
  if (r.protocolSha256 !== protocolArtifact.sha256 || r.sources["platform/services/quant-engine/gefi_quant/stat_arb_causal.py"] !== p.ledger.sha256) fail("source_binding");
  if (r.counts.panels !== p.seeds.length || r.counts.folds !== expected.length || r.folds.length !== expected.length
    || !unique(r.folds.map(w => `${w.seed}/${w.fold}`))) fail("window_population");
  let hypotheses = 0, trials = 0;
  function family(f: z.infer<typeof familySchema>, wanted: number[]) {
    const ids = [...f.eligible.map(c => c.id), ...f.excluded.map(c => c.id)];
    if (!same(f.range, wanted) || f.declaredCandidateCount !== declared.length || !unique(ids)
      || !same([...ids].sort(), [...declared].sort())) fail("candidate_family");
    for (const c of f.eligible) if (!c.pNumerator || c.pNumerator > c.pDenominator
      || c.pvalue !== c.pNumerator / c.pDenominator) fail("recorded_pvalue");
    hypotheses += f.eligible.length;
    return { range: f.range, declaredCount: f.declaredCandidateCount, eligibleCount: f.eligible.length, excludedCount: f.excluded.length,
      eligible: f.eligible.map(c => ({ id: c.id, assets: c.assets, pNumerator: c.pNumerator, pDenominator: c.pDenominator,
        pvalue: c.pvalue, statistic: c.statistic })), excluded: f.excluded, nullDistributionSha256: f.nullDistributionSha256 };
  }
  const windows = expected.map(w => {
    const f = r.folds.find(f => f.seed === w.seed && f.fold === w.fold) ?? fail("window_identity");
    if (!same(f.split, w.split) || w.split.train[1] >= w.split.test[0]) fail("window_identity");
    const innerEnd = w.split.train[1] - p.inner.validationBars - p.inner.embargoBars;
    if (!same(f.freeze.innerValidation, [w.split.train[1] - p.inner.validationBars, w.split.train[1]])) fail("inner_window_identity");
    const families = { inner: family(f.freeze.inner, [w.split.train[0], innerEnd]), outer: family(f.freeze.outer, w.split.train) };
    const eligible = new Set(families.outer.eligible.map(c => c.id)), innerEligible = new Set(families.inner.eligible.map(c => c.id));
    function coverage(rows: z.infer<typeof stability>[]) {
      if (!unique(rows.map(c => c.id))) fail("diagnostic_identity");
      for (const c of rows) if (!eligible.has(c.id) || c.requestedBars !== w.split.test[1] - w.split.test[0]
        || c.observedBars > c.requestedBars || (c.coverage === "complete") !== (c.observedBars === c.requestedBars)) fail("diagnostic_coverage");
      return rows;
    }
    const diagnostics = coverage(f.allCandidateHeldoutStability);
    if (!same(diagnostics.map(c => c.id).sort(), [...eligible].sort())) fail("diagnostic_population");
    if (!same(Object.keys(f.arms).sort(), [...ARMS].sort())
      || !same(Object.keys(f.freeze.decisions).sort(), ARMS.filter(a => a !== "no_position").sort())) fail("method_identity");
    const methods = Object.fromEntries(ARMS.map(method => {
      const a = f.arms[method]!, baseline = method === "no_position", d = f.freeze.decisions[method];
      const selected = baseline ? [] : d!.selected, innerSelected = baseline ? [] : d!.innerSelected;
      if (!unique(selected) || !unique(innerSelected) || selected.some(id => !eligible.has(id)) || innerSelected.some(id => !innerEligible.has(id))) fail("selected_family");
      if (!baseline && (a.selectedPairCount !== selected.length || !a.spreadStability || !a.selectedUnrelated
        || a.falseDiscoveryProportion === undefined || !same(a.spreadStability.map(c => c.id).sort(), [...selected].sort()))) fail("selected_count");
      if (d && method !== "all_fixed_0.75") trials += d.thresholdScores.length;
      if (!baseline && (!unique(a.selectedUnrelated!) || a.selectedUnrelated!.some(id => !selected.includes(id))
        || (selected.length > 0 && a.falseDiscoveryProportion !== a.selectedUnrelated!.length / selected.length))) fail("false_selection_population");
      const spread = baseline ? [] : coverage(a.spreadStability!);
      if (spread.some(row => !same(row, diagnostics.find(v => v.id === row.id)))) fail("diagnostic_binding");
      // Preserve recorded empty-set convention separately; no selections do not
      // establish zero false-discovery risk or a precise/zero-width interval.
      return [method, { correction: correction[method === "all_fixed_0.75" ? "all_fixed_0_75" : method], alpha: p.alpha,
        correctionFamilySizes: { inner: baseline || method === "all_fixed_0.75" ? null : families.inner.eligibleCount,
          outer: baseline ? null : families.outer.eligibleCount }, correctionFamilyRule: p.diagnostic.family,
        selected, innerSelected, selectedPairCount: baseline ? null : a.selectedPairCount,
        unrelatedFalseSelections: baseline ? null : a.selectedUnrelated,
        recordedFalseDiscoveryProportion: a.falseDiscoveryProportion ?? null,
        falseDiscoveryProportion: selected.length ? a.falseDiscoveryProportion! : null,
        selectionAvailability: baseline ? "not_applicable_baseline" : eligible.size === 0 ? "no_eligible_candidates" : selected.length ? "selected" : "no_candidates_selected",
        threshold: d?.threshold ?? null, innerThresholdScores: d?.thresholdScores ?? null,
        summary: a.summary, summaryUnits: p.ledger.units,
        observedLedgerBars: a.summary?.observations ?? null, selectedSpreadDiagnostics: spread,
        uncertainty: { ...uncertainty, selectedPairWindows: baseline ? null : selected.length } }] as const;
    }));
    return { ...w, availability: eligible.size ? "recorded" : "no_eligible_candidates", families,
      allCandidateHeldoutStability: diagnostics, innerValidation: f.freeze.innerValidation, methods, uncertainty };
  });
  if (hypotheses !== r.counts.uniqueFormationHypotheses || trials !== r.counts.innerThresholdTrials) fail("recorded_counts");
  return immutable({ availability: "recorded" as const, studyId: r.studyId, fullModelExperimentStatus: r.fullModelExperimentStatus,
    admission: r.admissionStatus, mechanicalStatus: r.mechanicalStatus, provenance: { ...provenance, sourceRevision: r.sourceRevision },
    population: { ...population, recordedCounts: r.counts }, windows, scope: r.scope,
    correctionFamilyRule: p.diagnostic.family, correctionControls: p.diagnostic.controls, alpha: p.alpha,
    nullCalibration: { description: p.diagnostic.null, pvalueRule: p.diagnostic.pvalue, limitations: p.diagnostic.limitation },
    performanceAcceptance: p.performanceAcceptance, limitations: r.limitations });
}
