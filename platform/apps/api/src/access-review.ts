// #1517: a periodic review of who can reach what in one organisation. It reads current rows only, changes no access, and
// records the digest of what the reviewer was shown.
import type { Hono } from "hono";
import { z } from "zod";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore } from "@gefi/db";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import type { AppEnv } from "./index.js";
import { projectNameHistory } from "./project-names.js";

const DAY = 86_400_000;
const Days = z.number().int().min(1).max(366);
const ReviewRequest = z.strictObject({ dormantAfterDays: Days.default(90), expiringWithinDays: Days.default(30) });
/** Roles held by people who review the organisation's work from outside its teams. */
const EXTERNAL = ["reviewer", "regulator"];

const iso = (value: Date | null) => value && new Date(value).toISOString();
const byId = <T extends { id: string }>(a: T, b: T) => a.id < b.id ? -1 : 1;
/** Names that a reader could confuse: case, accents, spacing and punctuation are ignored. */
const lookalike = (name: string) => name.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

export function accessReview(state: MemoryStore, organizationId: string, limits: z.infer<typeof ReviewRequest>, now: Date) {
  const own = <T extends { organizationId: string | null }>(rows: readonly T[]) => rows.filter(row => row.organizationId === organizationId);
  const members = new Map(own(state.memberships).map(row => [row.userId, row.role]));
  const users = new Map(state.users.map(row => [row.id, row]));
  const active = (userId: string) => members.has(userId) && !!users.get(userId) && !users.get(userId)!.disabledAt;
  const live = own(state.projectGrants).filter(row => !row.revokedAt && (!row.expiresAt || row.expiresAt > now));
  const dormantBefore = now.getTime() - limits.dormantAfterDays * DAY, expiringBefore = now.getTime() + limits.expiringWithinDays * DAY;
  const named = own(state.domainProjects).map(row => ({ id: row.id, archivedAt: row.archivedAt, name: projectNameHistory(state, organizationId, row.id).at(-1)?.name ?? null }));
  const open = named.filter(row => !row.archivedAt);

  const projects = open.sort(byId).map(project => {
    const managers = live.filter(row => row.projectId === project.id && active(row.userId) && ["owner", "admin"].includes(members.get(row.userId)!));
    const similar = open.filter(row => row !== project && row.name && project.name && lookalike(row.name) === lookalike(project.name)).map(row => row.id);
    return { projectId: project.id, name: project.name, similarlyNamed: similar,
      findings: [...managers.length === 0 ? ["no_administrator"] : managers.every(row => row.expiresAt) ? ["administrator_expires"] : [], ...similar.length ? ["similar_name"] : []] };
  });
  // The audit log holds every browser sign-in and every change. Expired sessions are not loaded, and reads are not logged.
  const latest = new Map<string, number>();
  for (const event of own(state.auditEvents)) {
    if (event.actorId) latest.set(event.actorId, Math.max(latest.get(event.actorId) ?? 0, event.createdAt.getTime()));
  }
  const people = [...members].map(([userId, role]) => {
    const user = users.get(userId), lastEvent = latest.get(userId) ?? null, external = EXTERNAL.includes(role);
    const grants = live.filter(row => row.userId === userId && open.some(project => project.id === row.projectId))
      .sort((a, b) => a.projectId < b.projectId ? -1 : 1).map(row => ({ projectId: row.projectId, permissions: [...row.permissions].sort(), expiresAt: iso(row.expiresAt),
        findings: [...row.expiresAt && row.expiresAt.getTime() <= expiringBefore ? ["expires_soon"] : [], ...external && !row.expiresAt ? ["external_without_expiry"] : []] }));
    return { id: userId, role, disabled: !user || !!user.disabledAt, lastRecordedActivityAt: iso(lastEvent === null ? null : new Date(lastEvent)), grants,
      findings: [...!user?.identitySubject ? ["no_linked_identity"] : [], ...!active(userId) && grants.length ? ["disabled_with_grants"] : [],
        ...lastEvent === null ? ["no_recorded_activity"] : lastEvent < dormantBefore ? ["dormant"] : []] };
  }).sort(byId);
  return { schema: "gefi.access-review/v1", organizationId, generatedAt: now.toISOString(), limits, people, projects };
}

export function registerAccessReviewRoutes(app: Hono<AppEnv>) {
  app.post("/v1/access-reviews", async c => {
    const state = c.get("store"), principal = c.get("principal");
    if (!principal) return c.json({ error: "access_review_unavailable" }, 503);
    const body = ReviewRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "validation_failed" }, 400);
    const { organizationId, userId } = principal, review = accessReview(state, organizationId, body.data, new Date());
    const sha256 = await bytesDigest(new TextEncoder().encode(canonical(review)));
    const findings = [...review.people.flatMap(row => [...row.findings, ...row.grants.flatMap(grant => grant.findings)]), ...review.projects.flatMap(row => row.findings)];
    // Every member can read organisation events, so the event holds counts and the digest only.
    const event = appendAuditEvent(state, { organizationId, actorId: userId, kind: "access_review.recorded", subjectType: "organization", subjectId: organizationId,
      payload: { sha256, people: review.people.length, projects: review.projects.length, findings: findings.length } });
    c.header("Cache-Control", "private, no-store");
    return c.json({ reviewId: event.id, sha256, review }, 201);
  });
}
