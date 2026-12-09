/**
 * GF-P14 (#94) recovery for an owner-API response inside a workspace route. This is separate from the
 * route error boundary (route-recovery.ts): the page rendered, one request failed, and the route keeps its
 * own content and the user's input. Each state says whether a request may simply be repeated: a read is
 * idempotent; a write is repeated only when it carried an idempotency key or the owner refused it before
 * acting (401, 403, 409, 429).
 */
export type ServiceFailure = "sign_in" | "denied" | "conflict" | "rate_limited" | "unavailable" | "offline";
export type Operation = "read" | "write";

export type ServiceRecovery = {
  kind: ServiceFailure;
  status: number | null;
  heading: string;
  detail: string;
  /** What happened to the user's request and input: always stated, never implied. */
  outcome: string;
  /** Primary action; null when repeating the request cannot help until something else changes. */
  retry: { label: string; waitSeconds: number } | null;
  links: { href: string; label: string }[];
};

export const ACCESS_HREF = "/workspace/access";
const MAX_WAIT_SECONDS = 300;
const DEFAULT_WAIT_SECONDS = { rate_limited: 30, unavailable: 10 } as const;

/** Retry-After as delta-seconds or an HTTP date, capped; null when absent or unreadable. */
export function retryAfterSeconds(value: string | null | undefined, now = Date.now()): number | null {
  if (value == null || value.trim() === "") return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Math.min(Number(text), MAX_WAIT_SECONDS);
  if (!/GMT$/.test(text)) return null; // HTTP-date form only
  const at = Date.parse(text);
  if (Number.isNaN(at)) return null;
  return Math.min(Math.max(Math.ceil((at - now) / 1000), 0), MAX_WAIT_SECONDS);
}

export function failureKind(status: number | null, online = true): ServiceFailure | null {
  if (status === null || status === 0) return online ? "unavailable" : "offline";
  if (status === 401) return "sign_in";
  if (status === 403) return "denied";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status === 502 || status === 503 || status === 504) return "unavailable";
  return null; // Other statuses (400, 404, 422 …) belong to the route's own validation or not-found states.
}

export function serviceRecovery({ status, operation, retryAfter = null, idempotent = operation === "read", online = true, now }: {
  status: number | null; operation: Operation; retryAfter?: string | null; idempotent?: boolean; online?: boolean; now?: number;
}): ServiceRecovery | null {
  const kind = failureKind(status, online);
  if (!kind) return null;
  const kept = operation === "write" ? "Your entries are kept in this form." : "What was already on this page is kept.";
  const access = { href: ACCESS_HREF, label: "Check current project access" };
  const repeat = operation === "read" ? "Retry loading" : "Submit again";
  switch (kind) {
    case "sign_in":
      return { kind, status, heading: "Your session has ended",
        detail: "The service did not accept your sign-in. Sign in again through the configured identity service, then retry.",
        outcome: `Nothing was ${operation === "write" ? "saved" : "read"}. ${kept}`,
        retry: { label: `${repeat} after signing in`, waitSeconds: 0 }, links: [access] };
    case "denied":
      return { kind, status, heading: "Access to this was refused",
        detail: "Your current project role does not allow this. Retrying will not help until a project owner changes your access.",
        outcome: `Nothing was ${operation === "write" ? "saved" : "shown"}: this is a refusal, not an empty result. ${kept}`,
        retry: null, links: [access] };
    case "conflict":
      return { kind, status, heading: operation === "write" ? "Someone changed this first" : "This changed while loading",
        detail: operation === "write"
          ? "The service holds a newer version than the one you edited. Load the latest version, compare it with your entries, then submit again."
          : "The service reported a newer version than the one requested. Load the latest version.",
        outcome: `Nothing was ${operation === "write" ? "overwritten" : "replaced"}. ${kept}`,
        retry: { label: "Load the latest version", waitSeconds: 0 }, links: [] };
    case "rate_limited": {
      const wait = retryAfterSeconds(retryAfter, now) ?? DEFAULT_WAIT_SECONDS.rate_limited;
      return { kind, status, heading: "Too many requests",
        detail: `The service asked for a pause before the next request${retryAfter ? "" : " (no wait was given, so GeFi waits 30 seconds)"}.`,
        outcome: `The request was refused before it was processed. ${kept}`,
        retry: { label: repeat, waitSeconds: wait }, links: [] };
    }
    case "unavailable": {
      const wait = retryAfterSeconds(retryAfter, now) ?? DEFAULT_WAIT_SECONDS.unavailable;
      const safe = operation === "read" || idempotent;
      return { kind, status, heading: "The service is unavailable",
        detail: safe ? "The service could not answer just now. Retrying repeats the same request safely."
          : "The service could not confirm the result. The change may or may not have been recorded, so check before submitting again.",
        outcome: safe ? `${operation === "write" ? "If it was recorded, submitting again with the same key will not record it twice. " : ""}${kept}`
          : `The outcome is unknown. ${kept}`,
        retry: safe ? { label: repeat, waitSeconds: wait } : { label: "Check whether it was recorded", waitSeconds: wait }, links: [] };
    }
    case "offline":
      return { kind, status, heading: "You are offline",
        detail: "The request did not leave this browser. Reconnect, then retry.",
        outcome: `Nothing was sent. ${kept}`,
        retry: { label: repeat, waitSeconds: 0 }, links: [] };
  }
}
