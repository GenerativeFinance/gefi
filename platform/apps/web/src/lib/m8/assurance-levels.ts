// #1577: reads the committed record of the three kinds of evidence and the receipt refusals for /evidence.
// The record is platform/contracts/v1/assurance-levels.json. A test in apps/api (computation-receipt-view.test.ts)
// builds it from the merged reference code and the decision record and fails when the file differs. Nothing is
// checked, uploaded or accepted here: the reference code has no route, no key list and no store. The plain wording
// of each refusal code below was written for this page; the codes themselves come from the record.
import { z } from "zod";
import observed from "../../../../../contracts/v1/assurance-levels.json" with { type: "json" };

const text = z.string().trim().min(1).max(400);
const LEVEL_IDS = ["hosted_execution", "imported_evidence", "self_attestation"] as const;

/** Plain wording for each fixed refusal code. A code that is not listed here makes the record unreadable. */
export const REFUSAL_WORDING = {
  receipt_expired: "The receipt's own expiry time has passed.",
  receipt_image_not_approved: "The software image is not on the approved list.",
  receipt_input_changed: "The input digest differs from the input that was expected.",
  receipt_key_expired: "The receipt was issued outside the period the signing key was valid for.",
  receipt_key_not_approved: "The signing key is listed, but no one approved it.",
  receipt_key_revoked: "The signing key was revoked. Nothing it signed is accepted, because the signing time can no longer be trusted.",
  receipt_key_unknown: "The signing key is not on the list of keys.",
  receipt_malformed: "The receipt is not in the expected form, or it carries a field that is not allowed.",
  receipt_not_yet_valid: "The issue time on the receipt is in the future.",
  receipt_operator_mismatch: "The signing key belongs to a different operator than the one the receipt names.",
  receipt_output_changed: "The output digest differs from the output that was expected.",
  receipt_reused_with_other_content: "The same receipt ID was used before with different content.",
  receipt_scope_mismatch: "The organization, project or purpose differs from the one that was expected.",
  receipt_signature_invalid: "The signature does not match the receipt's content and the listed key.",
  receipt_stale: "The receipt is older than the freshness limit.",
  receipt_unsigned: "The receipt has no signature.",
} as const;
export type RefusalCode = keyof typeof REFUSAL_WORDING;
const CODES = Object.keys(REFUSAL_WORDING) as [RefusalCode, ...RefusalCode[]];

const record = z.object({
  schema: z.literal("gefi.assurance-levels-view.v1"),
  synthetic: z.literal(true),
  source: z.object({ module: z.literal("platform/apps/api/src/computation-receipt.ts"), document: z.literal("platform/docs/decision-packets/1577-assurance-levels.md"), documentStatus: text.startsWith("draft") }).strict(),
  levels: z.tuple([
    z.object({ id: z.literal(LEVEL_IDS[0]), name: text, restsOn: text, doesNotShow: text }).strict(),
    z.object({ id: z.literal(LEVEL_IDS[1]), name: text, restsOn: text, doesNotShow: text }).strict(),
    z.object({ id: z.literal(LEVEL_IDS[2]), name: text, restsOn: text, doesNotShow: text }).strict(),
  ]),
  standingGap: text,
  // A receipt is only ever accepted as imported evidence. Any other value makes the record unreadable.
  acceptedReceipt: z.object({ assurance: z.literal("imported_evidence"), declaredGapsKept: z.literal(true), standingGapAdded: z.literal(true) }).strict(),
  refusalCodes: z.array(z.enum(CODES)).length(CODES.length).refine((codes) => new Set(codes).size === codes.length, "a refusal code is repeated"),
  // This page can only say that no route is supported. A record that says otherwise is not shown.
  route: z.object({ outcome: z.literal("no_evidence"), supported: z.literal(false), reason: text, documentSentence: text }).strict(),
}).strict();

export type AssuranceLevelsView =
  | { status: "unavailable"; reason: string }
  | {
      status: "available";
      source: { module: string; document: string; documentStatus: string };
      levels: { id: (typeof LEVEL_IDS)[number]; name: string; restsOn: string; doesNotShow: string }[];
      standingGap: string;
      acceptedAs: string;
      refusals: { code: RefusalCode; wording: string }[];
      route: { supported: false; reason: string; documentSentence: string };
    };

export const ASSURANCE_UNAVAILABLE = "The committed record of the three kinds of evidence could not be read in the expected form, so nothing is shown.";

/** Strict: an extra field, a missing level, an unknown or missing refusal code, or a supported route gives the unavailable state. */
export function readAssuranceLevels(input: unknown = observed): AssuranceLevelsView {
  const parsed = record.safeParse(input);
  if (!parsed.success) return { status: "unavailable", reason: ASSURANCE_UNAVAILABLE };
  const { source, levels, standingGap, refusalCodes, route } = parsed.data;
  return {
    status: "available", source, levels, standingGap,
    acceptedAs: levels[1].name,
    refusals: [...refusalCodes].sort().map((code) => ({ code, wording: REFUSAL_WORDING[code] })),
    route: { supported: route.supported, reason: route.reason, documentSentence: route.documentSentence },
  };
}

/** What this page does not do, each with its reason. Printed as text, never as a control. */
export const ASSURANCE_NOT_AVAILABLE = [
  { name: "Send in or check a receipt", reason: "The checking code has no address in the service, no list of approved keys and no store. Nothing is checked on this page." },
  { name: "Approve or revoke a signing key", reason: "No approval or revocation process has been decided, and no key is recorded." },
  { name: "Use results from another operator's systems", reason: "Off and outside the pilot. The work starts only when a buyer needs it and hosted execution has qualified; neither is recorded." },
] as const;
