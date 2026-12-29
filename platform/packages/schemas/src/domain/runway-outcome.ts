import { isSealed, type AdmittedRun } from "./specialist-field-mapping";

/** What a stored GF-M38 run says about its runway: a number of months, no current net burn, or nothing usable (#2314).
 *
 * No current net burn is a known answer: the recurring payments are not above the recurring receipts, so no number of months
 * exists. A field that is absent or damaged gives `unavailable` with one stable reason, never "no burn". The dated projection
 * is a separate fact, because a run without current net burn can still reach zero cash. The rules are explained in
 * `ci/intelligence/specialists/runway_outcome.py`; this is a separate implementation, and both are held to
 * `ci/intelligence/specialists/fixtures/runway-outcome-v1.json`. The caller must check access first. No model is called. */
const OUTCOME = "gefi.intel.runway-outcome.v1";
type Tree = Record<string, unknown>;
export type ZeroCash = { state: "observed"; date: string } | { state: "not_reached"; date: null };
type Known = { schema: typeof OUTCOME; reason: null; net_burn: { value: string; scale: number; currency: string }; as_of: string; horizon: string; zero_cash: ZeroCash };
export type RunwayOutcome =
  | Known & { state: "finite"; months: { numerator: string; denominator: string } }
  | Known & { state: "no_current_net_burn"; months: null }
  | { schema: typeof OUTCOME; state: "unavailable"; reason: string; months: null; net_burn: null; as_of: null; horizon: null; zero_cash: null };
export type KnownRunway = Exclude<RunwayOutcome, { state: "unavailable" }>;

class Unavailable extends Error {}
const refuse = (reason: string): never => { throw new Unavailable(reason); };
const isTree = (value: unknown): value is Tree => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, form: RegExp): value is string => typeof value === "string" && form.test(value);
const isMoney = (value: unknown): value is string => text(value, /^(?:0|-?[1-9]\d{0,18})$/);
const isAmount = (value: unknown): value is string => text(value, /^(?:0|[1-9]\d{0,18})$/);
const isScale = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 6;
const isDay = (value: unknown): value is string => {
  if (!text(value, /^(?!0000)\d{4}-\d{2}-\d{2}$/)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
};

type Static = { status: "finite"; numerator: string; denominator: string } | { status: "unbounded" };
const isStatic = (value: unknown): value is Static => isTree(value) && Object.keys(value).sort().join() === "denominator,numerator,status,unit" && value.unit === "months"
  && (value.status === "unbounded" ? value.numerator === null && value.denominator === null
    : value.status === "finite" && isAmount(value.numerator) && isAmount(value.denominator) && value.denominator !== "0");
type Point = { date: string; openingMinor: string; closingMinor: string };
const isPoints = (value: unknown): value is Point[] => Array.isArray(value) && value.length > 0
  && value.every(row => isTree(row) && isDay(row.date) && isMoney(row.openingMinor) && isMoney(row.closingMinor));
type Crossing = { status: "observed"; date: string } | { status: "not_reached"; date: null };
const isCrossing = (value: unknown): value is Crossing => isTree(value)
  && (value.status === "observed" && isDay(value.date) || value.status === "not_reached" && value.date === null);

function take<T>(source: Tree, name: string, valid: (value: unknown) => value is T): T {
  const value = source[name];
  if (!Object.hasOwn(source, name)) return refuse(`missing:${name}`);
  return valid(value) ? value : refuse(`invalid:${name}`);
}

function projected(output: unknown): { found: KnownRunway; opening: string } {
  const projection = isTree(output) ? output.projection : undefined;
  if (!isTree(output) || !isTree(projection)) return refuse("missing:projection");
  if (output.model !== "GF-M38" || output.modelVersion !== "runway-1.0.0" || output.staticRunwayBasis !== "base_recurring_inputs_excludes_hiring_and_funding"
    || projection.numericsVersion !== "cashflow-1.0.0" || projection.method !== "deterministic_calendar_cash") return refuse("version_unsupported");
  const currency = take(projection, "currency", (value): value is string => text(value, /^[A-Z]{3}$/)), scale = take(projection, "minorDigits", isScale);
  const start = take(projection, "startDate", isDay), end = take(projection, "endExclusive", isDay);
  const burn = take(projection, "currentNetBurnMinor", isMoney), runway = take(projection, "staticRunway", isStatic);
  const points = take(projection, "points", isPoints), crossing = take(projection, "zeroCashCrossing", isCrossing), opening = points[0]!.openingMinor;
  if (points[0]!.date !== start || points.some((row, i) => i > 0 && row.date < points[i - 1]!.date) || points.at(-1)!.date >= end) return refuse("period_mismatch");
  if (BigInt(burn) > 0n !== (runway.status === "finite")) return refuse("status_contradicts_net_burn");
  if (runway.status === "finite" && (runway.numerator !== opening || runway.denominator !== burn)) return refuse("ratio_mismatch");
  if (crossing.date !== (points.find(row => BigInt(row.closingMinor) <= 0n)?.date ?? null)) return refuse("zero_cash_mismatch");
  const known: Known = { schema: OUTCOME, reason: null, net_burn: { value: burn, scale, currency }, as_of: start, horizon: `${start}/${end}`,
    zero_cash: crossing.status === "observed" ? { state: "observed", date: crossing.date } : { state: "not_reached", date: null } };
  return { opening, found: runway.status === "finite" ? { ...known, state: "finite", months: { numerator: runway.numerator, denominator: runway.denominator } }
    : { ...known, state: "no_current_net_burn", months: null } };
}

function attempt(work: () => KnownRunway): RunwayOutcome {
  try { return work(); } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    return { schema: OUTCOME, state: "unavailable", reason: error.message, months: null, net_burn: null, as_of: null, horizon: null, zero_cash: null };
  }
}

/** The outcome of one GF-M38 output, checked against itself. The caller has verified where the output comes from. */
export const outputRunwayOutcome = (output: unknown): RunwayOutcome => attempt(() => projected(output).found);

const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
/** The outcome of one admitted record, also checked against its seal, its version and its inputs. */
export async function recordedRunwayOutcome(record: AdmittedRun): Promise<RunwayOutcome & { record_digest: string }> {
  const sealed = await isSealed(record);
  return { ...attempt(() => {
    if (!sealed) return refuse("record_damaged");
    if (record.model.model_id !== "model-startup-runway-tracker" || record.model.version !== "runway-1.0.0") return refuse("version_unsupported");
    const { found, opening } = projected(record.output), cash: unknown = record.input.cash;
    if (!isTree(cash)) return refuse("missing:cash");
    const currency = take(cash, "currency", (value): value is string => typeof value === "string"), scale = take(cash, "minorDigits", isScale), start = take(cash, "startDate", isDay);
    const months = take(cash, "horizonMonths", (value): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 120);
    const cashOpening = take(cash, "openingCashMinor", isAmount), receipts = take(cash, "monthlyReceiptsMinor", isAmount), payments = take(cash, "monthlyPaymentsMinor", isAmount);
    if (currency !== found.net_burn.currency || scale !== found.net_burn.scale) return refuse("currency_mismatch");
    const [first, last] = found.horizon.split("/") as [string, string];
    if (start !== found.as_of || monthOf(last) - monthOf(first) !== months || !first.endsWith("-01") || !last.endsWith("-01")) return refuse("period_mismatch");
    if (cashOpening !== opening) return refuse("opening_cash_mismatch");
    if (BigInt(payments) - BigInt(receipts) !== BigInt(found.net_burn.value)) return refuse("net_burn_mismatch");
    return found;
  }), record_digest: record.record_digest };
}
