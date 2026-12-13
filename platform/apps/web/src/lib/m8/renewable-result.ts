// Model-local reader for public recorded GF-M44 evidence; no execution or activation.
import { z } from "zod";
import manifestData from "./renewable-result-manifest.json" with { type: "json" };

const integer = z.string().regex(/^-?(?:0|[1-9][0-9]{0,99})$/);
const positive = z.string().regex(/^[1-9][0-9]{0,99}$/);
const ratio = z.object({ numerator: integer, denominator: positive }).passthrough();
const day = z.iso.date();
const source = z.object({ revision: z.string().regex(/^[a-f0-9]{40}$/), path: z.string().startsWith("platform/"), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const version = z.enum(["renewable-1.1.0", "renewable-ppa-project-1.0.0"]);
const choiceSchema = z.object({ id: z.string(), label: z.string(), version, scopeNote: z.string(), asset: z.string().startsWith("/evidence/renewable/"), sha256: z.string().regex(/^[a-f0-9]{64}$/), source }).strict();
export const renewableManifest = z.object({ scope: z.literal("public_synthetic_recorded_evidence"), authorizedExecution: z.literal("unavailable"), sources: z.record(z.string(), z.string()), cases: z.array(choiceSchema).min(1) }).strict().parse(manifestData);
export type RenewableChoice = z.infer<typeof choiceSchema>;

export function renewableSelection(caseId: string | null, selectedVersion: string | null, run: string | null) {
  if (run !== null) return { kind: "run_unavailable" as const };
  const choice = caseId === null ? renewableManifest.cases[0] : renewableManifest.cases.find(c => c.id === caseId);
  if (!choice || (selectedVersion !== null && selectedVersion !== choice.version)) return { kind: "invalid" as const };
  return { kind: "reference" as const, choice };
}

const facility = z.object({ facilityId: z.string(), interestDueMinor: integer, interestPaidMinor: integer, unpaidInterestMinor: integer,
  feesDueMinor: integer, feesPaidMinor: integer, unpaidFeesMinor: integer }).passthrough();
const coverage = z.union([ratio.extend({ status: z.literal("finite") }), z.object({ status: z.literal("undefined"), reason: z.string().optional() }).passthrough()]);
const financePeriod = z.object({ startDate: day, endExclusive: day, phase: z.enum(["construction", "operation"]), cfadsMinor: integer,
  debtServiceDueMinor: integer, dscr: coverage.nullable(), covenantStatus: z.string(), closingCashMinor: integer,
  fundingShortfallMinor: integer, cashResidualMinor: integer, debt: z.object({ facilities: z.array(facility) }).passthrough() }).passthrough();
const finance = z.object({ currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6),
  computationStatus: z.string(), periods: z.array(financePeriod).min(1), minimumOperationDscr: ratio.nullable(), debtTailMinor: integer }).passthrough();
const base = z.object({ model: z.literal("GF-M44"), modelVersion: version, currency: z.string().regex(/^[A-Z]{3}$/),
  minorDigits: z.number().int().min(0).max(6), computationStatus: z.enum(["computed", "blocked_default_terms_required", "blocked_terminal_debt"]), projectFinance: finance }).passthrough();
const generation = z.object({ startDate: day, endExclusive: day, activeHours: z.number().int().nonnegative(), outageHours: z.number().int().nonnegative(),
  retainedCapacityFraction: ratio, generationMwh: ratio, electricitySettlementMinor: integer, negativeSettlementPaymentMinor: integer }).passthrough();
const renewable = base.extend({ modelVersion: z.literal("renewable-1.1.0"), generation: z.array(generation).min(1) });
const ppaPeriod = z.object({ id: day, generationMwh: ratio, contractedMwh: ratio, suspendedContractMwh: ratio, marketRevenueMinorExact: ratio,
  contractSettlementMinorExact: ratio, merchantResidualMinorExact: ratio, totalRevenueMinor: integer, roundingAdjustmentMinor: ratio }).passthrough();
const ppa = base.extend({ modelVersion: z.literal("renewable-ppa-project-1.0.0"),
  settlement: z.object({ currency: z.string(), periods: z.array(ppaPeriod).min(1), negativePriceRule: z.string() }).passthrough(),
  cashBridge: z.array(z.object({ startDate: day, endExclusive: day, settlementPeriodId: day, signedElectricityCashMinor: integer,
    includedInProjectFinance: z.boolean() }).passthrough()) });
const project = z.object({ currency: z.string(), minorDigits: z.number().int(), periods: z.array(z.object({ startDate: day, endExclusive: day }).passthrough()).min(1) }).passthrough();
const inputBase = z.object({ project }).passthrough();
const renewableInput = inputBase.extend({ capacityMilliMw: z.number().int().positive(), intervals: z.array(z.object({ capacityFactorPpm: z.number().int().min(0).max(1e6),
  curtailmentPpm: z.number().int().min(0).max(1e6), outageHours: z.number().int().nonnegative() }).passthrough()) });
const envelope = z.object({ id: z.string(), version, scope: z.literal("public_synthetic_recorded_evidence"), source, executionSourceRevision: z.string().regex(/^[a-f0-9]{40}$/), input: z.unknown(), output: z.unknown() }).strict();
type Ratio = z.infer<typeof ratio>;
type Pair = { n: bigint; d: bigint };
const q = (r: Ratio): Pair => ({ n: BigInt(r.numerator), d: BigInt(r.denominator) });
const mul = (a: Pair, b: Pair): Pair => ({ n: a.n*b.n, d: a.d*b.d });
const add = (a: Pair, b: Pair): Pair => ({ n: a.n*b.d+b.n*a.d, d: a.d*b.d });
const equal = (a: Pair, b: Pair) => a.n*b.d === b.n*a.d;
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a%b) : a;

/** Exact decimal if terminating in <=12 places; otherwise retain a fraction, never silently round. */
export function exactQuantity(r: Ratio): string {
  let { n, d } = q(r);
  const sign = n < 0n ? "−" : ""; n = n < 0n ? -n : n;
  const g = gcd(n, d); n /= g; d /= g;
  const whole = n/d; let remainder = n%d, digits = "";
  for (let i=0; remainder && i<12; i++) { remainder *= 10n; digits += remainder/d; remainder %= d; }
  return remainder ? `${sign}${n}/${d}` : `${sign}${whole}${digits ? "."+digits : ""}`;
}
export function renewableMoney(value: string, currency: string, minorDigits: number): string {
  const v = BigInt(integer.parse(value)), sign = v < 0n ? "−" : "", n = v < 0n ? -v : v;
  const places = 10n**BigInt(minorDigits);
  return `${sign}${(n/places).toLocaleString("en-US")}${minorDigits ? "."+(n%places).toString().padStart(minorDigits,"0") : ""} ${currency}`;
}
function exactMoney(r: Ratio, currency: string, digits: number) {
  if (BigInt(r.numerator) % BigInt(r.denominator) === 0n) return renewableMoney((BigInt(r.numerator)/BigInt(r.denominator)).toString(), currency, digits);
  return `${exactQuantity({ numerator: r.numerator, denominator: (BigInt(r.denominator)*10n**BigInt(digits)).toString() })} ${currency}`;
}
export function coverageText(value: Ratio | z.infer<typeof coverage> | null | undefined): string {
  if (!value || ("status" in value && value.status === "undefined")) return "Unavailable · ratio not reported or debt service not positive";
  return `${exactQuantity(ratio.parse(value))}×`;
}

export function decodeRenewableRecord(raw: string, choice: RenewableChoice) {
  const record = envelope.parse(JSON.parse(raw));
  if (record.id !== choice.id || record.version !== choice.version || JSON.stringify(record.source) !== JSON.stringify(choice.source)) throw new Error("Selected case, version or source differs from the recorded evidence");
  const input = inputBase.parse(record.input);
  const output = record.version === "renewable-1.1.0" ? renewable.parse(record.output) : ppa.parse(record.output);
  if (output.modelVersion !== record.version || output.currency !== input.project.currency || output.minorDigits !== input.project.minorDigits ||
      output.projectFinance.currency !== output.currency || output.projectFinance.minorDigits !== output.minorDigits) throw new Error("Evidence money or version context differs");
  const periods = input.project.periods;
  if (periods.some((p, i) => p.endExclusive <= p.startDate || (i > 0 && periods[i-1].endExclusive !== p.startDate))) throw new Error("Input period grid is inconsistent");
  if (output.projectFinance.periods.length > periods.length || output.projectFinance.periods.some((p, i) => p.startDate !== periods[i].startDate || p.endExclusive !== periods[i].endExclusive)) throw new Error("Financing periods are not the selected input prefix");
  if (output.computationStatus === "computed" && (output.projectFinance.computationStatus !== "computed" || output.projectFinance.periods.length !== periods.length || BigInt(output.projectFinance.debtTailMinor) !== 0n)) throw new Error("Incomplete financing cannot be presented as complete");
  const expectedDefault = output.projectFinance.computationStatus === "blocked_default_terms_required";
  if (expectedDefault && output.computationStatus !== "blocked_default_terms_required") throw new Error("Outer default stop was lost");
  for (const p of output.projectFinance.periods) {
    if (BigInt(p.cashResidualMinor) !== 0n) throw new Error("Recorded cash reconciliation differs; no financial values displayed");
  }
  if (output.modelVersion === "renewable-1.1.0") {
    const physical = renewableInput.parse(record.input);
    if (physical.intervals.length !== periods.length || output.generation.length !== periods.length) throw new Error("Generation periods are incomplete");
    output.generation.forEach((r, i) => {
      if (r.startDate !== periods[i].startDate || r.endExclusive !== periods[i].endExclusive || r.outageHours > r.activeHours || r.outageHours !== physical.intervals[i].outageHours) throw new Error("Generation period identity differs");
      const before = mul({ n: BigInt(physical.capacityMilliMw)*BigInt(r.activeHours-r.outageHours)*BigInt(physical.intervals[i].capacityFactorPpm), d: 1_000_000_000n }, q(r.retainedCapacityFraction));
      if (!equal(mul(before, { n: BigInt(1_000_000-physical.intervals[i].curtailmentPpm), d: 1_000_000n }), q(r.generationMwh))) throw new Error("Generation differs from bound supplied curtailment");
      if (BigInt(r.negativeSettlementPaymentMinor) !== (BigInt(r.electricitySettlementMinor) < 0n ? -BigInt(r.electricitySettlementMinor) : 0n)) throw new Error("Negative electricity cash sign differs");
    });
  } else {
    if (output.settlement.currency !== output.currency || output.cashBridge.length !== output.settlement.periods.length) throw new Error("Settlement context differs");
    output.settlement.periods.forEach((p, i) => {
      const b = output.cashBridge[i], period = periods.find(r => r.startDate === p.id);
      if (!period || b.startDate !== p.id || b.settlementPeriodId !== p.id || b.endExclusive !== period.endExclusive || b.signedElectricityCashMinor !== p.totalRevenueMinor ||
          b.includedInProjectFinance !== output.projectFinance.periods.some(r => r.startDate === b.startDate)) throw new Error("PPA settlement is not bound to its finance period");
      const exact = add(add(q(p.marketRevenueMinorExact), q(p.contractSettlementMinorExact)), q(p.merchantResidualMinorExact));
      if (!equal(add(exact, q(p.roundingAdjustmentMinor)), { n: BigInt(p.totalRevenueMinor), d: 1n })) throw new Error("PPA cash components do not reconcile");
    });
  }
  return { ...record, input, output };
}
export type RenewableRecord = ReturnType<typeof decodeRenewableRecord>;

export async function readRenewableRecord(choice: RenewableChoice, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const response = await fetcher(choice.asset, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Recorded evidence could not be loaded. No result is displayed.");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 1_000_000) throw new Error("Recorded evidence exceeds the display bound");
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), v => v.toString(16).padStart(2,"0")).join("");
  if (digest !== choice.sha256) throw new Error("Recorded evidence integrity check failed. No result is displayed.");
  return decodeRenewableRecord(new TextDecoder("utf-8", { fatal: true }).decode(bytes), choice);
}

export function renewablePresentation(record: RenewableRecord) {
  const { output, input } = record, { currency, minorDigits, projectFinance: pf } = output;
  const money = (v: string) => renewableMoney(v, currency, minorDigits);
  const financed = new Set(pf.periods.map(p => p.startDate));
  const energy = output.modelVersion === "renewable-1.1.0" ? output.generation.map((g, i) => {
    const physical = renewableInput.parse(record.input), interval = physical.intervals[i];
    const before = mul({ n: BigInt(physical.capacityMilliMw)*BigInt(g.activeHours-g.outageHours)*BigInt(interval.capacityFactorPpm), d: 1_000_000_000n }, q(g.retainedCapacityFraction));
    const curtailed = mul(before, { n: BigInt(interval.curtailmentPpm), d: 1_000_000n });
    return { id: g.startDate, end: g.endExclusive, generation: `${exactQuantity(g.generationMwh)} MWh`,
      curtailed: `${exactQuantity({ numerator: curtailed.n.toString(), denominator: curtailed.d.toString() })} MWh · derived from supplied ${interval.curtailmentPpm/10_000}%`,
      contracted: "Not reported separately", cash: money(g.electricitySettlementMinor), negativePayment: money(g.negativeSettlementPaymentMinor),
      market: "Not reported separately", contract: "Not reported separately", residual: "Not reported separately", included: financed.has(g.startDate) };
  }) : output.settlement.periods.map((p, i) => ({ id: p.id, end: output.cashBridge[i].endExclusive,
    generation: `${exactQuantity(p.generationMwh)} MWh`, curtailed: "Unavailable · curtailment not supplied", contracted: `${exactQuantity(p.contractedMwh)} MWh`,
    cash: money(p.totalRevenueMinor), negativePayment: money(BigInt(p.totalRevenueMinor) < 0n ? (-BigInt(p.totalRevenueMinor)).toString() : "0"),
    market: exactMoney(p.marketRevenueMinorExact,currency,minorDigits), contract: exactMoney(p.contractSettlementMinorExact,currency,minorDigits),
    residual: exactMoney(p.merchantResidualMinorExact,currency,minorDigits), included: output.cashBridge[i].includedInProjectFinance }));
  const total = energy.reduce((acc, _, i) => add(acc, q(output.modelVersion === "renewable-1.1.0" ? output.generation[i].generationMwh : output.settlement.periods[i].generationMwh)), { n: 0n, d: 1n });
  const maxShortfall = pf.periods.reduce((v, p) => BigInt(p.fundingShortfallMinor) > v ? BigInt(p.fundingShortfallMinor) : v, 0n);
  const financing = pf.periods.map(p => {
    const sum = (key: keyof z.infer<typeof facility>) => p.debt.facilities.reduce((v, f) => v+BigInt(f[key] as string), 0n).toString();
    return { id: p.startDate, end: p.endExclusive, phase: p.phase, cfads: money(p.cfadsMinor), debtDue: money(p.debtServiceDueMinor),
      dscr: coverageText(p.dscr), covenant: p.covenantStatus.replaceAll("_", " "), closing: money(p.closingCashMinor), shortfall: money(p.fundingShortfallMinor),
      interestDue: money(sum("interestDueMinor")), interestPaid: money(sum("interestPaidMinor")), unpaidInterest: money(sum("unpaidInterestMinor")),
      feesDue: money(sum("feesDueMinor")), feesPaid: money(sum("feesPaidMinor")), unpaidFees: money(sum("unpaidFeesMinor")) };
  });
  return { version: output.modelVersion, status: output.computationStatus, blocked: output.computationStatus !== "computed", energy, financing,
    totalGeneration: `${exactQuantity({ numerator: total.n.toString(), denominator: total.d.toString() })} MWh`,
    minimumDscr: coverageText(pf.minimumOperationDscr), maxShortfall: money(maxShortfall.toString()), closing: money(pf.periods.at(-1)!.closingCashMinor),
    firstDate: input.project.periods[0].startDate, endDate: input.project.periods.at(-1)!.endExclusive };
}
