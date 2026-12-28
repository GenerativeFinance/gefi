// My workspace (#1256): the browser's client for stored report drafts (/v1/personal/reports), through the server-side
// proxy. A draft is a record of choices: the saved run version it cites and the fixed parts of the report. This file
// sends no figure, no title and no text, and it calls a draft saved only from a record the service returned, this file
// could read and that holds exactly what was sent. Every refusal is mapped to a plain state; none of them reads as
// saved. The person's own checks can be kept with one stored version; the service then gives its file of that version,
// which this file hands on only when its digest matches.
// Owner's answers of 25 Dec 2026, which counsel has not reviewed: reports are stored for "Only you" only (answer 4),
// and a report for a project audience stays unavailable (answer 7).
import {
  CreateReportRequest, NewReportVersionRequest, REPORT_VERSION_LIMIT, ReportList, ReportVersionView, SELF_CHECK_IDS, STORED_REPORT_AUDIENCE, reportContents,
  type ReportExportBlock,
} from "@gefi/schemas/domain/personal-report";
import { sha256Hex } from "./authorized-cash.ts";
import { reopenChoices, sameChoices, type Reopened, type Selection } from "./personal-report.ts";
import { PERSONAL_API, personalKeys, personalOutcome, type Fetcher, type Outcome, type PersonalKeys, type Refusal, type RunVersionView } from "./personal-workspace.ts";

export type StoredDraft = ReportVersionView;
/** What a draft holds, as the page chose it. Nothing in it is typed by hand. */
export type DraftChoice = { runId: string; version: number; contents: readonly string[] };
/** The stored draft a save continues: its number and the version the page read last. */
export type DraftTarget = { reportId: string; basedOn: number };

type DraftKind = "read" | "write";

/** Said where drafts can be kept. A draft holds choices and no figure; the preview and the file stay in the browser. */
export const STORED_DRAFT_TEXT = "A draft kept in My workspace holds your choices only: the saved run version it cites, that version\u2019s result digest and the parts of the report. It holds no figure and no text of yours. The preview is rebuilt in this browser from the saved run each time, and the checks you tick stay in this browser unless you keep them with a saved version.";
/** Said when the list of drafts could not be read. A draft may be stored, so the page's "not stored" words are not enough. */
export const DRAFTS_UNREAD_TEXT = "The drafts in My workspace could not be read just now, so this page cannot say whether a draft of this report is stored there. Load the page again to read them.";
/** The state shown while what is chosen is not what a stored draft holds. */
export const DRAFT_NOT_SAVED_STATE = "private draft \u00b7 not saved";
/** The same after a lost answer to a save: that draft may have been stored. */
export const DRAFT_UNSURE_STATE = "private draft \u00b7 save not confirmed";

/** The words for a stored draft. Used only with a record the service returned. */
export const savedDraftLabel = (record: Pick<StoredDraft, "displayId" | "version">) => `Saved to My workspace \u00b7 ${record.displayId} v${record.version}`;

/** The refusals of a draft save that the service names. After each of them nothing was stored. */
const DRAFT_REFUSALS: Readonly<Record<string, string>> = {
  idempotency_conflict: "The service could not match this to an earlier try. Nothing new was saved. Try again: it is then sent as a new save.",
  version_conflict: "A newer version of this draft exists. Reopen the draft to read its latest version. Nothing was saved.",
  unchanged_report: "The latest version of this draft already holds exactly these choices, so there is nothing new to save. Nothing was saved.",
  report_limit_reached: `My workspace keeps at most ${REPORT_VERSION_LIMIT} report versions and that limit is reached. Nothing was saved.`,
  run_erased: "The figures of this run were erased, so a draft cannot cite it. Nothing was saved.",
  run_not_reproduced: "When the service calculated the stored inputs of this version again, it did not get the stored result. A draft cannot cite a record that does not reproduce. Nothing was saved.",
  audience_unavailable: "A draft is stored for the audience \u201cOnly you\u201d and for no other. Nothing was saved.",
};

const UNCONFIRMED: Record<DraftKind, string> = {
  write: "The save was not confirmed: the request was cut off or the answer could not be read. A draft may or may not be stored. Trying again is safe: it cannot be saved twice.",
  read: "The drafts in My workspace could not be read just now. Nothing is shown rather than something out of date.",
};
const UNREADABLE: Record<DraftKind, string> = {
  write: "The service answered, but its record could not be read, so this page does not call the draft saved. A draft may be stored. Read the drafts again to check.",
  read: "The service answered, but its records could not be read. Nothing is shown.",
};

/** The state mapping of the draft routes: their own named refusals first, then the mapping every personal route shares. */
export function draftOutcome(kind: DraftKind, status: number, code: string): Refusal | { kind: "ok" } {
  if (kind === "write" && status === 409 && Object.hasOwn(DRAFT_REFUSALS, code)) return { kind: "refused", status, code, reason: DRAFT_REFUSALS[code] };
  const shared = personalOutcome(kind, status, code);
  // The shared wording for a cut-off answer speaks of a run; a draft has its own.
  return shared.kind === "unconfirmed" ? { ...shared, reason: UNCONFIRMED[kind] } : shared;
}

type Shape<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false } };

async function answer<T>(kind: DraftKind, response: Response, shape: Shape<T>): Promise<Outcome<T>> {
  const body: unknown = await response.json().catch(() => null);
  const code = typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "";
  const outcome = draftOutcome(kind, response.status, code);
  if (outcome.kind !== "ok") return outcome;
  const parsed = shape.safeParse(body);
  // An answer this page cannot read is never treated as a record.
  if (!parsed.success) return { kind: "unconfirmed", status: response.status, reason: UNREADABLE[kind] };
  return { kind: "ok", data: parsed.data, replayed: response.status === 200 && kind === "write" };
}

async function get<T>(path: string, shape: Shape<T>, fetcher: Fetcher, signal?: AbortSignal): Promise<Outcome<T>> {
  try {
    return await answer("read", await fetcher(PERSONAL_API + path, { method: "GET", cache: "no-store", headers: { accept: "application/json" }, signal }), shape);
  } catch {
    return { kind: "unconfirmed", status: null, reason: UNCONFIRMED.read };
  }
}

async function post<T>(path: string, payload: unknown, shape: Shape<T>, keys: PersonalKeys, fetcher: Fetcher, signal?: AbortSignal): Promise<Outcome<T>> {
  const body = JSON.stringify(payload);
  let held: Awaited<ReturnType<PersonalKeys["keyFor"]>>;
  try { held = await keys.keyFor(path, body); }
  catch { return { kind: "refused", status: 0, code: "request_key_unavailable", reason: "This browser could not prepare the save. Nothing was sent and nothing was saved." }; }
  try {
    const response = await fetcher(PERSONAL_API + path, {
      method: "POST", cache: "no-store", signal, body,
      headers: { accept: "application/json", "content-type": "application/json", "idempotency-key": held.key },
    });
    const outcome = await answer("write", response, shape);
    if (outcome.kind === "refused" && outcome.code === "idempotency_conflict") keys.forget(held.digest);
    return outcome;
  } catch {
    return { kind: "unconfirmed", status: null, reason: UNCONFIRMED.write };
  }
}

/**
 * The latest version of each stored draft, newest first. Only an "ok" outcome means that this deployment keeps drafts:
 * a service without these routes, or without a workspace for this person, answers as for an unknown record.
 */
export function listDrafts(signal: AbortSignal | undefined, fetcher: Fetcher) {
  return get("/reports", ReportList, fetcher, signal);
}

/** Whether a refused list leaves it unknown if drafts are stored: the service did not answer, or not in a form this page could read. */
export const draftsUnread = (refusal: Refusal) => refusal.kind === "unconfirmed" || (refusal.kind === "not_offered" && refusal.status === 503);

/** Every version of one stored draft, oldest first, read from the service now. Anything but that draft's own versions is not shown. */
export async function readDraft(reportId: string, signal: AbortSignal | undefined, fetcher: Fetcher): Promise<Outcome<StoredDraft[]>> {
  const outcome = await get(`/reports/${encodeURIComponent(reportId)}`, ReportList, fetcher, signal);
  if (outcome.kind !== "ok") return outcome;
  const rows = outcome.data.reports;
  if (!rows.length || rows.some((row, index) => row.displayId !== reportId || row.version !== index + 1))
    return { kind: "unconfirmed", status: 200, reason: "The service returned no version, records of another draft, or versions out of order. Nothing was reopened." };
  return { kind: "ok", data: rows, replayed: false };
}

/** The exact body of a save: the cited run version, the fixed parts in their fixed order and the one audience. No figure and no text. */
export function draftRequest(choice: DraftChoice, basedOn?: number) {
  const body = { source: { runId: choice.runId, version: choice.version }, contents: reportContents(choice.contents), audience: STORED_REPORT_AUDIENCE };
  return basedOn === undefined ? CreateReportRequest.safeParse(body) : NewReportVersionRequest.safeParse({ basedOn, ...body });
}

/**
 * Saves what is chosen as a new draft, or as the next version of a stored draft when `target` names its latest
 * version. The result is "ok" only with a record that holds exactly what was sent and follows the version it was
 * based on; anything else is a refusal with its reason, or unconfirmed.
 */
export async function saveDraft(
  choice: DraftChoice, target: DraftTarget | null,
  keys: PersonalKeys = personalKeys(), fetcher: Fetcher, signal?: AbortSignal,
): Promise<Outcome<StoredDraft>> {
  const request = draftRequest(choice, target?.basedOn);
  if (!request.success) return { kind: "refused", status: 0, code: "choices_out_of_range", reason: "These choices are not something a draft can hold. Nothing was sent and nothing was saved." };
  const path = target ? `/reports/${encodeURIComponent(target.reportId)}/versions` : "/reports";
  const outcome = await post(path, request.data, ReportVersionView, keys, fetcher, signal);
  if (outcome.kind !== "ok") return outcome;
  const record = outcome.data;
  const sent = request.data;
  const same = record.source.runId === sent.source.runId && record.source.version === sent.source.version
    && record.contents.length === sent.contents.length && record.contents.every((id, index) => id === sent.contents[index]);
  const follows = target
    ? record.displayId === target.reportId && record.previousVersion === target.basedOn && record.version === target.basedOn + 1
    : record.version === 1;
  if (!same || !follows) return { kind: "unconfirmed", status: 200, reason: "The service returned a record that does not match what this page sent, so this page does not call the draft saved. Read the drafts again to check." };
  return outcome;
}

/** What the page says when a draft was not saved or not read. It never reads as saved. */
export function draftProblem(action: "save" | "reopen", refusal: Refusal): string {
  const nothing = action === "save" ? "Nothing was saved." : "Nothing was reopened.";
  if (refusal.kind === "refused" || refusal.kind === "unconfirmed") return refusal.reason;
  if (refusal.kind === "not_offered") return `${refusal.reason} ${nothing}`;
  if (refusal.kind === "signed_out") return `You are signed out. ${nothing}`;
  if (refusal.kind === "changed") return `Another account is signed in now. ${nothing}`;
  return action === "save"
    ? "The service did not find this run version, or this draft, in your workspace. Nothing was saved."
    : "The service did not find this draft in your workspace. Nothing was reopened.";
}

const named = (draft: StoredDraft) => `/reports/${encodeURIComponent(draft.displayId)}/versions/${draft.version}`;

/** Keeps the four checks with exactly this version. "ok" only for the same record with the checks in it. A repeat changes nothing. */
export async function keepChecks(draft: StoredDraft, keys: PersonalKeys = personalKeys(), fetcher: Fetcher): Promise<Outcome<StoredDraft>> {
  const outcome = await post(`${named(draft)}/self-check`, { checks: [...SELF_CHECK_IDS] }, ReportVersionView, keys, fetcher);
  if (outcome.kind === "ok" && (outcome.data.recordId !== draft.recordId || outcome.data.version !== draft.version || !outcome.data.selfCheck))
    return { kind: "unconfirmed", status: 200, reason: "The service returned a record without these checks, so this page does not call them kept. Try again: a repeat changes nothing." };
  return outcome.kind === "unconfirmed" ? { ...outcome, reason: "It is not confirmed that your checks were kept. Try again: a repeat changes nothing." } : outcome;
}

/** Why the service does not give the file of a version now. */
export const FILE_BLOCKS: Readonly<Record<ReportExportBlock, string>> = {
  self_check_required: "Your checks are not kept with this version, so the service does not give its file.",
  run_erased: "The figures of this run were erased, so there is no file of this version.",
  run_not_reproduced: "When the service calculated the saved run again, it did not get the stored result. It gives no file of this version.",
};
export type StoredFile = { kind: "ok"; name: string; bytes: ArrayBuffer; sha256: string } | Refusal;

/** The service's own file of one stored version, calculated again from the saved run. Bytes that do not match their digest are dropped. */
export async function readStoredFile(draft: StoredDraft, fetcher: Fetcher): Promise<StoredFile> {
  const cut = { kind: "unconfirmed", status: null, reason: "The file could not be read just now. Nothing was downloaded. Try again." } as const;
  try {
    const response = await fetcher(`${PERSONAL_API}${named(draft)}/export`, { method: "GET", cache: "no-store" });
    if (!response.ok) {
      const code = String(((await response.json().catch(() => null)) as { error?: unknown } | null)?.error ?? "");
      if (response.status === 409 && Object.hasOwn(FILE_BLOCKS, code)) return { kind: "refused", status: 409, code, reason: FILE_BLOCKS[code as ReportExportBlock] };
      const outcome = draftOutcome("read", response.status, code);
      return outcome.kind === "ok" || outcome.kind === "unconfirmed" ? cut : outcome;
    }
    const bytes = await response.arrayBuffer(), sha256 = await sha256Hex(bytes);
    if (sha256 !== response.headers.get("x-content-sha256")) return { kind: "refused", status: 200, code: "file_mismatch", reason: "The file does not match the digest that the service gave for it. Nothing was downloaded." };
    return { kind: "ok", name: `gefi-stored-report-${draft.displayId}-v${draft.version}.json`, bytes, sha256 };
  } catch {
    return cut;
  }
}

// ---------- What the page shows ----------

/** The stored draft whose latest version holds exactly what is chosen now, if there is one. */
export function heldDraft(drafts: readonly StoredDraft[], selection: Selection | null): StoredDraft | null {
  return drafts.find((draft) => sameChoices(draft, selection)) ?? null;
}

/** The state beside the heading: the saved words only while a draft the service returned holds exactly what is chosen. */
export function draftState(drafts: readonly StoredDraft[], selection: Selection | null, unsure = false): { saved: boolean; text: string } {
  const held = heldDraft(drafts, selection);
  return held ? { saved: true, text: savedDraftLabel(held) } : { saved: false, text: unsure ? DRAFT_UNSURE_STATE : DRAFT_NOT_SAVED_STATE };
}

/**
 * The list after the service returned a version of a draft: that draft first after a save, in its place after a reopen.
 * A repeated save can return an earlier version of a draft that has moved on since; the later version then stays.
 */
export function withDraft(drafts: readonly StoredDraft[], record: StoredDraft, place: "first" | "same"): StoredDraft[] {
  if (drafts.some((row) => row.displayId === record.displayId && row.version > record.version)) return [...drafts];
  if (place === "first" || !drafts.some((row) => row.displayId === record.displayId)) return [record, ...drafts.filter((row) => row.displayId !== record.displayId)];
  return drafts.map((row) => (row.displayId === record.displayId ? record : row));
}

/** What the page says after a save the service confirmed. A repeat that made no second record says so. */
export function savedMessage(outcome: Extract<Outcome<StoredDraft>, { kind: "ok" }>): string {
  const label = savedDraftLabel(outcome.data);
  return outcome.replayed ? `${label}. The service already held this draft; no second record was made.` : `${label}.`;
}

export type ReopenResult =
  | { kind: "ok"; latest: StoredDraft; choices: Extract<Reopened, { ok: true }>; text: string }
  | { kind: "signed_out" }
  | { kind: "changed" }
  /** Nothing was selected. `latest` is set when the service returned the draft but it cannot be reopened. */
  | { kind: "problem"; latest: StoredDraft | null; text: string };

/**
 * Reopens a stored draft: reads it again now and gives the choices of its latest version for the page to select.
 * Nothing is selected unless the service returned the draft, its run still has its figures and the run is in the
 * service's list of saved runs.
 */
export async function reopenDraft(
  reportId: string, runs: readonly Pick<RunVersionView, "displayId">[], signal: AbortSignal | undefined, fetcher: Fetcher,
): Promise<ReopenResult> {
  const outcome = await readDraft(reportId, signal, fetcher);
  if (outcome.kind === "signed_out" || outcome.kind === "changed") return outcome;
  if (outcome.kind !== "ok") return { kind: "problem", latest: null, text: draftProblem("reopen", outcome) };
  const latest = outcome.data[outcome.data.length - 1];
  const choices = reopenChoices(latest, runs);
  if (!choices.ok) return { kind: "problem", latest, text: `${choices.reason} Nothing was reopened.` };
  return { kind: "ok", latest, choices,
    text: `Reopened ${latest.displayId} v${latest.version}. ${latest.source.runId} v${latest.source.version} and its parts are chosen above. Preview to rebuild the report from the saved run.` };
}
