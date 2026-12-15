import { bytesDigest, canonical, Digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { checkExperimentReceipt } from "./experiment-receipt";

// Model-local presentation of supplied fixture metadata, not a terms database,
// model input schema, pricing engine or current-use authorization decision.
const unknown = z.object({ state: z.literal("unknown"), reason: z.string().min(1).max(300) }).strict();
const term = <T extends z.ZodType>(value: T) => z.discriminatedUnion("state", [
  z.object({ state: z.literal("known"), value }).strict(), unknown,
]);
const decimal = (maximum: bigint, positive = false) => z.string()
  .regex(/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/)
  .refine(value => {
    const [whole, fraction = ""] = value.split(".");
    const n = BigInt(whole! + fraction), d = 10n ** BigInt(fraction.length);
    return n <= maximum * d && (!positive || n > 0n);
  }, "Outside the accepted producer's term bounds.");
const coupon = z.object({ timeYears: decimal(50n, true), amount: decimal(1000000n) }).strict();
const coupons = z.array(coupon).max(400);
const record = z.object({ securityId: Id, versionId: Id, recordedAt: z.iso.datetime({ precision: 0 }),
  supersedes: Id.nullable(), effectiveDate: term(z.iso.date()), conversionRatio: term(decimal(10000n)), coupons: term(coupons) }).strict();
const parameters = z.object({ format: z.literal("convertible-retained-terms-v1"), dataClass: z.literal("public_synthetic_terms_fixture"),
  valuationDate: z.iso.date(), selectedTerms: z.object({ securityId: Id, versionId: Id, sha256: Digest }).strict(),
  records: z.array(record).min(1).max(30),
  recordedBond: z.object({ conversionRatio: decimal(10000n).nullable(), coupons: coupons.nullable() }).strict() }).strict();
export type ConvertibleTermsView = {
  source: "synthetic_fixture" | "unavailable"; state: "known" | "unknown"; security: string; version: string; valuationDate: string;
  effectiveDate: string; conversionRatio: string; coupons: string[];
  missing: string[]; recordedAt: string; digest: string;
  amendments: { version: string; effectiveDate: string }[];
};
const fail = (message: string): never => { throw new Error("Convertible terms: " + message); };

export async function readConvertibleReceipt(raw: unknown) {
  const receipt = await checkExperimentReceipt(raw);
  const body = receipt.manifest.body;
  if (body.modelDefinitionId !== "model-convertible-arbitrage-modeler") return { receipt, terms: null };
  if (body.modelVersionId !== "convertible-arb-1_0_0") fail("the model version is not supported by this reader.");
  const supplied = body.parameters.convertibleTerms;
  if (supplied === undefined) {
    const terms: ConvertibleTermsView = { source: "unavailable", state: "unknown", security: "Unknown", version: "Unknown", valuationDate: "Unknown",
      effectiveDate: "Unknown", conversionRatio: "Unknown", coupons: ["Unknown"], recordedAt: "Unknown", digest: "Unknown", amendments: [],
      missing: ["No versioned terms snapshot is bound to this retained result. No current amendment or zero value was substituted."] };
    return { receipt, terms };
  }
  const p = parameters.parse(supplied); // Private parsed snapshot, not a mutable catalogue lookup.
  const ids = new Set(p.records.map(r => r.versionId));
  if (ids.size !== p.records.length || p.records.filter(r => r.supersedes === null).length !== 1
    || p.records.some(r => r.securityId !== p.selectedTerms.securityId)) fail("ambiguous security or amendment identity.");
  for (const r of p.records) if (r.supersedes !== null) {
    const parent = p.records.find(v => v.versionId === r.supersedes);
    if (!parent || parent.recordedAt >= r.recordedAt) fail("the amendment ancestry is missing or contradictory.");
  }
  const selected = p.records.find(r => r.versionId === p.selectedTerms.versionId) ?? fail("the selected version is missing.");
  if (await bytesDigest(new TextEncoder().encode(canonical(selected))) !== p.selectedTerms.sha256)
    fail("the retained snapshot digest does not match.");
  if (selected.recordedAt.slice(0, 10) > p.valuationDate
    || (selected.effectiveDate.state === "known" && selected.effectiveDate.value > p.valuationDate))
    fail("a future record or effective date cannot replace the retained assumptions.");
  const native = p.recordedBond;
  if ((selected.conversionRatio.state === "known" ? selected.conversionRatio.value : null) !== native.conversionRatio
    || canonical(selected.coupons.state === "known" ? selected.coupons.value : null) !== canonical(native.coupons))
    fail("the recorded conversion ratio or coupon schedule disagrees with the selected snapshot.");
  const missing = [selected.effectiveDate, selected.conversionRatio, selected.coupons]
    .filter(v => v.state === "unknown").map(v => v.reason);
  const terms: ConvertibleTermsView = {
    source: "synthetic_fixture", state: missing.length ? "unknown" : "known", security: selected.securityId, version: selected.versionId,
    valuationDate: p.valuationDate, recordedAt: selected.recordedAt, digest: p.selectedTerms.sha256,
    effectiveDate: selected.effectiveDate.state === "known" ? selected.effectiveDate.value : "Unknown",
    conversionRatio: selected.conversionRatio.state === "known" ? selected.conversionRatio.value + " shares per bond" : "Unknown",
    coupons: selected.coupons.state === "known"
      ? selected.coupons.value.length
        ? selected.coupons.value.map(v => v.amount + " currency units per bond at +" + v.timeYears + " years")
        : ["Known schedule: no coupon payments"]
      : ["Unknown"],
    amendments: p.records.filter(r => r.recordedAt > selected.recordedAt).map(r => ({ version: r.versionId,
      effectiveDate: r.effectiveDate.state === "known" ? r.effectiveDate.value : "Unknown" })).sort((a,b) => a.version.localeCompare(b.version)),
    missing,
  };
  return { receipt, terms };
}
export type ConvertibleReceipt = Awaited<ReturnType<typeof readConvertibleReceipt>>;
