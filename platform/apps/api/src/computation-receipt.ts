/**
 * #1577: check a computation receipt that someone else signed, offline. No route uses this and nothing it accepts is executed.
 * A valid signature shows who signed which digests. It does not show that the computation ran, on what hardware, or that the input was complete.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { z } from "zod";
import { canonical } from "./contributions.js";

/** Three different things a result can rest on. None of them turns into another. */
export const ASSURANCE = {
  hosted_execution: "GeFi ran the pinned version and stored its input and output.",
  imported_evidence: "Another operator signed the digests with a key GeFi had approved. GeFi did not run the calculation.",
  self_attestation: "Someone stated the result. Nothing shows who, or what was run.",
} as const;
export type Assurance = keyof typeof ASSURANCE;
/** True of every receipt, so it is added whatever the signer declared. */
export const STANDING_GAP = "A digest shows which bytes were used. It does not show that the input was complete before it was hashed.";

const text = z.string().trim().min(1).max(200), sha256 = z.string().regex(/^[a-f0-9]{64}$/), instant = z.string().datetime();
// Strict, so a ledger row or any other extra field makes the whole receipt invalid.
export const receiptPayload = z.object({
  schema: z.literal("gefi.computation-receipt.v1"), receiptId: text, keyId: text,
  scope: z.object({ organization: text, project: text, purpose: text }).strict(),
  software: z.object({ name: text, version: text, sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), imageSha256: sha256 }).strict(),
  inputSha256: sha256, outputSha256: sha256,
  origin: z.object({ operator: text, architecture: z.enum(["x86_64", "aarch64"]) }).strict(),
  issuedAt: instant, expiresAt: instant,
  /** What the signer knows is missing. An empty list is a statement too, so the field is required. */
  gaps: z.array(text).max(20),
}).strict();
export type ReceiptPayload = z.infer<typeof receiptPayload>;
const signedReceipt = z.object({ payload: z.unknown(), signature: z.string() }).strict();

export type ReceiptKey = { keyId: string; operator: string; publicKey: string; validFrom: string; validTo: string; revokedAt: string | null; approvedBy: string };
export type ReceiptPolicy = { keys: readonly ReceiptKey[]; maxAgeSeconds: number; scope: ReceiptPayload["scope"]; images: readonly string[] };
export type ReceiptCode = "receipt_malformed" | "receipt_unsigned" | "receipt_key_unknown" | "receipt_key_not_approved" | "receipt_key_expired" | "receipt_key_revoked" | "receipt_operator_mismatch"
  | "receipt_signature_invalid" | "receipt_not_yet_valid" | "receipt_expired" | "receipt_stale" | "receipt_scope_mismatch" | "receipt_image_not_approved" | "receipt_input_changed" | "receipt_output_changed" | "receipt_reused_with_other_content";
export type ReceiptResult = { accepted: false; code: ReceiptCode } | { accepted: true; assurance: Assurance; receiptId: string; payloadSha256: string; repeated: boolean; gaps: string[] };

export const signingBytes = (payload: unknown) => Buffer.from(canonical(payload));
const digest = (payload: unknown) => createHash("sha256").update(signingBytes(payload)).digest("hex");

/** `seen` maps receipt ids to the payload digest first accepted under them. Codes name no value from the receipt, so they can be logged. */
export function checkReceipt(value: unknown, policy: ReceiptPolicy, expected: { inputSha256: string; outputSha256: string }, now: Date, seen: ReadonlyMap<string, string>): ReceiptResult {
  const refuse = (code: ReceiptCode): ReceiptResult => ({ accepted: false, code });
  const outer = signedReceipt.safeParse(value);
  if (!outer.success) return refuse(typeof value === "object" && value !== null && "payload" in value && !("signature" in value) ? "receipt_unsigned" : "receipt_malformed");
  const parsed = receiptPayload.safeParse(outer.data.payload);
  if (!parsed.success) return refuse("receipt_malformed");
  const receipt = parsed.data, issued = Date.parse(receipt.issuedAt), at = now.getTime();

  const key = policy.keys.find(({ keyId }) => keyId === receipt.keyId);
  if (!key) return refuse("receipt_key_unknown");
  if (!key.approvedBy.trim()) return refuse("receipt_key_not_approved");
  const signature = Buffer.from(outer.data.signature, "base64");
  let valid = false;
  try {
    const publicKey = createPublicKey(key.publicKey);
    valid = publicKey.asymmetricKeyType === "ed25519" && signature.length === 64 && signature.toString("base64") === outer.data.signature && verify(null, signingBytes(outer.data.payload), publicKey, signature);
  } catch { /* an unreadable key verifies nothing */ }
  if (!valid) return refuse("receipt_signature_invalid");
  if (key.operator !== receipt.origin.operator) return refuse("receipt_operator_mismatch");
  // A key's history decides what it could sign. After a revocation the signing time cannot be trusted, so nothing it signed is accepted.
  if (key.revokedAt !== null) return refuse("receipt_key_revoked");
  if (!(issued >= Date.parse(key.validFrom) && issued <= Date.parse(key.validTo))) return refuse("receipt_key_expired");
  if (issued > at) return refuse("receipt_not_yet_valid");
  if (!(at <= Date.parse(receipt.expiresAt))) return refuse("receipt_expired");
  if (!(at - issued <= policy.maxAgeSeconds * 1000)) return refuse("receipt_stale");
  if (canonical(receipt.scope) !== canonical(policy.scope)) return refuse("receipt_scope_mismatch");
  if (!policy.images.includes(receipt.software.imageSha256)) return refuse("receipt_image_not_approved");
  if (receipt.inputSha256 !== expected.inputSha256) return refuse("receipt_input_changed");
  if (receipt.outputSha256 !== expected.outputSha256) return refuse("receipt_output_changed");
  const payloadSha256 = digest(outer.data.payload), first = seen.get(receipt.receiptId);
  if (first !== undefined && first !== payloadSha256) return refuse("receipt_reused_with_other_content");
  return { accepted: true, assurance: "imported_evidence", receiptId: receipt.receiptId, payloadSha256, repeated: first !== undefined, gaps: [...receipt.gaps, STANDING_GAP] };
}

export type RouteRegistration = { registeredAt: string; workload: string; version: string; inputSha256: string; money: readonly string[]; tolerances: Readonly<Record<string, number>> };
export type RouteRun = { architecture: "x86_64" | "aarch64"; startedAt: string; workload: string; version: string; inputSha256: string; money: Readonly<Record<string, string>>; numbers: Readonly<Record<string, number>> };
export type RouteResult = { outcome: "no_evidence"; supported: false; reason: string } | { outcome: "outside_tolerance" | "within_tolerance"; supported: boolean; differences: { field: string; x86_64: string; aarch64: string; allowed: string }[] };

const same = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((field) => right.includes(field));

/** One pinned workload on two architectures. Money must match to the unit. Without a qualifying pair the route stays unsupported. */
export function compareRoutes(plan: RouteRegistration, runs: readonly RouteRun[]): RouteResult {
  const none = (reason: string): RouteResult => ({ outcome: "no_evidence", supported: false, reason });
  const intel = runs.find(({ architecture }) => architecture === "x86_64"), arm = runs.find(({ architecture }) => architecture === "aarch64");
  if (runs.length !== 2 || !intel || !arm) return none("needs one run on each architecture");
  if (!plan.money.length) return none("no money field was registered");
  if (Object.values(plan.tolerances).some((allowed) => !(Number.isFinite(allowed) && allowed >= 0))) return none("a registered tolerance is not a number of 0 or more");
  for (const run of [intel, arm]) {
    if (!(Date.parse(run.startedAt) > Date.parse(plan.registeredAt))) return none("a run started before the plan was registered");
    if (run.workload !== plan.workload || run.version !== plan.version || run.inputSha256 !== plan.inputSha256) return none("a run used another workload, version or input");
    if (!same(Object.keys(run.money), plan.money) || !same(Object.keys(run.numbers), Object.keys(plan.tolerances))) return none("a run does not have exactly the registered fields");
    if (Object.values(run.money).some((amount) => !/^(0|-?[1-9]\d*)$/.test(amount)) || Object.values(run.numbers).some((value) => !Number.isFinite(value))) return none("a run has an unreadable value");
  }
  const differences = [
    ...plan.money.filter((field) => intel.money[field] !== arm.money[field]).map((field) => ({ field, x86_64: intel.money[field]!, aarch64: arm.money[field]!, allowed: "0" })),
    ...Object.entries(plan.tolerances).filter(([field, allowed]) => !(Math.abs(intel.numbers[field]! - arm.numbers[field]!) <= allowed))
      .map(([field, allowed]) => ({ field, x86_64: String(intel.numbers[field]), aarch64: String(arm.numbers[field]), allowed: String(allowed) })),
  ];
  return { outcome: differences.length ? "outside_tolerance" : "within_tolerance", supported: differences.length === 0, differences };
}
