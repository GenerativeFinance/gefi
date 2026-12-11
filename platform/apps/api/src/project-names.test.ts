import { describe, expect, it } from "vitest";
import { createMemoryStore } from "@gefi/db";
import { projectNameHistory, renameProject } from "./project-names.js";

const org = "11111111-1111-4111-8111-111111111111", user = "33333333-3333-4333-8333-333333333333";
const principal = { userId: user, organizationId: org, subject: "github|1", email: "o@example.test", role: "owner" };
function fixture() {
  const state = createMemoryStore();
  const at = new Date("2026-12-01T00:00:00Z");
  for (const [id, archivedAt] of [["alpha", null], ["archived", at], ["ungranted", null]] as const)
    state.domainProjects.push({ id, organizationId: org, createdAt: at, archivedAt });
  for (const projectId of ["alpha", "archived"])
    state.projectGrants.push({ id: `grant-${projectId}`, organizationId: org, projectId, userId: user, permissions: ["runs:read"],
      createdAt: at, revokedAt: null, expiresAt: null });
  return state;
}

describe("project names (#82)", () => {
  it("appends revisioned names, trims input and records who renamed it", () => {
    const state = fixture();
    const first = renameProject(state, principal, "alpha", { name: "  Treasury  ", expectedRevision: 0 }, new Date("2026-12-02T00:00:00Z"));
    expect(first).toMatchObject({ status: 200, body: { projectId: "alpha", name: "Treasury", revision: 1 } });
    const second = renameProject(state, principal, "alpha", { name: "Treasury (EU)", expectedRevision: 1 }, new Date("2026-12-03T00:00:00Z"));
    expect(second.body).toEqual({ projectId: "alpha", name: "Treasury (EU)", revision: 2, history: [
      { revision: 1, name: "Treasury", actorId: user, createdAt: "2026-12-02T00:00:00.000Z" },
      { revision: 2, name: "Treasury (EU)", actorId: user, createdAt: "2026-12-03T00:00:00.000Z" }] });
    expect(state.auditEvents.map(event => (event as { payload: unknown }).payload)).toEqual([
      { projectId: "alpha", revision: 1, name: "Treasury", previousName: null },
      { projectId: "alpha", revision: 2, name: "Treasury (EU)", previousName: "Treasury" }]);
    // The project id itself never changes.
    expect(state.domainProjects.map(row => row.id)).toEqual(["alpha", "archived", "ungranted"]);
  });

  it("refuses a stale or replayed revision and an unchanged name without appending", () => {
    const state = fixture();
    renameProject(state, principal, "alpha", { name: "Treasury", expectedRevision: 0 });
    expect(renameProject(state, principal, "alpha", { name: "Other", expectedRevision: 0 }))
      .toEqual({ status: 409, body: { error: "name_revision_conflict", revision: 1 } });
    expect(renameProject(state, principal, "alpha", { name: "Treasury", expectedRevision: 1 }))
      .toEqual({ status: 409, body: { error: "name_unchanged", revision: 1 } });
    expect(projectNameHistory(state, org, "alpha")).toHaveLength(1);
  });

  it("validates names and hides archived, ungranted, unknown and foreign-tenant projects alike", () => {
    const state = fixture();
    for (const body of [{ name: "", expectedRevision: 0 }, { name: "   ", expectedRevision: 0 }, { name: "x".repeat(121), expectedRevision: 0 },
      { name: "line\nbreak", expectedRevision: 0 }, { name: "ok", expectedRevision: -1 }, { name: "ok" }, { name: "ok", expectedRevision: 0, extra: 1 }, null])
      expect(renameProject(state, principal, "alpha", body).status).toBe(400);
    for (const projectId of ["archived", "ungranted", "missing"])
      expect(renameProject(state, principal, projectId, { name: "x", expectedRevision: 0 })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(renameProject(state, { ...principal, organizationId: "22222222-2222-4222-8222-222222222222" }, "alpha",
      { name: "x", expectedRevision: 0 }).status).toBe(404);
    expect(state.projectNames).toEqual([]);
  });
});
