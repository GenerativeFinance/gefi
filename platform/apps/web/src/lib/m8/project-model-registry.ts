// #82: typed reads of a project's model registry through the owner API proxy.
//   GET /api/control/v1/projects/:projectId/model-registry             → definitions, stored versions, activations
//   GET /api/control/v1/projects/:projectId/model-registry/:versionId  → exact version, bound source, activations
// Every response is parsed before use; each failure keeps its own meaning so the page can say what to do next.
import { Digest, Id } from "@gefi/schemas/domain/common";
import { ArtifactIdentity, ModelVersion } from "@gefi/schemas/domain/models";
import { z } from "zod";
import { SIGNED_OUT } from "./service-state-copy.ts";

const Availability = z.enum(["planned", "implemented"]);

export const projectRegistry = z.object({
  definitions: z.array(z.object({
    id: Id, slug: Id, experimentId: z.string().regex(/^GF-M\d{2}$/), name: z.string().min(1),
    availability: Availability, projectAvailability: Availability, activeCapabilities: z.array(z.string()),
  })),
  versions: z.array(z.object({ id: Id, definitionId: Id, version: z.string().min(1) })),
  activations: z.array(z.unknown()),
});

const activation = z.object({
  activationId: z.string().min(1),
  capability: z.string().min(1),
  status: z.enum(["active", "revoked", "blocked"]),
  reason: z.string().nullable(),
  recordDigest: z.string().min(1),
  createdAt: z.string().min(1),
  // The reason is left out for a reader without evidence access.
  revocation: z.object({ createdAt: z.string().min(1), reason: z.string().optional() }).nullable().optional(),
});

// #510's execution decision is separate from both catalogue availability and activation.
// Missing fields from an older service are unreported, never inferred to be available.
const execution = z.discriminatedUnion("status", [
  z.object({ status: z.literal("blocked"), reason: z.string().min(1) }),
  z.object({ status: z.literal("available"), activationId: z.string().min(1), activationDigest: Digest,
    configuration: ArtifactIdentity, runtimeEnvironmentDigest: Digest }),
]);

export const projectModelVersion = z.object({
  version: ModelVersion,
  source: z.object({ sourceRevision: z.string(), sourceDigest: z.string(), environmentDigest: z.string() }).nullable(),
  evidenceStatus: z.enum(["bound", "unavailable"]),
  activations: z.array(activation),
  exactCash: z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), profile: z.string() }),
    z.object({ status: z.literal("blocked"), reason: z.string() }),
  ]),
  execution: execution.optional(),
}).superRefine((detail, ctx) => {
  const ready = detail.execution;
  if (ready?.status !== "available") return;
  const configuration = detail.version.configuration;
  const sameConfiguration = (Object.keys(configuration) as (keyof typeof configuration)[])
    .every((key) => configuration[key] === ready.configuration[key]);
  const active = detail.activations.some((item) => item.activationId === ready.activationId &&
    item.recordDigest === ready.activationDigest && item.status === "active" && item.capability === "deterministic");
  if (!sameConfiguration || !active || !detail.version.capabilities.includes("deterministic"))
    ctx.addIssue({ code: "custom", message: "Execution does not match this version and current activation" });
});

export type ProjectRegistry = z.infer<typeof projectRegistry>;
export type ProjectModelVersion = z.infer<typeof projectModelVersion>;

export const EXECUTION_REASONS: Record<string, string> = {
  valuation_runtime_unavailable: "The valuation runtime is not configured for this service. Ask its operator to configure the reviewed runtime, then check again.",
  valuation_activation_unavailable: "There is no current deterministic activation for this version. Inspect the activation below; a revoked or superseded approval cannot authorize a new run.",
  model_version_suspended: "This version is suspended in this project after a finding about the version itself. New runs need its reinstatement by the named validator. Stored runs stay readable.",
  model_use_not_current: "No approved use of this version is current in this project: its evidence or review date has passed, or a case is open. New runs need a new decision by the named validator. Stored runs stay readable.",
  valuation_version_binding_mismatch: "The runtime does not match this version's engine or configuration. The operator must reconcile the exact declaration before a new run.",
  valuation_version_unsupported: "The service does not support valuation execution for this version.",
};

export function executionSummary(value: ProjectModelVersion["execution"]) {
  if (!value) return { title: "Valuation execution not reported", detail: "This response does not report a valuation execution decision. An activation or an available cash calculation does not establish valuation execution." };
  if (value.status === "available") return { title: "Valuation execution available in the service", detail: "The owner service reports a matching runtime, declaration and current deterministic activation on this read. This is permission to request a run, not a financial result or proof of execution." };
  return { title: "Valuation execution blocked", detail: EXECUTION_REASONS[value.reason] ?? "The owner service blocked valuation execution. Inspect its reason and check current access and availability again." };
}

export type Failure =
  | "signed_out" // 401: no current browser session
  | "denied" // 403: this session may not read the project's models
  | "not_found" // 404: no such project or version in this session's scope
  | "invalid_identity" // 400: the identifier itself is malformed
  | "unavailable" // 503 or network failure: try again
  | "malformed"; // 200 with a body that does not match the contract
export type Outcome<T> = { kind: "ok"; data: T } | { kind: Failure; status: number | null };

export const FAILURE_MESSAGES: Record<Failure, string> = {
  signed_out: SIGNED_OUT.text,
  denied: "This session is not permitted to read models in this project.",
  not_found: "Not found in this project. It may never have existed here, or this session no longer has it.",
  invalid_identity: "That identifier is not valid. Choose a project and version from the lists instead.",
  unavailable: "The model registry is unavailable right now. Nothing was changed; try again.",
  malformed: "The model registry answered with data this page cannot verify, so nothing is shown.",
};

/** G01-S07: the second sentence of each failure. FAILURE_MESSAGES stays the first line, unchanged. */
export const FAILURE_DETAILS: Record<Failure, string> = {
  signed_out: "The list was cleared.",
  denied: "You are signed in and can open the project, but reading its models was refused. Nothing is shown.",
  not_found: "The page does not say which, so that a missing grant cannot be used to confirm that something exists.",
  invalid_identity: "",
  unavailable: "Your project and version stay in the address.",
  malformed: "The answer did not match the expected shape. Showing part of it could mislead, so the list stays empty.",
};

/** No request is made while the browser is offline, and no earlier list is shown as current. */
export const OFFLINE_MESSAGE = {
  title: "You are offline",
  detail: "The registry cannot be read. No cached version list is shown as current.",
} as const;

/** A value the registry does not return is shown as a dash with its reason, never invented. */
export type Unreported = { value: "\u2014"; reason: string };
const unreported = (reason: string): Unreported => ({ value: "\u2014", reason });

export type RegistryRow = {
  id: string; version: string; definitionId: string; name: string;
  status: Unreported; assumptions: Unreported; runs: Unreported;
};

/** G01-S07 summary of a registry answer: a count of returned rows (0 is a real zero) and one row per stored version. */
export function registrySummary(list: Pick<ProjectRegistry, "definitions" | "versions">, projectId: string) {
  const count = list.versions.length;
  const rows: RegistryRow[] = list.versions.map((item) => {
    const definition = list.definitions.find((d) => d.id === item.definitionId);
    return {
      id: item.id, version: item.version, definitionId: item.definitionId,
      name: definition ? `${definition.experimentId} ${definition.name}` : item.definitionId,
      status: unreported("not reported by the registry"),
      assumptions: unreported("not reported by the registry"),
      runs: unreported("Unavailable: run list not loaded"),
    };
  });
  return {
    count,
    statusLine: `${count} model version${count === 1 ? "" : "s"} in ${projectId}`,
    latest: unreported("The registry does not mark a current version"),
    rows,
  };
}

export function failureFor(status: number): Failure {
  if (status === 401) return "signed_out";
  if (status === 403) return "denied";
  if (status === 404) return "not_found";
  if (status === 400) return "invalid_identity";
  return "unavailable";
}

/** A project or version id that cannot be addressed is rejected before any request is made. */
export const isId = (value: string | null | undefined): value is string => Id.safeParse(value).success;

export async function readProjectResponse<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, fetcher: typeof fetch): Promise<Outcome<T>> {
  let response: Response;
  try {
    response = await fetcher(path, { cache: "no-store", signal, headers: { accept: "application/json" } });
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable", status: null };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    return { kind: failureFor(response.status), status: response.status };
  }
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  return parsed.success ? { kind: "ok", data: parsed.data } : { kind: "malformed", status: response.status };
}

const base = (projectId: string) => `/api/control/v1/projects/${encodeURIComponent(projectId)}/model-registry`;

export function readProjectRegistry(projectId: string, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  return readProjectResponse(base(projectId), projectRegistry, signal, fetcher);
}

export async function readProjectModelVersion(
  projectId: string, versionId: string, signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<Outcome<ProjectModelVersion>> {
  const outcome = await readProjectResponse(`${base(projectId)}/${encodeURIComponent(versionId)}`, projectModelVersion, signal, fetcher);
  // A version answered under another id is not the resource that was asked for.
  if (outcome.kind === "ok" && outcome.data.version.id !== versionId) return { kind: "malformed", status: 200 };
  return outcome;
}
