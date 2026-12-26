// #1543: what the model-use screen reads from and sends to the register API (platform/docs/model-use-register.md). The
// register decides every status and refusal. This file checks the shape of its answers and puts its codes into sentences.
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { failureFor, type Failure } from "./project-model-registry.ts";

const Time = z.iso.datetime();
const Status = z.enum(["active", "pending_validation", "suspended", "upstream_unavailable"]);
const Claim = z.enum(["arithmetic", "predictive", "diagnostic"]);
const Finding = z.object({ outcome: z.string(), reason: z.string(), metricId: z.string().optional(), observed: z.string().optional(), limit: z.string().optional(),
  interval: z.tuple([z.string(), z.string()]).nullish(), operator: z.string().optional(), unit: z.string().optional(), sourceId: z.string().optional() });
type Finding = z.infer<typeof Finding>;
const Observation = z.object({ observationId: z.uuid(), outcome: z.string(), recordedBy: z.uuid(), createdAt: Time, findings: z.array(Finding),
  observation: z.object({ window: z.object({ from: Time, to: Time }), sampleSize: z.number(), labelCount: z.number() }) });
const Event = z.object({ eventId: z.uuid(), sequence: z.number().int(), kind: z.string(), caseId: z.uuid().nullable(), actorId: z.uuid().nullable(),
  observationId: z.uuid().nullable(), body: z.record(z.string(), z.unknown()), createdAt: Time });
export type UseEvent = z.infer<typeof Event>;
const Statement = z.object({ id: z.string(), statement: z.string() });
const Release = z.object({ releaseId: z.uuid(), receiptId: z.string(), scheduledFor: Time, status: z.enum(["scheduled", "released", "invalidated"]), decidedAt: Time.nullable() });
const Detail = z.object({
  record: z.object({ approvedUses: z.array(z.string()).min(1), materiality: z.object({ level: z.string(), rationale: z.string() }), restrictions: z.array(Statement),
    decisionOwner: z.uuid(), developer: z.uuid(), validator: z.uuid(), exceptions: z.array(Statement.extend({ approvedBy: z.uuid(), expiresAt: Time })),
    dependencies: z.object({ upstreamUseIds: z.array(z.uuid()), downstream: z.array(z.object({ kind: z.string(), reference: z.string() })) }), fallbackUseId: z.uuid().nullable() }),
  registeredBy: z.uuid(), registeredAt: Time, validatedBy: z.uuid().nullable(), validatedAt: Time.nullable(), nextReviewAt: Time.nullable(), reviewOverdue: z.boolean(),
  thresholds: z.object({ setVersion: z.number(), recordDigest: z.string(), registeredAt: Time }),
  observations: z.array(Observation), history: z.array(Event), releases: z.array(Release),
});
type Detail = z.infer<typeof Detail>;
const Summary = z.object({ useId: z.uuid(), versionId: Id, modelClass: z.string(), claim: Claim, status: Status, outOfScopeFlags: z.number().int(), evidenceExpiresAt: Time.nullable() });
export type UseSummary = z.infer<typeof Summary>;
export const Uses = z.object({ uses: z.array(Summary) });
export const Use = Summary.extend({ detail: Detail.nullable() });
export type Use = z.infer<typeof Use>;

const Shown = { claim: z.string().min(1), valueKind: z.enum(["estimated", "calculated", "generated"]),
  provenance: z.object({ useId: z.uuid(), projectId: Id, versionId: z.string(), validatedAt: Time, evidenceExpiresAt: Time, releasedAt: Time, receiptId: z.string(), artifactSha256: z.string(), dissentCount: z.number().int() }) };
/** Strict, so an answer that withholds a result and still carries one is refused as a whole. */
export const Presented = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("current"), ...Shown }),
  z.strictObject({ status: z.literal("fallback"), reason: z.string(), replacedUseId: z.uuid(), ...Shown }),
  z.strictObject({ status: z.literal("withheld"), reason: z.string() }),
  z.strictObject({ status: z.literal("out_of_scope"), flagId: z.uuid() }),
]);
export type Presented = z.infer<typeof Presented>;

export type Problem = { kind: Failure } | { kind: "refused"; code: string; text: string };
export type Answer<T> = { kind: "ok"; data: T } | Problem;

/** Every refusal a step on this screen can meet: what is wrong, then what to do. */
export const REASONS: Record<string, string> = {
  named_validator_required: "Only the validator named in this use can approve it. Ask that person.",
  reinstatement_required: "This use is suspended, so approving it is not enough. Follow the steps under “Open case” to reinstate it.",
  version_suspended: "Another use of this model version is suspended. That use has to be reinstated first.",
  upstream_unavailable: "A use this one depends on is not active. That use has to be active first.",
  validity_dates_invalid: "Both dates must be in the future, and the next review cannot be later than the day the evidence expires. Change the dates and send again.",
  evidence_inconclusive: "The latest observation does not settle whether every threshold is met. Record a new one, then try again.",
  evidence_insufficient_sample: "The latest observation has too few rows or outcomes. Record a new one with more data, then try again.",
  evidence_labels_absent: "The latest observation has no outcomes to compare with yet. Record a new one when they arrive.",
  evidence_stale_inputs: "The latest observation used data that is too old. Refresh the source, then record a new one.",
  evidence_revised_inputs: "A data source changed after this use was registered. Record a remediation that accepts the change, or restore the source, then record a new observation.",
  evidence_deteriorated: "The latest observation is beyond a limit. Fix the cause, then record a new observation.",
  evidence_superseded: "Someone recorded a newer observation. Read it below before you decide.",
  evidence_already_used: "This observation already supported a decision. Record a new one first.",
  activation_unavailable: "The model version has no active activation. An administrator has to activate it first.",
  use_outside_activation: "The model version is no longer activated for every purpose of this use. An administrator has to activate it for them first.",
  use_not_validated: "Nobody has approved this use yet, so there is nothing to suspend.",
  use_not_suspended: "This use is not suspended now, so there is nothing to fix or reinstate.",
  source_not_registered: "One of those data sources does not belong to this use. Check the open case and send again.",
  remediation_required: "No remediation has been recorded since the last fault. Record one first.",
  new_evidence_required: "The observation must be made after the remediation and cover a period that ends after the fault. Record a new one first.",
  separate_validator_required: "You took part in this use, so someone else has to reinstate it.",
  origin_case_open: "This use was suspended because of another one. That use has to be reinstated first.",
  invalid_model_use_request: "Some entries are missing or not accepted. Check them and send again.",
  model_use_request_too_large: "That text is too long. Shorten it and send again.",
};
export const reasonText = (code: string) => REASONS[code] ?? `The register refused this step (${code}). Nothing was recorded. Ask the project administrator what the code means.`;

async function call<T>(project: string, path: string, schema: z.ZodType<T>, signal: AbortSignal, body?: unknown, fetcher: typeof fetch = fetch): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetcher(`/api/control/v1/projects/${encodeURIComponent(project)}/model-uses${path}`, { cache: "no-store", signal,
      ...(body === undefined ? { headers: { accept: "application/json" } } : { method: "POST", body: JSON.stringify(body), headers: { accept: "application/json", "Content-Type": "application/json" } }) });
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "unavailable" };
  }
  const answer: unknown = await response.json().catch(() => undefined);
  signal.throwIfAborted();
  if (response.ok) { const parsed = schema.safeParse(answer); return parsed.success ? { kind: "ok", data: parsed.data } : { kind: "malformed" }; }
  const refusal = z.object({ error: z.string(), reason: z.string().optional() }).safeParse(answer);
  if ([400, 409, 413].includes(response.status) && refusal.success) { const code = refusal.data.reason ?? refusal.data.error; return { kind: "refused", code, text: reasonText(code) }; }
  return { kind: failureFor(response.status) };
}

export const listUses = (project: string, signal: AbortSignal, fetcher?: typeof fetch) => call(project, "", Uses, signal, undefined, fetcher);
const same = (answer: Answer<Use>, useId: string): Answer<Use> => answer.kind === "ok" && answer.data.useId !== useId ? { kind: "malformed" } : answer;
export const openUse = async (project: string, useId: string, signal: AbortSignal, fetcher?: typeof fetch) => same(await call(project, `/${useId}`, Use, signal, undefined, fetcher), useId);

export type Step = "validate" | "suspend" | "remediate" | "reinstate" | "object";
const PATHS: Record<Step, string> = { validate: "validations", suspend: "suspensions", remediate: "remediations", reinstate: "reinstatements", object: "dissents" };
export const takeStep = async (project: string, useId: string, step: Step, body: unknown, signal: AbortSignal, fetcher?: typeof fetch) =>
  same(await call(project, `/${useId}/${PATHS[step]}`, Use, signal, body, fetcher), useId);

const VALUE_KIND = { arithmetic: "calculated", predictive: "estimated", diagnostic: "generated" } as const;
/** The result one purpose may see now. One that names another project, the wrong use or the wrong kind of value is not shown. */
export async function present(project: string, use: UseSummary, requestedUse: string, signal: AbortSignal, fetcher?: typeof fetch): Promise<Answer<Presented>> {
  const answer = await call(project, `/${use.useId}/presentations`, Presented, signal, { requestedUse }, fetcher);
  if (answer.kind !== "ok" || answer.data.status === "withheld" || answer.data.status === "out_of_scope") return answer;
  const { data } = answer, own = data.provenance.useId === use.useId;
  const traced = data.status === "current" ? own : !own && data.replacedUseId === use.useId;
  return traced && data.provenance.projectId === project && data.valueKind === VALUE_KIND[use.claim] ? answer : { kind: "malformed" };
}

export const STATUS_LABEL: Record<z.infer<typeof Status>, string> = { active: "Active", pending_validation: "Waiting for validation", suspended: "Suspended", upstream_unavailable: "A use it depends on is not active" };
export const CLAIM_LABEL: Record<z.infer<typeof Claim>, string> = { arithmetic: "Arithmetic", predictive: "Prediction", diagnostic: "Diagnostic" };
export const words = (code: string) => code.replaceAll("_", " ").replace(/^./, first => first.toUpperCase());
export const utc = (text: string) => text.replace("T", " ").replace(/:\d\d(\.\d+)?Z$/, " UTC");

const DAY = 86_400_000;
export const SOON_DAYS = 14;
/** What a use needs from a person, most urgent first. 5 means nothing. A missed review reaches the list as a suspension. */
export function attention(use: UseSummary, now = Date.now()): { rank: number; note: string } {
  const left = use.evidenceExpiresAt === null ? Infinity : Date.parse(use.evidenceExpiresAt) - now;
  const evidence = left <= 0 ? "Its evidence has expired." : left <= SOON_DAYS * DAY ? `Its evidence expires on ${utc(use.evidenceExpiresAt!)}.` : "";
  if (use.status === "suspended") return { rank: 0, note: evidence };
  if (use.status === "upstream_unavailable") return { rank: 1, note: evidence };
  if (evidence) return { rank: left <= 0 ? 2 : 3, note: evidence };
  return use.status === "pending_validation" ? { rank: 4, note: "" } : { rank: 5, note: "" };
}
export const byAttention = (uses: UseSummary[], now = Date.now()) => uses.map(use => ({ use, ...attention(use, now) }))
  .sort((a, b) => a.rank - b.rank || (a.use.evidenceExpiresAt ?? "9").localeCompare(b.use.evidenceExpiresAt ?? "9") || a.use.versionId.localeCompare(b.use.versionId));

const Triggers = z.array(z.object({ kind: z.string(), detail: z.record(z.string(), z.unknown()) }));
export type Trigger = z.infer<typeof Triggers>[number];
export const triggersOf = (event: UseEvent): Trigger[] => Triggers.safeParse(event.body.triggers).data ?? [];
const about = (row: Partial<Finding>) => `${row.metricId} was ${row.observed} ${row.unit}${row.interval ? ` (${row.interval[0]} to ${row.interval[1]})` : ""}; the limit is ${row.operator === "at_least" ? "at least" : "at most"} ${row.limit}`;
export function causeText({ kind, detail }: Trigger): string {
  const value = (name: string) => String(detail[name] ?? "unknown"), at = (name: string) => utc(value(name));
  switch (kind) {
    case "labels_delayed": return `Outcomes to compare with were due by ${at("dueAt")} and have not arrived.`;
    case "distribution_shift": return `The data moved away from the baseline: ${about(detail)}.`;
    case "loss_limit_breached": return `A loss limit was breached: ${about(detail)}.`;
    case "deterioration": return `Performance is beyond its limit: ${about(detail)}.`;
    case "revised_feed": return `The data source ${value("sourceId")} changed after this use was registered.`;
    case "stale_inputs": return `The data source ${value("sourceId")} was too old: last updated ${at("asOf")}, and the limit is ${value("maxAgeHours")} hours.`;
    case "evidence_expired": return `The evidence expired on ${at("expiredAt")}.`;
    case "review_missed": return `The review due on ${at("dueAt")} was missed.`;
    case "exception_expired": return `The exception ${value("exceptionId")} expired on ${at("expiredAt")}.`;
    case "activation_inactive": return "The model version is no longer activated.";
    case "manual": return `A person suspended it: ${value("reason")}`;
    default: return `${words(kind)}.`;
  }
}
const FINDINGS: Record<string, string> = { source_not_observed: "was not read", baseline_period_revised: "changed after registration", source_older_than_threshold: "was too old", source_not_registered: "is not registered for this use" };
export function findingText(row: Finding): string {
  if (row.sourceId) return `Source ${row.sourceId} ${FINDINGS[row.reason] ?? words(row.reason).toLowerCase()}`;
  if (row.metricId) return row.observed === undefined ? `${row.metricId}: ${row.reason === "metric_missing" ? "not measured" : words(row.reason).toLowerCase()}` : about(row);
  return words(row.reason);
}

/** The newest suspension that no reinstatement has closed, with everything recorded under it. */
export function openCase({ history }: Detail) {
  const start = history.filter(event => event.kind === "suspended").at(-1);
  if (!start || history.some(event => event.kind === "reinstated" && event.caseId === start.eventId)) return null;
  const events = history.filter(event => event.caseId === start.eventId), faults = events.filter(event => ["suspended", "trigger_added"].includes(event.kind));
  return { start, faults, remediations: events.filter(event => event.kind === "remediated"), lastFault: faults.at(-1)!, relation: String(start.body.relation ?? "origin"), originUseId: String(start.body.originUseId ?? "") };
}

/** met is null when this use alone cannot tell. */
type Need = { text: string; met: boolean | null };
const CHANGES = ["owner", "admin", "analyst", "developer"], DECIDES = [...CHANGES, "reviewer"];
/**
 * What this person can try now, and what a suspended or unapproved use still needs. It only saves a pointless click: the
 * register checks the project permission and every rule again.
 */
export function nextSteps(use: Use, userId: string, roles: string[]): { steps: Step[]; needs: Need[]; evidenceId: string | null } {
  const { detail } = use;
  if (!detail) return { steps: [], needs: [], evidenceId: null };
  const may = (allowed: string[]) => roles.some(role => allowed.includes(role)), steps: Step[] = [], { record } = detail;
  const newest = [...detail.observations].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).at(-1), current = openCase(detail);
  const sound = newest?.outcome === "within_thresholds" && !detail.history.some(event => ["validated", "reinstated"].includes(event.kind) && event.observationId === newest.observationId);
  const needs: Need[] = [];
  if (current) {
    const fix = current.remediations.at(-1), fixed = !!fix && fix.sequence > current.lastFault.sequence;
    const proven = fixed && sound && Date.parse(newest.createdAt) > Date.parse(fix.createdAt) && Date.parse(newest.observation.window.to) > Date.parse(current.lastFault.createdAt);
    const involved = [record.developer, record.decisionOwner, detail.registeredBy, record.validator, newest?.recordedBy, ...current.remediations.map(event => event.actorId)];
    if (current.relation !== "origin") needs.push({ text: "The use where the fault was found is reinstated first.", met: null });
    needs.push({ text: "A remediation is recorded after the last fault.", met: fixed }, { text: "A new observation, made after the remediation, is within every threshold.", met: proven },
      { text: "Someone who took no part in this use, the remediation or the new evidence reinstates it.", met: false });
    if (may(CHANGES)) steps.push("remediate");
    if (proven && may(DECIDES) && !involved.includes(userId)) steps.push("reinstate");
  } else {
    if (use.status === "pending_validation") needs.push({ text: "The newest observation is within every threshold.", met: sound }, { text: record.validator === userId ? "You approve it, as the named validator." : "The named validator approves it.", met: false });
    if (use.status === "active" && attention(use).rank < 5) needs.push({ text: "Before the evidence expires, a new observation is within every threshold.", met: sound }, { text: "The named validator approves the use again.", met: false });
    if (sound && use.status !== "upstream_unavailable" && record.validator === userId && may(DECIDES)) steps.push("validate");
    if (detail.validatedAt && may(CHANGES)) steps.push("suspend");
  }
  if (roles.some(role => role !== "support")) steps.push("object");
  return { steps, needs, evidenceId: newest?.observationId ?? null };
}

const EVENTS: Record<Step, string[]> = { validate: ["validated"], suspend: ["suspended", "trigger_added"], remediate: ["remediated"], reinstate: ["reinstated"], object: ["dissent"] };
/** A step whose answer has not been seen. `after` is the last history entry known when it was sent. */
export type Sent = { of: string; step: Step; text: string; after: number };
/** Whether the use, read again, shows that the step was recorded after all. */
export const wasRecorded = (sent: Sent, use: Use, userId: string) => !!use.detail?.history.some(event => event.sequence > sent.after && event.actorId === userId && EVENTS[sent.step].includes(event.kind) &&
  (sent.step === "suspend" ? triggersOf(event).some(trigger => trigger.detail.reason === sent.text) : event.body.statement === sent.text));
