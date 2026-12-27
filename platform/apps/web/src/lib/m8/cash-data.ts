import { z } from "zod";
import { cashAmountMinor, cashAmountText } from "./authorized-cash.ts";

// Read projection of the owner's cash data routes (#1536, #1537). The owner checks the files, the people and the model; the browser displays them.
const terms = { currency: z.string(), minorDigits: z.number().int(), snapshotIds: z.array(z.string()) };
const assumptions = z.object({ monthlyReceiptsMinor: z.string(), monthlyPaymentsMinor: z.string(), growthPpm: z.number(), collectionDelayDays: z.number() }).partial();
export type Assumptions = z.infer<typeof assumptions>;
const policy = z.object({ id: z.string(), ...terms, status: z.enum(["in_force", "ended", "data_not_permitted"]), results: z.number().int(), readableResults: z.number().int() });
const scenario = z.object({ id: z.string(), name: z.string(), assumptions: assumptions.nullable(), policy: policy.nullable() });
export type Scenario = z.infer<typeof scenario>;
const model = z.object({ id: z.string(), name: z.string(), version: z.number().int(), scenarios: z.array(scenario) });
export type Model = z.infer<typeof model>;
const file = z.object({ snapshotId: z.string(), datasetId: z.string(), datasetName: z.string(), asOf: z.string(), sentBy: z.string().nullable(), currencies: z.array(z.string()).nullable(), usable: z.boolean(), refusal: z.string().nullable() });
export type DataFile = z.infer<typeof file>;
const request = z.object({ id: z.string(), status: z.enum(["waiting", "approved", "declined", "lapsed"]), requestedBy: z.string(), requestedAt: z.string(), lapsesAt: z.string(), modelId: z.string(), modelVersion: z.number().int(), scenarioIds: z.array(z.string()),
  currency: z.string(), snapshotIds: z.array(z.string()), reason: z.string(), subjectDigest: z.string().nullable(), refusal: z.string().nullable(), decision: z.object({ by: z.string(), at: z.string(), reason: z.string() }).nullable() });
export type DataRequest = z.infer<typeof request>;
export const cashDataResponse = z.object({ projectId: z.string(), readerId: z.string(), models: z.array(model), files: z.array(file), requests: z.array(request),
  ended: z.array(z.object({ policyId: z.string(), scenarioId: z.string(), reason: z.string(), by: z.string(), at: z.string() })),
  may: z.object({ ask: z.boolean(), decide: z.boolean(), end: z.boolean(), calculate: z.boolean() }) });
export type CashData = z.infer<typeof cashDataResponse>;

export const POLICY_STATE = { in_force: "May be used", ended: "Ended", data_not_permitted: "Stopped: a file may not be used now" } as const;
export const REQUEST_STATE = { waiting: "Waiting for a decision", approved: "Allowed", declined: "Declined", lapsed: "Lapsed without a decision" } as const;

export const fileLabel = (files: DataFile[], id: string) => { const found = files.find(row => row.snapshotId === id); return found ? `${found.datasetName}, as of ${found.asOf.slice(0, 10)} (${id.slice(-8)})` : `A file you may not see (${id.slice(-8)})`; };

/** What an approval changes for each scenario, in words. */
export function effect(view: CashData, asked: DataRequest) {
  const scenarios = view.models.find(row => row.id === asked.modelId)?.scenarios ?? [];
  return asked.scenarioIds.map(id => {
    const found = scenarios.find(row => row.id === id), name = found?.name ?? id, now = found?.policy;
    if (!now || now.status === "ended") return `${name}: calculations become possible.`;
    const same = [...now.snapshotIds].sort().join() === [...asked.snapshotIds].sort().join();
    return same && now.currency === asked.currency ? `${name}: nothing changes.`
      : `${name}: new calculations use these files instead. ${now.results ? "Earlier results stay readable while their own files are still permitted." : "There are no earlier results."}`;
  });
}

type Entries = Record<"startMonth" | "months" | "opening" | "threshold" | "receipts" | "payments" | "growth" | "delay", string>;
const percent = (ppm: number) => { const text = (Math.abs(ppm) / 10_000).toFixed(4).replace(/\.?0+$/, ""); return ppm < 0 ? `-${text}` : text; };
/** Entries for a new calculation. A recorded assumption fills its field, which then cannot be changed: the owner refuses another value. */
export function startEntries(recorded: Assumptions | null, digits: number, today: Date): Entries {
  const next = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)).toISOString().slice(0, 7), money = (minor?: string) => minor === undefined ? "" : cashAmountText(minor, digits);
  return { startMonth: next, months: "12", opening: "", threshold: "", receipts: money(recorded?.monthlyReceiptsMinor), payments: money(recorded?.monthlyPaymentsMinor),
    growth: recorded?.growthPpm === undefined ? "0" : percent(recorded.growthPpm), delay: String(recorded?.collectionDelayDays ?? 0) };
}
/** The exact input the owner calculates with. Throws one plain sentence when an entry cannot be used. */
export function cashInput(entries: Entries, currency: string, digits: number) {
  const whole = (text: string, name: string, low: number, high: number) => { const value = /^\d+$/.test(text.trim()) ? Number(text) : NaN; if (!(value >= low && value <= high)) throw new Error(`${name} has to be a whole number from ${low} to ${high}.`); return value; };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(entries.startMonth)) throw new Error("Choose the first month as year and month, such as 2027-01.");
  const growth = /^(-?)(\d{1,3})(?:\.(\d{1,4}))?$/.exec(entries.growth.trim()), ppm = growth ? Number(growth[2]) * 10_000 + Number((growth[3] ?? "").padEnd(4, "0")) : NaN;
  if (!growth || ppm > 1_000_000) throw new Error("Growth has to be a percentage from -100 to 100 with at most four decimals.");
  const money = (text: string, name: string) => { try { return String(cashAmountMinor(text, digits)); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : "not a valid amount"}`); } };
  return { currency, minorDigits: digits, startDate: `${entries.startMonth}-01`, horizonMonths: whole(entries.months, "The number of months", 1, 120), openingCashMinor: money(entries.opening, "Cash at the start"), thresholdMinor: money(entries.threshold, "Lowest cash you accept"),
    monthlyReceiptsMinor: money(entries.receipts, "Money in each month"), monthlyPaymentsMinor: money(entries.payments, "Money out each month"), growthPpm: growth[1] && ppm ? -ppm : ppm, collectionDelayDays: whole(entries.delay, "Days until customers pay", 0, 3660), events: [] };
}

const REASONS: Record<string, string> = {
  control_api_unavailable: "The service cannot be reached. Nothing is lost: try again.", cash_data_unavailable: "This is not available on this service now.", verified_identity_required: "Sign in first.", unauthorized: "Sign in first.",
  not_found: "It does not exist, or you may not see it.", membership_required: "You are not a member of this organization.", permission_denied: "You do not have permission for this.", invalid_cash_data_request: "Something in the form is missing or not valid. Nothing was recorded.",
  idempotency_conflict: "This was already sent with other entries. Read the page again.", cash_data_request_too_large: "That is too large to send.",
  cash_data_ask_permission_required: "You need permission to change models in this project to ask for this.", cash_data_review_permission_required: "Someone with permission to review results has to decide.", cash_data_end_permission_required: "You do not have permission to end this.",
  cash_data_own_request: "You asked for this, so someone else has to decide.", cash_data_own_file: "You sent one of these files, so someone else has to decide.",
  cash_data_model_unavailable: "This model has no calculation that was admitted for this project.", cash_data_model_changed: "The model has a newer version. Ask again for that version.", cash_data_scenario_unknown: "One of these scenarios no longer exists.",
  cash_data_file_unknown: "One of these files is not in this project.", cash_data_file_not_permitted: "One of these files may not be used now. It was withdrawn, or its permission ended.", cash_data_currency_not_in_file: "One of these files has no amounts in this currency.",
  cash_data_already_allowed: "These scenarios may already use exactly these files.", cash_data_request_waiting: "Another request for one of these scenarios is waiting for a decision.", cash_data_request_decided: "Someone has already decided this.", cash_data_request_lapsed: "Nobody decided within seven days. Ask again.",
  cash_data_changed: "Something changed after you opened this. Read it again before you decide.", cash_data_requester_not_permitted: "The person who asked may no longer ask for this. Decline it.", cash_data_already_ended: "This was already ended.",
  cash_use_not_authorized: "The model may not use these files now. Read the page again.", cash_dataset_rights_unavailable: "A file behind this model may not be used now.", cash_project_permission_required: "You do not have permission to calculate in this project.",
  cash_registry_version_unavailable: "No calculation is admitted for this version of the model.", current_model_snapshot_required: "The model changed. Read the page again.", idempotency_in_progress: "The same calculation is still running. Try again shortly.",
};
export const explain = (code: string) => REASONS[code] ?? `The service answered “${code}”.`;
const ACTION = /^cash_data_(ask_permission_required|review_permission_required|end_permission_required|own_request|own_file)$|^cash_/;
export const endsReading = (status: number, code: string, reading: boolean) => status === 401 || (reading && [403, 404, 503].includes(status)) || (!reading && (status === 404 || status === 403 && !ACTION.test(code)));
