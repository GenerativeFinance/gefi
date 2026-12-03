import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { canonical } from "../packages/schemas/src/domain/common.ts";

type Check = { path: string; expected: unknown; absoluteTolerance?: number };
type ReferenceCase = { id: string; input: unknown; reference: string; checks: Check[] };
type Observation = ReferenceCase & { observed: Record<string, unknown>; inputUnchanged: boolean };
type Runtime = { python: string; implementation: string; os: string; libc: string[] };
type PathTolerances = Partial<Record<string, number>>;
type ComparisonPolicy = {
  archivedDifferencesSha256: string;
  numericComparisons: number;
  absoluteTolerances: PathTolerances;
  caseAbsoluteTolerances?: Partial<Record<string, PathTolerances>>;
};

export type ComparedProfile = {
  observations: unknown[];
  archived_differences_sha256?: string;
  replay_runtime?: Runtime;
};
export type ComparisonPins = {
  id: string;
  fixtureSha256: string;
  archivedObservationsSha256: string;
  comparisonPolicy: ComparisonPolicy;
};
type OutcomeCheck = (observed: Record<string, unknown>, archived: Record<string, unknown>, input: unknown) => boolean;

function readPinned<T>(id: string, suffix: string, sha256: string, error: (reason: string) => Error): T {
  const bytes = readFileSync(new URL(
    `../services/quant-engine/tests/reference_studies/${id}-${suffix}.json`, import.meta.url,
  ));
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw error("archive_mismatch");
  return JSON.parse(bytes.toString("utf8"));
}

export function referenceValue(observed: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) {
      throw new Error("reference_missing_observation");
    }
    return (value as Record<string, unknown>)[key];
  }, observed);
}

export function validateComparedReference(profile: ComparedProfile, pins: ComparisonPins, family: string, compareOutcome: OutcomeCheck) {
  const error = (reason: string) => new Error(`${family}_reference_${reason}`);
  const policy = pins.comparisonPolicy;
  const runtime = profile.replay_runtime;
  if (profile.archived_differences_sha256 !== policy.archivedDifferencesSha256 || !runtime ||
      runtime.implementation !== "CPython" || typeof runtime.python !== "string" || !runtime.python ||
      typeof runtime.os !== "string" || !runtime.os || !Array.isArray(runtime.libc) || runtime.libc.length !== 2 ||
      runtime.libc.some(value => typeof value !== "string")) throw error("runtime_or_archive");
  const fixture = readPinned<{ cases: ReferenceCase[] }>(pins.id, "inputs", pins.fixtureSha256, error);
  const archive = readPinned<{ sourceRevision: string; python: string; os: string; cases: Observation[] }>(
    pins.id, "observed", pins.archivedObservationsSha256, error,
  );
  const observations = new Map((profile.observations as Observation[]).map(row => [row.id, row]));
  const archivedCases = new Map(archive.cases.map(row => [row.id, row.observed]));
  const numericDifferences = [];
  for (const expectedCase of fixture.cases) {
    const current = observations.get(expectedCase.id);
    if (!current) throw error("case_binding");
    const { observed, inputUnchanged, ...reference } = current;
    if (inputUnchanged !== true || canonical(reference) !== canonical(expectedCase)) {
      throw error("case_binding");
    }
    for (const { path, expected, absoluteTolerance } of expectedCase.checks) {
      const actual = referenceValue(observed, path);
      const declaredTolerance = policy.caseAbsoluteTolerances?.[current.id]?.[path] ?? policy.absoluteTolerances[path];
      if (absoluteTolerance !== undefined && absoluteTolerance !== declaredTolerance) {
        throw error("tolerance_policy");
      }
      if (typeof expected === "number") {
        const tolerance = absoluteTolerance ?? 0;
        if (typeof actual !== "number" || !Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
          throw error("numeric_tolerance");
        }
        numericDifferences.push({ caseId: current.id, path, expected, observed: actual,
          observedMinusExpected: actual - expected || 0, absoluteTolerance: tolerance });
      } else if (canonical(actual) !== canonical(expected)) {
        throw error("exact_observation");
      }
    }
    const archived = archivedCases.get(current.id);
    if (!archived || !compareOutcome(observed, archived, expectedCase.input)) {
      throw error("control_outcome");
    }
  }
  if (numericDifferences.length !== policy.numericComparisons) throw error("numeric_coverage");
  return {
    archived_runtime: { source_revision: archive.sourceRevision, python: archive.python, os: archive.os },
    numeric_differences: numericDifferences,
  };
}
