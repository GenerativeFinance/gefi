/** Questions about one cash result or one funding application (#1558): the answers of the service, and what the page says about them. */
import { Digest, Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { formatMinor } from "./authorized-cash.ts";

const When = z.iso.datetime({ offset: true });
const Value = z.union([z.strictObject({ minor: z.string().regex(/^-?\d+$/), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6) }), z.strictObject({ text: z.string() })]);
const Target = z.object({ type: z.enum(["metric", "assumption"]), id: Id });
const Question = z.object({ threadId: Id, revision: z.number().int().positive(), askedOfRevision: z.number().int().positive(), question: z.string().nullable(), material: z.boolean(), askedBy: z.string(), assigneeId: z.string(), role: z.enum(["reviewer", "preparer"]), dueAt: When,
  state: z.enum(["open", "resolved"]), evidenceSha256: Digest.nullable(), target: Target.extend({ label: z.string().nullable(), asked: Value.nullable(), now: Value.nullable() }).nullable(), blocks: z.enum(["unresolved", "assignee_left", "asked_of_older_revision"]).nullable(),
  comments: z.array(z.object({ at: When, actorId: z.string(), artifactRevision: z.number().int(), body: z.string().nullable() })) });
export const questionsOfResponse = z.object({ projectId: Id, subjectType: z.enum(["cash_result", "funding_application"]), subjectId: z.string(), revision: z.number().int().positive(), sha256: Digest, readerId: z.string(), withheld: z.boolean(), closed: z.boolean(), mayAsk: z.boolean(),
  people: z.array(z.object({ userId: z.string(), roles: z.array(z.enum(["reviewer", "preparer"])) })), figures: z.array(Target.extend({ label: z.string(), value: Value })), questions: z.array(Question),
  history: z.array(z.object({ sequence: z.number().int(), kind: z.string(), threadId: z.string(), actorId: z.string(), sha256: Digest, at: When })) });
export type QuestionsOf = z.infer<typeof questionsOfResponse>;
export type ProjectQuestion = z.infer<typeof Question>;
export const myQuestionsResponse = z.object({ unread: z.number().int(), items: z.array(z.object({ projectId: Id, subjectType: z.enum(["cash_result", "funding_application"]), subjectId: z.string(), threadId: z.string(), dueAt: When, overdue: z.boolean() })) });
export type MyQuestion = z.infer<typeof myQuestionsResponse>["items"][number];

export const ROLE = { reviewer: "Reviewer", preparer: "Preparer" } as const;
export const ABOUT = { cash_result: "a cash result", funding_application: "a funding application" } as const;
const PATH = { cash_result: "cash-results", funding_application: "funding-applications" } as const;
export const questionsPath = (projectId: string, type: keyof typeof PATH, id: string) => `/v1/projects/${encodeURIComponent(projectId)}/questions/${PATH[type]}/${encodeURIComponent(id)}`;
/** The address of the object. The page reads it again under the person's own access. */
export const questionHref = ({ projectId, subjectType, subjectId }: Pick<MyQuestion, "projectId" | "subjectType" | "subjectId">) =>
  subjectType === "cash_result" ? `/reviews/cash?${new URLSearchParams({ project: projectId, run: subjectId })}` : `/funding/applications?${new URLSearchParams({ project: projectId, application: subjectId })}`;

export const valueText = (value: z.infer<typeof Value>) => "text" in value ? value.text : formatMinor(value.minor, value.minorDigits, value.currency);
/** What the question points at, and the amount before and after when a new version changed it. */
export function pointsAt({ target }: ProjectQuestion): string {
  if (!target) return "";
  const name = target.label ?? target.id, asked = target.asked && valueText(target.asked), now = target.now && valueText(target.now);
  if (asked && now && asked !== now) return `${name}: ${asked} when it was asked, ${now} now`;
  if (asked && !now) return `${name}: ${asked} when it was asked, not in this version`;
  return now ? `${name}: ${now}` : name;
}
/** What one question means for the approval. An answer never approves anything. */
export function standingOf({ state, blocks, material }: ProjectQuestion, closed: boolean): string {
  if (closed) return state === "open" ? "Not answered" : "Answered";
  if (blocks === "asked_of_older_revision") return "Asked of an earlier version. Ask it again of this one before anybody approves it.";
  if (blocks === "assignee_left") return "Open. The person asked has no access now, so give it to someone else. Nobody can approve until it is answered.";
  if (blocks === "unresolved") return "Open. Nobody can approve until it is answered.";
  return state === "open" ? material ? "Open" : "Open. It does not stop an approval." : "Answered";
}

const REASONS: Record<string, string> = {
  invalid_question: "Something in the form is missing or not valid. Nothing was sent.", question_too_large: "That is too large to send.", idempotency_conflict: "This was already sent with other entries. Read the page again.", idempotency_key_required: "Something in the form is missing or not valid. Nothing was sent.",
  question_role_required: "Only people who prepare or review in this project can take part.", question_not_found: "That question is not one you can act on.", question_not_yours: "Only the person asked, who did not ask it, can answer. Only the person who asked can reword it.",
  question_assignee_not_permitted: "That person cannot take this question in this project now.", question_mention_not_permitted: "One of the people named cannot see this project.", question_edit_conflict: "Someone changed this question after you opened it. It is shown as it is now.",
  question_already_resolved: "This question is already answered.", question_artifact_not_newer: "The question already belongs to this version.", question_due_in_past: "The due date has passed.", question_figure_unknown: "This version does not have that amount.",
  question_subject_closed: "This was withdrawn, so it takes no more questions.", question_withheld: "The permission to use the data has ended, so questions about it are closed for now.", question_thread_exists: "Something else was recorded meanwhile. Read the page again.", question_event_id_conflict: "Something else was recorded meanwhile. Read the page again.", question_duplicate: "This is already recorded.",
  question_history_changed: "The stored questions do not match their own record. Tell your administrator. Nothing can be approved until this is settled.", question_content_deleted: "The questions were deleted after their retention period.", question_cash_unavailable: "Cash results are not available on this service.",
  cash_artifact_integrity_failed: "The stored result does not match its receipt. Tell your administrator.", questions_unavailable: "The questions are not available now. Try again.", not_found: "You cannot open this now.", permission_denied: "Your role cannot do this.",
  verified_identity_required: "Sign in first.", unauthorized: "Sign in first.", control_api_unavailable: "The service cannot be reached. Look at the current state before you try again.",
};
export const explainQuestion = (code: string) => REASONS[code] ?? `The service answered “${code}”.`;
