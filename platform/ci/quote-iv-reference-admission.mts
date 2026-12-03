import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { canonical } from "../packages/schemas/src/domain/common.ts";

type Check = { path: string; expected: unknown; absoluteTolerance?: number };
type QuoteCase = { id: string; input: unknown; reference: string; checks: Check[] };
type Observation = QuoteCase & { observed: Record<string, unknown>; inputUnchanged: boolean };
type Runtime = { python: string; implementation: string; os: string; libc: string[] };
type ComparisonPolicy = {
  archivedDifferencesSha256: string;
  numericComparisons: number;
  absoluteTolerances: Record<string, number>;
};

const diagnostics = [
  "impliedVolatility", "candidateImpliedVolatility", "reconstructedPrice", "priceResidual",
  "vegaPerAnnualizedVolatility", "linearizedHalfSpreadVolatility",
];

function readPinned<T>(suffix: string, sha256: string): T {
  const bytes = readFileSync(new URL(
    `../services/quant-engine/tests/reference_studies/quote-iv-2026-12-03-${suffix}.json`, import.meta.url,
  ));
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("quote_reference_archive_mismatch");
  return JSON.parse(bytes.toString("utf8"));
}

function numericField(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("quote_reference_invalid_diagnostic");
  return "finite binary64";
}

function bracket(value: unknown): (string | null)[] {
  if (!Array.isArray(value) || value.length !== 2 || value.some(item => typeof item !== "number") || value[0] > value[1]) {
    throw new Error("quote_reference_invalid_bracket");
  }
  return value.map(numericField);
}

// Compare control outcomes and non-libm fields to the archive. Keep all
// diagnostics in the receipt and compare the oracle paths separately.
function stableQuoteOutcome(observed: Record<string, unknown>) {
  const { quotes, artifactSha256, ...outcome } = observed;
  if (!Array.isArray(quotes)) return observed;
  if (typeof artifactSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(artifactSha256)) {
    throw new Error("quote_reference_artifact_identity");
  }
  return { ...outcome, quotes: quotes.map(({ solver, ...quote }) => {
    const stable = { ...quote };
    if (quote.reconstructedPrice !== undefined && quote.reconstructedPrice !== null
        && quote.priceResidual !== quote.reconstructedPrice - quote.mid) {
      throw new Error("quote_reference_price_residual");
    }
    for (const key of diagnostics) {
      if (Object.hasOwn(quote, key)) stable[key] = numericField(quote[key]);
    }
    if (solver === undefined) return stable;
    if (!Number.isInteger(solver.iterations) || solver.iterations < 0 || solver.iterations > solver.maxIterations) {
      throw new Error("quote_reference_iteration_bound");
    }
    if (quote.acceptedForCalibration && (quote.impliedVolatility !== quote.candidateImpliedVolatility
        || Math.abs(quote.priceResidual) > solver.priceTolerance || quote.illConditioned || !solver.converged)) {
      throw new Error("quote_reference_accepted_quote");
    }
    return { ...stable, solver: { ...solver, iterations: numericField(solver.iterations),
      initialPriceBracket: bracket(solver.initialPriceBracket), volatilityBracket: bracket(solver.volatilityBracket) } };
  }) };
}

function atPath(observed: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) {
      throw new Error("quote_reference_missing_observation");
    }
    return (value as Record<string, unknown>)[key];
  }, observed);
}

export function validateQuoteReference(profile: {
  observations: unknown[];
  archived_differences_sha256?: string;
  replay_runtime?: Runtime;
}, pins: { fixtureSha256: string; archivedObservationsSha256: string; comparisonPolicy: ComparisonPolicy }) {
  const policy = pins.comparisonPolicy;
  const runtime = profile.replay_runtime;
  if (profile.archived_differences_sha256 !== policy.archivedDifferencesSha256 || !runtime ||
      runtime.implementation !== "CPython" || typeof runtime.python !== "string" || !runtime.python ||
      typeof runtime.os !== "string" || !runtime.os || !Array.isArray(runtime.libc) || runtime.libc.length !== 2 ||
      runtime.libc.some(value => typeof value !== "string")) throw new Error("quote_reference_runtime_or_archive");
  const fixture = readPinned<{ cases: QuoteCase[] }>("inputs", pins.fixtureSha256);
  const archive = readPinned<{ sourceRevision: string; python: string; os: string; cases: Observation[] }>(
    "observed", pins.archivedObservationsSha256,
  );
  const observations = new Map((profile.observations as Observation[]).map(row => [row.id, row]));
  const archivedCases = new Map(archive.cases.map(row => [row.id, row.observed]));
  const numericDifferences = [];
  for (const expectedCase of fixture.cases) {
    const current = observations.get(expectedCase.id);
    if (!current) throw new Error("quote_reference_case_binding");
    const { observed, inputUnchanged, ...reference } = current;
    if (inputUnchanged !== true || canonical(reference) !== canonical(expectedCase)) {
      throw new Error("quote_reference_case_binding");
    }
    for (const { path, expected, absoluteTolerance } of expectedCase.checks) {
      const actual = atPath(observed, path);
      if (absoluteTolerance !== undefined && absoluteTolerance !== policy.absoluteTolerances[path]) {
        throw new Error("quote_reference_tolerance_policy");
      }
      if (typeof expected === "number") {
        const tolerance = absoluteTolerance ?? 0;
        if (typeof actual !== "number" || !Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
          throw new Error("quote_reference_numeric_tolerance");
        }
        numericDifferences.push({ caseId: current.id, path, expected, observed: actual,
          observedMinusExpected: actual - expected || 0, absoluteTolerance: tolerance });
      } else if (canonical(actual) !== canonical(expected)) {
        throw new Error("quote_reference_exact_observation");
      }
    }
    const archived = archivedCases.get(current.id);
    if (!archived || canonical(stableQuoteOutcome(observed)) !== canonical(stableQuoteOutcome(archived))) {
      throw new Error("quote_reference_control_outcome");
    }
  }
  if (numericDifferences.length !== policy.numericComparisons) throw new Error("quote_reference_numeric_coverage");
  return {
    archived_runtime: { source_revision: archive.sourceRevision, python: archive.python, os: archive.os },
    numeric_differences: numericDifferences,
  };
}
