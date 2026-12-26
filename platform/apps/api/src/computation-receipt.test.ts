import { generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ASSURANCE, STANDING_GAP, checkReceipt, compareRoutes, signingBytes, type ReceiptPolicy, type RouteRegistration, type RouteRun } from "./computation-receipt.js";

// Synthetic keys, digests and operator, made for each run. No receipt from a real workload is used.
const pair = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
const pem = (key: typeof pair) => key.publicKey.export({ type: "spki", format: "pem" }).toString();
const input = "a".repeat(64), output = "b".repeat(64), image = "c".repeat(64), now = new Date("2026-12-24T12:00:00Z");
const scope = { organization: "synthetic-institution", project: "synthetic-project", purpose: "test" };
const payload = {
  schema: "gefi.computation-receipt.v1", receiptId: "R-1", keyId: "K-1", scope, software: { name: "synthetic-workload", version: "1.0.0", sourceRevision: "d".repeat(40), imageSha256: image },
  inputSha256: input, outputSha256: output, origin: { operator: "Synthetic operator", architecture: "x86_64" }, issuedAt: "2026-12-24T11:00:00Z", expiresAt: "2026-12-25T11:00:00Z", gaps: ["No log was kept"],
};
const key = { keyId: "K-1", operator: "Synthetic operator", publicKey: pem(pair), validFrom: "2026-12-01T00:00:00Z", validTo: "2027-01-01T00:00:00Z", revokedAt: null as string | null, approvedBy: "Synthetic approver" };
const policy: ReceiptPolicy = { keys: [key], maxAgeSeconds: 7200, scope, images: [image] };
const signed = (changes: Record<string, unknown> = {}, by = pair) => { const value = { ...payload, ...changes }; return { payload: value, signature: sign(null, signingBytes(value), by.privateKey).toString("base64") }; };
const check = (value: unknown, rules = policy, at = now, seen = new Map<string, string>(), expected = { inputSha256: input, outputSha256: output }) => checkReceipt(value, rules, expected, at, seen);
const code = (...args: Parameters<typeof check>) => { const result = check(...args); return result.accepted ? "accepted" : result.code; };

describe("computation receipt (#1577)", () => {
  it("accepts a signed receipt as imported evidence, never as hosted execution, and keeps its gaps", () => {
    expect(check(signed())).toMatchObject({ accepted: true, assurance: "imported_evidence", repeated: false, gaps: ["No log was kept", STANDING_GAP] });
    expect(check(signed({ gaps: [] }))).toMatchObject({ gaps: [STANDING_GAP] });
    expect(Object.keys(ASSURANCE)).toEqual(["hosted_execution", "imported_evidence", "self_attestation"]);
  });

  it("refuses changed digests, whether changed after signing or signed that way", () => {
    expect(code({ ...signed(), payload: { ...payload, outputSha256: "e".repeat(64) } })).toBe("receipt_signature_invalid");
    expect(code(signed({ inputSha256: "e".repeat(64) }))).toBe("receipt_input_changed");
    expect(code(signed({ outputSha256: "e".repeat(64) }))).toBe("receipt_output_changed");
  });

  it("uses the approved key history", () => {
    const rules = (changes: Partial<typeof key>) => ({ ...policy, keys: [{ ...key, ...changes }] });
    expect(code(signed({}, other))).toBe("receipt_signature_invalid");
    expect(code(signed({ keyId: "K-2" }))).toBe("receipt_key_unknown");
    expect(code(signed(), rules({ approvedBy: " " }))).toBe("receipt_key_not_approved");
    expect(code(signed(), rules({ validTo: "2026-12-24T10:59:59Z" }))).toBe("receipt_key_expired");
    expect(code(signed(), rules({ validFrom: "2026-12-24T11:00:01Z" }))).toBe("receipt_key_expired");
    expect(code(signed(), rules({ validTo: "never" }))).toBe("receipt_key_expired");
    expect(code(signed(), rules({ revokedAt: "2026-12-24T11:30:00Z" }))).toBe("receipt_key_revoked");
    expect(code(signed(), rules({ operator: "Another operator" }))).toBe("receipt_operator_mismatch");
    expect(code(signed(), rules({ publicKey: "not a key" }))).toBe("receipt_signature_invalid");
    // A 512-bit RSA signature is also 64 bytes long, so the length alone does not show the algorithm. This one is a real signature
    // of `payload`, made once with a key that was not kept.
    const rsaKey = "-----BEGIN PUBLIC KEY-----\nMFwwDQYJKoZIhvcNAQEBBQADSwAwSAJBAMvtuB2Pn8iI+yklEdG4pVz192NPB8RFn9oN2/AJv/VaTZj7fS3n42J57V+QSnT1p7GdJ+f0nHz3WaA9pBmYTC8CAwEAAQ==\n-----END PUBLIC KEY-----\n";
    const rsaSignature = "PpqzBDPwgmOFWEFG0i0Zzbo/o8e2rAXSzXysrxqukZkwGQxf8V314i2NXk6peY0jvY09WpjIYy9ThL9XEasZsQ==";
    expect(verify(null, signingBytes(payload), rsaKey, Buffer.from(rsaSignature, "base64"))).toBe(true);
    expect(Buffer.from(rsaSignature, "base64")).toHaveLength(64);
    expect(code({ payload, signature: rsaSignature }, rules({ publicKey: rsaKey }))).toBe("receipt_signature_invalid");
  });

  it("applies the freshness policy", () => {
    expect(code(signed(), policy, new Date("2026-12-24T13:00:00Z"))).toBe("accepted");
    expect(code(signed(), policy, new Date("2026-12-24T13:00:01Z"))).toBe("receipt_stale");
    expect(code(signed(), policy, new Date("2026-12-24T10:59:59Z"))).toBe("receipt_not_yet_valid");
    expect(code(signed({ expiresAt: "2026-12-24T11:59:59Z" }))).toBe("receipt_expired");
    expect(code(signed(), { ...policy, maxAgeSeconds: Number.NaN })).toBe("receipt_stale");
  });

  it("allows the same receipt again and refuses its id with other content", () => {
    const first = check(signed());
    if (!first.accepted) throw new Error("expected acceptance");
    const seen = new Map([[first.receiptId, first.payloadSha256]]);
    expect(check(signed(), policy, now, seen)).toMatchObject({ accepted: true, repeated: true });
    expect(code(signed({ gaps: [] }), policy, now, seen)).toBe("receipt_reused_with_other_content");
  });

  it("refuses missing provenance, another scope and an unapproved image", () => {
    for (const field of Object.keys(payload)) {
      const { [field as keyof typeof payload]: _, ...rest } = payload;
      expect(code({ payload: rest, signature: signed().signature }), field).toBe("receipt_malformed");
    }
    expect(code({ payload })).toBe("receipt_unsigned");
    expect(code(signed({ scope: { ...scope, project: "another" } }))).toBe("receipt_scope_mismatch");
    expect(code(signed(), { ...policy, images: [] })).toBe("receipt_image_not_approved");
    for (const value of [null, [], "x", {}, { payload: null, signature: 1 }]) expect(code(value)).toBe("receipt_malformed");
  });

  it("takes no ledger content and repeats none of it in a refusal", () => {
    const secret = "Payroll 184,250.00";
    for (const value of [signed({ ledger: [secret] }), signed({ software: { ...payload.software, note: secret } }), signed({ inputSha256: secret })]) {
      const result = check(value);
      expect(result).toEqual({ accepted: false, code: "receipt_malformed" });
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });
});

describe("one workload on two architectures (#1577)", () => {
  const plan: RouteRegistration = { registeredAt: "2026-12-01T00:00:00Z", workload: "synthetic-workload", version: "1.0.0", inputSha256: input, money: ["closingMinor"], tolerances: { rate: 1e-12 } };
  const run = (architecture: RouteRun["architecture"], changes: Partial<RouteRun> = {}): RouteRun => ({ architecture, startedAt: "2026-12-02T00:00:00Z", workload: "synthetic-workload", version: "1.0.0", inputSha256: input, money: { closingMinor: "-9007199254740993" }, numbers: { rate: 0.1 }, ...changes });

  it("supports a route only when money is identical and numbers stay inside the registered tolerance", () => {
    expect(compareRoutes(plan, [run("aarch64", { numbers: { rate: 0.1 + 1e-13 } }), run("x86_64")])).toEqual({ outcome: "within_tolerance", supported: true, differences: [] });
    expect(compareRoutes(plan, [run("x86_64"), run("aarch64", { money: { closingMinor: "-9007199254740992" }, numbers: { rate: 0.2 } })])).toEqual({
      outcome: "outside_tolerance", supported: false,
      differences: [{ field: "closingMinor", x86_64: "-9007199254740993", aarch64: "-9007199254740992", allowed: "0" }, { field: "rate", x86_64: "0.1", aarch64: "0.2", allowed: "1e-12" }],
    });
  });

  it("gives no support without qualifying evidence", () => {
    const cases: [RouteRegistration, RouteRun[]][] = [
      [plan, []], [plan, [run("x86_64")]], [plan, [run("x86_64"), run("x86_64")]], [plan, [run("x86_64"), run("aarch64"), run("aarch64")]],
      [plan, [run("x86_64"), run("aarch64", { startedAt: "2026-11-30T00:00:00Z" })]], [plan, [run("x86_64"), run("aarch64", { version: "1.0.1" })]], [plan, [run("x86_64"), run("aarch64", { inputSha256: output })]],
      [plan, [run("x86_64"), run("aarch64", { money: {} })]], [plan, [run("x86_64"), run("aarch64", { numbers: { rate: Number.NaN } })]], [plan, [run("x86_64"), run("aarch64", { money: { closingMinor: "1.5" } })]],
      [{ ...plan, money: [] }, [run("x86_64", { money: {} }), run("aarch64", { money: {} })]], [{ ...plan, tolerances: { rate: Number.POSITIVE_INFINITY } }, [run("x86_64"), run("aarch64")]],
    ];
    for (const [registration, runs] of cases) expect(compareRoutes(registration, runs)).toMatchObject({ outcome: "no_evidence", supported: false });
  });
});
