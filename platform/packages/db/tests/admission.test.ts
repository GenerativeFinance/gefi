// #2306: the queue in front of the connection pool, on a fake clock. database-load.test.ts runs it against PostgreSQL.
import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refusalLine, tenantTurns, type Admission } from "../src/admission";
import { databaseBusy } from "../src/connection-limits";

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

const FIRST: Admission = {};
function desk(waitMs = 1_000, limits = { perTenant: 4, total: 6 }) {
  const turn = tenantTurns(waitMs, limits), ran: string[] = [], outcomes: Record<string, string[]> = {};
  const atWork = new Map<string, number>(); let most = 0;
  /** One unit of work that runs until `end` is called. */
  const ask = (name: string, tenant = "a", admission: Admission | null = FIRST) => {
    let end!: (error?: Error) => void;
    const work = new Promise<void>((resolve, reject) => { end = error => error ? reject(error) : resolve(); });
    const settled = turn(tenant, async () => {
      ran.push(name); const n = (atWork.get(tenant) ?? 0) + 1; atWork.set(tenant, n); most = Math.max(most, n);
      try { await work; } finally { atWork.set(tenant, atWork.get(tenant)! - 1); }
    }, admission ?? undefined).then(() => "done", (error: Error) => databaseBusy(error) ? error.message : `failed: ${error.message}`).then(text => { (outcomes[name] ??= []).push(text); return text; });
    return { end, settled };
  };
  return { turn, ran, outcomes, ask, most: () => most };
}
const pass = () => vi.advanceTimersByTimeAsync(0);
const empty = { waiting: 0, atWork: 0 };

describe("turns of one organisation", () => {
  it("keeps the order when the first, the middle and an expired one leave, and ends with nobody waiting", async () => {
    const d = desk(), leaves = Array.from({ length: 5 }, () => new AbortController());
    const held = d.ask("held"); await pass();
    const queued = ["one", "two", "three"].map((name, n) => d.ask(name, "a", { signal: leaves[n]!.signal }));
    await vi.advanceTimersByTimeAsync(400);
    const four = d.ask("four", "a", { signal: leaves[3]!.signal });
    expect(d.turn.counts()).toMatchObject({ waiting: 4, atWork: 1, mostWaiting: 4 });
    leaves[1]!.abort(); leaves[0]!.abort();
    expect(await Promise.all([queued[0]!.settled, queued[1]!.settled])).toEqual(["tenant_turn_left", "tenant_turn_left"]);
    // Another organisation works at once, whatever waits here.
    const other = d.ask("other", "b"); await pass(); expect(d.ran).toEqual(["held", "other"]); other.end();
    const five = d.ask("five", "a", { signal: leaves[4]!.signal });
    await vi.advanceTimersByTimeAsync(600);
    expect(await queued[2]!.settled).toBe("tenant_turn_timeout");
    expect(d.ran).toEqual(["held", "other"]);
    held.end(); await pass(); expect(d.ran).toEqual(["held", "other", "four"]);
    // An error in one passes the turn on like a normal end.
    four.end(new Error("thrown inside")); expect(await four.settled).toBe("failed: thrown inside"); await pass();
    expect(d.ran).toEqual(["held", "other", "four", "five"]); five.end(); await five.settled; await held.settled; await other.settled;
    expect(d.most()).toBe(1);
    expect(Object.values(d.outcomes).every(list => list.length === 1)).toBe(true);
    expect(d.turn.counts()).toEqual({ ...empty, mostWaiting: 4, admitted: 4, full: 0, timedOut: 1, left: 2 });
    expect(vi.getTimerCount()).toBe(0);
    for (const one of leaves) expect(getEventListeners(one.signal, "abort")).toHaveLength(0);
  });

  it("gives one outcome when the time ends in the moment of the handover, in either order", async () => {
    for (const first of ["turn", "clock"] as const) {
      const d = desk(), held = d.ask("held"); await pass();
      const next = d.ask("next"), after = d.ask("after");
      if (first === "turn") { held.end(); vi.advanceTimersByTime(1_000); await pass(); }
      else { vi.advanceTimersByTime(1_000); held.end(); await pass(); }
      next.end(); after.end(); await Promise.all([next.settled, after.settled, held.settled]);
      expect(d.outcomes.next).toHaveLength(1);
      expect(d.ran.includes("next")).toBe(d.outcomes.next![0] === "done");
      expect(d.turn.counts()).toMatchObject(empty);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("does not run one who leaves in the moment of the handover, and the next one still gets the turn", async () => {
    // A caller who leaves exactly when the queue stops listening, before the work starts.
    const signal = { aborted: false, addEventListener() {}, removeEventListener() { this.aborted = true; } };
    const d = desk(), held = d.ask("held"); await pass();
    const next = d.ask("next", "a", { signal: signal as unknown as AbortSignal }), after = d.ask("after");
    held.end(); after.end();
    expect([await next.settled, await after.settled, d.ran]).toEqual(["tenant_turn_left", "done", ["held", "after"]]);
    expect(d.turn.counts()).toMatchObject({ ...empty, admitted: 2, left: 1 });
  });

  it("keeps the turn of one who leaves while at work until that work has ended", async () => {
    const d = desk(), leave = new AbortController(), held = d.ask("held", "a", { signal: leave.signal }); await pass();
    const next = d.ask("next"); leave.abort(); await vi.advanceTimersByTimeAsync(500);
    expect(d.ran).toEqual(["held"]);
    held.end(); await pass(); expect(d.ran).toEqual(["held", "next"]); next.end();
    expect(await held.settled).toBe("done");
  });

  it("refuses one who already left or whose time is over, without a turn, a timer or an entry", async () => {
    const d = desk(), gone = new AbortController(); gone.abort();
    expect(await d.ask("gone", "a", { signal: gone.signal }).settled).toBe("tenant_turn_left");
    expect(await d.ask("late", "a", { deadline: Date.now() }).settled).toBe("tenant_turn_timeout");
    expect([d.ran, vi.getTimerCount(), d.turn.counts()]).toEqual([[], 0, { ...empty, mostWaiting: 0, admitted: 0, full: 0, timedOut: 1, left: 1 }]);
    // An own deadline can only shorten the wait.
    const held = d.ask("held"); await pass();
    const soon = d.ask("soon", "a", { deadline: Date.now() + 50 }), far = d.ask("far", "a", { deadline: Date.now() + 9_000 });
    await vi.advanceTimersByTimeAsync(50); expect(d.outcomes.soon).toEqual(["tenant_turn_timeout"]);
    await vi.advanceTimersByTimeAsync(950); expect(d.outcomes.far).toEqual(["tenant_turn_timeout"]);
    held.end(); await held.settled; void soon; void far;
  });
});

describe("limits", () => {
  it("refuses a new request at the limit and still lets begun work store its outcome", async () => {
    const d = desk(), all = [d.ask("held")]; await pass();
    for (let n = 0; n < 4; n++) all.push(d.ask(`w${n}`));
    expect(await d.ask("over").settled).toBe("tenant_queue_full");
    for (let n = 0; n < 4; n++) all.push(d.ask(`begun${n}`, "a", null));
    expect(await d.ask("begun-over", "a", null).settled).toBe("tenant_queue_full");
    for (const one of all) one.end();
    expect(await Promise.all(all.map(one => one.settled))).toEqual(Array(9).fill("done"));
    expect(d.ran).toEqual(["held", "w0", "w1", "w2", "w3", "begun0", "begun1", "begun2", "begun3"]);
    expect(d.turn.counts()).toEqual({ ...empty, mostWaiting: 8, admitted: 9, full: 2, timedOut: 0, left: 0 });
  });

  it("counts those at work in the limit of the whole process", async () => {
    const d = desk(), all = ["a", "b", "c", "d", "e", "f"].map(tenant => d.ask(tenant, tenant)); await pass();
    expect(await d.ask("g", "g").settled).toBe("tenant_queue_full");
    all[0]!.end(); await all[0]!.settled; await pass();
    const g = d.ask("g2", "g"); g.end(); expect(await g.settled).toBe("done");
    for (const one of all) one.end(); await Promise.all(all.map(one => one.settled));
    expect(d.turn.counts()).toMatchObject(empty);
  });

  it("treats two spellings of one organisation as one, and refuses limits that are no limit", async () => {
    const d = desk(), one = d.ask("one", "ABC"); await pass(); const two = d.ask("two", "abc"); await pass();
    expect(d.ran).toEqual(["one"]); one.end(); two.end(); await two.settled;
    for (const bad of [0, -1, 1.5, Infinity, NaN]) { expect(() => tenantTurns(1, { perTenant: bad, total: 5 })).toThrow("invalid_queue_limits"); expect(() => tenantTurns(1, { perTenant: 5, total: bad })).toThrow("invalid_queue_limits"); }
  });

  it("writes a line only for new refusals, with counts and no organisation", async () => {
    const d = desk(), start = d.turn.counts(), gone = new AbortController(); gone.abort();
    expect(refusalLine(start, d.turn.counts())).toBeNull();
    await d.ask("x", "secret-organisation", { signal: gone.signal }).settled;
    expect(refusalLine(start, d.turn.counts())).toBe('{"event":"database_queue_refused","full":0,"timedOut":0,"left":1,"waiting":0,"mostWaiting":0}');
  });
});
