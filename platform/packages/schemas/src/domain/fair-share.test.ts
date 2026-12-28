import { describe, expect, it } from "vitest";
import { createFairQueue, type FairJob } from "./fair-share";

// Three fictional institutions on two slots (#1523). Work is in slot-seconds.
const weights = { northwind: 2, harbour: 1, summit: 1 };
type Arrival = FairJob & { at: number };
type Served = Arrival & { started: number; ended: number };

/** Runs jobs on `slots` slots. `fair` false is first come, first served, for comparison. */
function replay(arrivals: readonly Arrival[], slots: number, fair = true) {
  const queue = createFairQueue(weights), line: Arrival[] = [], coming = [...arrivals].sort((a, b) => a.at - b.at), served: Served[] = [], running: number[] = [];
  let busiest = 0;
  for (let time = 0; coming.length > 0 || (fair ? queue.waiting() : line).length > 0;) {
    while (coming[0] && coming[0].at <= time) { const job = coming.shift()!; if (fair) queue.add(job); else line.push(job); }
    for (let n = running.length - 1; n >= 0; n--) if (running[n]! <= time) running.splice(n, 1);
    while (running.length < slots) {
      const job = (fair ? queue.next() : line.shift()) as Arrival | null | undefined;
      if (!job) break;
      served.push({ ...job, started: time, ended: time + job.work });
      running.push(time + job.work);
    }
    busiest = Math.max(busiest, running.length);
    time = Math.min(...running, coming[0]?.at ?? Infinity);
  }
  return { served, busiest };
}
const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p / 100) - 1]!;
const waits = (served: Served[], institution: string) => served.filter(job => job.institution === institution).map(job => job.started - job.at);
// Northwind queues ten long jobs at once. The others send short jobs while those are waiting.
const mixed: Arrival[] = [...Array.from({ length: 10 }, (_, n) => ({ id: `n${n}`, institution: "northwind", work: 60, at: 0 })),
  ...["harbour", "summit"].flatMap((institution, k) => Array.from({ length: 10 }, (_, n) => ({ id: `${institution}${n}`, institution, work: 5, at: 1 + k + n * 10 })))];

/** Fixed pseudo-random numbers, so a failure can be repeated. */
function random(seed: number) { let state = seed; return (below: number) => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor(state / 65536) % below; }; }

describe("fair share of worker slots", () => {
  it("replays long and short jobs on two slots and reports the waits", () => {
    const fair = replay(mixed, 2), plain = replay(mixed, 2, false);
    const report = (served: Served[]) => Object.fromEntries(Object.keys(weights).map(name => [name, [50, 95].map(p => percentile(waits(served, name), p))]));
    expect([fair.served.length, fair.busiest, plain.busiest]).toEqual([30, 2, 2]);
    expect(new Set(fair.served.map(job => job.id)).size).toBe(30);
    expect({ fair: report(fair.served), firstCome: report(plain.served) }).toMatchInlineSnapshot(`
      {
        "fair": {
          "harbour": [
            34,
            59,
          ],
          "northwind": [
            150,
            310,
          ],
          "summit": [
            33,
            58,
          ],
        },
        "firstCome": {
          "harbour": [
            274,
            299,
          ],
          "northwind": [
            120,
            240,
          ],
          "summit": [
            273,
            298,
          ],
        },
      }
    `);
  });

  it("keeps both published bounds over 300 random mixes", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const pick = random(seed), queue = createFairQueue(weights), names = Object.keys(weights) as (keyof typeof weights)[];
      const largest: Record<string, number> = {}, waiting: Record<string, number> = { northwind: 0, harbour: 0, summit: 0 };
      // For each pair, the dispatched work since both have been waiting.
      const pairs = names.flatMap((a, i) => names.slice(i + 1).map(b => ({ a, b, work: { [a]: 0, [b]: 0 } as Record<string, number> })));
      const newcomers = new Map<string, Record<string, number>>();
      const idle = new Set<string>(names);
      for (let step = 0, id = 0; step < 120; step++) {
        if (pick(5) < 3) {
          const institution = names[pick(3)]!, work = 1 + pick(60), job = { id: String(id++), institution, work };
          if (waiting[institution] === 0 && idle.has(institution)) newcomers.set(institution, {});
          idle.delete(institution);
          queue.add(job);
          largest[institution] = Math.max(largest[institution] ?? 0, work);
          waiting[institution]!++;
        } else {
          const job = queue.next();
          if (!job) continue;
          newcomers.delete(job.institution);
          for (const ahead of newcomers.values()) { ahead[job.institution] = (ahead[job.institution] ?? 0) + 1; expect(ahead[job.institution]).toBe(1); }
          for (const pair of pairs) {
            if (waiting[pair.a]! > 0 && waiting[pair.b]! > 0) {
              if (job.institution in pair.work) pair.work[job.institution]! += job.work;
              const share = (name: keyof typeof weights) => pair.work[name]! / weights[name], limit = (name: keyof typeof weights) => largest[name]! / weights[name];
              expect(Math.abs(share(pair.a) - share(pair.b))).toBeLessThanOrEqual(limit(pair.a) + limit(pair.b));
            }
          }
          waiting[job.institution]!--;
          for (const pair of pairs) if (waiting[pair.a] === 0 || waiting[pair.b] === 0) pair.work = { [pair.a]: 0, [pair.b]: 0 };
        }
      }
    }
  });

  it("refuses unknown institutions, repeated jobs and invalid work or weights", () => {
    const queue = createFairQueue(weights), job = { id: "a", institution: "harbour", work: 1 };
    queue.add(job);
    expect(() => queue.add(job)).toThrow("job_exists");
    expect(() => queue.add({ ...job, id: "b", institution: "other" })).toThrow("institution_unknown");
    for (const work of [0, -1, 1.5, NaN]) expect(() => queue.add({ ...job, id: "c", work })).toThrow("invalid_work");
    for (const bad of [{}, { a: 0 }, { a: 1.5 }]) expect(() => createFairQueue(bad as Record<string, number>)).toThrow();
  });
});
