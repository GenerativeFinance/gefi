/** The control register page's contract with the owner API (#1555). It shows reviewers' records and adds no judgement or score of its own. */
import { Digest } from "@gefi/schemas/domain/common";
import { Control, Obligation } from "@gefi/schemas/domain/control-register";
import { z } from "zod";
import { sha256Hex } from "./authorized-cash";

const Day = z.iso.date();
const State = z.object({ controlId: z.string(), ownerId: z.string(), state: z.enum(["supported", "failed", "excepted", "unresolved"]), gaps: z.array(z.string()) });
const Row = z.object({ obligationId: z.string(), entityId: z.string(), framework: z.string(), version: z.string(), controls: z.array(State),
  status: z.enum(["excluded", "applicability_open", "not_yet_effective", "no_control", "evidence_complete", "gap"]) });
const Step = z.object({ kind: z.string(), on: Day, actorId: z.string(), interimLimit: z.string().optional(), evidenceSha256: Digest.optional(), result: z.string().optional(), rationale: z.string().optional() });
const Case = z.object({ id: z.string(), controlId: z.string(), materiality: z.enum(["high", "medium", "low"]), ownerId: z.string(), dueOn: Day, state: z.enum(["open", "contained", "remediated", "retested", "closed"]), overdue: z.boolean(), events: z.array(Step) });
const Request = z.object({ id: z.string(), controlId: z.string(), evidenceId: z.string(), assigneeId: z.uuid(), dueOn: Day, note: z.string(), askedBy: z.uuid(), at: z.iso.datetime(), answer: z.object({ version: z.string(), by: z.uuid(), on: Day }).nullable(), endReason: z.string().nullable(), assigneeMayAnswer: z.boolean(),
  state: z.enum(["open", "overdue", "answered", "answered_late", "withdrawn", "not_needed", "asked_again"]) });
const Filed = z.object({ controlId: z.string(), id: z.string(), version: z.string(), sha256: Digest, collectedOn: Day, validUntil: Day, recordedBy: z.uuid(), at: z.iso.datetime(), takenBack: z.object({ by: z.uuid(), at: z.iso.datetime(), reason: z.string() }).nullable() });
export const registerResponse = z.object({
  requests: z.array(Request), evidence: z.array(Filed), people: z.array(z.object({ userId: z.uuid(), name: z.string(), mayWrite: z.boolean() })).optional(),
  readerId: z.uuid(), may: z.object({ write: z.boolean(), review: z.boolean() }), projectId: z.string(), asOf: Day, obligations: z.array(Obligation), controls: z.array(Control), readers: z.array(z.object({ userId: z.uuid(), entityIds: z.array(z.string()) })).optional(),
  matrix: z.array(Row), unknownObligationIds: z.array(z.string()), acceptedExceptions: z.array(z.object({ controlId: z.string(), reason: z.string(), approverId: z.string(), expiresOn: Day })), cases: z.array(Case),
  decisions: z.array(z.object({ obligationId: z.string(), version: z.string(), applicability: z.enum(["in_scope", "excluded", "unknown"]), rationale: z.string().nullable(), decidedBy: z.uuid(), at: z.iso.datetime() })), limitations: z.array(z.string()),
});
export type Register = z.infer<typeof registerResponse>;
export type RegisterCase = Register["cases"][number];
export type EvidenceRequest = Register["requests"][number];
export type { Control, Obligation };
export const fileResponse = z.object({ bytes: z.string(), sha256: Digest, asOf: Day });
/** The bytes are the ones the service recorded, or the file is not saved. */
export const verifyRegisterFile = async (bytes: string, sha256: string) => await sha256Hex(new TextEncoder().encode(bytes).buffer as ArrayBuffer) === sha256;
export const trailResponse = z.array(z.object({ sequence: z.number().int(), kind: z.string(), subjectId: z.string(), outcome: z.string().nullable(), actorId: z.uuid(), sha256: Digest, at: z.iso.datetime(), contentKept: z.boolean() }));

export const APPLIES = { in_scope: "Applies", excluded: "Does not apply", unknown: "Not decided yet" } as const;
export const STATUS: Record<Register["matrix"][number]["status"], string> = { excluded: "Does not apply, with a recorded reason", applicability_open: "Someone has to decide whether it applies", not_yet_effective: "Not in force yet", no_control: "Nothing answers it yet", evidence_complete: "Evidence is on file and tested", gap: "Something is missing" };
export const CONTROL_STATE: Record<z.infer<typeof State>["state"], string> = { supported: "Evidence on file and test passed", failed: "The last test failed", excepted: "Runs under an exception for now", unresolved: "Not shown to work yet" };
export const CASE_STATE: Record<RegisterCase["state"], string> = { open: "Open", contained: "Contained", remediated: "Fixed, waiting for a new test", retested: "New test passed, waiting to be closed", closed: "Closed" };
export const STEP: Record<string, string> = { contain: "Contained", remediate: "Fixed", retest: "Tested again", close: "Closed", policy_revised: "Reopened, because the rule or the control changed" };
export const REQUEST_STATE: Record<EvidenceRequest["state"], string> = { open: "Waiting", overdue: "Overdue", answered: "Answered", answered_late: "Answered late", withdrawn: "Withdrawn", not_needed: "No longer needed", asked_again: "Asked again later" };
/** Waiting requests first, the reader's own before the others, the earliest day first. The rest follows, newest first. */
export function requestOrder(requests: readonly EvidenceRequest[], readerId: string) {
  const waits = (row: EvidenceRequest) => row.state === "open" || row.state === "overdue", key = (row: EvidenceRequest) => `${row.assigneeId === readerId ? 0 : 1}${row.dueOn}`;
  return { waiting: requests.filter(waits).sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0), past: requests.filter(row => !waits(row)).reverse() };
}
export const TRAIL: Record<string, string> = { obligation: "Obligation", control: "Control", evidence: "Evidence added", evidence_withdrawal: "Evidence taken back", test: "Test", exception: "Exception", case_step: "Case step", grant: "Reader", request: "Evidence request" };
const GAP: Record<string, string> = { evidence_missing: "Missing", evidence_expired: "Expired", test_overdue: "The test is overdue", test_not_done: "Not tested yet", test_in_future: "The test is dated later", test_failed: "The last test failed", exception_expired: "The exception has ended" };
/** "evidence_missing:limits" names the evidence it is about. */
export function gapText(gap: string) { const [name = "", about] = gap.split(":"), text = GAP[name] ?? name; return about ? `${text}: ${about}` : text; }

/** The next step of a case and whether this reader may be the one to take it. The service checks again, including past owners. */
export function nextStep(item: RegisterCase, { may, readerId }: Pick<Register, "may" | "readerId">): "contain" | "remediate" | "retest" | "close" | null {
  const mine = item.ownerId === readerId, fixer = [...item.events].reverse().find(event => event.kind === "remediate")?.actorId;
  if (item.state === "open" || item.state === "contained") return may.write && mine ? item.state === "open" ? "contain" : "remediate" : null;
  if (item.state === "remediated" || item.state === "retested") return may.review && !mine && fixer !== readerId ? item.state === "remediated" ? "retest" : "close" : null;
  return null;
}

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached. Look at the current state before you try again.", control_register_unavailable: "The register is not available on this service.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.", permission_denied: "You do not have permission for this.",
  not_found: "There is nothing here that you may see, or you do not have the access this needs.", invalid_control_request: "Something in the form is missing or not valid. Nothing was recorded.", control_request_too_large: "That is too large to send.", idempotency_key_required: "The page sent an incomplete request. Nothing was recorded.", idempotency_conflict: "This was already sent with other entries. Read the page again.",
  control_obligation_not_synthetic: "Only made-up obligations can be recorded for now: the framework starts with “synthetic-” or “fictional-”, and the reference is on a test address such as policy.example.", control_obligation_moved: "An obligation stays with its company or unit. Record a new one.", control_obligation_needs_new_version: "The wording changed, so give it a new version.", control_obligation_unknown: "That obligation is not on record.", obligation_unknown: "That obligation is not on record.",
  control_independence_required: "Someone who never owned this control has to do this, and nobody can let themselves in.", independence_required: "Someone other than the owner and the person who fixed it has to do this.", control_evidence_in_future: "That day is in the future.", control_evidence_not_requested: "This control does not ask for that evidence.", control_evidence_version_exists: "This version is already on file.", control_evidence_not_found: "That evidence is not on file.",
  control_case_open: "The case from the last test has to be closed first.", control_case_not_open: "There is no open case.", control_due_in_past: "The date has to be later.", control_unchanged: "Nothing would change.", control_owner_not_permitted: "The owner has to be able to record evidence in this project.", control_assignee_not_permitted: "This person cannot put evidence on file in this project.", control_request_open: "Someone is already asked for this evidence. Withdraw that request first.", control_request_not_open: "Nobody waits for this request any more. Read the page again.", control_reader_not_permitted: "This person has no access to the project.", control_entity_unknown: "No obligation names that company or unit.",
  control_date_in_future: "That day is in the future.", control_history_changed: "The stored history does not match its own record. Tell your administrator.", control_content_deleted: "The content was deleted after its retention period.", owner_required: "Only the owner of the control can do this.", no_failed_test: "There is no failed test.", identity_duplicate: "That name is already used.", event_out_of_order: "Something later is already recorded.", policy_unchanged: "Nothing would change.", not_allowed_from: "That does not fit where the case stands now. Read the page again.",
};
export const explainControl = (code: string) => REASONS[code] ?? (code.startsWith("not_allowed_from_") ? REASONS.not_allowed_from! : `The service answered “${code}”.`);
