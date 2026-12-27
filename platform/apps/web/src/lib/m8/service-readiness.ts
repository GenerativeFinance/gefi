// Reads one answer of the API's own GET /health (apps/api/src/index.ts, readiness.ts) for /admin. Nothing is inferred:
// a body that is not exactly the published shape is refused, and a short body without dependencies is never "ready".
// This is not the service report of #1527, which is not on main.
import { z } from "zod";
import { serviceAnswer } from "./service-state-copy.ts";

// RuntimeMode in apps/api/src/runtime-config.ts.
const MODES = ["demo", "staging", "production"] as const;
const STATES = ["ready", "unavailable", "not_configured", "not_configured_demo"] as const;
export type DependencyState = (typeof STATES)[number];
const state = z.enum(STATES);
const claim = z.string().min(1).max(2000);

/** Readiness in apps/api/src/readiness.ts plus the privacyClaim that /health adds. `identity` is reported only when checked. */
const fullBody = z.strictObject({
  ok: z.boolean(),
  service: z.literal("gefi-api"),
  mode: z.enum(MODES),
  storage: z.enum(["memory", "postgres"]),
  proofVerification: z.enum(["simulation", "unavailable"]),
  productionReady: z.literal(false),
  dependencies: z.strictObject({ postgres: state, quant: state, verifier: state, identity: state.optional() }),
  privacyClaim: claim,
});
/** What /health answers when no readiness check is configured: no mode, storage or dependencies at all. */
const shortBody = z.strictObject({ ok: z.literal(true), service: z.literal("gefi-api"), privacyClaim: claim });
/** Errors written by the web relay itself (apps/web/src/lib/control-proxy.ts), not by the API. */
const relayError = z.strictObject({ error: z.enum(["runtime_not_configured", "control_api_unavailable", "control_request_cancelled"]) });

export type ReportedReadiness = z.infer<typeof fullBody>;
export type DependencyRow = { name: string; label: string; reported: DependencyState; meaning: string; blocking: boolean };

export type ReadinessView =
  | { state: "reported_ready" | "reported_not_ready"; title: string; detail: string; reported: ReportedReadiness; dependencies: DependencyRow[]; blocking: string[] }
  | { state: "dependencies_not_reported"; title: string; detail: string; privacyClaim: string }
  | { state: "relay_not_configured" | "unreachable" | "cancelled"; title: string; detail: string }
  | { state: "invalid"; title: string; detail: string; answer: string };

const DEPENDENCY_LABELS: Record<string, string> = {
  postgres: "Database",
  quant: "Calculation engine",
  verifier: "Proof verifier",
  identity: "Identity check",
};
const STATE_MEANING: Record<DependencyState, string> = {
  ready: "Answered this reading.",
  unavailable: "Did not answer this reading in time, or answered that it is not ready.",
  not_configured: "No address or setting is configured for it. In staging this blocks the service.",
  not_configured_demo: "Not configured. Demo mode runs without it and keeps records in memory only.",
};
const BLOCKING: readonly DependencyState[] = ["unavailable", "not_configured"];

export const MODE_MEANING: Record<ReportedReadiness["mode"], string> = {
  demo: "Demo mode: sample identities and invented data.",
  staging: "Staging mode: a test deployment, not production.",
  production: "Production mode is named by the service, which still reports that it is not production ready.",
};
export const STORAGE_MEANING: Record<ReportedReadiness["storage"], string> = {
  memory: "Records are kept in memory and are lost when the service restarts.",
  postgres: "Records are kept in a PostgreSQL database.",
};
export const PROOF_MEANING: Record<ReportedReadiness["proofVerification"], string> = {
  simulation: "Proof checks are simulated. A simulated success proves nothing about a real computation.",
  unavailable: "Proof verification is unavailable.",
};

/** One sentence that belongs under every reading, whatever it says. */
export const READING_LIMIT =
  "This is one reading that the service gave about itself when this page was loaded. It is not a history, not an alert and not a measure of how often the service has been available. The service operations report is not available on this page: it is not part of the product yet.";

function rows(dependencies: ReportedReadiness["dependencies"]): DependencyRow[] {
  return Object.entries(dependencies).flatMap(([name, reported]) => reported === undefined ? [] : [{
    name, label: DEPENDENCY_LABELS[name] ?? name, reported, meaning: STATE_MEANING[reported], blocking: BLOCKING.includes(reported),
  }]);
}

/** Map one HTTP answer of the relay to a view. `status` 0 means the request never produced an answer. */
export function readinessView(status: number, body: unknown): ReadinessView {
  const relay = relayError.safeParse(body);
  if (relay.success && relay.data.error === "runtime_not_configured" && status === 503)
    return { state: "relay_not_configured", title: "This web deployment is not connected to the service",
      detail: "The web application has no valid service address configured, so no request was sent and nothing is known about the service." };
  if (relay.success && relay.data.error === "control_api_unavailable" && status === 503)
    return { state: "unreachable", title: "The service did not answer",
      detail: "The request did not reach the service, or the service took longer than 5 seconds. Nothing is known about its dependencies from this reading." };
  if (relay.success && relay.data.error === "control_request_cancelled" && status === 499)
    return { state: "cancelled", title: "The reading was cancelled",
      detail: "The request was cancelled before the service answered. Nothing is known from this reading." };
  if (status === 0)
    return { state: "unreachable", title: "The service did not answer",
      detail: "The request failed before any answer arrived. Nothing is known about the service from this reading." };

  const short = shortBody.safeParse(body);
  if (short.success && status === 200)
    return { state: "dependencies_not_reported", title: "The service answered, but reported no dependencies",
      detail: "No readiness check is configured in this service, so it gave no mode, no storage and no dependency states. This answer does not say the service is ready.",
      privacyClaim: short.data.privacyClaim };

  const full = fullBody.safeParse(body);
  // The API answers 200 only when ok is true and 503 only when it is false; anything else is not its contract.
  if (!full.success || (status !== 200 && status !== 503) || full.data.ok !== (status === 200))
    return { state: "invalid", title: "The answer could not be read",
      detail: "The answer did not match the published shape of the service's readiness answer, so none of it is shown.", answer: serviceAnswer(status) };

  const dependencies = rows(full.data.dependencies), blocking = dependencies.filter((row) => row.blocking).map((row) => row.label);
  if (full.data.ok)
    return { state: "reported_ready", title: dependencies.every((row) => row.reported === "ready")
        ? "The service reports that its dependencies answered" : "The service reports nothing missing for this mode",
      detail: "Every dependency it checks answered, or is one that this mode runs without. The service still reports that it is not production ready.",
      reported: full.data, dependencies, blocking };
  return { state: "reported_not_ready", title: "The service reports that it is not ready",
    detail: blocking.length
      ? `It answered, and named what is missing: ${blocking.join(", ")}.`
      : "It answered, and no single dependency is marked as missing. In staging the service is also not ready when its records are not kept in PostgreSQL.",
    reported: full.data, dependencies, blocking };
}

/** UTC time of a reading as plain text, for example "25 Dec 2026, 10:44:02 UTC". */
export function readingTime(at: Date): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getUTCDate()} ${months[at.getUTCMonth()]} ${at.getUTCFullYear()}, ${two(at.getUTCHours())}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())} UTC`;
}
