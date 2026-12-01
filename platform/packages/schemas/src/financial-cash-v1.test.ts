import { expect, it } from "vitest";
import fixtures from "../../../contracts/financial/cashflow-1.fixtures.json";
import { CashInputV1, CashResultV1, CashFlowArtifactV1, admitCashFlowArtifactV1 } from "./financial-cash-v1";
import { admission, scope } from "./domain/fixtures";
import { digest } from "./domain/common";
for (const fixture of fixtures.cases) it(`cashflow-1.0.0 owner fixture shape: ${fixture.id}`, () => {
  expect(CashInputV1.safeParse(fixture.input).success).toBe(true);
  expect(CashResultV1.safeParse(fixture.result).success).toBe(true);
});
it("retains exact minor units and tagged unavailable crossings without Number casts", () => {
  for (const amount of ["01", "-0", "1e3", "1.1", "9223372036854775808"])
    expect(CashInputV1.safeParse({ ...fixtures.cases[0].input, openingCashMinor: amount }).success).toBe(false);
  expect(CashInputV1.safeParse({ ...fixtures.cases[0].input, openingCashMinor: 9007199254740992 }).success).toBe(false);
  const result = fixtures.cases[0].result;
  expect(CashResultV1.safeParse({ ...result, thresholdCrossing: { status: "not_reached", date: -1, pointIndex: -1 } }).success).toBe(false);
});
it("binds the typed financial artifact to trusted run identity, input and scope", async () => {
  const fixture = fixtures.cases[0];
  const artifact = CashFlowArtifactV1.parse({ schemaVersion: "gefi.financial-result.v1", scope, runId: "run-1", attemptId: "attempt-1", manifestId: "a".repeat(64), sourceRevision: "a".repeat(40), engineDigest: "b".repeat(64), environmentDigest: "c".repeat(64), input: fixture.input, result: fixture.result });
  const trusted = { ...artifact, inputDigest: await digest("cash-input-v1", artifact.input) };
  expect((await admitCashFlowArtifactV1(artifact, admission, trusted)).result.numericsVersion).toBe("cashflow-1.0.0");
  await expect(admitCashFlowArtifactV1(artifact, { ...admission, tenantId: "tenant-b" }, trusted)).rejects.toThrow("not_found");
  await expect(admitCashFlowArtifactV1({ ...artifact, engineDigest: "f".repeat(64) }, admission, trusted)).rejects.toThrow("financial_artifact_binding_mismatch");
  expect(CashFlowArtifactV1.safeParse({ ...artifact, result: { ...artifact.result, currency: "EUR" } }).success).toBe(false);
});
