import { z } from "zod";

// Read projection of the owner's dataset setup routes (#1536, #1537). The owner checks the people, the terms and the source; the browser displays them.
const terms = z.object({ version: z.number().int(), from: z.string(), permittedUses: z.array(z.string()), permittedOutputs: z.array(z.string()), expiresAt: z.string(), whenItEnds: z.string(), status: z.enum(["in_force", "ended", "expired"]) });
export type TermsView = z.infer<typeof terms>;
const dataset = z.object({ id: z.string(), name: z.string(), kind: z.enum(["ledger", "dated"]).nullable(), own: z.boolean(), createdAt: z.string(), terms: terms.nullable(), versions: z.number().int(), files: z.number().int(), mayChange: z.boolean() });
export type DatasetView = z.infer<typeof dataset>;
export const setupResponse = z.object({ projectId: z.string(), readerId: z.string(), datasets: z.array(dataset), senders: z.array(z.object({ userId: z.string(), until: z.string().nullable(), effective: z.boolean() })),
  people: z.array(z.object({ userId: z.string(), name: z.string() })).nullable(), allowed: z.object({ permittedUses: z.array(z.string()), permittedOutputs: z.array(z.string()) }).nullable(), may: z.object({ manage: z.boolean(), create: z.boolean() }) });
export type Setup = z.infer<typeof setupResponse>;
/** What the terms allow for each accepted file at one moment (#1537). */
export const usesResponse = z.object({ projectId: z.string(), datasetId: z.string(), decidedAt: z.string(), terms: z.object({ version: z.number().int(), sha256: z.string(), expiresAt: z.string() }).nullable(), askedOf: z.enum(["sender", "operator"]), more: z.boolean(),
  files: z.array(z.object({ snapshotId: z.string(), snapshotSha256: z.string(), asOf: z.string(), acceptedAt: z.string(), uses: z.array(z.object({ purpose: z.enum(["calculate", "test_models", "send_outside", "ai_service"]), allowed: z.boolean(), reasons: z.array(z.string()) })) })) });
export type Uses = z.infer<typeof usesResponse>;
export const PURPOSE = { calculate: "Calculate results and show them in this project", test_models: "Test models with it and show totals", send_outside: "Send figures to someone else, in a copy of a report or a funder's file", ai_service: "Give it to an AI service" } as const;
const STOPS: Record<string, string> = { terms_missing: "It has no terms.", terms_ended: "The permission was ended.", terms_expired: "The permission has expired.", terms_not_started: "The terms are not in force yet.", not_in_terms: "The terms do not include it.",
  source_forbids: "The source of the data does not allow it, so new terms would not help.", file_withdrawn: "The file was withdrawn.", file_not_accepted: "The file did not pass every check.", no_term_for_ai: "No terms can allow it yet.", no_ai_service_approved: "No AI service is approved." };
export const stops = (reasons: readonly string[]) => reasons.map(reason => STOPS[reason] ?? "The service refuses it.").join(" ");

export const KIND_LABEL = { ledger: "Ledger: invoices, payments, expenses and reversals", dated: "Dated values: figures with the day they were published" } as const;
export const TERMS_STATE = { in_force: "In force", ended: "Ended", expired: "Expired" } as const;
const WORDS: Record<string, string> = { derived_artifact: "Calculate results from it", evaluation: "Test models with it", aggregate_metrics: "Totals and averages", commitment: "A fingerprint that proves which data was used" };
export const wordsForUse = (use: string) => WORDS[use] ?? use.replaceAll("_", " ");
export const outputWords = (output: string) => output === "derived_artifact" ? "Calculated results" : wordsForUse(output);
/** The end of a day in UTC, which is how an expiry date is entered. Null when it is not a date. */
export function endOfDay(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const at = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== date ? null : new Date(at.getTime() + 86_400_000).toISOString();
}
/** The last whole day of an expiry in UTC, the opposite of `endOfDay`. */
export const lastDay = (instant: string) => new Date(Date.parse(instant) - 1).toISOString().slice(0, 10);

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached. Nothing is lost: try again.", dataset_setup_unavailable: "This is not available on this service now.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.",
  not_found: "It does not exist, or you may not see it.", membership_required: "You are not a member of this organization.", permission_denied: "You do not have permission for this.", invalid_dataset_setup_request: "Something in the form is missing or not valid. Nothing was recorded.",
  idempotency_conflict: "This was already sent with other entries. Read the page again.", dataset_setup_request_too_large: "That is too large to send.",
  dataset_setup_manager_required: "Only an owner or admin who manages this project can say who may send files.", dataset_setup_sender_required: "Only someone who may send files can do this. An owner or admin of the project can name you.",
  dataset_setup_sender_needs_write: "This person may not write data in this project. Change their access to the project first.", dataset_setup_exceeds_source: "These terms are wider than allowed for data your organization supplies.",
  dataset_setup_expiry_invalid: "Choose a last day in the future, at most five years from now.", dataset_setup_too_many: "This project has 100 datasets, which is the limit.", dataset_setup_name_taken: "A dataset with this name already exists in this project.",
  dataset_setup_other_provider: "Another provider supplies this dataset, so an operator sets its terms.", dataset_setup_terms_changed: "Someone changed these terms after you opened them. Read the page again.", dataset_setup_already_ended: "This permission was already ended.",
  dataset_setup_same_terms: "These are the terms that are already in force.", dataset_setup_source_withdrawn: "Files from your organization cannot be accepted now.",
};
export const explain = (code: string) => REASONS[code] ?? `The service answered “${code}”.`;
const ACTION = new Set(["dataset_setup_manager_required", "dataset_setup_sender_required", "dataset_setup_other_provider"]);
export const endsReading = (status: number, code: string, reading: boolean) => status === 401 || (reading && [403, 404, 503].includes(status)) || (!reading && (status === 404 || status === 403 && !ACTION.has(code)));
