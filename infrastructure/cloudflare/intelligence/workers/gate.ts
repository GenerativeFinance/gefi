// The run-or-halt gate of #1608, as each Worker runs it. `intel_limits.decide` is the reference; both must agree on every case
// in shutdown-fixtures.v1.json. Anything not shown to be safe halts.
import shipped from "../limits.v1.json" with { type: "json" };

export type Decision = { decision: "run" | "halt"; reasons: string[]; warnings: string[] };
/** Current usage from the approved source of cost evidence. No source is approved yet, so the default reports none. */
export type UsageSource<Env> = (env: Env) => Promise<unknown>;
type Json = Record<string, unknown>;

const MINUTE = 60_000;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isInt = (value: unknown): value is number => Number.isSafeInteger(value);
const onlyKeys = (value: Json, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));
const halt = (reason: string): Decision => ({ decision: "halt", reasons: [reason], warnings: [] });

/** Epoch milliseconds of an exact `YYYY-MM-DDTHH:MM:SSZ` time, or null. An impossible date does not survive the round trip. */
function time(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) !== value.slice(0, 19) ? null : ms;
}

/** Whether this policy could stop a Worker at all. The Python validator checks the whole contract before release. */
function policyCanStop(limits: unknown): limits is Json & { budget: Json; usage_caps: Json[]; kill_switch: Json } {
  if (!isObject(limits) || limits.schema !== "gefi.intel-infra.limits.v1") return false;
  const { budget, usage_caps: caps, kill_switch: kill } = limits;
  if (!isObject(budget) || !isObject(kill) || !Array.isArray(caps) || caps.length === 0) return false;
  const stale = kill.max_usage_staleness_minutes;
  if (kill.default !== "engaged" || kill.release_value !== "released" || !isInt(stale) || stale < 1 || stale > 1440) return false;
  if (!caps.every((cap) => isObject(cap) && typeof cap.metric === "string" && cap.metric !== "" && isInt(cap.limit) && cap.limit >= 1)) return false;
  if (new Set(caps.map((cap) => cap.metric)).size !== caps.length) return false;
  if (budget.status === "owner_decision_required") return budget.monthly_ceiling_minor === null && budget.approval === null;
  const { warn_at_percent: warn, halt_at_percent: stop, monthly_ceiling_minor: ceiling, approval } = budget;
  return budget.status === "approved" && isInt(ceiling) && ceiling >= 1 && isInt(warn) && isInt(stop) && warn >= 1 && warn < stop && stop <= 100
    && isObject(approval) && approval.role === "intelligence-owner" && time(`${approval.date}T00:00:00Z`) !== null;
}

export function decide(state: unknown, limits: unknown = shipped): Decision {
  if (!policyCanStop(limits)) return halt("limits_malformed");
  if (!isObject(state) || !onlyKeys(state, ["schema", "kill_switch", "evaluated_at", "usage"]) || state.schema !== "gefi.intel-infra.runtime-state.v1") {
    return halt("state_malformed");
  }
  const { budget, usage_caps: caps, kill_switch: kill } = limits;
  const reasons = new Set<string>(), warnings = new Set<string>();
  if (("kill_switch" in state ? state.kill_switch : kill.default) !== kill.release_value) reasons.add("kill_switch_engaged");
  const now = time(state.evaluated_at);
  if (now === null) reasons.add("state_malformed");
  else if (budget.status === "approved" && time(`${(budget.approval as Json).date}T00:00:00Z`)! > now) reasons.add("budget_approval_from_future");

  const usage = state.usage ?? null;
  if (usage === null) reasons.add("usage_missing");
  else if (!isObject(usage) || !onlyKeys(usage, ["observed_at", "counters", "spend_minor"])) reasons.add("usage_malformed");
  else {
    const observed = time(usage.observed_at);
    if (observed === null) reasons.add("usage_malformed");
    else if (now !== null) {
      const sameDay = String(usage.observed_at).slice(0, 10) === String(state.evaluated_at).slice(0, 10);
      if (observed > now) reasons.add("usage_from_future");
      else if (!sameDay || now - observed > (kill.max_usage_staleness_minutes as number) * MINUTE) reasons.add("usage_stale");
    }
    if (!isObject(usage.counters)) reasons.add("usage_malformed");
    const counters = isObject(usage.counters) ? usage.counters : {};
    const known = new Set(caps.map((cap) => cap.metric as string));
    for (const name of Object.keys(counters)) if (!known.has(name)) reasons.add(`usage_unknown_metric:${name}`);
    for (const { metric, limit } of caps as { metric: string; limit: number }[]) {
      const value = counters[metric];
      if (!Object.hasOwn(counters, metric)) reasons.add(`usage_missing:${metric}`);
      else if (!isInt(value) || value < 0) reasons.add(`usage_malformed:${metric}`);
      else if (value >= limit) reasons.add(`cap_reached:${metric}`);
    }
    if (budget.status !== "approved") reasons.add("budget_unapproved");
    else {
      const spend = usage.spend_minor, ceiling = BigInt(budget.monthly_ceiling_minor as number);
      const share = (percent: unknown) => ceiling * BigInt(percent as number);
      if (!isInt(spend) || spend < 0) reasons.add("spend_missing");
      else if (BigInt(spend) * 100n >= share(budget.halt_at_percent)) reasons.add("budget_reached");
      else if (BigInt(spend) * 100n >= share(budget.warn_at_percent)) warnings.add("budget_warning");
    }
  }
  return { decision: reasons.size ? "halt" : "run", reasons: [...reasons].sort(), warnings: [...warnings].sort() };
}

/** The gate for one invocation. A usage source that throws is the same as no usage. */
export async function gate<Env extends { INTEL_KILL_SWITCH?: string }>(env: Env, usage: UsageSource<Env> | undefined, nowMs: number, limits?: unknown) {
  const observed = usage ? await usage(env).catch(() => undefined) : undefined;
  return decide({ schema: "gefi.intel-infra.runtime-state.v1", evaluated_at: `${new Date(nowMs).toISOString().slice(0, 19)}Z`,
    ...(env.INTEL_KILL_SWITCH === undefined ? {} : { kill_switch: env.INTEL_KILL_SWITCH }), ...(observed === undefined ? {} : { usage: observed }) }, limits);
}
