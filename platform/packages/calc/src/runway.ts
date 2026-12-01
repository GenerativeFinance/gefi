import { projectCash, amount, checked, roundEven, NumericalError, type CashInput } from "./cash-flow.js";

type Hire = { id: string; startDate: string; endExclusive: string | null; monthlyCostMinor: string };
export type RunwayPlan = { cash: CashInput; hires: Hire[]; funding: Array<{id: string; date: string; amountMinor: string}>; fundingScenarioId: string; sourceObservedOn: string; maxAgeDays: number; stalePolicy: "block" | "allow_with_warning" };
const DAY = 86_400_000;
function date(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\s\S])/.test(value)) throw new NumericalError("INVALID_DATE", field);
  const d = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() < 1 || d.toISOString().slice(0,10) !== value) throw new NumericalError("INVALID_DATE", field);
  return d;
}
function fields(input: unknown, keys: string[], code: string) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).sort().join("|") !== [...keys].sort().join("|")) throw new NumericalError(code, "runway");
}
function identity(value: unknown, code: string, seen: Set<string>) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$(?![\s\S])/.test(value) || seen.has(value)) throw new NumericalError(code, "runway");
  seen.add(value);
}
export function planRunway(input: RunwayPlan) {
  fields(input, ["cash", "hires", "funding", "fundingScenarioId", "sourceObservedOn", "maxAgeDays", "stalePolicy"], "INPUT_FIELDS");
  const initial = projectCash(input.cash), cash = { ...input.cash, events: [...input.cash.events] };
  const start = date(cash.startDate, "startDate"), end = date(initial.endExclusive, "endExclusive");
  if (cash.horizonMonths > 120) throw new NumericalError("INVALID_INTEGER", "horizonMonths");
  const observed = date(input.sourceObservedOn, "sourceObservedOn"), age = (start.getTime() - observed.getTime()) / DAY;
  if (age < 0) throw new NumericalError("FUTURE_OBSERVATION", "sourceObservedOn");
  if (!Number.isInteger(input.maxAgeDays) || input.maxAgeDays < 0 || input.maxAgeDays > 3660) throw new NumericalError("INVALID_INTEGER", "maxAgeDays");
  if (!["block", "allow_with_warning"].includes(input.stalePolicy)) throw new NumericalError("STALE_POLICY", "stalePolicy");
  const stale = age > input.maxAgeDays;
  if (stale && input.stalePolicy === "block") throw new NumericalError("STALE_INPUT", "sourceObservedOn");
  identity(input.fundingScenarioId, "SCENARIO_ID", new Set());
  if (!Array.isArray(input.hires) || input.hires.length > 50) throw new NumericalError("HIRING_LIMIT", "hires");
  if (!Array.isArray(input.funding) || input.funding.length > 100) throw new NumericalError("FUNDING_LIMIT", "funding");
  const hiring = Array<bigint>(cash.horizonMonths).fill(0n), seen = new Set<string>();
  for (const hire of input.hires) {
    fields(hire, ["id", "startDate", "endExclusive", "monthlyCostMinor"], "HIRING_FIELDS");
    identity(hire.id, "HIRING_ID", seen);
    const first = date(hire.startDate, hire.id), last = hire.endExclusive === null ? end : date(hire.endExclusive, hire.id);
    if (first >= last || first >= end || last <= start) throw new NumericalError("HIRING_DATES", hire.id);
    const cost = amount(hire.monthlyCostMinor, hire.id);
    if (cost < 0n) throw new NumericalError("NEGATIVE_DOMAIN", hire.id);
    for (let i = 0; i < cash.horizonMonths; i++) {
      const period = initial.periods[i], a = date(period.startDate, "period"), b = date(period.endExclusive, "period");
      const active = Math.max(0, Math.min(b.getTime(), last.getTime()) - Math.max(a.getTime(), first.getTime())) / DAY;
      const charge = checked(roundEven(cost * BigInt(active), BigInt((b.getTime() - a.getTime()) / DAY)), "hiringCostMinor");
      hiring[i] = checked(hiring[i] + charge, "hiringCostMinor");
      cash.events.push({ id: `hire_${hire.id}_${i}`, date: new Date(b.getTime() - DAY).toISOString().slice(0,10), amountMinor: (-charge).toString(), currency: cash.currency });
    }
  }
  seen.clear();
  for (const funding of input.funding) {
    fields(funding, ["id", "date", "amountMinor"], "FUNDING_FIELDS");
    identity(funding.id, "FUNDING_ID", seen);
    const value = amount(funding.amountMinor, funding.id);
    if (value <= 0n) throw new NumericalError("FUNDING_AMOUNT", funding.id);
    cash.events.push({ id: `funding_${funding.id}`, date: funding.date, amountMinor: value.toString(), currency: cash.currency });
  }
  return { model: "GF-M38", modelVersion: "runway-1.0.0", experimentStatus: "not_run", assurance: "unsupported_complete_workload", fundingScenarioId: input.fundingScenarioId, staticRunwayBasis: "base_recurring_inputs_excludes_hiring_and_funding",
    dataFreshness: { ageDays: age, maxAgeDays: input.maxAgeDays, sourceObservedOn: input.sourceObservedOn, status: stale ? "stale" : "fresh" },
    hiringCostByPeriodMinor: hiring.map(String), projection: projectCash(cash), warnings: stale ? ["stale_source_observation"] : [], alertDeliveryStatus: "not_measured" };
}
