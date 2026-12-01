import { expect, it } from "vitest";
import { bytesDigest } from "./common";
import { admission, createdAt, manifestBody } from "./fixtures";
import { buildManifest, ManifestRepository } from "./manifests";
import { recordNumericalConformance, type NumericalComponent } from "./numerical-evidence";

const component: NumericalComponent = { id: "cashflow", catalogueExperimentId: null, algorithmVersion: "cashflow-1.0.0", engines: "typescript-python" };
const money = { currency: "USD", minorDigits: 2 };
const observed = { ...money, numericsVersion: component.algorithmVersion, closingMinor: "9007199254740993",
  zeroCashCrossing: { status: "not_reached", date: null, pointIndex: null } };
const row = { id: "exact-cash", input: money, observedTypeScript: observed, observedPython: observed };
const report = { sourceRevision: manifestBody.sourceRevision, scope: "partial_numerical_conformance", status: "passed",
  experimentStatus: "not_run", toleranceMinor: "0", nodeVersion: "v24.22.3", pythonVersion: "3.12.14", cases: [row] };

async function setup() {
  const runs = new ManifestRepository();
  const manifest = await runs.admit(admission, await buildManifest({ ...manifestBody, modelDefinitionId: "cashflow-core",
    modelVersionId: component.id, parameters: { algorithmVersion: component.algorithmVersion, engines: component.engines,
      nodeVersion: report.nodeVersion, pythonVersion: `Python ${report.pythonVersion}` } }));
  const attempt = runs.attempt(admission, { id: "attempt", runId: "conformance", manifestId: manifest.manifestId, parentAttemptId: null, createdAt });
  return { runs, link: { component, definition: undefined, manifestId: manifest.manifestId, attemptId: attempt.id, runId: attempt.runId, receivedAt: createdAt } };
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
