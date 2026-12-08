import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, Digest, Id, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

const format = "gfm56-settlement-readback-v1";
const validationScope = "synthetic_settlement_readback_not_empirical_or_live_settlement";
export const CARRY_SETTLEMENT_ROLE = "carry_settlement";
export const CARRY_PRODUCER_SHA256 = "b552617b785df0c4e463f1c85e442607400dbb997e640218fbe94de7d73f0d29";
const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/);
const minor = z.string().regex(/^(?:0|-?[1-9][0-9]*)$/).max(40);
const currency = z.string().regex(/^[A-Z]{3}$/);
const date = z.iso.date();
const digits = z.number().int().min(0).max(6);
const fixingSchema = z.object({ id: Id, sourceVersion: Id, date, fromCurrency: currency, toCurrency: currency, rate: decimal }).strict();
const settlementSchema = z.object({ settlementOn: date, reportingCurrency: currency, reportingMinorDigits: digits,
  settlementFixing: fixingSchema.nullable(), reportingFixing: fixingSchema.nullable() }).strict();
const inputSchema = z.object({ pair: z.object({ base: currency, quote: currency }).strict(),
  dayCounts: z.object({ base: z.enum(["ACT/360", "ACT/365F"]), quote: z.enum(["ACT/360", "ACT/365F"]) }).strict(),
  quote: z.object({ asOf: date, quotedOn: date, maturity: date, spot: decimal, forwardOutright: decimal,
    baseRate: decimal, quoteRate: decimal, maxQuoteAgeDays: z.number().int().min(0).max(30), maxBasisBps: decimal }).strict(),
  position: z.object({ baseNotional: decimal, capitalQuote: decimal, maxLeverage: decimal, hedged: z.boolean(),
    hedgeCostBps: decimal, entryCostBps: decimal, exitCostBps: decimal }).strict(),
  marks: z.array(z.object({ date, spot: decimal, baseRate: decimal, quoteRate: decimal }).strict()).min(1).max(2000),
  minorDigits: digits, requestedAssurance: z.literal("none"),
}).passthrough();
const nativeSchema = z.object({ model: z.literal("GF-M56"), modelVersion: z.literal("carry-trade-1.0.0"),
  configurationSha256: Digest, computationStatus: z.literal("computed_provisional"),
  experimentStatus: z.literal("not_run"), sourceIdentityStatus: z.literal("caller_declared_not_registry_verified"),
  assetFamily: z.literal("fx_forward_carry"), pair: z.string(), units: z.object({ amounts: currency, spot: z.string() }).passthrough(),
  horizon: z.object({ start: date, end: date }).passthrough(), roundingPolicy: z.string(),
  realised: z.object({ totalNetPnlMinor: minor,
    decompositionResidual: z.object({ numerator: z.literal("0"), denominator: z.literal("1") }).strict() }).passthrough(),
}).passthrough();
const parametersSchema = z.object({ scope: z.literal(validationScope), input: inputSchema, settlement: settlementSchema }).strict();
const envelopeSchema = z.object({ runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id,
  output: z.object({ format: z.literal(format), scope: z.literal(validationScope), configurationSha256: Digest,
    nativeOutput: nativeSchema, projection: z.json() }).strict() }).strict();
const selectionSchema = z.object({ scope: Scope, resultId: Id, settlementOn: date, reportingCurrency: currency,
  reportingMinorDigits: digits, settlementSha256: Digest }).strict();
export type CarrySettlementSelection = z.infer<typeof selectionSchema>;
export type CarrySettlementReadPorts = {
  // Server-composed CURRENT authorized read ports, never supplied by HTTP input.
  // No grants, model activation, result admission or payment capability here.
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const fail = (code: string): never => { throw new Error(`carry_settlement_${code}`); };
const hash = (v: unknown) => bytesDigest(new TextEncoder().encode(canonical(v)));
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
type R = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
function fraction(n: bigint, d = 1n): R {
  if (!d) fail("zero_denominator"); if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); return { n: n / g, d: d / g };
}
function r(v: string): R {
  const negative = v.startsWith("-"), [w, f = ""] = (negative ? v.slice(1) : v).split(".");
  return fraction(BigInt(w! + f) * (negative ? -1n : 1n), 10n ** BigInt(f.length));
}
const add = (a: R, b: R) => fraction(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: R, b: R) => fraction(a.n * b.n, a.d * b.d);
const sub = (a: R, b: R) => add(a, fraction(-b.n, b.d));
const str = (a: R) => a.d === 1n ? a.n.toString() : `${a.n}/${a.d}`;
const gt = (a: R, b: R) => a.n * b.d > b.n * a.d;
function post(v: R, precision: number): string {
  const n = (v.n < 0n ? -v.n : v.n) * 10n ** BigInt(precision), q = n / v.d, rem = n % v.d;
  const a = q + (2n * rem > v.d || (2n * rem === v.d && q % 2n !== 0n) ? 1n : 0n);
  return ((v.n < 0n ? -1n : 1n) * a).toString();
}
const days = (a: string, b: string) => BigInt((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

/** Independent cash bridge from declared inputs, not floating producer money.
 * Mark-date rates apply only to the next interval. No missing-fixing fallback,
 * forward-as-spot substitution, maturity extrapolation or legwise posting. */
function projection(c: z.infer<typeof inputSchema>, s: z.infer<typeof settlementSchema>) {
  const q = c.quote, p = c.position, pair = c.pair, maturity = q.maturity;
  if (s.settlementOn !== maturity) fail("settlement_date");
  if (s.reportingCurrency === pair.quote && (s.reportingMinorDigits !== c.minorDigits || s.reportingFixing !== null)) fail("reporting_policy");
  function fixing(f: z.infer<typeof fixingSchema> | null, source: string, target: string) {
    if (!f) return null;
    if (f.date !== maturity || f.fromCurrency !== source || f.toCurrency !== target || r(f.rate).n <= 0n) fail("fixing_identity");
    return r(f.rate);
  }
  const sf = fixing(s.settlementFixing, pair.base, pair.quote), rf = fixing(s.reportingFixing, pair.quote, s.reportingCurrency);
  const n = r(p.baseNotional), s0 = r(q.spot), principal = mul(n, s0);
  const rateValid = (v: string) => !gt(r(v), r("1")) && !gt(r("-0.1"), r(v));
  if (pair.base === pair.quote || n.n <= 0n || gt(n, r("1000000000000000")) || r(p.capitalQuote).n <= 0n
    || s0.n <= 0n || r(q.forwardOutright).n <= 0n || r(p.maxLeverage).n <= 0n
    || gt(principal, mul(r(p.capitalQuote), r(p.maxLeverage)))
    || q.quotedOn > q.asOf || q.maturity <= q.asOf || days(q.quotedOn, q.asOf) > BigInt(q.maxQuoteAgeDays)
    || [p.entryCostBps, p.exitCostBps, p.hedgeCostBps].some(v => r(v).n < 0n)
    || !rateValid(q.baseRate) || !rateValid(q.quoteRate)) fail("input_policy");
  let previous = q.asOf, previousSpot = s0, rb = r(q.baseRate), rq = r(q.quoteRate);
  let interest = r("0"), funding = r("0"), carry = r("0"), interestFx = r("0");
  const intervals: { from: string; through: string; days: number; baseRate: string; quoteRate: string; depositInterestBase: string; fundingQuote: string }[] = [];
  for (const m of c.marks) {
    const count = days(previous, m.date), spot = r(m.spot);
    if (count <= 0n || m.date > maturity || spot.n <= 0n || !rateValid(m.baseRate) || !rateValid(m.quoteRate)) fail("mark_policy");
    const ib = mul(mul(n, rb), fraction(count, c.dayCounts.base === "ACT/360" ? 360n : 365n));
    const iq = mul(mul(principal, rq), fraction(count, c.dayCounts.quote === "ACT/360" ? 360n : 365n));
    carry = add(carry, mul(ib, spot)); interestFx = add(interestFx, mul(interest, sub(spot, previousSpot)));
    interest = add(interest, ib); funding = add(funding, iq);
    intervals.push({ from: previous, through: m.date, days: Number(count), baseRate: str(rb), quoteRate: str(rq), depositInterestBase: str(ib), fundingQuote: str(iq) });
    previous = m.date; previousSpot = spot; rb = r(m.baseRate); rq = r(m.quoteRate);
  }
  if (previous === maturity && sf && str(sf) !== str(previousSpot)) fail("fixing_mark_mismatch");
  const availability = p.hedged ? "unavailable_hedged_settlement_policy" : previous !== maturity ? "unavailable_incomplete_maturity"
    : !sf ? "unavailable_missing_settlement_fixing" : s.reportingCurrency !== pair.quote && !rf ? "unavailable_missing_reporting_fixing" : "settled";
  const out: {
    availability: string; settlementOn: string; observedThrough: string; baseCurrency: string; quoteCurrency: string;
    quoteMinorDigits: number; reportingCurrency: string; reportingMinorDigits: number;
    settlementFixing: z.infer<typeof fixingSchema> | null; reportingFixing: z.infer<typeof fixingSchema> | null;
    basePrincipal: string; quotePrincipal: string; depositInterestBase: string; fundingQuote: string; intervals: typeof intervals;
    convertedDepositQuote: string | null; loanRepaymentQuote: string | null; entryCostQuote: string | null; exitCostQuote: string | null;
    interestAtSettlementQuote: string | null; principalFxQuote: string | null; carryAtMarkQuote: string | null; interestFxQuote: string | null;
    netQuote: string | null; netQuoteMinor: string | null; reporting: Record<string, string> | null;
    netReportingMinor: string | null; cashBridgeResidual: string | null; convertedInterestResidual: string | null;
  } = { availability, settlementOn: maturity, observedThrough: previous, baseCurrency: pair.base, quoteCurrency: pair.quote,
    quoteMinorDigits: c.minorDigits, reportingCurrency: s.reportingCurrency, reportingMinorDigits: s.reportingMinorDigits,
    settlementFixing: s.settlementFixing, reportingFixing: s.reportingFixing,
    basePrincipal: str(n), quotePrincipal: str(principal), depositInterestBase: str(interest), fundingQuote: str(funding), intervals,
    convertedDepositQuote: null, loanRepaymentQuote: null, entryCostQuote: null, exitCostQuote: null,
    interestAtSettlementQuote: null, principalFxQuote: null, carryAtMarkQuote: null, interestFxQuote: null,
    netQuote: null, netQuoteMinor: null, reporting: null, netReportingMinor: null, cashBridgeResidual: null, convertedInterestResidual: null };
  if (availability !== "settled") return out;
  const converted = mul(add(n, interest), sf!), loan = add(principal, funding);
  const entry = mul(principal, mul(r(p.entryCostBps), fraction(1n, 10000n)));
  const exit = mul(mul(n, sf!), mul(r(p.exitCostBps), fraction(1n, 10000n)));
  const net = sub(sub(sub(converted, loan), entry), exit), directInterest = mul(interest, sf!), principalFx = mul(n, sub(sf!, s0));
  Object.assign(out, { convertedDepositQuote: str(converted), loanRepaymentQuote: str(loan), entryCostQuote: str(entry), exitCostQuote: str(exit),
    interestAtSettlementQuote: str(directInterest), principalFxQuote: str(principalFx), carryAtMarkQuote: str(carry), interestFxQuote: str(interestFx),
    netQuote: str(net), netQuoteMinor: post(net, c.minorDigits), netReportingMinor: post(mul(net, rf ?? r("1")), s.reportingMinorDigits),
    cashBridgeResidual: str(sub(net, sub(sub(sub(add(directInterest, principalFx), funding), entry), exit))),
    convertedInterestResidual: str(sub(sub(directInterest, carry), interestFx)),
    reporting: Object.fromEntries(Object.entries({ convertedDeposit: converted, loanRepayment: loan, funding, entryCost: entry, exitCost: exit, net })
      .map(([k, v]) => [k, str(mul(v, rf ?? r("1")))])) });
  return out;
}

/** Read an ALREADY admitted output via the existing run/result/receipt contract.
 * This bounded component is not yet wired to a durable model activation route.
 * Raw native expected/hedged/risk floats are retained, not exact cash or approval. */
export async function readCarrySettlement(ports: CarrySettlementReadPorts, raw: CarrySettlementSelection) {
  const selection = selectionSchema.parse(raw), result = ExperimentResult.parse(await ports.getResult(selection.scope, selection.resultId));
  if (result.id !== selection.resultId || !same(result.scope, selection.scope)) fail("result_identity");
  const run = await ports.getRun(selection.scope, result.wire.runId), manifest = await verifyManifest(run.manifest), b = manifest.body;
  const attempt = run.attempts.map(v => Attempt.parse(v)).find(v => v.id === result.attemptId);
  if (!attempt || attempt.runId !== result.wire.runId || attempt.manifestId !== manifest.manifestId || attempt.parentAttemptId !== result.parentAttemptId
    || result.manifestId !== manifest.manifestId || !same(b.scope, selection.scope)) fail("lineage");
  if (b.modelDefinitionId !== "model-carry-trade-optimizer" || b.modelVersionId !== "carry-trade-1_0_0"
    || b.numericalSemanticsId !== format || b.engine.sha256 !== CARRY_PRODUCER_SHA256
    || b.engine.mediaType !== "text/x-python" || b.requestedAssurance !== "none") fail("model_identity");
  if (result.environmentDigest !== b.environmentDigest || result.wire.sourceRevision !== b.sourceRevision
    || result.configurationDigest !== await digest("configuration", b.parameters) || !same(result.dataVersions, b.datasets.map(v => v.snapshotId))) fail("provenance");
  const params = parametersSchema.parse(b.parameters), s = params.settlement, c = params.input;
  if (s.settlementOn !== selection.settlementOn || s.reportingCurrency !== selection.reportingCurrency
    || s.reportingMinorDigits !== selection.reportingMinorDigits || await hash(s) !== selection.settlementSha256) fail("selected_settlement");
  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selection.scope, result.id, CARRY_SETTLEMENT_ROLE), receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, selection.scope) || receipt.manifestId !== manifest.manifestId || receipt.attemptId !== result.attemptId
    || receipt.runId !== result.wire.runId || receipt.modelVersionId !== b.modelVersionId
    || !result.artifacts.some(v => v.role === CARRY_SETTLEMENT_ROLE && v.receiptId === receipt.id)) fail("receipt_binding");
  if (bytes.byteLength > Math.min(b.ceilings.artifactBytes, 1048576) || bytes.byteLength !== receipt.artifact.bytes
    || await bytesDigest(bytes) !== receipt.artifact.sha256 || receipt.artifact.mediaType !== "application/json") fail("artifact_bytes");
  const wire = envelopeSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))), native = wire.output.nativeOutput;
  if (wire.runId !== attempt!.runId || wire.attemptId !== attempt!.id || wire.manifestId !== manifest.manifestId || wire.modelVersionId !== b.modelVersionId
    || wire.output.configurationSha256 !== await hash(c) || native.configurationSha256 !== wire.output.configurationSha256) fail("artifact_binding");
  if (native.pair !== `${c.pair.base}/${c.pair.quote}` || native.units.amounts !== c.pair.quote || native.units.spot !== `${c.pair.quote}_per_${c.pair.base}`
    || native.horizon.start !== c.quote.asOf || native.horizon.end !== s.settlementOn
    || native.roundingPolicy !== `exact_rational_internal; posted_${c.pair.quote}_minor_half_even_${c.minorDigits}_digits`) fail("native_units_horizon");
  const p = projection(c, s);
  if (!same(p, wire.output.projection)) fail("cash_reconciliation");
  if (p.availability === "settled" && (p.cashBridgeResidual !== "0" || p.convertedInterestResidual !== "0"
    || p.netQuoteMinor !== native.realised.totalNetPnlMinor)) fail("native_cash_reconciliation");
  const metrics = [{ id: "settlement-ready", value: p.availability === "settled" ? 1 : null, unit: "indicator", denominator: 1, interval: null }];
  if (!same(result.metrics, metrics)) fail("reported_metrics");
  const status = p.availability === "settled" ? "passed" : "inconclusive";
  if (result.wire.status !== status || result.states.computation !== status) fail("availability_status");
  if (!same(await ports.getResult(selection.scope, result.id), result)) fail("result_changed");
  return immutable({ resultId: result.id, runId: attempt!.runId, attemptId: attempt!.id, manifestId: manifest.manifestId,
    receiptId: receipt.id, artifactSha256: receipt.artifact.sha256, modelVersion: native.modelVersion,
    configurationSha256: wire.output.configurationSha256, projection: p, scope: validationScope });
}
