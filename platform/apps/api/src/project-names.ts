// #82: a project's display name is an append-only, revisioned history. Renaming never changes the project id,
// so runs, manifests, receipts and evidence (all bound to the id) read back unchanged after any rename.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { z } from "zod";
import { Id } from "@gefi/schemas/domain/common";
import type { AppEnv } from "./index.js";
import type { Principal } from "./authorization.js";
import { resolveProjectGrants } from "./project-admission.js";

export const ProjectName = z.string().transform(value => value.trim())
  .pipe(z.string().min(1).max(120).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "control characters"));

export const ProjectNameRequest = z.strictObject({
  name: ProjectName,
  expectedRevision: z.number().int().min(0),
});

export function projectNameHistory(state: MemoryStore, organizationId: string, projectId: string) {
  return state.projectNames.filter(row => row.organizationId === organizationId && row.projectId === projectId)
    .sort((a, b) => a.revision - b.revision);
}

function view(state: MemoryStore, organizationId: string, projectId: string) {
  const history = projectNameHistory(state, organizationId, projectId);
  const latest = history.at(-1);
  return { projectId, name: latest?.name ?? null, revision: latest?.revision ?? 0,
    history: history.map(row => ({ revision: row.revision, name: row.name, actorId: row.actorId,
      createdAt: new Date(row.createdAt).toISOString() })) };
}

function visibleProject(state: MemoryStore, principal: Principal, projectId: string) {
  const project = state.domainProjects.find(row => row.organizationId === principal.organizationId && row.id === projectId);
  if (!project || !resolveProjectGrants(state, principal, projectId).projectIds.includes(projectId)) return null;
  return project;
}

/** Applies one rename to the tenant's state, or returns the refusal. Same rules for every caller. */
export function renameProject(state: MemoryStore, principal: Principal, projectId: string, input: unknown, now = new Date()) {
  // Archived, ungranted and unknown projects are indistinguishable: currentProjectGrants requires an active project.
  if (!visibleProject(state, principal, projectId)) return { status: 404 as const, body: { error: "not_found" } };
  const parsed = ProjectNameRequest.safeParse(input);
  if (!parsed.success) return { status: 400 as const, body: { error: "validation_failed" } };
  const current = view(state, principal.organizationId, projectId);
  if (parsed.data.expectedRevision !== current.revision) {
    return { status: 409 as const, body: { error: "name_revision_conflict", revision: current.revision } };
  }
  if (parsed.data.name === current.name) return { status: 409 as const, body: { error: "name_unchanged", revision: current.revision } };
  const revision = current.revision + 1;
  state.projectNames.push({ id: randomUUID(), organizationId: principal.organizationId, projectId, revision,
    name: parsed.data.name, actorId: principal.userId, createdAt: now });
  appendAuditEvent(state, { organizationId: principal.organizationId, actorId: principal.userId,
    kind: "project.renamed", subjectType: "organization", subjectId: principal.organizationId,
    payload: { projectId, revision, name: parsed.data.name, previousName: current.name }, createdAt: now });
  return { status: 200 as const, body: view(state, principal.organizationId, projectId) };
}

export function registerProjectNameRoutes(app: Hono<AppEnv>) {
  app.get("/v1/projects/:projectId/name", c => {
    const principal = c.get("principal"), state = c.get("store");
    const projectId = Id.safeParse(c.req.param("projectId"));
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    if (!projectId.success || !visibleProject(state, principal, projectId.data)) return c.json({ error: "not_found" }, 404);
    c.header("Cache-Control", "private, no-store");
    return c.json(view(state, principal.organizationId, projectId.data));
  });
  app.put("/v1/projects/:projectId/name", async c => {
    const principal = c.get("principal");
    const projectId = Id.safeParse(c.req.param("projectId"));
    if (!principal) return c.json({ error: "project_access_unavailable" }, 503);
    if (!projectId.success) return c.json({ error: "not_found" }, 404);
    const body = await c.req.json().catch(() => null);
    const result = renameProject(c.get("store"), principal, projectId.data, body);
    return c.json(result.body, result.status);
  });
}
