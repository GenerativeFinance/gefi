import { Id } from "@gefi/schemas/domain/common";
import type { WorkspaceAccess } from "./workspace-access.ts";

export type WorkspaceSelection = { organizationId: string; userId: string; projectId: string };
export type ProjectHint = { kind: "none" } | { kind: "invalid" } | { kind: "project"; projectId: string };

/** A URL is a navigation hint, never an access grant. Refuse ambiguous links. */
export function workspaceProjectHint(search: string): ProjectHint {
  const values = new URLSearchParams(search).getAll("project");
  if (values.length === 0) return { kind: "none" };
  if (values.length !== 1 || !Id.safeParse(values[0]).success) return { kind: "invalid" };
  return { kind: "project", projectId: values[0] };
}

/** Current grants and the identity that chose the project must both still agree. */
export function currentWorkspaceSelection(
  access: WorkspaceAccess, hint: ProjectHint, previous: WorkspaceSelection | null,
): WorkspaceSelection | null {
  if (hint.kind !== "project" || !access.projectIds.includes(hint.projectId)) return null;
  if (previous && (previous.organizationId !== access.organizationId || previous.userId !== access.userId)) return null;
  return { organizationId: access.organizationId, userId: access.userId, projectId: hint.projectId };
}

/** From a public model page to the version in a project that the reader still has to choose. It names nothing private. */
export const workspaceVersionHref = (versionId: string): string => `/workspace/models?${new URLSearchParams({ version: Id.parse(versionId) })}`;

export function workspaceProjectHref(path: "/workspace/access" | "/workspace/access/settings" | "/workspace/access/project" | "/workspace/datasets" | "/venture-round-pack" | "/workspace/models" | "/workspace/jobs" | "/reviews/cash", projectId: string): string {
  return `${path}?${new URLSearchParams({ project: Id.parse(projectId) })}`;
}
