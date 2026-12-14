/**
 * Links to the per-run evidence record (#1292) at `/workspace/runs`. The project and run ids live in the URL so a
 * reload reopens the same record; the page checks current access again on every load. A malformed link is refused
 * before any request is made, so it can never reveal whether a record exists.
 */
import { Id } from "@gefi/schemas/domain/common";

export const RUN_RECORD_PATH = "/workspace/runs";

export function runRecordHref(projectId: string, runId: string): string {
  const query = new URLSearchParams({ project: projectId, run: runId });
  return `${RUN_RECORD_PATH}?${query.toString()}`;
}

export type RunRecordLink =
  | { kind: "record"; projectId: string; runId: string }
  | { kind: "invalid_link"; field: "project" | "run" };

/** Parses `?project=…&run=…`. Exactly one value per field, each a well-formed id; anything else is an invalid link. */
export function parseRunRecordLink(query: URLSearchParams | Record<string, string | string[] | undefined>): RunRecordLink {
  const read = (name: "project" | "run") => {
    const values = query instanceof URLSearchParams ? query.getAll(name)
      : query[name] === undefined ? [] : ([] as string[]).concat(query[name] as string | string[]);
    return values.length === 1 && Id.safeParse(values[0]).success ? values[0] : null;
  };
  const projectId = read("project");
  if (projectId === null) return { kind: "invalid_link", field: "project" };
  const runId = read("run");
  if (runId === null) return { kind: "invalid_link", field: "run" };
  return { kind: "record", projectId, runId };
}
