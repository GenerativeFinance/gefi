import { z } from "zod";
import { Id } from "./common";

/** The order in which institutions share worker slots (#1523): start-time fair queueing. Work is what a job declares, in
 * slot-seconds, because its real length is not known when it starts.
 *
 * Published bounds, for any mix of jobs and any number of slots:
 * - `burst`: an institution that had no job waiting and no unused share to repay is served after at most one job of each
 *   other institution.
 * - `drift`: while two institutions both have jobs waiting, their dispatched work divided by their weights differs by at most
 *   the sum of each one's largest job divided by its weight.
 *
 * It decides an order and nothing else. The job coordinator still owns slots, funds and leases. */
export const FairShareWeights = z.record(Id, z.number().int().min(1).max(1000)).refine(weights => Object.keys(weights).length > 0, "weights_required");
export type FairJob = { id: string; institution: string; work: number };

export function createFairQueue(input: Record<string, number>) {
  const weights = new Map(Object.entries(FairShareWeights.parse(input)));
  // Whole numbers only: every tag is a multiple of 1 / (product of the weights).
  const scale = [...weights.values()].reduce((product, weight) => product * BigInt(weight), 1n);
  const finished = new Map<string, bigint>(), waiting: { job: FairJob; start: bigint }[] = [], seen = new Set<string>();
  let virtual = 0n;
  return {
    add(job: FairJob) {
      const weight = weights.get(job.institution);
      if (weight === undefined) throw new Error("institution_unknown");
      if (!Number.isSafeInteger(job.work) || job.work < 1) throw new Error("invalid_work");
      if (seen.has(job.id)) throw new Error("job_exists");
      seen.add(job.id);
      const last = finished.get(job.institution) ?? 0n, start = last > virtual ? last : virtual;
      finished.set(job.institution, start + BigInt(job.work) * (scale / BigInt(weight)));
      waiting.push({ job, start });
    },
    /** The job that gets the next free slot. Equal shares go to the job that waited longest. */
    next(): FairJob | null {
      const first = waiting.reduce<(typeof waiting)[number] | null>((best, entry) => best === null || entry.start < best.start ? entry : best, null);
      if (!first) return null;
      waiting.splice(waiting.indexOf(first), 1);
      virtual = first.start;
      return first.job;
    },
    waiting: () => waiting.map(entry => entry.job),
  };
}
