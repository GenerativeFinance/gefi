/**
 * G01-S11 scoped return: /evidence opened from a selected run keeps project, model version and run in its address
 * and links back to that run. The address is a hint, never a grant: the run page checks access again on return.
 * All three values must be present exactly once and be valid identifiers, or there is no return link at all.
 */
import { Id } from "@gefi/schemas/domain/common";

export type RunReturnContext = { projectId: string; versionId: string; runId: string; href: string };
export type SearchInput = URLSearchParams | Record<string, string | string[] | undefined>;

const valuesOf = (search: SearchInput, key: string): string[] => {
  if (search instanceof URLSearchParams) return search.getAll(key);
  const value = search[key];
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
};

const single = (search: SearchInput, key: string): string | null => {
  const values = valuesOf(search, key);
  return values.length === 1 && Id.safeParse(values[0]).success ? values[0] : null;
};

export function runReturnContext(search: SearchInput): RunReturnContext | null {
  const projectId = single(search, "project");
  const versionId = single(search, "version");
  const runId = single(search, "run");
  if (!projectId || !versionId || !runId) return null;
  const href = `/workspace/models?${new URLSearchParams({ project: projectId, version: versionId, run: runId })}`;
  return { projectId, versionId, runId, href };
}
