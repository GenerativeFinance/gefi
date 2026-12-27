/** What waits for the signed-in person (#1529): their open decisions, questions and report copies, and what they started and did not finish, each with the address of exactly that record. */
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { cashCall } from "./authorized-cash.ts";
import { AUDIENCE, inboxResponse, questionsResponse } from "./institutional-reports.ts";

const decision = z.object({ kind: z.enum(["cash_run", "evidence", "report", "report_copy", "funding_package"]), id: z.string(), projectId: Id,
  subject: z.object({ kind: z.string(), id: z.string(), scope: z.string() }).optional(), reportId: z.string().optional() });
const unfinished = z.object({ kind: z.enum(["file", "report", "application"]), id: z.string(), projectId: Id, reason: z.enum(["not_sent", "not_checked", "to_correct", "sent_back", "not_submitted"]) });
export const openWorkResponse = z.object({ decisions: z.array(decision), unfinished: z.array(unfinished) });
export type OpenDecision = z.infer<typeof decision>;
export type UnfinishedWork = z.infer<typeof unfinished>;
type Question = z.infer<typeof questionsResponse>["items"][number];
type Copy = z.infer<typeof inboxResponse>["copies"][number];

export type WorkItem = { key: string; text: string; href: string; projectId: string | null; id: string | null; due: string | null; overdue: boolean };

const TEXT: Record<OpenDecision["kind"], string> = { cash_run: "Decide on a cash result", evidence: "Decide on the evidence of a result", report: "Decide on a report",
  report_copy: "Decide on a copy of a report", funding_package: "Decide on a funding package" };
/** The address opens this one record. The page reads it again under the person's access and never falls back to another one. */
export function decisionHref({ kind, id, projectId, subject, reportId }: OpenDecision): string {
  const to = (path: string, rest: Record<string, string>) => `${path}?${new URLSearchParams({ project: projectId, ...rest })}`;
  switch (kind) {
    case "cash_run": return to("/reviews/cash", { run: id });
    case "evidence": return subject ? to("/reviews/bundle", { kind: subject.kind, id: subject.id }) : to("/workspace/runs", {});
    case "report": case "report_copy": return to("/reports/institutional", reportId ? { report: reportId } : {});
    case "funding_package": return to("/funding/applications", { application: id });
  }
}

const UNFINISHED: Record<UnfinishedWork["kind"], Partial<Record<UnfinishedWork["reason"], string>>> = {
  file: { not_sent: "Finish sending a file", not_checked: "Compare a file with your own totals", to_correct: "Correct a file that could not be read", sent_back: "Correct a file that the second person rejected" },
  report: { sent_back: "Revise a report that a reviewer sent back" },
  application: { not_submitted: "Finish a funding application", sent_back: "Correct a funding application that a reviewer sent back" },
};
const PAGE = { file: ["/data/uploads", "file"], report: ["/reports/institutional", "report"], application: ["/funding/applications", "application"] } as const;
/** What the person started themselves, each with the address of exactly that record. Sent back comes first. */
export function unfinishedItems(rows: readonly UnfinishedWork[]): WorkItem[] {
  return [...rows].sort((a, b) => Number(b.reason === "sent_back") - Number(a.reason === "sent_back")).map(({ kind, id, projectId, reason }) => {
    const [path, name] = PAGE[kind];
    return { key: `${kind} ${projectId} ${id}`, text: UNFINISHED[kind][reason] ?? "Finish your work", href: `${path}?${new URLSearchParams({ project: projectId, [name]: id })}`, projectId, id, due: null, overdue: false };
  });
}

/** The one record that an address names. A report has a UUID; a funding application has the name that its author gave it. */
export function recordIn(search: string, name: string): string {
  const asked = new URLSearchParams(search).getAll(name);
  return asked.length === 1 && Id.safeParse(asked[0]).success ? asked[0]! : "";
}

/** One list: overdue questions first, then questions by due date, then notices, decisions and unopened copies. */
export function workItems(decisions: readonly OpenDecision[], questions: readonly Question[], copies: readonly Copy[]): WorkItem[] {
  const plain = { projectId: null, id: null, due: null, overdue: false };
  const period = (copy: Copy) => `${AUDIENCE[copy.audience] ?? copy.audience}, ${copy.periodFrom} to ${copy.periodTo}`;
  return [
    ...[...questions].sort((a, b) => Number(b.overdue) - Number(a.overdue) || Date.parse(a.dueAt) - Date.parse(b.dueAt)).map((item) => ({ key: `question ${item.reportId} ${item.threadId}`, text: "Answer a question about a report",
      href: decisionHref({ kind: "report", id: item.reportId, projectId: item.projectId, reportId: item.reportId }), projectId: item.projectId, id: item.reportId, due: item.dueAt, overdue: item.overdue })),
    ...copies.filter((copy) => copy.noticeWaiting).map((copy) => ({ ...plain, key: `notice ${copy.copyId}`, text: `Read a notice: do not rely on the copy you opened (${period(copy)})`, href: "/reports/institutional" })),
    ...decisions.map((row) => ({ ...plain, key: `${row.kind} ${row.id}`, text: TEXT[row.kind], href: decisionHref(row), projectId: row.projectId, id: row.subject?.id ?? row.id })),
    ...copies.filter((copy) => copy.state === "available" && !copy.opened && !copy.noticeWaiting).map((copy) => ({ ...plain, key: `copy ${copy.copyId}`, text: `Open a report sent to you (${period(copy)})`, href: "/reports/institutional" })),
  ];
}

export type OpenWork = { kind: "ready"; items: WorkItem[]; started: WorkItem[]; unread: string[] } | { kind: "none" } | { kind: "failed" };
/** "none": nobody is signed in, or the service has no sign-in. A list that failed is named in `unread`, so that the others are never taken for everything. */
export async function readOpenWork(signal?: AbortSignal): Promise<OpenWork> {
  const [decisions, questions, copies] = await Promise.all([cashCall("/v1/open-work", openWorkResponse, { signal }), cashCall("/v1/report-questions", questionsResponse, { signal }), cashCall("/v1/report-copies", inboxResponse, { signal })]);
  const lists = [[decisions, "decisions and unfinished work"], [questions, "questions"], [copies, "reports sent to you"]] as const;
  // Another answer than "signed out" for the rest does not matter: whoever is here now has no session.
  if (lists.some(([list]) => !list.ok && list.status === 401) || !decisions.ok && (decisions.status === 403 || decisions.error === "authenticated_mode_required")) return { kind: "none" };
  // A role that reads no reports is refused their two lists, and has nothing in them.
  const unread = lists.flatMap(([list, name]) => (list.ok || list.status === 403 ? [] : [name]));
  if (unread.length === lists.length) return { kind: "failed" };
  return { kind: "ready", items: workItems(decisions.ok ? decisions.data.decisions : [], questions.ok ? questions.data.items : [], copies.ok ? copies.data.copies : []), started: unfinishedItems(decisions.ok ? decisions.data.unfinished : []), unread };
}
