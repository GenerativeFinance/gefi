import { expect, it } from "vitest";
import { bytesDigest, DOMAIN_VERSION } from "./common";
import { EvidenceRepository } from "./evidence";
import { admission, createdAt, manifestBody } from "./fixtures";
import { buildManifest, ManifestRepository } from "./manifests";
import { NUMERICAL_CONFORMANCE_ROLE, NUMERICAL_CONFORMANCE_SCOPE, numericalConformanceId, recordNumericalConformance, type NumericalComponent } from "./numerical-evidence";

const component: NumericalComponent = { id: "cashflow", catalogueExperimentId: null, algorithmVersion: "cashflow-1.0.0", engines: "typescript-python" };
const money = { currency: "USD", minorDigits: 2 };
const observed = { ...money, numericsVersion: component.algorithmVersion, closingMinor: "9007199254740993",
  zeroCashCrossing: { status: "not_reached", date: null, pointIndex: null } };
const row = { id: "exact-cash", input: money, observedTypeScript: observed, observedPython: observed };
const report = { sourceRevision: manifestBody.sourceRevision, scope: "partial_numerical_conformance", status: "passed",
  experimentStatus: "not_run", toleranceMinor: "0", nodeVersion: "v24.22.3", pythonVersion: "3.12.14", cases: [row] };

async function setup(profile = component) {
  const runs = new ManifestRepository();
  const manifest = await runs.admit(admission, await buildManifest({ ...manifestBody, modelDefinitionId: "cashflow-core",
    ceilings: { ...manifestBody.ceilings, artifactBytes: 4096 },
    modelVersionId: profile.id, parameters: { algorithmVersion: profile.algorithmVersion, engines: profile.engines,
      nodeVersion: report.nodeVersion, pythonVersion: `Python ${report.pythonVersion}`, scope: NUMERICAL_CONFORMANCE_SCOPE,
      inputUnitField: profile.inputUnitField ?? null } }));
  const attempt = runs.attempt(admission, { id: "attempt", runId: numericalConformanceId(profile.id), manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  return { runs, link: { component: profile, definition: undefined, manifestId: manifest.manifestId, attemptId: attempt.id, runId: attempt.runId, receivedAt: createdAt } };
}
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2));

it("attaches unchanged wide integers and tagged unavailable states to the approved fixture run", async () => {
  const { runs, link } = await setup();
  const original = bytes(report);
  const result = await recordNumericalConformance(runs, admission, { ...link, reportBytes: original });
  expect(result.units).toEqual([{ caseId: row.id, ...money }]);
  expect(result.receipt.artifact.sha256).toBe(await bytesDigest(original));
  expect(result.receipt.artifact.bytes).toBe(original.length);
});

it("keeps a conformance manifest out of the catalogue experiment plan", async () => {
  const { runs, link } = await setup();
  const evidence = new EvidenceRepository(runs);
  const plan = { schemaVersion: DOMAIN_VERSION, version: "v1", scope: manifestBody.scope, manifestId: link.manifestId,
    criteria: [{ id: "fixtures", metricId: "cases", unit: "cases", operator: "gte", threshold: 1, description: "One or more cases" }],
    requiredArtifactRoles: [NUMERICAL_CONFORMANCE_ROLE], requiredSuite: true };
  await expect(evidence.registerPlan(admission, { ...plan, id: "GF-M38" })).rejects.toThrow("numerical_conformance_requires_separate_plan");
  await expect(evidence.registerPlan(admission, { ...plan, id: link.runId })).resolves.toMatch(/^[a-f0-9]{64}$/u);
});

it("rejects changed provenance, converted units, missing observations and experiment promotion", async () => {
  const { runs, link } = await setup();
  for (const input of [
    { ...report, sourceRevision: "b".repeat(40) },
    { ...report, pythonVersion: "3.11.14" },
    { ...report, experimentStatus: "passed" },
    { ...report, cases: [] },
    { ...report, cases: [{ ...row, observedPython: undefined }] },
    { ...report, cases: [{ ...row, observedPython: { ...observed, minorDigits: 0 } }] },
    { ...report, cases: [{ ...row, observedPython: { ...observed, numericsVersion: "cashflow-2.0.0" } }] },
  ]) {
    await expect(recordNumericalConformance(runs, admission, { ...link, reportBytes: bytes(input) })).rejects.toThrow();
    expect(() => runs.receipt(admission, "attempt-numerics")).toThrow("not_found");
  }
});

it("requires the declared nested units even when the root has compatible units", async () => {
  const { runs, link } = await setup({ ...component, inputUnitField: "operating" });
  await expect(recordNumericalConformance(runs, admission, { ...link, reportBytes: bytes(report) })).rejects.toThrow();
  const required = { ...report, cases: [{ ...row, input: { ...money, operating: { ...money, minorDigits: 0 } } }] };
  await expect(recordNumericalConformance(runs, admission, { ...link, reportBytes: bytes(required) })).rejects.toThrow("numerical_unit_mismatch");
  required.cases[0].input.operating.minorDigits = money.minorDigits;
  const reportBytes = bytes(required);
  const result = await recordNumericalConformance(runs, admission, { ...link, reportBytes });
  expect(result.receipt.artifact.sha256).toBe(await bytesDigest(reportBytes));
});
