import { describe, expect, it } from "vitest";
import { createMemoryStore, type MemoryStore } from "@gefi/db";
import type { Principal } from "./authorization.js";
import { AUDIT_FEED_LIMIT, visibleAuditEvents } from "./audit-visibility.js";

// Synthetic identities only.
const org = "00000000-0000-4000-8000-000000000001";
const member = "00000000-0000-4000-8000-0000000000a1";
const viewer = "00000000-0000-4000-8000-0000000000b2";
const owner = "00000000-0000-4000-8000-0000000000c3";
const principal = (userId: string, role: string): Principal =>
  ({ userId, organizationId: org, subject: `github|${userId.slice(-2)}`, email: "fixture@example.test", role });
const at = new Date("2026-12-01T00:00:00Z");
const row = <T>(value: Record<string, unknown>) => value as unknown as T;

function fixture() {
  const s = createMemoryStore();
  const event = (subjectType: string, subjectId: string, actorId = owner) =>
    s.auditEvents.push({ id: `${subjectType}:${subjectId}`, organizationId: org, actorId, kind: `fixture.${subjectType}`,
      subjectType, subjectId, payload: {}, createdAt: at });
  s.domainProjects.push({ id: "alpha", organizationId: org, createdAt: at, archivedAt: null },
    { id: "closed", organizationId: org, createdAt: at, archivedAt: at });
  s.projectGrants.push(
    { id: "g1", organizationId: org, projectId: "alpha", userId: member, permissions: ["models:read", "runs:read", "evidence:read"], createdAt: at, revokedAt: null, expiresAt: null },
    { id: "g2", organizationId: org, projectId: "closed", userId: member, permissions: ["models:read", "runs:read", "evidence:read"], createdAt: at, revokedAt: null, expiresAt: null });
  s.models.push(row({ id: "m-alpha", organizationId: org, projectId: "alpha", name: "A" }),
    row({ id: "m-closed", organizationId: org, projectId: "closed", name: "C" }),
    row({ id: "m-legacy", organizationId: org, projectId: null, name: "L" }));
  s.calculations.push(row({ id: "calc-alpha", modelId: "m-alpha" }));
  s.trainingRounds.push(row({ id: "round-alpha", modelId: "m-alpha" }));
  s.clientUpdates.push(row({ id: "update-alpha", roundId: "round-alpha" }));
  s.toolChanges.push(row({ id: "change-alpha", modelId: "m-alpha", args: {} }));
  s.artifacts.push(row({ id: "art-alpha", modelId: "m-alpha", kind: "export" }), row({ id: "art-cash", modelId: "m-alpha", kind: "cash_flow_v1" }));
  s.governanceReviews.push(row({ id: "rev-member", organizationId: org, requestedBy: member, reviewerIds: [owner] }));
  s.runAttempts.push(row({ id: "att-1", organizationId: org, projectId: "alpha", runId: "run-alpha" }),
    row({ id: "att-2", organizationId: org, projectId: "closed", runId: "run-closed" }));
  s.modelActivations.push(row({ id: "act-alpha", organizationId: org, projectId: "alpha" }));
  for (const [type, id] of [["governance_review", "rev-member"], ["governance_review", "rev-missing"], ["billing_operation", "bill-1"],
    ["organization", org], ["organization", "other-org"], ["model", "m-alpha"], ["model", "m-closed"], ["model", "m-legacy"],
    ["calculation", "calc-alpha"], ["training_round", "round-alpha"], ["client_update", "update-alpha"], ["tool_change", "change-alpha"],
    ["artifact", "art-alpha"], ["artifact", "art-cash"], ["valuation_run", "run-alpha"], ["valuation_run", "run-closed"],
    ["model_activation", "act-alpha"], ["cash_run", "cash-1"], ["future_subject", "x"]] as const) event(type, id);
  event("tool_call", "call-member", member);
  event("tool_call", "call-owner", owner);
  return s;
}
const ids = (s: MemoryStore, p: Principal | null) => visibleAuditEvents(s, p).map(event => event.id).sort();

describe("subject-scoped audit feed", () => {
  it("returns a granted member exactly the subjects its readers would return", () => {
    expect(ids(fixture(), principal(member, "analyst"))).toEqual([
      "artifact:art-alpha", "calculation:calc-alpha", "client_update:update-alpha", "governance_review:rev-member",
      "model:m-alpha", "model:m-legacy", "model_activation:act-alpha", `organization:${org}`, "tool_call:call-member",
      "tool_change:change-alpha", "training_round:round-alpha", "valuation_run:run-alpha",
    ].sort());
  });

  it("returns a viewer with no grants only organization-wide subjects", () => {
    expect(ids(fixture(), principal(viewer, "viewer"))).toEqual(["model:m-legacy", `organization:${org}`]);
  });

  it("gives owners review and billing scope but not project data without grants", () => {
    expect(ids(fixture(), principal(owner, "owner"))).toEqual([
      "billing_operation:bill-1", "governance_review:rev-member", "model:m-legacy", `organization:${org}`, "tool_call:call-owner",
    ]);
  });

  it("shows a project's old and new names only to administrators", () => {
    const s = fixture();
    s.auditEvents.push({ id: "renamed", organizationId: org, actorId: owner, kind: "project.renamed", subjectType: "organization", subjectId: org,
      payload: { projectId: "alpha", revision: 2, name: "New", previousName: "Old" }, createdAt: at });
    for (const role of ["viewer", "analyst", "developer", "regulator"]) expect(ids(s, principal(viewer, role))).not.toContain("renamed");
    for (const role of ["owner", "admin"]) expect(ids(s, principal(owner, role))).toContain("renamed");
  });

  it("shows what a job costs only to people who may read its spending", () => {
    const seen = (permissions: string[]) => {
      const s = fixture();
      s.durableJobs.push(row({ id: "job-1", organizationId: org, projectId: "alpha", body: {} }));
      s.projectGrants[0]!.permissions = permissions;
      for (const kind of ["job.cancel_requested", "spend.quoted", "spend.settled", "spend.cost_recorded", "spend.adjusted"]) {
        s.auditEvents.push({ id: kind, organizationId: org, actorId: owner, kind, subjectType: "job", subjectId: "job-1", payload: {}, createdAt: at });
      }
      return visibleAuditEvents(s, principal(member, "analyst")).filter(event => event.subjectType === "job").map(event => event.kind);
    };
    expect(seen(["jobs:read"])).toEqual(["job.cancel_requested"]);
    expect(seen(["jobs:read", "runs:read"])).toEqual(["job.cancel_requested", "spend.quoted", "spend.settled"]);
    expect(seen(["runs:read"])).toEqual(["spend.quoted", "spend.settled"]);
    expect(seen(["jobs:recover"])).toEqual(["spend.cost_recorded", "spend.adjusted"]);
    expect(seen(["models:read"])).toEqual([]);
  });

  it("withholds subjects whose grant was revoked, expired or narrowed", () => {
    const s = fixture();
    s.projectGrants[0]!.permissions = ["models:read"];
    const narrowed = ids(s, principal(member, "analyst"));
    expect(narrowed).not.toContain("valuation_run:run-alpha");
    expect(narrowed).not.toContain("model_activation:act-alpha");
    expect(narrowed).toContain("model:m-alpha");
    s.projectGrants[0]!.expiresAt = at;
    expect(ids(s, principal(member, "analyst")).filter(id => id.includes("alpha"))).toEqual([]);
    s.projectGrants[0]!.expiresAt = null;
    s.projectGrants[0]!.revokedAt = at;
    expect(ids(s, principal(member, "analyst")).filter(id => id.includes("alpha"))).toEqual([]);
  });

  it("filters before the limit, so hidden events cannot crowd out visible ones", () => {
    const s = fixture();
    for (let i = 0; i < AUDIT_FEED_LIMIT * 2; i++) s.auditEvents.push({ id: `hidden-${i}`, organizationId: org, actorId: owner,
      kind: "governance.review.requested", subjectType: "governance_review", subjectId: `rev-other-${i}`, payload: {}, createdAt: at });
    s.auditEvents.push({ id: "last-visible", organizationId: org, actorId: owner, kind: "fixture.model", subjectType: "model",
      subjectId: "m-legacy", payload: {}, createdAt: at });
    const items = visibleAuditEvents(s, principal(viewer, "viewer")).map(event => event.id);
    expect(items).toEqual([`organization:${org}`, "model:m-legacy", "last-visible"]);
  });

  it("keeps the demo feed unchanged apart from cash runs", () => {
    const s = fixture();
    expect(visibleAuditEvents(s, null)).toHaveLength(s.auditEvents.length - 1);
  });
});
