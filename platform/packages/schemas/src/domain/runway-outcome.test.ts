import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { digest } from "./common";
import { outputRunwayOutcome, recordedRunwayOutcome } from "./runway-outcome";
import { runMapped, type AdmittedRun, type MappingSession } from "./specialist-field-mapping";

type Tree = Record<string, unknown>;
type Case = { name: string; run: string; record?: Tree; record_remove?: string[]; unsealed?: boolean; outcome: Tree };
type Run = { input: AdmittedRun["input"]; output: AdmittedRun["output"] };
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../../../ci/intelligence/specialists/fixtures/${name}.json`, import.meta.url), "utf8"));
const base = read("field-mapping-v1") as { record: AdmittedRun; session: Tree; request: { arguments: { fields: Tree[] } } };
const file = read("runway-outcome-v1") as { runs: Record<string, Run>; cases: Case[] };
const SCHEMA = "gefi.intel.runway-outcome.v1", NOTHING = { months: null, net_burn: null, as_of: null, horizon: null, zero_cash: null };

async function seal(record: AdmittedRun): Promise<AdmittedRun> {
  const { record_digest: _, ...body } = record;
  return { ...body, record_digest: await digest("gefi.intel.admitted-run.v1", body) };
}
/** One admitted record: the shared organization and dataset with a run of this file, changed and sealed as the case says. */
async function recordOf(c: Pick<Case, "run"> & Partial<Case>): Promise<AdmittedRun> {
  const whole = await seal({ ...base.record, ...file.runs[c.run]! }), record = structuredClone(whole);
  for (const [path, next] of [...Object.entries(c.record ?? {}), ...(c.record_remove ?? []).map(path => [path, undefined] as const)]) {
    const keys = path.split("."), last = keys.pop()!, node = keys.reduce<unknown>((at, key) => (at as Tree)[key], record) as Tree;
    if (c.record_remove?.includes(path)) delete node[last]; else node[last] = next;
  }
  return c.unsealed ? { ...record, record_digest: whole.record_digest } : seal(record);
}
const outputOf = (run: string) => file.runs[run]!.output as { projection: { staticRunway: { status: string; numerator: string; denominator: string }; currentNetBurnMinor: string; periods: { closingMinor: string }[] } };

describe("what a stored run says about its runway", () => {
  it.each(file.cases)("$name", async c => {
    const record = await recordOf(c), answer = await recordedRunwayOutcome(record);
    const expected = c.outcome.state === "unavailable" ? { ...NOTHING, ...c.outcome } : { reason: null, ...c.outcome };
    expect(answer).toEqual({ schema: SCHEMA, record_digest: record.record_digest, ...expected });
    if (!c.record && !c.record_remove) expect(outputRunwayOutcome(record.output)).toEqual({ schema: SCHEMA, ...expected });
  });

  it("reads every shared case", () => { expect(file.cases.length).toBeGreaterThanOrEqual(54); });

  it("never takes something that is not an output for no burn", () => {
    for (const value of [null, undefined, [], "unbounded", {}, { projection: null }]) expect(outputRunwayOutcome(value)).toEqual({ schema: SCHEMA, state: "unavailable", reason: "missing:projection", ...NOTHING });
  });

  it.each(Object.keys(file.runs))("only a finite run reaches a tool: %s", async run => {
    const record = await recordOf({ run }), { projection } = outputOf(run), runway = projection.staticRunway, finite = runway.status === "finite";
    const { max_age_days: maxAgeDays, ...rest } = base.session, session = { ...rest, maxAgeDays } as unknown as MappingSession;
    const cash = record.input.cash as { openingCashMinor: string; monthlyReceiptsMinor: string; monthlyPaymentsMinor: string };
    for (const months of finite ? [`${runway.numerator}/${runway.denominator}`] : ["1200000/100000", "1200000/0", "0/1", "unbounded", ""]) {
      const values = [cash.openingCashMinor, cash.monthlyReceiptsMinor, cash.monthlyPaymentsMinor, projection.currentNetBurnMinor, months, projection.periods[0]!.closingMinor];
      const request = structuredClone(base.request);
      request.arguments.fields.forEach((field, i) => { field.value = values[i]; });
      let calls = 0;
      const ask = (sessions: MappingSession[]) => runMapped(JSON.stringify(request), async () => ({ session: sessions.shift()!, records: [record] }), async () => { calls++; return "ran"; });
      expect(await ask([session, session])).toMatchObject(finite ? { status: "completed", reason: null } : { status: "refused", reason: "value_absent:static_runway" });
      expect(calls).toBe(finite ? 1 : 0);
      const ended = { ...session, revoked: [record.record_digest] };
      expect((await ask([session, ended])).reason).toBe(finite ? "evidence_revoked" : "value_absent:static_runway");
      expect((await ask([ended])).reason).toBe("evidence_revoked");
      expect(calls).toBe(finite ? 1 : 0);
    }
  });
});
