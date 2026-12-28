import { z } from "zod";
import { DatasetBinding, ResourceCeilings } from "./manifests";
import { Digest, Id, immutable, Scope, Timestamp } from "./common";
import type { JobSpec } from "./jobs";

/** What a run may cost, before it is dispatched (#1523). Amounts are integers in strings. A price without evidence is unknown,
 * and an unknown price refuses the quote. It never becomes zero. */
export const QUOTE_VERSION = "gefi.compute-quote.v1";
export const Component = z.enum(["compute", "storage", "transfer", "coordination", "data_rights", "fee"]);
export type Component = z.infer<typeof Component>;
const Whole = z.string().max(30).regex(/^(0|[1-9][0-9]*)$/), Currency = z.string().regex(/^[A-Z]{3}$/), Region = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const Rate = z.object({ micros: Whole.nullable(), perUnits: z.number().int().positive().safe(), evidenceDigest: Digest.nullable() }).strict();
const components = <T extends z.ZodType>(value: T) => z.object({ compute: value, storage: value, transfer: value, coordination: value, data_rights: value, fee: value }).strict();

export const RateCard = z.object({ schemaVersion: z.literal(QUOTE_VERSION), id: Id, revision: z.number().int().positive(),
  /** Real prices need the owner's decision (#1255), so no other basis is accepted. */
  basis: z.literal("synthetic"),
  region: Region, currency: Currency, minorDigits: z.number().int().min(0).max(4), validFrom: Timestamp, expiresAt: Timestamp,
  /** `micros` millionths of the currency for every `perUnits` units. See `maximumUsage` for the units. */
  rates: components(Rate) }).strict().refine(card => Date.parse(card.validFrom) < Date.parse(card.expiresAt), "invalid_rate_interval");
export type RateCard = z.infer<typeof RateCard>;
export const Usage = components(Whole);
export type Usage = z.infer<typeof Usage>;

export const ComputeQuote = z.object({ schemaVersion: z.literal(QUOTE_VERSION), basis: z.literal("synthetic"), scope: Scope, jobId: Id, purpose: Id,
  /** Digest of the exact job. Any change to its inputs or ceilings needs a new quote. */
  specDigest: Digest, manifestId: Digest, modelVersionId: Id, datasets: z.array(DatasetBinding), ceilings: ResourceCeilings, region: Region,
  rateCard: z.object({ id: Id, revision: z.number().int().positive(), digest: Digest, validFrom: Timestamp }).strict(),
  currency: Currency, minorDigits: z.number().int().min(0).max(4),
  lines: z.array(z.object({ component: Component, estimatedUnits: Whole, maximumUnits: Whole, estimatedMicros: Whole, maximumMicros: Whole }).strict()).length(Component.options.length),
  /** In minor units, rounded up once, on the total. */
  estimateMinor: Whole, maximumMinor: Whole, capMinor: Whole, issuedAt: Timestamp, expiresAt: Timestamp }).strict();
export type ComputeQuote = z.infer<typeof ComputeQuote>;

const ceilingDivide = (value: bigint, by: bigint) => (value + by - 1n) / by;
/** The most a job can use. CPU seconds and artifact bytes are limits for the whole job, and the input is read once per attempt. */
export function maximumUsage(spec: Readonly<JobSpec>): Usage {
  const attempts = BigInt(spec.maxAttempts), artifact = BigInt(spec.ceilings.artifactBytes);
  return { compute: String(Math.ceil(spec.ceilings.cpuSeconds)), storage: String(artifact), transfer: String(BigInt(spec.inputBytes) * attempts + artifact),
    coordination: String(attempts), data_rights: "1", fee: "1" };
}

export function quoteJob(input: { spec: Readonly<JobSpec>; specDigest: string; modelVersionId: string; datasets: ComputeQuote["datasets"]; purpose: string; card: RateCard | null;
  cardDigest: string; expected: Usage; now: number; validForMs: number }): ComputeQuote {
  const { spec, now } = input, card = input.card && RateCard.parse(input.card), expected = Usage.parse(input.expected), maximum = maximumUsage(spec);
  if (!card || now < Date.parse(card.validFrom) || now >= Date.parse(card.expiresAt)) throw new Error("rate_card_unavailable");
  const lines = Component.options.map(component => {
    const { micros, perUnits, evidenceDigest } = card.rates[component];
    if (micros === null || evidenceDigest === null) throw new Error("rate_unavailable", { cause: component });
    if (BigInt(expected[component]) > BigInt(maximum[component])) throw new Error("estimate_exceeds_ceiling", { cause: component });
    const price = (units: string) => String(ceilingDivide(BigInt(units) * BigInt(micros), BigInt(perUnits)));
    return { component, estimatedUnits: expected[component], maximumUnits: maximum[component], estimatedMicros: price(expected[component]), maximumMicros: price(maximum[component]) };
  });
  const perMinor = 10n ** BigInt(6 - card.minorDigits), cap = BigInt(spec.ceilings.spendingMicros);
  const total = (field: "estimatedMicros" | "maximumMicros") => ceilingDivide(lines.reduce((sum, line) => sum + BigInt(line[field]), 0n), perMinor);
  // The coordinator stops the job at `spendingMicros`, so the cap that is approved has to be exactly that amount.
  if (cap === 0n || cap % perMinor !== 0n) throw new Error("cap_not_in_minor_units");
  if (total("estimatedMicros") * perMinor > cap) throw new Error("estimate_exceeds_cap");
  return immutable(ComputeQuote.parse({ schemaVersion: QUOTE_VERSION, basis: card.basis, scope: spec.scope, jobId: spec.id, purpose: input.purpose, specDigest: input.specDigest, manifestId: spec.manifestId,
    modelVersionId: input.modelVersionId, datasets: input.datasets, ceilings: spec.ceilings, region: card.region,
    rateCard: { id: card.id, revision: card.revision, digest: input.cardDigest, validFrom: card.validFrom }, currency: card.currency, minorDigits: card.minorDigits, lines,
    estimateMinor: String(total("estimatedMicros")), maximumMinor: String(total("maximumMicros")), capMinor: String(cap / perMinor),
    issuedAt: new Date(now).toISOString(), expiresAt: new Date(Math.min(now + input.validForMs, Date.parse(card.expiresAt))).toISOString() }));
}

/** Cost per accepted result, as an exact fraction. Null, not zero, when nothing was accepted or a cost is still unknown. */
export function costPerResult(jobs: readonly { accepted: boolean; costMinor: string | null }[]) {
  const accepted = jobs.filter(job => job.accepted).length;
  if (accepted === 0 || jobs.some(job => job.costMinor === null)) return null;
  return { costMinor: String(jobs.reduce((sum, job) => sum + BigInt(job.costMinor!), 0n)), results: accepted };
}
