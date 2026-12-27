/** Offline reference for #1558: questions and tasks tied to one exact artifact, and what they block. A task gives its
 * assignee no access to the project, and nothing here changes a value or records an approval. */
import { z } from "zod";
import { Digest, Id, Timestamp, canonical, immutable } from "./common";

const ArtifactRef = z.strictObject({ projectId: Id, artifactId: Id, revision: z.number().int().positive(), sha256: Digest });
const Text = z.string().min(1).max(2000);
const base = { id: Id, at: Timestamp, actorId: Id };
export const HandoffEvent = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("open"), threadId: Id, artifact: ArtifactRef, target: z.strictObject({ type: z.enum(["metric", "assumption"]), id: Id }).nullable(),
    question: Text, material: z.boolean(), assigneeId: Id, role: Id, dueAt: Timestamp }),
  z.strictObject({ ...base, kind: z.literal("comment"), threadId: Id, revision: z.number().int().positive(), body: Text, mentions: z.array(Id) }),
  z.strictObject({ ...base, kind: z.literal("edit"), threadId: Id, revision: z.number().int().positive(), question: Text }),
  z.strictObject({ ...base, kind: z.literal("reassign"), threadId: Id, revision: z.number().int().positive(), assigneeId: Id, reason: Text }),
  z.strictObject({ ...base, kind: z.literal("resolve"), threadId: Id, revision: z.number().int().positive(), rationale: Text, evidenceSha256: Digest }),
  z.strictObject({ ...base, kind: z.literal("carry_forward"), threadId: Id, revision: z.number().int().positive(), artifact: ArtifactRef }),
]);
export type HandoffEvent = z.infer<typeof HandoffEvent>;
export type Thread = { id: string; artifact: z.infer<typeof ArtifactRef>; target: { type: string; id: string } | null; question: string; material: boolean; askedBy: string; assigneeId: string; role: string; dueAt: string;
  /** Rises with every accepted change. An edit made against an older number is a conflict. */
  revision: number; state: "open" | "resolved"; evidenceSha256: string | null; comments: { at: string; actorId: string; artifactRevision: number; body: string; mentions: string[] }[] };
export type HandoffLog = { events: HandoffEvent[]; threads: Thread[] };
export const emptyHandoffs: HandoffLog = { events: [], threads: [] };

/** Current membership, read from the authorization service each time. */
export type Visibility = readonly { subjectId: string; projectId: string; roles: readonly string[] }[];
const sees = (v: Visibility, subjectId: string, projectId: string, role?: string) => v.some(x => x.subjectId === subjectId && x.projectId === projectId && (!role || x.roles.includes(role)));

export type HandoffResult = "recorded" | "duplicate" | "event_id_conflict" | "not_found" | "assignee_not_permitted" | "mention_not_permitted" | "edit_conflict" | "already_resolved" | "resolver_not_permitted" | "artifact_not_newer" | "due_in_past" | "thread_exists";
export function recordHandoff(log: HandoffLog, input: unknown, visibility: Visibility): { log: HandoffLog; result: HandoffResult } {
  const e = HandoffEvent.parse(input);
  const no = (result: HandoffResult) => ({ log, result });
  const before = log.events.find(x => x.id === e.id);
  if (before) return no(canonical(before) === canonical(e) ? "duplicate" : "event_id_conflict");
  const thread = log.threads.find(t => t.id === e.threadId);
  const projectId = e.kind === "open" ? e.artifact.projectId : thread?.artifact.projectId;
  // An unknown thread and one in a hidden project give the same answer.
  if (!projectId || !sees(visibility, e.actorId, projectId)) return no("not_found");
  const save = (next: Thread) => ({ result: "recorded" as const, log: immutable({ events: [...log.events, e], threads: [...log.threads.filter(t => t.id !== next.id), next] }) as HandoffLog });
  if (e.kind === "open") {
    if (thread) return no("thread_exists");
    if (!sees(visibility, e.assigneeId, projectId, e.role)) return no("assignee_not_permitted");
    if (Date.parse(e.dueAt) <= Date.parse(e.at)) return no("due_in_past");
    return save({ id: e.threadId, artifact: e.artifact, target: e.target, question: e.question, material: e.material, askedBy: e.actorId, assigneeId: e.assigneeId, role: e.role, dueAt: e.dueAt, revision: 1, state: "open", evidenceSha256: null, comments: [] });
  }
  const t = thread!;
  if (e.revision !== t.revision) return no("edit_conflict");
  const next = { ...t, revision: t.revision + 1 };
  if (e.kind === "comment") {
    if (!e.mentions.every(id => sees(visibility, id, projectId))) return no("mention_not_permitted");
    return save({ ...next, comments: [...t.comments, { at: e.at, actorId: e.actorId, artifactRevision: t.artifact.revision, body: e.body, mentions: e.mentions }] });
  }
  if (e.kind === "carry_forward") {
    const a = e.artifact, old = t.artifact;
    if (a.projectId !== old.projectId || a.artifactId !== old.artifactId || a.revision <= old.revision || a.sha256 === old.sha256) return no("artifact_not_newer");
    // The question is asked again of the new revision. Earlier comments stay marked with the old one.
    return save({ ...next, artifact: a, state: "open", evidenceSha256: null });
  }
  if (t.state === "resolved") return no("already_resolved");
  if (e.kind === "edit") return e.actorId === t.askedBy ? save({ ...next, question: e.question }) : no("resolver_not_permitted");
  if (e.kind === "reassign") return sees(visibility, e.assigneeId, projectId, t.role) ? save({ ...next, assigneeId: e.assigneeId }) : no("assignee_not_permitted");
  if (e.actorId !== t.assigneeId || e.actorId === t.askedBy || !sees(visibility, e.actorId, projectId, t.role)) return no("resolver_not_permitted");
  return save({ ...next, state: "resolved", evidenceSha256: e.evidenceSha256 });
}

export type InboxItem = { threadId: string; dueAt: string; ownerId: string; role: string; evidence: "missing" | "attached"; overdue: boolean };
/** Open work for one person, by due date. It holds no question text or value, and hidden projects leave no trace. */
export function inbox(log: HandoffLog, subjectId: string, visibility: Visibility, now: string): { unread: number; items: InboxItem[] } {
  Timestamp.parse(now);
  const items = log.threads.filter(t => t.state === "open" && t.assigneeId === subjectId && sees(visibility, subjectId, t.artifact.projectId, t.role))
    .map((t): InboxItem => ({ threadId: t.id, dueAt: t.dueAt, ownerId: t.assigneeId, role: t.role, evidence: t.evidenceSha256 ? "attached" : "missing", overdue: Date.parse(now) > Date.parse(t.dueAt) }))
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || (a.threadId < b.threadId ? -1 : 1));
  return { unread: items.length, items };
}
/** The text of a notification. Only the due time and a neutral link target. */
export const notificationPreview = (t: Thread) => ({ title: "A question needs your answer", threadId: t.id, dueAt: t.dueAt });

/** Material questions that stop approval of an artifact revision. A question on an older revision still counts until it is carried forward and resolved. */
export function approvalBlockers(log: HandoffLog, artifact: z.infer<typeof ArtifactRef>, visibility: Visibility) {
  return log.threads.filter(t => t.material && t.artifact.projectId === artifact.projectId && t.artifact.artifactId === artifact.artifactId && t.artifact.revision <= artifact.revision
    && (t.state === "open" || t.artifact.sha256 !== artifact.sha256))
    .map(t => ({ threadId: t.id, reason: t.artifact.sha256 !== artifact.sha256 ? "asked_of_older_revision" as const : !sees(visibility, t.assigneeId, t.artifact.projectId, t.role) ? "assignee_left" as const : "unresolved" as const }))
    .sort((a, b) => a.threadId < b.threadId ? -1 : 1);
}

/** Stored events in order. Each was checked against the access of its own time, so replaying them needs none. Null when they do not follow from one another. */
export function replayHandoffs(events: readonly HandoffEvent[], projectId: string): HandoffLog | null {
  const people = new Set(events.flatMap(e => [e.actorId, ...("assigneeId" in e ? [e.assigneeId] : []), ...(e.kind === "comment" ? e.mentions : [])]));
  const roles = [...new Set(events.flatMap(e => e.kind === "open" ? [e.role] : []))], everyone: Visibility = [...people].map(subjectId => ({ subjectId, projectId, roles }));
  let log = emptyHandoffs;
  for (const event of events) { const next = recordHandoff(log, event, everyone); if (next.result !== "recorded") return null; log = next.log; }
  return log;
}
