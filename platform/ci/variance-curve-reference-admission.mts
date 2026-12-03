import { canonical } from "../packages/schemas/src/domain/common.ts";
import {
  referenceValue, validateComparedReference, type ComparedProfile, type ComparisonPins,
} from "./compared-reference-admission.mts";

const numericDiagnostics = new Set([
  "candidateCurve.knots[].totalVariance", "candidateCurve.knots[].annualizedVolatility",
  "curve.knots[].totalVariance", "curve.knots[].annualizedVolatility",
  "quoteResiduals[].fittedPrice", "quoteResiduals[].priceResidual",
  "weightedTotalVarianceRMSE", "weightedPriceRMSE", "maximumAbsolutePriceResidual", "holdout.weightedPriceRMSE",
  "modelGridDiagnostics[].normalizedCalls[].call", "modelGridDiagnostics[].slopes[]",
  "queryResults[].totalVariance", "queryResults[].annualizedVolatility", "queryResults[].price",
]);
const sha256 = /^[a-f0-9]{64}$/u;

function validDigest(value: unknown): boolean {
  return typeof value === "string" && sha256.test(value);
}

// Compare deterministic curve definitions and decisions without replacing
// the measured runtime or the original diagnostics in the result receipt.
function stableFields(value: unknown, path = ""): unknown {
  if (numericDiagnostics.has(path) && value !== null) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("variance_curve_reference_diagnostic");
    return "finite binary64";
  }
  if (path === "curve.artifactSha256" || path === "candidateCurve.artifactSha256") {
    if (!validDigest(value)) throw new Error("variance_curve_reference_artifact_identity");
    return "curve artifact digest";
  }
  if (Array.isArray(value)) return value.map(row => stableFields(row, `${path}[]`));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, field]) =>
      [key, stableFields(field, path ? `${path}.${key}` : key)]));
  }
  return value;
}

function verifyQuoteReplay(value: unknown, input: unknown) {
  if (!Array.isArray(value)) throw new Error("variance_curve_reference_quote_replay");
  const priceTolerance = Number(referenceValue(input, "quoteArtifact.input.solver.priceTolerance"));
  const volatilityTolerance = Number(referenceValue(input, "quoteArtifact.input.solver.volatilityTolerance"));
  const seen = new Set<string>();
  for (const { path, archived, replayed, difference, absoluteTolerance } of value) {
    if (typeof path !== "string" || !path.startsWith("quoteArtifact.") || seen.has(path)
        || ![archived, replayed].every(Number.isFinite)
        || referenceValue(input, path) !== archived || archived === replayed || difference !== archived - replayed) {
      throw new Error("variance_curve_reference_quote_replay");
    }
    seen.add(path);
    const scale = Math.max(1, Math.abs(archived), Math.abs(replayed));
    let tolerance = Math.max(2 * priceTolerance, 1e-12 * scale);
    if (path.endsWith(".impliedVolatility") || path.endsWith(".candidateImpliedVolatility") || path.includes(".volatilityBracket.")) {
      tolerance = 2 * volatilityTolerance;
    } else if (path.endsWith(".linearizedHalfSpreadVolatility") || path.endsWith(".vegaPerAnnualizedVolatility")) {
      tolerance = 1e-10 * scale;
    }
    if (absoluteTolerance !== tolerance || Math.abs(difference) > tolerance) throw new Error("variance_curve_reference_quote_tolerance");
  }
}

export function withoutCurveExecutionTiming(observed: Record<string, unknown>) {
  const { measuredRuntimeSeconds, executionArtifactSha256, ...stable } = observed;
  return stable;
}

function verifyExecution(observed: Record<string, unknown>, archived: Record<string, unknown>, input: unknown) {
  if (!Object.hasOwn(archived, "measuredRuntimeSeconds")) return canonical(observed) === canonical(archived);
  const runtime = observed.measuredRuntimeSeconds;
  if (typeof runtime !== "number" || !Number.isFinite(runtime) || runtime < 0 || !validDigest(observed.executionArtifactSha256)) {
    throw new Error("variance_curve_reference_execution_identity");
  }
  if (Object.hasOwn(archived, "sourceQuoteArtifactSha256")) {
    if (observed.sourceQuoteArtifactSha256 !== referenceValue(input, "quoteArtifact.artifactSha256")) {
      throw new Error("variance_curve_reference_quote_identity");
    }
    verifyQuoteReplay(observed.quoteArtifactReplayDifferences, input);
  }
  if (observed.accepted === true && (!observed.curve || canonical(observed.curve) !== canonical(observed.candidateCurve)
      || Object.values(observed.requiredDiagnostics as Record<string, unknown>).some(passed => passed !== true))) {
    throw new Error("variance_curve_reference_required_diagnostics");
  }
  if (observed.accepted === false && observed.curve !== null) throw new Error("variance_curve_reference_candidate_only");
  const { quoteArtifactReplayDifferences, ...fresh } = withoutCurveExecutionTiming(observed);
  const { quoteArtifactReplayDifferences: archivedReplay, ...historical } = withoutCurveExecutionTiming(archived);
  return canonical(stableFields(fresh)) === canonical(stableFields(historical));
}

export function validateVarianceCurveReference(profile: ComparedProfile, pins: ComparisonPins) {
  return validateComparedReference(profile, pins, "variance_curve", verifyExecution);
}
