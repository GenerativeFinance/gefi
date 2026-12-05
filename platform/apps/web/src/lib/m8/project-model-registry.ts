// #82: typed reads of a project's model registry through the owner API proxy.
//   GET /api/control/v1/projects/:projectId/model-registry             → definitions, stored versions, activations
//   GET /api/control/v1/projects/:projectId/model-registry/:versionId  → exact version, bound source, activations
// Every response is parsed before use; each failure keeps its own meaning so the page can say what to do next.
import { Id } from "@gefi/schemas/domain/common";
import { ModelVersion } from "@gefi/schemas/domain/models";
import { z } from "zod";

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
});

export const projectModelVersion = z.object({
  version: ModelVersion,
  source: z.object({ sourceRevision: z.string(), sourceDigest: z.string(), environmentDigest: z.string() }).nullable(),
  evidenceStatus: z.enum(["bound", "unavailable"]),
  activations: z.array(activation),
  exactCash: z.discriminatedUnion("status", [
    z.object({ status: z.literal("available"), profile: z.string() }),
    z.object({ status: z.literal("blocked"), reason: z.string() }),
  ]),
});

export type ProjectRegistry = z.infer<typeof projectRegistry>;
export type ProjectModelVersion = z.infer<typeof projectModelVersion>;

export type Failure =
  | "signed_out" // 401: no current browser session
  | "denied" // 403: this session may not read the project's models
  | "not_found" // 404: no such project or version in this session's scope
  | "invalid_identity" // 400: the identifier itself is malformed
  | "unavailable" // 503 or network failure: try again
  | "malformed"; // 200 with a body that does not match the contract
export type Outcome<T> = { kind: "ok"; data: T } | { kind: Failure; status: number | null };

export const FAILURE_MESSAGES: Record<Failure, string> = {
  signed_out: "A current browser session is required. Sign in through your organization and try again.",
  denied: "This session is not permitted to read models in this project.",
  not_found: "Not found in this project. It may never have existed here, or this session no longer has it.",
  invalid_identity: "That identifier is not valid. Choose a project and version from the lists instead.",
  unavailable: "The model registry is unavailable right now. Nothing was changed; try again.",
  malformed: "The model registry answered with data this page cannot verify, so nothing is shown.",
};

export function failureFor(status: number): Failure {
  if (status === 401) return "signed_out";
  if (status === 403) return "denied";
  if (status === 404) return "not_found";
  if (status === 400) return "invalid_identity";
  return "unavailable";
}

/** A project or version id that cannot be addressed is rejected before any request is made. */
export const isId = (value: string | null | undefined): value is string => Id.safeParse(value).success;

async function read<T>(path: string, schema: z.ZodType<T>, signal: AbortSignal, fetcher: typeof fetch): Promise<Outcome<T>> {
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
  return read(base(projectId), projectRegistry, signal, fetcher);
}

export async function readProjectModelVersion(
  projectId: string, versionId: string, signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<Outcome<ProjectModelVersion>> {
  const outcome = await read(`${base(projectId)}/${encodeURIComponent(versionId)}`, projectModelVersion, signal, fetcher);
  // A version answered under another id is not the resource that was asked for.
  if (outcome.kind === "ok" && outcome.data.version.id !== versionId) return { kind: "malformed", status: 200 };
  return outcome;
}
