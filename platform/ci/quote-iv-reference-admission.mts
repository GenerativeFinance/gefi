import { canonical } from "../packages/schemas/src/domain/common.ts";
import {
  validateComparedReference, type ComparedProfile, type ComparisonPins,
} from "./compared-reference-admission.mts";

const diagnostics = [
  "impliedVolatility", "candidateImpliedVolatility", "reconstructedPrice", "priceResidual",
  "vegaPerAnnualizedVolatility", "linearizedHalfSpreadVolatility",
];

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

export function validateQuoteReference(profile: ComparedProfile, pins: ComparisonPins) {
  return validateComparedReference(profile, pins, "quote", (observed, archived) =>
    canonical(stableQuoteOutcome(observed)) === canonical(stableQuoteOutcome(archived)));
}
