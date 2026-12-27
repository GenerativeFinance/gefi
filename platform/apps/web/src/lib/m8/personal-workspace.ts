// My workspace (#1256): the browser's only client for the personal routes, through the server-side proxy.
// It sends the six inputs of the runway example and nothing else, and it reports a save only from a record the
// service returned and this file could read. Every refusal is mapped to a plain state; none of them reads as saved.
// The routes are described in docs/personal-workspace.md and no deployment switches them on, so on a real
// deployment the usual answer is "not offered".
import {
  CreateWorkspaceRequest,
  FirstVisit,
  HORIZON_MONTHS,
  INPUT_IDS,
  NOT_OFFERED_CODES,
  NOTICE_VERSION,
  PERSONAL_DATA_CLASS,
  PERSONAL_ENGINE,
  PERSONAL_ERRORS,
  RunId,
  RunList,
  RunVersionView,
  SaveRunRequest,
  WorkspaceView,
  type PersonalErrorCode,
  type RunSummary,
  type SixInputs,
} from "@gefi/schemas/domain/personal-workspace";
import { PILOT_NOTICE } from "../pilot-notice.ts";

export const PERSONAL_API = "/api/control/v1/personal";
export const PERSONAL_ROUTE = "/workspace/personal";
export const CALCULATOR_HREF = "/explore/models/cash-flow-runway#try";
/** The way back from the save step. An address that names the calculation shows it again while its draft is in this tab. */
export const calculatorHref = (localRunId: string | null) =>
  localRunId ? CALCULATOR_HREF.replace("#", `?result=${encodeURIComponent(localRunId)}#`) : CALCULATOR_HREF;
export const SCOPE_LINE = "My workspace · Only you · synthetic data only";
export const UNAVAILABLE_TITLE = "Saving to My workspace is not available on this deployment";
/** What the space is and who can open it. Printed under the title in every state. */
export const ABOUT_TEXT = [
  "A private space for the runs you save and the reports you build from them.",
  "Only you can open it. It has no members, no invitations and no organization.",
] as const;
/** What a private report is made from. Said on the report view while no report can be made yet. */
export const REPORT_SOURCE_TEXT = "A private report is built here from a run you saved.";
/** The notice text, shown on every personal screen and above every consent tick. */
export const NOTICE_TEXT = PILOT_NOTICE.text;
/** False would mean the page shows one notice version and the contract demands another; a test pins it true. */
export const NOTICE_IN_STEP = PILOT_NOTICE.version === NOTICE_VERSION;

export type { RunSummary, RunVersionView, SixInputs, WorkspaceView } from "@gefi/schemas/domain/personal-workspace";

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
export type Kind = "workspace" | "read" | "write";

/**
 * What one answer means for the page.
 * - signed_out: 401. Private content is cleared.
 * - changed: another account has signed in with this browser since the page was opened. Private content is cleared.
 * - first_visit: the service says this person has no workspace yet. `visitor` is its mark of this person.
 * - not_found: no such record in this person's workspace (another person's record gives the same answer).
 * - not_offered: this deployment does not offer saving. Never shown as saved.
 * - refused: the service read the request and stored nothing, for the stated reason.
 * - unconfirmed: no readable answer. For a write, a record may or may not be stored.
 */
export type Outcome<T> =
  | { kind: "ok"; data: T; replayed: boolean }
  | { kind: "signed_out" }
  | { kind: "changed" }
  | { kind: "first_visit"; visitor: string }
  | { kind: "not_found" }
  | { kind: "not_offered"; status: number; code: string; reason: string }
  | { kind: "refused"; status: number; code: string; reason: string }
  | { kind: "unconfirmed"; status: number | null; reason: string };
export type Refusal = Exclude<Outcome<never>, { kind: "ok" }>;
/** A refusal about the account or the deployment, not about one record: the whole page changes and private records leave it. */
export type PageRefusal = Extract<Refusal, { kind: "signed_out" | "changed" | "not_offered" | "first_visit" }>;
export const isPageRefusal = (outcome: Outcome<unknown>): outcome is PageRefusal =>
  outcome.kind === "signed_out" || outcome.kind === "changed" || outcome.kind === "not_offered" || outcome.kind === "first_visit";

const SAVE_REFUSALS: Partial<Record<PersonalErrorCode, string>> = {
  idempotency_conflict: "The service could not match this to an earlier try. Nothing new was saved. Try again: it is then sent as a new save.",
  version_conflict: "A newer version of this run exists. Open the latest version and change the input there. Nothing was saved.",
  unchanged_inputs: "These inputs equal the latest saved version, so there is nothing new to save. Nothing was saved.",
  notice_required: "The synthetic-data notice has changed since this page was loaded. Reload the page, read the notice and save again. Nothing was saved.",
  run_limit_reached: "My workspace keeps at most 200 saved versions, erased ones included, and that limit is reached. Nothing was saved.",
  run_erased: "The figures of this run were erased, so it gets no new version. Nothing was saved. To keep these inputs, save them as a new run from the example.",
  personal_store_failed: "The workspace service could not store this just now. Nothing was saved. You can try again.",
};

/** Why this deployment does not offer saving. One sentence, no promise that it will change. */
export function notOfferedReason(status: number, code: string): string {
  if (code === "authenticated_mode_required") return "This deployment runs in demo mode, where nothing private is stored.";
  if (code === "personal_workspace_unavailable") return "This deployment has no durable store for personal workspaces.";
  if (code === "personal_workspace_not_offered") return "Personal workspaces are not switched on for this deployment.";
  if (code === "workspace_limit_reached") return "This deployment has reached its limit of personal workspaces and is not creating more.";
  if (code === "runtime_not_configured") return "This website is not connected to a workspace service.";
  if (code === "control_api_unavailable") return "The workspace service did not answer.";
  // A 503 that names no reason comes from something in front of the service. It decides nothing about the offer.
  if (status === 503) return "The workspace service could not answer just now.";
  if (status === 404) return "The workspace service has no personal workspace routes.";
  if (status === 403) return "The workspace service refused this sign-in for personal workspaces (answer 403).";
  return `The workspace service does not offer personal workspaces here (answer ${status}).`;
}

/** The state mapping, by what the server answered. `code` is the `error` field of a JSON refusal, or "". `visitor` is the mark
 * in the answer to a person without a workspace. Without a mark no page could make the workspace for that person only. */
export function personalOutcome(kind: Kind, status: number, code: string, visitor?: string): Refusal | { kind: "ok" } {
  if (status === 200 || status === 201) return { kind: "ok" };
  if (status === 401) return { kind: "signed_out" };
  if (kind === "write" && status === 429) return { kind: "refused", status, code, reason: "Too many changes in a short time. Nothing was changed. Wait a minute, then try again." };
  if (status === PERSONAL_ERRORS.workspace_changed && code === "workspace_changed") return { kind: "changed" };
  // Only the contract's own answer counts as "no record". A bare 404 means the routes are not there.
  if (status === 404 && code === "not_found") {
    if (kind !== "workspace") return { kind: "not_found" };
    return visitor ? { kind: "first_visit", visitor } : { kind: "unconfirmed", status, reason: UNREADABLE };
  }
  const known = Object.hasOwn(PERSONAL_ERRORS, code) ? (code as PersonalErrorCode) : null;
  if (known && NOT_OFFERED_CODES.includes(known)) return { kind: "not_offered", status, code, reason: notOfferedReason(status, code) };
  const refusal = known && kind === "write" ? SAVE_REFUSALS[known] : undefined;
  if (known && refusal && status === PERSONAL_ERRORS[known]) return { kind: "refused", status, code, reason: refusal };
  // A write that ended in a 503 the service did not name (the proxy timed out, or a gateway answered) may have
  // reached the service before the answer was lost, so it is not confirmed either way. Only a named refusal, or a
  // website with no service behind it (nothing was forwarded), says that nothing was stored.
  if (kind === "write" && status === 503 && code !== "runtime_not_configured") return { kind: "unconfirmed", status, reason: unconfirmedReason(kind) };
  if (status === 403 || status === 404 || status === 409 || status === 503) return { kind: "not_offered", status, code, reason: notOfferedReason(status, code) };
  if (kind === "write" && (status === 400 || status === 413 || status === 422))
    return { kind: "refused", status, code, reason: "The service could not read this request. Nothing was saved." };
  return { kind: "unconfirmed", status, reason: unconfirmedReason(kind) };
}

const UNREADABLE = "The service answered, but its record could not be read. Nothing is shown.";
function unconfirmedReason(kind: Kind) {
  return kind === "write"
    ? "The save was not confirmed: the request was cut off or the answer could not be read. A record may or may not be stored. Trying again is safe: it cannot be saved twice."
    : "My workspace could not be read just now. Nothing is shown rather than something out of date.";
}

/** The view an address asks for. The save step comes first, then the report, then a named run, then the list. */
export type PersonalView = "save" | "report" | "run" | "runs";
export function personalView({ step, run, version, view }: { step?: string; run?: string; version?: string; view?: string }): PersonalView {
  if (step === "save") return "save";
  if (view === "report") return "report";
  return run !== undefined || version !== undefined ? "run" : "runs";
}

/** What each view is called: its heading on the page, and its name in the browser tab. */
export const VIEW_NAMES: Record<PersonalView, { heading: string; title: string }> = {
  save: { heading: "Save a run to My workspace", title: "Save a run — My workspace" },
  report: { heading: "Reports in My workspace", title: "Reports — My workspace" },
  run: { heading: "A saved run in My workspace", title: "Saved run — My workspace" },
  runs: { heading: "My workspace", title: "My workspace" },
};

/** A refusal that says nothing about the person: neither signed out, nor another account, nor a first visit. */
export type ClosedRefusal = Exclude<Refusal, { kind: "signed_out" | "changed" | "first_visit" }>;
export function closedRefusal(access: Outcome<WorkspaceView> | null): ClosedRefusal | null {
  return access === null || access.kind === "ok" || access.kind === "signed_out" || access.kind === "changed" || access.kind === "first_visit" ? null : access;
}

/**
 * True when the same question may get another answer: the service did not answer, or its answer could not be read.
 * False for a deployment's standing answer (demo mode, no store, not switched on, full, not connected, no such
 * routes, a refused sign-in), which stays the same however often it is asked.
 */
export function askingAgainCanHelp(refusal: ClosedRefusal): boolean {
  if (refusal.kind !== "not_offered") return true;
  return refusal.status === 503 && refusal.code !== "personal_workspace_unavailable" && refusal.code !== "runtime_not_configured";
}

/** The title over a refusal. It agrees with the reason under it: a failed check is not called "not available". */
export function closedTitle(refusal: ClosedRefusal, view: PersonalView): string {
  if (askingAgainCanHelp(refusal)) return "My workspace could not be checked";
  return view === "report" ? "Private reports are not available on this deployment" : UNAVAILABLE_TITLE;
}

/** Why, in one sentence. */
export function closedReason(refusal: ClosedRefusal): string {
  return refusal.kind === "not_found" ? "The workspace service did not find this workspace." : refusal.reason;
}

/** What is announced after "Check again", from the answer that came back. */
export function checkedAgainText(outcome: Outcome<WorkspaceView>): string {
  if (outcome.kind === "ok") return "Checked again. My workspace is open.";
  if (outcome.kind === "first_visit") return "Checked again. The workspace service answered: you do not have a workspace yet.";
  if (outcome.kind === "signed_out") return "Checked again. You are signed out.";
  if (outcome.kind === "changed") return "Checked again. Another account is signed in now.";
  if (outcome.kind === "not_offered" && outcome.code === "control_api_unavailable") return "Checked again. The workspace service still did not answer.";
  return `Checked again. ${closedReason(outcome)}`;
}

type Store = Pick<Storage, "getItem" | "setItem">;
const KEYS_NAME = "gefi.personal.request-keys";
const KEYS_LIMIT = 20;
type KeyRow = { digest: string; key: string };
// Keys for this page only, used when the browser refuses session storage.
const memory = new Map<string, string>();

function browserStore(): Store | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

async function sha256Hex(text: string) {
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hashed, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * One Idempotency-Key per distinct request, kept in this tab so a retry, a reload or a second click sends the same
 * key and cannot make a second record. Only the key and a SHA-256 of the request are kept, never the inputs.
 */
export function personalKeys(store: Store | null = browserStore(), newKey: () => string = () => crypto.randomUUID()) {
  const valid = (row: Partial<KeyRow> | null): row is KeyRow => typeof row?.digest === "string" && /^[0-9a-f]{64}$/.test(row.digest)
    && typeof row?.key === "string" && row.key.length > 0 && row.key.length <= 128;
  const load = (): KeyRow[] => {
    // The copy held by this page is used only when the browser refuses session storage.
    if (store) {
      try {
        const saved: unknown = JSON.parse(store.getItem(KEYS_NAME) ?? "[]");
        return Array.isArray(saved) ? saved.filter(valid) : [];
      } catch { /* fall through */ }
    }
    return [...memory].map(([digest, key]) => ({ digest, key }));
  };
  const save = (rows: KeyRow[]) => {
    const kept = rows.slice(-KEYS_LIMIT);
    memory.clear();
    for (const row of kept) memory.set(row.digest, row.key);
    try { store?.setItem(KEYS_NAME, JSON.stringify(kept)); } catch { /* storage unavailable: keys live for this page only */ }
  };
  const forget = (digest: string) => save(load().filter((row) => row.digest !== digest));
  return {
    /** The key of an identical earlier request, or a new one. It is saved before this returns, so before anything is sent. */
    async keyFor(path: string, body: string) {
      const digest = await sha256Hex(`${path}\n${body}`);
      const rows = load();
      const earlier = rows.find((row) => row.digest === digest);
      if (earlier) return { key: earlier.key, digest, reused: true };
      const key = newKey();
      save([...rows, { digest, key }]);
      return { key, digest, reused: false };
    },
    /** Only after the service said this key holds a different request. */
    forget,
    /** The key of one exact request, only after its record was erased. */
    async forgetRequest(path: string, body: string) { forget(await sha256Hex(`${path}\n${body}`)); },
  };
}
export type PersonalKeys = ReturnType<typeof personalKeys>;

type Shape<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false } };

async function answer<T>(kind: Kind, response: Response, shape: Shape<T>): Promise<Outcome<T>> {
  const body: unknown = await response.json().catch(() => null);
  const code = typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "";
  const visit = FirstVisit.safeParse(body);
  const outcome = personalOutcome(kind, response.status, code, visit.success ? visit.data.visitor : undefined);
  if (outcome.kind !== "ok") return outcome;
  const parsed = shape.safeParse(body);
  // An answer this page cannot read is never treated as a record.
  if (!parsed.success) return { kind: "unconfirmed", status: response.status, reason: kind === "write"
    ? "The service answered, but its record could not be read, so this page does not call it saved. A record may be stored. Open My workspace to check."
    : UNREADABLE };
  return { kind: "ok", data: parsed.data, replayed: response.status === 200 && kind === "write" };
}

async function get<T>(kind: Kind, path: string, shape: Shape<T>, fetcher: Fetcher, signal?: AbortSignal): Promise<Outcome<T>> {
  try {
    return await answer(kind, await fetcher(PERSONAL_API + path, { method: "GET", cache: "no-store", headers: { accept: "application/json" }, signal }), shape);
  } catch {
    return { kind: "unconfirmed", status: null, reason: unconfirmedReason(kind) };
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
    return { kind: "unconfirmed", status: null, reason: unconfirmedReason("write") };
  }
}

const browserFetch: Fetcher = (input, init) => fetch(input, init);

const naming = (fetcher: Fetcher, field: string, value: string): Fetcher =>
  (input, init) => fetcher(`${input}${input.includes("?") ? "&" : "?"}${field}=${encodeURIComponent(value)}`, init);

/**
 * Requests for the workspace a page shows. Two accounts can use one browser, and RUN-0001 is another run for each of them.
 * With the workspace named, the service refuses the request once another account has signed in, and does nothing. Every
 * function below that reads or changes a record needs it; only the first question, which workspace is open, does not.
 */
export function forWorkspace(workspaceId: string, fetcher: Fetcher = browserFetch): Fetcher {
  return naming(fetcher, "workspace", workspaceId);
}
/** The same for a person who has no workspace yet. The mark comes with that answer, and the workspace is made only for that person. */
export function forVisitor(visitor: string, fetcher: Fetcher = browserFetch): Fetcher {
  return naming(fetcher, "visitor", visitor);
}

export function readWorkspace(signal?: AbortSignal, fetcher: Fetcher = browserFetch) {
  return get("workspace", "/workspace", WorkspaceView, fetcher, signal);
}

/** Makes "My workspace" for the person `fetcher` names. The service keeps one for each person; a repeat returns the same one. */
export function createWorkspace(keys: PersonalKeys = personalKeys(), fetcher: Fetcher, signal?: AbortSignal) {
  const request = CreateWorkspaceRequest.parse({ noticeVersion: NOTICE_VERSION });
  return post("/workspace", request, WorkspaceView, keys, fetcher, signal);
}

/** The latest version of each saved run, newest first. */
export function listRuns(signal: AbortSignal | undefined, fetcher: Fetcher) {
  return get("read", "/runs", RunList, fetcher, signal);
}

/** Every version of one run. */
export function readRun(runId: string, signal: AbortSignal | undefined, fetcher: Fetcher) {
  return get("read", `/runs/${encodeURIComponent(runId)}`, RunList, fetcher, signal);
}

/** One stored version, calculated again by the service when it is read. */
export function readRunVersion(runId: string, version: number, signal: AbortSignal | undefined, fetcher: Fetcher) {
  return get("read", `/runs/${encodeURIComponent(runId)}/versions/${version}`, RunVersionView, fetcher, signal);
}

export type BasedOn = { runId: string; version: number };

/** The exact body of a save: the six inputs, the engine name, the data class, the notice version and the consent. No result. */
export function saveRunRequest(inputs: SixInputs, basedOn?: BasedOn) {
  return SaveRunRequest.safeParse({
    engine: PERSONAL_ENGINE,
    inputs: Object.fromEntries(INPUT_IDS.map((id) => [id, inputs[id]])),
    dataClass: PERSONAL_DATA_CLASS,
    noticeVersion: NOTICE_VERSION,
    consent: { copies: "six_inputs", destination: "my_workspace" },
    ...(basedOn ? { basedOn } : {}),
  });
}
/** That body as it is sent. */
export const saveRunBody = (inputs: SixInputs, basedOn?: BasedOn) => JSON.stringify(saveRunRequest(inputs, basedOn).data);

/**
 * Saves a run, or a new version when `basedOn` names the latest one. `consented` must be the state of the tick on
 * screen: without it nothing is sent. The result is "ok" only with a record whose inputs equal the ones sent.
 */
export async function saveRun(
  inputs: SixInputs, consented: boolean, basedOn: BasedOn | undefined,
  keys: PersonalKeys = personalKeys(), fetcher: Fetcher, signal?: AbortSignal,
): Promise<Outcome<RunVersionView>> {
  if (!consented) return { kind: "refused", status: 0, code: "consent_required", reason: "Tick the box to confirm the copy. Nothing was sent and nothing was saved." };
  const request = saveRunRequest(inputs, basedOn);
  if (!request.success) return { kind: "refused", status: 0, code: "inputs_out_of_range", reason: "These inputs are outside what My workspace accepts. Nothing was sent and nothing was saved." };
  const outcome = await post("/runs", request.data, RunVersionView, keys, fetcher, signal);
  if (outcome.kind !== "ok") return outcome;
  const record = outcome.data;
  const same = INPUT_IDS.every((id) => record.inputs[id] === request.data.inputs[id]);
  const follows = basedOn ? record.displayId === basedOn.runId && record.previousVersion === basedOn.version : record.version === 1;
  if (!same || !follows) return { kind: "unconfirmed", status: 200, reason: "The service returned a record that does not match what this page sent, so this page does not call it saved. Open My workspace to check." };
  return outcome;
}

/** Said once the answer to a save was lost: that save may have been stored. */
export const SAVE_UNSURE = "Your last save was not confirmed, so it may already be there.";
/** The words of a save that did not go through. After a lost answer (`unsure`) none of them says that nothing was saved. */
export function saveProblem(reason: string, unsure: boolean): string {
  const rest = reason.replace(/ ?\bNothing (?:new )?was [^.]*\./, "").trim();
  return unsure && rest !== reason ? `${rest} ${SAVE_UNSURE}`.trim() : reason;
}

// ---------- Addresses ----------

export function signInHref(step: "save" | null) {
  return `/sign-in?next=${encodeURIComponent(step ? `${PERSONAL_ROUTE}?step=${step}` : PERSONAL_ROUTE)}`;
}
export const runHref = (runId: string, version: number) => `${PERSONAL_ROUTE}?run=${encodeURIComponent(runId)}&v=${version}`;

/** The run and version an address names, or null when it names none that could exist. Nothing is typed by hand. */
export function addressedRun(run: string | undefined, version: string | undefined): { runId: string; version: number | null } | null {
  if (run === undefined || !RunId.safeParse(run).success) return null;
  if (version === undefined) return { runId: run, version: null };
  return /^[1-9][0-9]{0,6}$/.test(version) ? { runId: run, version: Number(version) } : null;
}

// ---------- Words and figures (rounded only here, at display) ----------

export const INPUT_LABELS: Record<(typeof INPUT_IDS)[number], { name: string; unit: "USD" | "USD/month" | "%/month" | "% of revenue" }> = {
  "A-01": { name: "Opening cash", unit: "USD" },
  "A-02": { name: "Revenue, first month", unit: "USD/month" },
  "A-03": { name: "Revenue growth", unit: "%/month" },
  "A-04": { name: "Gross margin", unit: "% of revenue" },
  "A-05": { name: "Operating expenses, first month", unit: "USD/month" },
  "A-06": { name: "Expense growth", unit: "%/month" },
};

/** "$378,073" and "−$324,280": whole dollars, with a real minus sign. */
export function usdAmount(value: number) {
  const rounded = Math.round(value);
  return `${rounded < 0 ? "\u2212" : ""}$${Math.abs(rounded).toLocaleString("en-US")}`;
}

/** The value with its unit, exactly as stored: "$5,400,000", "4% a month", "72% of revenue". */
export function inputText(id: (typeof INPUT_IDS)[number], value: number) {
  const { unit } = INPUT_LABELS[id];
  if (unit === "%/month") return `${Number((value * 100).toPrecision(12))}% a month`;
  if (unit === "% of revenue") return `${Number((value * 100).toPrecision(12))}% of revenue`;
  const amount = `${value < 0 ? "\u2212" : ""}$${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 20 })}`;
  return unit === "USD/month" ? `${amount} a month` : amount;
}

export const inputRows = (inputs: SixInputs) => INPUT_IDS.map((id) => ({ id, name: INPUT_LABELS[id].name, text: inputText(id, inputs[id]) }));

type Runway = Pick<RunSummary, "runwayMonths" | "firstNegativeLabel" | "closingCash">;

/** "22 months" or "24+ months". "24+" means no month-end below zero inside the 24 months. */
export function runwayText(runwayMonths: number | null) {
  return runwayMonths === null ? `${HORIZON_MONTHS}+ months` : `${runwayMonths} ${runwayMonths === 1 ? "month" : "months"}`;
}
export const firstNegativeText = (label: string | null) => label ?? "None in the 24 months";

/** Whether two results read the same at display: same runway, same first month below zero, same whole-dollar closing cash. */
export function sameResult(a: Runway, b: Runway) {
  return a.runwayMonths === b.runwayMonths && a.firstNegativeLabel === b.firstNegativeLabel && Math.round(a.closingCash) === Math.round(b.closingCash);
}

/** The server's time for a save, in UTC so two people read the same date: "25 Dec 2026, 09:30 UTC". */
export function savedAtText(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "an unknown time";
  const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `${date}, ${time} UTC`;
}

export const savedLabel = (record: Pick<RunVersionView, "displayId" | "version">) => `Saved to My workspace · ${record.displayId} v${record.version}`;

/** What changed between two versions of one run: the inputs that differ, and the two results. */
export function versionDifference(earlier: RunVersionView, later: RunVersionView) {
  return {
    inputs: INPUT_IDS.filter((id) => earlier.inputs[id] !== later.inputs[id])
      .map((id) => ({ id, name: INPUT_LABELS[id].name, earlier: inputText(id, earlier.inputs[id]), later: inputText(id, later.inputs[id]) })),
    closingChange: later.summary.closingCash - earlier.summary.closingCash,
  };
}

/** The four labels, kept apart. None of them is a pass. */
export const RUN_LABELS: readonly { label: string; value: string; detail: string }[] = [
  { label: "Data origin", value: "Synthetic", detail: "Six example inputs typed by you. Synthetic data only." },
  { label: "Computation", value: `${PERSONAL_ENGINE} · recalculated by the server`, detail: "The six-input demo example. It is not the research model and carries no research pass." },
  { label: "Verification", value: "Not reviewed", detail: "Nobody has reviewed this run. No proof is attached." },
  { label: "Financial environment", value: "Example only", detail: "No money, order or payment is involved." },
];
