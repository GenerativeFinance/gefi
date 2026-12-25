// Builds the evaluation evidence view's data from the repository's recorded evidence files.
// Pure functions: scripts/build-evaluation-evidence.mjs runs them over the source files and commits the
// small extract (evaluation-evidence.json); the unit test re-derives it and fails on any drift.
// Nothing here measures anything: every value is read from a recorded artifact and keeps its unit.

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Dot path over a recorded output ("projection.periods.0.closingMinor"); `undefined` when absent. */
export function readPath(document: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value === null || typeof value !== "object") return undefined;
    return Object.prototype.hasOwnProperty.call(value, key) ? (value as Obj)[key] : undefined;
  }, document);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * GF-M38 frozen reference study: each hand-derived check, the case it covers, and the value the recorded
 * engine output holds at the check's path. `matches` is computed here, not copied from a status.
 */
export function runwayStudy(inputs: Obj, observed: Obj, source: { inputs: string; observed: string }) {
  const cases = (inputs.cases as Obj[]).map((item) => {
    const record = (observed.cases as Obj[]).find((candidate) => candidate.id === item.id);
    const output = record?.observed ?? null;
    const checks = (item.checks as Obj[]).map((check) => {
      const value = output === null ? undefined : readPath(output, check.path);
      return { path: check.path as string, expected: check.expected as Json,
        observed: value === undefined ? null : (value as Json), present: value !== undefined, matches: value !== undefined && same(value, check.expected) };
    });
    const cash = item.input?.cash ?? {};
    return {
      id: item.id as string,
      reference: item.reference as string,
      currency: (cash.currency ?? null) as string | null,
      minorDigits: (cash.minorDigits ?? null) as number | null,
      outcome: output && "errorCode" in output ? (`refused: ${output.errorCode}` as string) : "computed",
      inputUnchanged: record?.inputUnchanged === true,
      checks,
    };
  });
  const checks = cases.flatMap((item) => item.checks);
  return {
    study: inputs.profile as string,
    entry: `${inputs.module}.${inputs.entry}`,
    scope: observed.scope as string,
    status: observed.status as string,
    experimentStatusInStudy: observed.experimentStatus as string,
    inputSha256: observed.inputSha256 as string,
    moduleSha256: observed.moduleSha256 as string,
    sourceRevision: observed.sourceRevision as string,
    command: (observed.command as string[]).map((part) => part.replace(/^.*\/platform\//, "platform/")).join(" "),
    limitations: observed.limitations as string[],
    source,
    total: checks.length,
    matched: checks.filter((check) => check.matches).length,
    cases,
  };
}

/**
 * Recorded result lines for one experiment from the Session 03 results document, e.g.
 * "- Criteria: `reference-check-agreement` = 24 checks (n=24); ...". Units stay as recorded.
 */
export function recordedExperiment(markdown: string, experimentId: string) {
  const start = markdown.indexOf(`### ${experimentId} `);
  if (start < 0) throw new Error(`no recorded result for ${experimentId}`);
  const end = markdown.indexOf("\n### ", start + 4);
  const section = markdown.slice(start, end < 0 ? undefined : end);
  const heading = section.split("\n")[0];
  const status = /\*\*(\w+)\*\*/.exec(heading)?.[1] ?? "unknown";
  const line = (label: string) => section.split("\n").find((row) => row.startsWith(`- ${label}: `))?.slice(label.length + 4) ?? "";
  const parse = (text: string) => text.replace(/\.$/, "").split("; ").filter(Boolean).map((part) => {
    const match = /^`([^`]+)` = (-?[\d.]+) (.+?)(?: \(n=(\d+)\))?$/.exec(part.trim());
    if (!match) throw new Error(`unrecognised recorded metric: ${part}`);
    return { id: match[1], value: Number(match[2]), unit: match[3], n: match[4] ? Number(match[4]) : null };
  });
  return { heading: heading.replace(/^### /, ""), status, criteria: parse(line("Criteria")), descriptive: parse(line("Descriptive")),
    population: line("Population").replace(/\.$/, "") };
}

/** The registered GF-M38 protocol joined with the recorded values; a criterion without a recorded value says so. */
export function runwayExperiment(protocol: Obj, recorded: ReturnType<typeof recordedExperiment>, source: { protocol: string; results: string }) {
  return {
    experimentId: protocol.experimentId as string,
    protocolVersion: protocol.version as string,
    registeredAt: protocol.registeredAt as string,
    registeredBy: protocol.registeredBy as string,
    status: recorded.status,
    baseline: protocol.baseline as { kind: string; source: string },
    dataSplit: protocol.dataSplit.rationale as string,
    informationCutoff: protocol.informationCutoff as string,
    dataRights: protocol.dataRights as string,
    proofStatus: protocol.proofStatus as string,
    population: recorded.population,
    perturbationGrid: protocol.population.perturbationGrid.appliesTo as string,
    criteria: (protocol.criteria as Obj[]).map((criterion) => {
      const value = recorded.criteria.find((item) => item.id === criterion.metricId);
      return { id: criterion.id as string, unit: criterion.unit as string, operator: criterion.operator as string,
        threshold: criterion.threshold as Json, description: criterion.description as string,
        value: value?.value ?? null, n: value?.n ?? null,
        unavailable: value ? null : "No value is recorded for this criterion in the results document." };
    }),
    descriptive: recorded.descriptive,
    source,
  };
}

type Metric = { value: number | null; unit?: string; denominator?: number | null; interval?: Obj };

const addMonths = (month: string, count: number) => {
  const [year, index] = month.split("-").map(Number);
  const total = year * 12 + index - 1 + count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};
/** Why a regime has no scored unit: the protocol's stress months against this attempt's horizon months. */
function regimeReason(attempt: Obj, protocol: Obj, regime: string) {
  const origins = (attempt.stage === "development" ? protocol.partitions.development.origins : protocol.partitions.final.origins) as string[];
  const horizon = new Set(origins.flatMap((origin) => Array.from({ length: protocol.horizonMonths as number }, (_, k) => addMonths(origin, k))));
  const months = [...horizon].sort();
  const stress = (protocol.dgp.stressMonths as string[]).filter((month) => horizon.has(month));
  const noted = (protocol.developmentHistory as Obj[]).find((row) => /no stress horizon/.test(row.finding));
  return regime === "stress" && stress.length === 0
    ? `No stress month of the registered synthetic process falls in this attempt's horizon months (${months[0]} to ${months.at(-1)}).` +
      (noted ? ` Development attempt ${noted.attempt} records "no stress horizon in development".` : "")
    : `No scored unit falls in the ${regime} regime.`;
}

/** Unavailable values inside one ENG-28 attempt, each with the reason the attempt itself records. */
function unavailableIn(attempt: Obj, protocol: Obj) {
  const items: { metric: string; detail: string; reason: string }[] = [];
  const regimes = attempt.descriptive?.["crps-difference-by-regime"] ?? {};
  for (const [regime, value] of Object.entries<Obj>(regimes))
    if (value.value === null)
      items.push({ metric: `crps-difference-by-regime · ${regime}`, detail: `0 ${regime} units were scored`,
        reason: regimeReason(attempt, protocol, regime) });
  const reasons = new Map<string, string[]>();
  for (const unit of (attempt.nonComputedOutputs ?? []) as Obj[])
    for (const [method, reason] of Object.entries<string>(unit.reasons ?? {}))
      reasons.set(`${method}: ${reason}`, [...(reasons.get(`${method}: ${reason}`) ?? []), unit.id]);
  for (const [reason, ids] of reasons)
    items.push({ metric: "generator output", detail: `${ids.length} eligible units (${ids.join(", ")})`, reason: `Recorded reason ${reason}` });
  const missing = ((attempt.units ?? []) as Obj[]).filter((unit) => unit.staticRunway?.status === "missing");
  const brier = attempt.descriptive?.["zero-cash-brier"];
  if (missing.length) {
    const why = [...new Set(missing.map((unit) => unit.staticRunway.reason ?? "not recorded"))].join(", ");
    items.push({ metric: "static runway (and its zero-cash rule Brier score)",
      detail: `${missing.length} of ${attempt.population.scored} units; the rule is scored on ${brier?.staticRunwayRuleDenominator ?? "?"}`,
      reason: `Recorded reason ${why}: ${/missing when the last month is unreported/.test(protocol.cashSemantics) ? "the protocol defines static runway as missing when the last month is unreported." : protocol.cashSemantics}` });
  }
  return items;
}

function failed(attempt: Obj) {
  return Object.entries<string>(attempt.decision.criteria).filter(([, status]) => status !== "passed").map(([id, status]) => `${id} ${status}`);
}

/** ENG-28 cash-flow generator: registered protocol, the final holdout attempt, and every retained development attempt. */
export function generatorEvidence(protocol: Obj, final: Obj, developments: Obj[], source: Record<string, string>) {
  const metrics = final.metrics as Record<string, Metric>;
  const primary = metrics["scaled-crps-difference"];
  const describe = (id: string) => final.descriptive[id] as Metric;
  return {
    experimentId: protocol.experimentId as string,
    protocolId: protocol.id as string,
    protocolVersion: protocol.version as string,
    protocolCommit: final.protocolCommit as string,
    protocolDigest: final.protocolDigest as string,
    registeredAt: protocol.registeredAt as string,
    generator: final.generatorVersion as string,
    engine: protocol.engine.method as string,
    sourceRevision: final.sourceRevision as string,
    treeDirty: final.treeDirty === true,
    stage: final.stage as string,
    attempt: final.attempt as number,
    status: final.decision.status as string,
    target: protocol.target as string,
    horizonMonths: protocol.horizonMonths as number,
    paths: protocol.paths as number,
    claimsScope: protocol.claimsScope as string,
    dataRights: protocol.dataRights as string,
    proofStatus: protocol.proofStatus as string,
    population: {
      units: final.population.units as number,
      entities: final.population.entities as number,
      origins: protocol.partitions.final.origins as string[],
      holdout: protocol.partitions.final.purpose as string,
      eligibility: protocol.eligibility.labelRule as string,
      minObservedMonths: protocol.eligibility.minObservedMonths as number,
      excludedByReason: final.population.excludedByReason as Record<string, number>,
    },
    baseline: { id: protocol.baseline.id as string, kind: protocol.baseline.kind as string, information: protocol.baseline.information as string },
    primary: {
      metric: "scaled-crps-difference", unit: primary.unit!, value: primary.value!, denominator: primary.denominator!,
      interval: primary.interval as { level: number; lower: number; upper: number; clusters: number; replications: number; seed: number },
      reading: "Model CRPS minus baseline CRPS for the 6-month cumulative net operating cash flow, scaled by each entity's mean monthly receipts. Negative favours the generator.",
      rule: (protocol.criteria as Obj[]).find((criterion) => criterion.id === "primary-scaled-crps")!.description as string,
      crpsModel: describe("crps-model-mean").value!, crpsBaseline: describe("crps-baseline-mean").value!,
    },
    criteria: (protocol.criteria as Obj[]).map((criterion) => {
      const value = metrics[criterion.metricId];
      return { id: criterion.id as string, unit: criterion.unit as string, operator: criterion.operator as string, threshold: criterion.threshold as Json,
        value: value?.value ?? null, denominator: value?.denominator ?? null, status: final.decision.criteria[criterion.id] ?? "not recorded" };
    }),
    descriptive: {
      baselineCoverage90: describe("baseline-coverage-90").value!,
      byRegime: final.descriptive["crps-difference-by-regime"] as Record<string, { denominator: number; value: number | null }>,
      zeroCash: final.descriptive["zero-cash-brier"] as Obj,
      staticRunway: final.descriptive["static-runway-status-counts"] as Record<string, number>,
      seedDispersion: final.descriptive["seed-dispersion"] as Obj,
    },
    excluded: (final.excludedUnits as Obj[]).map((unit) => ({ id: unit.id as string, reason: unit.reason as string,
      detail: unit.reason === "label_missing" ? `horizon month unreported: ${(unit.missingMonths as string[]).join(", ")}`
        : `${unit.observedMonths} observed months (minimum ${protocol.eligibility.minObservedMonths}), ${unit.stressMonths} stress months` })),
    unavailable: unavailableIn(final, protocol),
    secondary: { status: final.secondaryComparison.status as string, statusReason: final.secondaryComparison.statusReason as string,
      method: `moving block, block ${final.secondaryComparison.bootstrap.blockLength}`,
      interval: { lower: final.secondaryComparison.bootstrap.lower as number, upper: final.secondaryComparison.bootstrap.upper as number } },
    attempts: developments.map((attempt) => {
      const history = (protocol.developmentHistory as Obj[]).find((row) => row.attempt === attempt.attempt)!;
      const value = attempt.metrics["scaled-crps-difference"] as Metric;
      return { attempt: attempt.attempt as number, stage: attempt.stage as string, generator: attempt.generatorVersion as string,
        status: attempt.decision.status as string, finding: history.finding as string, failed: failed(attempt),
        units: attempt.population.scored as number, entities: attempt.population.entities as number,
        primary: { value: value.value!, lower: value.interval!.lower as number, upper: value.interval!.upper as number },
        coverage90: (attempt.metrics["coverage-90"] as Metric).value!, unavailable: unavailableIn(attempt, protocol) };
    }),
    registrationNote: protocol.registrationNote as string,
    source,
  };
}

export type RunwayStudy = ReturnType<typeof runwayStudy>;
export type RunwayExperiment = ReturnType<typeof runwayExperiment>;
export type GeneratorEvidence = ReturnType<typeof generatorEvidence>;

/**
 * What has been checked on the analyst's selected result. Published studies ran on their own frozen inputs;
 * only the reconciliation recomputed for this run in this browser applies to it.
 */
export function checksForSelectedRun(run: { id: string; origin: string; assumptionVersion: string }, reconciled: boolean) {
  const changed = run.origin === "local_session";
  return {
    runId: run.id,
    changed,
    summary: changed
      ? `You changed assumptions (${run.assumptionVersion}). Only the reconciliation below has run on ${run.id}; no published study check has run on it.`
      : `Only the reconciliation below has run on ${run.id}; no published study check has run on it.`,
    rows: [
      { id: "reconciliation", label: "Cash reconciliation: opening cash plus each period's net flow equals closing cash",
        state: reconciled ? "passed" : "failed", where: `Recomputed in this browser for ${run.id}` },
      { id: "gf-m38", label: "GF-M38 runway reference checks (24)", state: "not_run",
        where: "Ran on the frozen study inputs only. This run uses the M8 local demo calculator, not the GF-M38 producer." },
      { id: "eng-28", label: "ENG-28 generator criteria (12)", state: "not_applicable",
        where: "Measure a cash-flow generator on a synthetic population. This run is a deterministic projection." },
    ],
  };
}

/**
 * GF-M49-FA only (#1550, #1559): how often each method predicted no cash gap when one occurred, and a gap when none
 * occurred. Counted here from the stored rows of the final attempt. It is not a registered criterion and changes no
 * outcome. "Cash gap" is the study's own measure: the depth below zero of the lowest running total of opening cash plus
 * collections less payments over the 13 weeks, from open receivables and bills only. A gap is "predicted" when above zero.
 */
export function cashGapCounts(final: Obj) {
  const units = (final.units ?? []) as Obj[];
  const whole = (value: unknown): number => {
    if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error("A stored cash gap is not a whole non-negative amount.");
    return value as number;
  };
  const rows = units.map((unit) => ({ actual: whole(unit.actualCashGapMinor), model: whole(unit.model?.cashGapMinor), baseline: whole(unit.baseline?.cashGapMinor) }));
  const withGap = rows.filter((row) => row.actual > 0);
  const withoutGap = rows.filter((row) => row.actual === 0);
  return {
    forecasts: rows.length, companies: new Set(units.map((unit) => unit.entity as string)).size, withGap: withGap.length, withoutGap: withoutGap.length,
    methods: (["model", "baseline"] as const).map((method) => ({
      method, missed: withGap.filter((row) => row[method] === 0).length, falseAlarms: withoutGap.filter((row) => row[method] > 0).length,
    })),
  };
}

/**
 * A registered supplemental model study (GF-M49-FA, GF-M50-SC): the final attempt's outcome per criterion with its
 * recorded value, unit and interval, the declared scope, unavailable metrics and every retained attempt's status.
 * A failed criterion is shown as failed; nothing is re-scored here.
 */
export function supplementalStudy(protocol: Obj, final: Obj, attempts: Obj[], source: Record<string, { path: string; sha256: string }>) {
  const metrics = final.metrics as Record<string, Metric & { count?: number }>;
  const statusRule = protocol.statusRule as string;
  return {
    experimentId: protocol.experimentId as string,
    issue: protocol.issue as number,
    question: protocol.question as string,
    protocolId: protocol.id as string,
    protocolVersion: protocol.version as string,
    protocolCommit: final.protocolCommit as string,
    protocolDigest: final.protocolDigest as string,
    registeredAt: protocol.registeredAt as string,
    producer: { module: final.producer.module as string, version: (final.producer.modelVersion ?? final.producer.version) as string },
    stage: final.stage as string,
    attempt: final.attempt as number,
    treeDirty: final.treeDirty === true,
    status: final.decision.status as string,
    originMonths: [...new Set(((final.units ?? []) as Obj[]).flatMap(({ origin }) =>
      typeof origin === "string" && /^\d{4}-\d{2}-\d{2}$/.test(origin) ? [origin.slice(0, 7)] : []))].sort(),
    // GF-M49-FA declares claimsScope; GF-M50-SC states its scope in the sentence after its status rule.
    scope: (protocol.claimsScope as string | undefined) ?? statusRule.slice(statusRule.indexOf("The study")),
    statusRule,
    criteria: (protocol.criteria as Obj[]).map((criterion) => {
      const metric = metrics[criterion.metricId];
      return {
        id: criterion.id as string, metricId: criterion.metricId as string, operator: criterion.operator as string, threshold: criterion.threshold as number,
        unit: (metric?.unit ?? criterion.unit ?? "") as string, value: metric?.value ?? (metric?.interval?.estimate as number | undefined) ?? null,
        denominator: metric?.denominator ?? null,
        interval: metric?.interval ? { level: metric.interval.level as number, lower: metric.interval.lower as number, upper: metric.interval.upper as number } : null,
        status: (final.decision.criteria[criterion.id] ?? "not recorded") as string,
      };
    }),
    unavailable: ((final.unavailableMetrics ?? []) as Obj[]).map((item) => ({ metric: item.metric as string, reason: item.reason as string })),
    cashGapCounts: protocol.experimentId === "GF-M49-FA" ? cashGapCounts(final) : null,
    attempts: attempts.map((attempt) => ({ stage: attempt.stage as string, attempt: attempt.attempt as number, status: attempt.decision.status as string,
      failed: Object.entries(attempt.decision.criteria as Record<string, string>).filter(([, outcome]) => outcome !== "passed").map(([id, outcome]) => `${id} (${outcome})`) })),
    source,
  };
}

// Model-specific retained selection evidence; no statistical recomputation.
export { statArbSelection } from "./stat-arb-selection-readable";
