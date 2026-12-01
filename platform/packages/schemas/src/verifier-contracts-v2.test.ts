import { expect, it } from "vitest";
import fixtures from "../../../contracts/v2/fixtures.json";
import golden from "../../../contracts/v1/golden.json";
import { canonicalStatementBytes } from "./service-contracts";
import { GenuineVerifyRequestV2, GenuineVerifyResultV2, GenuineVerifierErrorV2, admitGenuineVerifyRequestV2, bindGenuineVerifyResultV2 } from "./verifier-contracts-v2";
const schemas = { Request: GenuineVerifyRequestV2, Result: GenuineVerifyResultV2, Error: GenuineVerifierErrorV2 };
for (const fixture of fixtures) it(`verifier v2: ${fixture.name}`, () => {
  expect(schemas[fixture.schema as keyof typeof schemas].safeParse(fixture.value).success).toBe(fixture.valid);
});
const request = fixtures.find((f) => f.name === "structural-request-no-proof-claim")!.value as unknown as GenuineVerifyRequestV2;
const result = fixtures.find((f) => f.name === "structural-passed-result-no-native-execution")!.value;
const now = Date.parse("2026-12-01T00:00:00Z");
const admission = { requestId: request.requestId, expected: request.expected, activeKey: request.expected.key, admissionExpiresAt: "2026-12-01T00:01:00Z" };
it("reuses the exact v1 92-byte numeric serialization", async () => {
  const admitted = await admitGenuineVerifyRequestV2(request, admission, now);
  expect(admitted.proofBytes).toHaveLength(128);
  expect(Array.from(canonicalStatementBytes(admitted.request.statement), (b) => b.toString(16).padStart(2, "0")).join("")).toBe(golden.statements[0].bytesHex);
  expect((await bindGenuineVerifyResultV2(result, admitted)).applicationBinding).toBe("not_proven");
});
for (const field of ["tenantId", "projectId", "modelId", "modelVersionId", "roundId", "rosterDigest", "policyDigest"] as const)
  it(`rejects an untrusted changed ${field}, even if its body is structurally valid`, async () => {
    const forged = structuredClone(request); forged.expected.application[field] = field.endsWith("Digest") ? "f".repeat(64) : "forged-id";
    await expect(admitGenuineVerifyRequestV2(forged, admission, now)).rejects.toThrow("context_mismatch");
  });
it("fails closed on unavailable/different key context and expired admission", async () => {
  await expect(admitGenuineVerifyRequestV2(request, { ...admission, activeKey: null }, now)).rejects.toThrow("key_context_unavailable");
  await expect(admitGenuineVerifyRequestV2(request, { ...admission, activeKey: { ...request.expected.key, keyContextId: "other-session" } }, now)).rejects.toThrow("key_mismatch");
  await expect(admitGenuineVerifyRequestV2(request, admission, now + 120_000)).rejects.toThrow("deadline_exceeded");
});
it("checks actual bytes, statement and returned binding rather than URI-shaped success", async () => {
  const corrupted = structuredClone(request); corrupted.proof.bytes = btoa(String.fromCharCode(...new Uint8Array(128).fill(1)));
  await expect(admitGenuineVerifyRequestV2(corrupted, admission, now)).rejects.toThrow("artifact_mismatch");
  const statement = structuredClone(request); statement.statement.output = "10";
  await expect(admitGenuineVerifyRequestV2(statement, admission, now)).rejects.toThrow("statement_mismatch");
  const admitted = await admitGenuineVerifyRequestV2(request, admission, now);
  await expect(bindGenuineVerifyResultV2({ ...result, expectedContextDigest: "f".repeat(64) }, admitted)).rejects.toThrow("context_mismatch");
});
