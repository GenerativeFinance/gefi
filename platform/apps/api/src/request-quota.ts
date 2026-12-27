import type { Principal } from "./authorization.js";

export type QuotaLimit = { burst: number; perMinute: number };
export type RequestQuota = ReturnType<typeof createRequestQuota>;

/** Provisional, until an operator sets limits from observed use (#1524). */
export const DEFAULT_QUOTA = { principal: { burst: 60, perMinute: 60 }, institution: { burst: 300, perMinute: 300 } } as const;
const MAX_RETRY_SECONDS = 60;

/** Only changes count, because they start work. Session routes never count: a user can always sign in, sign out and revoke. */
export const isQuotaRoute = (method: string, path: string) => !["GET", "HEAD", "OPTIONS"].includes(method) && !/^\/v1\/(?:(?:browser-sessions|personal\/sessions)(?:\/|$)|users\/[^/]+\/browser-sessions\/)/.test(path);

/** A limit for each verified person and each institution, held in this process. Several processes each hold their own, so this
 * bounds a burst and is not an exact allowance. The edge needs its own limit for callers that have not signed in. */
export function createRequestQuota(limits: { principal: QuotaLimit; institution: QuotaLimit } = DEFAULT_QUOTA, now: () => number = Date.now) {
  for (const { burst, perMinute } of Object.values(limits)) {
    if (!Number.isSafeInteger(burst) || !Number.isFinite(perMinute) || burst < 1 || perMinute <= 0) throw new Error("invalid_quota");
  }
  const buckets = new Map<string, { left: number; at: number; limit: QuotaLimit }>();
  const refill = (bucket: { left: number; at: number; limit: QuotaLimit }, time: number) => {
    // A clock that moves back adds nothing.
    bucket.left = Math.min(bucket.limit.burst, bucket.left + Math.max(0, time - bucket.at) * bucket.limit.perMinute / 60_000);
    bucket.at = time;
    return bucket;
  };
  const bucketOf = (key: string, limit: QuotaLimit, time: number) => {
    const bucket = buckets.get(key) ?? { left: limit.burst, at: time, limit };
    buckets.set(key, bucket);
    return refill(bucket, time);
  };
  let swept = now();
  return {
    /** Null when the request may run. Otherwise the seconds to wait, from 1 to 60. A refused request uses nothing. */
    take(principal: Pick<Principal, "userId" | "organizationId">): number | null {
      const time = now();
      if (time - swept >= 60_000) {
        swept = time;
        for (const [key, bucket] of buckets) if (refill(bucket, time).left >= bucket.limit.burst) buckets.delete(key); // A full bucket is the same as none.
      }
      const pair = [bucketOf(`p ${principal.organizationId} ${principal.userId}`, limits.principal, time), bucketOf(`i ${principal.organizationId}`, limits.institution, time)];
      const waits = pair.filter(bucket => bucket.left < 1).map(bucket => (1 - bucket.left) * 60 / bucket.limit.perMinute);
      if (waits.length > 0) return Math.min(MAX_RETRY_SECONDS, Math.max(1, Math.ceil(Math.max(...waits))));
      for (const bucket of pair) bucket.left -= 1;
      return null;
    },
    size: () => buckets.size,
  };
}
