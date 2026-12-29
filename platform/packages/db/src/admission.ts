import { CONNECTION_LIMITS } from "./connection-limits";

/** How many units of work one API process lets wait. Other processes count their own, and PostgreSQL's lock still decides
 * who works. `perTenant` counts the waiting ones of one organisation. `total` counts every organisation's, with those at work.
 * The same number again is kept for work that a request already began, so that it can still store its outcome. */
export type QueueLimits = { perTenant: number; total: number };
export const QUEUE_LIMITS: QueueLimits = { perTenant: 100, total: 500 };

/** Passed for the first unit of work of a request, when nothing has been done for it yet. `deadline` is in milliseconds since 1970. */
export type Admission = { signal?: AbortSignal; deadline?: number };
/** Whole-process counts. None names an organisation. */
export type AdmissionCounts = { waiting: number; atWork: number; mostWaiting: number; admitted: number; full: number; timedOut: number; left: number };

type Refusal = "full" | "timedOut" | "left";
const MESSAGES: Record<Refusal, string> = { full: "tenant_queue_full", timedOut: "tenant_turn_timeout", left: "tenant_turn_left" };
type Waiter = { settle: (refusal: Refusal | null) => void };

/** One turn at a time for each tenant, in the order asked. PostgreSQL lets one transaction of a tenant run at a time anyway, so a
 * second one would only hold a connection while it waits for the lock, and enough of them would leave none for other tenants.
 * A refused one never runs and takes no connection. It gets the error of a lock that was not free in time, so the caller hears
 * "try again". A turn ends only when its work has ended, also when the caller has left. */
export function tenantTurns(waitMs = CONNECTION_LIMITS.waitForLock, limits: QueueLimits = QUEUE_LIMITS) {
  for (const value of [limits.perTenant, limits.total]) if (!Number.isSafeInteger(value) || value < 1) throw new Error("invalid_queue_limits");
  // A tenant is in the map while one is at work. A Set keeps the order and lets anyone leave it.
  const queues = new Map<string, Set<Waiter>>();
  const counts: AdmissionCounts = { waiting: 0, atWork: 0, mostWaiting: 0, admitted: 0, full: 0, timedOut: 0, left: 0 };
  const refuse = (why: Refusal) => { counts[why]++; return Object.assign(new Error(MESSAGES[why]), { code: "55P03" }); };

  function wait(queue: Set<Waiter>, signal: AbortSignal | undefined, deadline: number) {
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { settle(refusal) {
        // The first outcome takes the waiter out, so a later one finds nothing.
        if (!queue.delete(waiter)) return;
        counts.waiting--;
        clearTimeout(timer);
        signal?.removeEventListener("abort", leave);
        if (refusal) reject(refuse(refusal)); else resolve();
      } };
      const leave = () => waiter.settle("left");
      const timer = setTimeout(() => waiter.settle("timedOut"), deadline - Date.now());
      signal?.addEventListener("abort", leave, { once: true });
      queue.add(waiter);
      counts.mostWaiting = Math.max(counts.mostWaiting, ++counts.waiting);
    });
  }

  async function turn<T>(tenantId: string, work: () => Promise<T>, admission?: Admission): Promise<T> {
    const tenant = tenantId.toLowerCase(), signal = admission?.signal, deadline = Math.min(Date.now() + waitMs, admission?.deadline ?? Infinity);
    if (signal?.aborted) throw refuse("left");
    if (deadline <= Date.now()) throw refuse("timedOut");
    const share = admission ? 1 : 2, ahead = queues.get(tenant);
    if ((ahead?.size ?? 0) >= limits.perTenant * share || counts.waiting + counts.atWork >= limits.total * share) throw refuse("full");
    if (ahead) await wait(ahead, signal, deadline);
    else { queues.set(tenant, new Set()); counts.atWork++; }
    try {
      // They can leave in the moment between being called and starting.
      if (signal?.aborted) throw refuse("left");
      counts.admitted++;
      return await work();
    } finally {
      const [next] = queues.get(tenant)!;
      if (next) next.settle(null);
      else { queues.delete(tenant); counts.atWork--; }
    }
  }
  return Object.assign(turn, { counts: (): AdmissionCounts => ({ ...counts }) });
}
export type TenantTurns = ReturnType<typeof tenantTurns>;

/** One line for the log when units of work were refused since the last look, or null. */
export function refusalLine(before: AdmissionCounts, now: AdmissionCounts): string | null {
  const refused = { full: now.full - before.full, timedOut: now.timedOut - before.timedOut, left: now.left - before.left };
  return refused.full + refused.timedOut + refused.left ? JSON.stringify({ event: "database_queue_refused", ...refused, waiting: now.waiting, mostWaiting: now.mostWaiting }) : null;
}
