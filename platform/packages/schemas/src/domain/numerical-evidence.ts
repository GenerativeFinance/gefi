import { z } from "zod";
import { bytesDigest, Id, Revision, type Admission } from "./common";
import { type ManifestRepository } from "./manifests";
import { type ModelDefinition } from "./models";

export const NUMERICAL_CONFORMANCE_ROLE = "numerical-conformance-report";
export const NUMERICAL_CONFORMANCE_SCOPE = "partial_numerical_conformance";
export const numericalConformanceId = (componentId: string) => `numerical-conformance-${componentId}`;

export type NumericalComponent = {
  id: string;
  catalogueExperimentId: string | null;
  algorithmVersion: string;
  engines: "typescript-python" | "python";
  inputUnitField?: "cash" | "operating" | "performance";
  inputUnitPath?: NumericalContextPath;
  resultUnitPath?: NumericalContextPath;
};

export type NumericalContextPath = "" | "/cash" | "/operating" | "/performance"
  | "/allocation" | "/transaction" | "/forecast/transaction" | "/baseForecast/transaction"
  | "/sensitivity/baseForecast/transaction" | "/stepup/allocation" | "/input" | "/result" | "/market" | "/quoteArtifact"
  | "/separation" | "/project" | "/debt";

const MoneyUnit = z.object({ currency: z.string().regex(/^[A-Z]{3}$/u), minorDigits: z.number().int().min(0).max(6) });
export function numericalContext(input: unknown, path: NumericalContextPath): unknown {
  let value = input;
  for (const key of path ? path.slice(1).split("/") : []) {
    if (value === null || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, key)) {
      throw new Error("missing_numerical_context");
    }
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function numericalUnits(input: unknown, path: NumericalContextPath = "") {
  return MoneyUnit.parse(numericalContext(input, path));
}

export function requireMatchingNumericalUnits(expected: z.infer<typeof MoneyUnit>, observation: unknown, path: NumericalContextPath = "") {
  const actual = numericalUnits(observation, path);
  if (actual.currency !== expected.currency || actual.minorDigits !== expected.minorDigits) throw new Error("numerical_unit_mismatch");
}

const Observation = z.looseObject({
  model: z.string().optional(), modelVersion: z.string().optional(), numericsVersion: z.string().optional(),
  experimentStatus: z.literal("not_run").optional(), currency: z.unknown().optional(), minorDigits: z.unknown().optional(), projection: z.unknown().optional(),
});
const Report = z.object({
  scope: z.enum(["partial_numerical_conformance", "partial_numerical_fixture_evidence"]),
  status: z.literal("passed"), experimentStatus: z.literal("not_run"), sourceRevision: Revision,
  pythonVersion: z.string().min(1), nodeVersion: z.string().min(1).optional(),
  toleranceMinor: z.literal("0").optional(), moneyToleranceMinor: z.literal("0").optional(),
  cases: z.array(z.object({
    id: Id, input: z.looseObject({}),
    observed: Observation.optional(), observedTypeScript: Observation.optional(), observedPython: Observation.optional(),
  })).min(1),
});

/** The caller resolves the trusted component and catalogue definitions. These
 * reports are evidence of fixture conformance, stored under a separate run ID.
 * Model values, exact strings and unavailable states remain in the original bytes.
 */
export async function recordNumericalConformance(
  runs: ManifestRepository, context: Admission, input: {
    component: NumericalComponent; definition: ModelDefinition | undefined;
    manifestId: string; attemptId: string; runId: string; receivedAt: string; reportBytes: Uint8Array;
  },
) {
  const { component, definition, manifestId, attemptId, runId, receivedAt } = input;
  const { body } = runs.get(context, manifestId);
  const expectedDefinition = definition?.id ?? "cashflow-core";
  if ((definition?.experimentId ?? null) !== component.catalogueExperimentId
      || body.modelDefinitionId !== expectedDefinition || body.modelVersionId !== component.id
      || body.parameters.algorithmVersion !== component.algorithmVersion || body.parameters.engines !== component.engines
      || (body.parameters.inputUnitField ?? null) !== (component.inputUnitField ?? null)
      || (body.parameters.inputUnitPath ?? null) !== (component.inputUnitPath ?? null)
      || (body.parameters.resultUnitPath ?? null) !== (component.resultUnitPath ?? null)
      || (component.inputUnitField && component.inputUnitPath !== undefined)
      || body.parameters.scope !== NUMERICAL_CONFORMANCE_SCOPE || runId !== numericalConformanceId(component.id)
      || body.requestedAssurance !== "none") throw new Error("numerical_component_binding_mismatch");
  const reportBytes = input.reportBytes.slice();
  if (!reportBytes.length || reportBytes.length > body.ceilings.artifactBytes) throw new Error("numerical_report_size");
  const report = Report.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(reportBytes)));
  const dual = component.engines === "typescript-python";
  if (report.sourceRevision !== body.sourceRevision
      || report.scope !== (dual ? "partial_numerical_conformance" : "partial_numerical_fixture_evidence")
      || body.parameters.pythonVersion !== `Python ${report.pythonVersion.split(/\s+/u)[0]}`
      || (dual ? !report.nodeVersion || report.nodeVersion !== body.parameters.nodeVersion || report.toleranceMinor !== "0" : report.moneyToleranceMinor !== "0")
      || new Set(report.cases.map(({ id }) => id)).size !== report.cases.length) throw new Error("numerical_report_binding_mismatch");

  const units = report.cases.map((row) => {
    const observations = dual ? [row.observedTypeScript, row.observedPython] : [row.observed];
    const inputPath = component.inputUnitPath ?? (component.inputUnitField ? `/${component.inputUnitField}` : "");
    const inputUnits = numericalUnits(row.input, inputPath);
    if (observations.some((observed) => !observed || (component.catalogueExperimentId
      ? observed.model !== component.catalogueExperimentId || observed.modelVersion !== component.algorithmVersion || observed.experimentStatus !== "not_run"
      : observed.numericsVersion !== component.algorithmVersion))) throw new Error("numerical_observation_binding_mismatch");
    for (const observed of observations) {
      if (component.resultUnitPath === undefined) requireMatchingNumericalUnits(inputUnits, observed?.projection ?? observed);
      else requireMatchingNumericalUnits(inputUnits, observed, component.resultUnitPath);
    }
    return { caseId: row.id, ...inputUnits };
  });
  const receipt = await runs.recordOutput(context, {
    id: `${attemptId}-numerics`, scope: body.scope, runId, attemptId, manifestId, modelVersionId: body.modelVersionId,
    artifact: { id: component.id, sha256: await bytesDigest(reportBytes), bytes: reportBytes.length, mediaType: "application/json" },
    createdAt: receivedAt,
  }, reportBytes);
  return { reference: { role: NUMERICAL_CONFORMANCE_ROLE, receiptId: receipt.id }, receipt, units };
}
