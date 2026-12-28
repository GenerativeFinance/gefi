/** Projects the signed-in person can open, and creating one (#1276 part 1, `POST /v1/projects`), for the round pack's start page. */
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { cashCall, projectsResponse, type CashCallResult } from "./authorized-cash.ts";

const Listed = z.object({ organizationId: Id, projectIds: z.array(Id) });
const Named = z.object({ projectId: Id, name: z.string().nullable() });
export type ProjectRow = { id: string; name: string | null };

export async function listProjects(signal?: AbortSignal): Promise<{ ok: true; projects: ProjectRow[] } | { ok: false; status: number; error: string }> {
  let listed: CashCallResult<{ projectIds: string[] }> = await cashCall("/v1/projects", Listed, { signal });
  // The reviewer role may not list projects, but may list those whose cash results it can read. It is never told their names.
  if (!listed.ok && listed.status === 403) listed = await cashCall("/v1/financial/cash-projects", projectsResponse, { signal });
  if (!listed.ok) return { ok: false, status: listed.status, error: listed.error };
  // A name that cannot be read is shown as missing. The id is what every record is stored under.
  const projects = await Promise.all(listed.data.projectIds.map(async (id) => {
    const named = await cashCall(`/v1/projects/${encodeURIComponent(id)}/name`, Named, { signal });
    return { id, name: named.ok && named.data.projectId === id ? named.data.name : null };
  }));
  return { ok: true, projects };
}

/** The API's own rule for a name, so a refusal is explained before anything is sent. */
export function projectNameProblem(text: string): string | null {
  const name = text.trim();
  if (!name) return "Enter a name.";
  if (name.length > 120) return "Use at most 120 characters.";
  return /[\u0000-\u001f\u007f]/.test(name) ? "Remove line breaks and other control characters." : null;
}

export type Created = { kind: "created"; project: ProjectRow } | { kind: "refused" | "conflict" | "unknown" | "signed_out" | "failed"; code: string };

/**
 * One key per request. "unknown" means no answer came back: the project may exist, so the same key and name must be sent
 * again, which returns that project instead of making a second one.
 */
export async function createProject(name: string, key: string): Promise<Created> {
  const answer = await cashCall("/v1/projects", Named, { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key }, body: JSON.stringify({ name: name.trim() }) });
  if (answer.ok) return { kind: "created", project: { id: answer.data.projectId, name: answer.data.name } };
  const kind = answer.status === 401 ? "signed_out" : answer.status === 403 || answer.status === 404 ? "refused" : answer.status === 409 ? "conflict"
    : answer.status === 0 || answer.status >= 500 ? "unknown" : "failed";
  return { kind, code: answer.error };
}
