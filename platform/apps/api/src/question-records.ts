// Reads the stored questions about one cash result or funding application (#1558). The services that approve these objects use it too, so it
// imports none of them.
import type { MemoryStore, ProjectQuestionRow } from "@gefi/db";
import { digest } from "@gefi/schemas/domain/common";
import { approvalBlockers, replayHandoffs, type HandoffEvent, type HandoffLog, type Visibility } from "@gefi/schemas/domain/project-handoffs";

export type QuestionSubject = Pick<ProjectQuestionRow, "organizationId" | "projectId" | "subjectType" | "subjectId">;
export type Artifact = HandoffLog["threads"][number]["artifact"];

export const questionDigest = (row: Omit<ProjectQuestionRow, "id" | "organizationId" | "recordDigest" | "idempotencyKey" | "inputHash">) =>
  digest("project-question-v1", { projectId: row.projectId, subjectType: row.subjectType, subjectId: row.subjectId, sequence: row.sequence, actorId: row.actorId, record: row.record, previousDigest: row.previousDigest, createdAt: row.createdAt.toISOString() });

export const questionRows = (state: MemoryStore, about: QuestionSubject) =>
  state.projectQuestions.filter(row => row.organizationId === about.organizationId && row.projectId === about.projectId && row.subjectType === about.subjectType && row.subjectId === about.subjectId).sort((a, b) => a.sequence - b.sequence);

/** The questions as they stand. Every digest and link is computed again first, so a changed row stops whatever depends on them. */
export async function questionLog(state: MemoryStore, about: QuestionSubject): Promise<HandoffLog> {
  const rows = questionRows(state, about);
  if (rows.some(row => row.record === null)) throw new Error("question_content_deleted");
  let previous: string | null = null;
  for (const [index, row] of rows.entries()) {
    if (row.sequence !== index + 1 || row.previousDigest !== previous || await questionDigest(row) !== row.recordDigest || (row.record as HandoffEvent).actorId !== row.actorId) throw new Error("question_history_changed");
    previous = row.recordDigest;
  }
  const log = replayHandoffs(rows.map(row => row.record as HandoffEvent), about.projectId);
  if (!log) throw new Error("question_history_changed");
  return log;
}

/** The important questions that stop an approval of this exact version. `visibility` only changes the reason that is given. */
export const questionBlockers = async (state: MemoryStore, about: QuestionSubject, artifact: Artifact, visibility: Visibility = []) => approvalBlockers(await questionLog(state, about), artifact, visibility);
