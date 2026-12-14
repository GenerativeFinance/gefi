import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, Digest, Id, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

export const BREAKOUT_ALERT_ROLE = "breakout_alert_records";
export const BREAKOUT_PRODUCER_SHA256 = "a462cd09fab78f9b128fa0461e6ec95b4455bf9fb7875a77b5411730382c6202";
const format = "gfm53-alert-records-v1";
const date = z.iso.date();
const price = z.string().regex(/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/);
const bar = z.object({ date, high: price, low: price, close: price, volume: price }).strict();
const direction = z.enum(["up", "down"]);
const event = z.object({ eventDate: date, direction, levelPrice: price, closePrice: price,
  signalState: z.enum(["pending", "confirmed", "failed"]), stateObservedAt: date.nullable() }).passthrough();
const evaluation = z.object({ runId: Id, attemptId: Id, parentAttemptId: Id.nullable() }).strict();
const context = z.object({ instrument: z.string().min(1), currency: z.string().min(1),
  priceUnit: z.string().min(1), sourceVersion: z.string().min(1) }).strict();
const policy = z.object({ id: z.string().min(1), expiresAfterSessions: z.number().int().min(1).max(500),
  gapPolicy: z.literal("block_acceptance_if_required_session_missing"),
  acceptance: z.literal("confirmed_and_unexpired_and_complete_only"),
  meaning: z.literal("research_disposition_not_trading_authorization") }).strict();
const decision = z.object({ eventDate: date, direction, disposition: z.enum(["accepted", "dismissed"]),
  reason: z.string().min(1).max(1000).refine(v => v.trim().length > 0) }).strict();
const input = z.object({ bars: z.array(bar).min(3).max(5000), lookbackBars: z.number().int().min(2).max(500),
  confirmationBars: z.number().int().min(1).max(100), outcomeHorizonBars: z.number().int().min(1).max(500),
  asOfIndex: z.number().int().nonnegative().nullable(), requestedAssurance: z.literal("none"),
  priceAdjustmentPolicy: z.literal("single_instrument_or_caller_adjusted"),
  duplicatePolicy: z.literal("suppress_same_direction_while_unresolved"),
  minimumVolumeRatio: z.string().nullable(), costBpsRoundTrip: z.number().int().min(0).max(10000),
  volatilityRegimeUpperBounds: z.array(z.string()).max(8) }).strict();
const parameters = z.object({ scope: z.literal("synthetic_research_dispositions_not_execution"), input,
  context, policy, calendar: z.array(date).min(3).max(6000), decisions: z.array(decision).max(5000) }).strict();
const nativeOutput = z.object({ model: z.literal("GF-M53"), modelVersion: z.literal("breakout-1.0.0"),
  computationStatus: z.literal("computed"), configurationSha256: Digest, asOf: date,
  events: z.array(event).max(5000) }).passthrough();
const record = z.object({ recordId: Digest, occurrenceKey: Digest, eventDate: date, direction,
  levelPrice: price, closePrice: price, signalState: z.enum(["pending", "confirmed", "failed"]), stateObservedAt: date.nullable(),
  priorBars: z.array(bar), observation: bar, confirmationObservations: z.array(bar), expiresAt: date,
  missingSessions: z.array(date), expired: z.boolean(), availability: z.enum(["available", "pending", "failed", "expired", "data_gap"]),
  disposition: z.enum(["accepted", "dismissed"]), reason: z.string().min(1).max(1000) }).strict();
const artifact = z.object({ format: z.literal(format), scope: z.literal("synthetic_research_dispositions_not_execution"),
  model: z.literal("GF-M53"), modelVersion: z.literal("breakout-1.0.0"), configurationSha256: Digest,
  sourceSha256: Digest, outputSha256: Digest, evaluation, context, policy,
  calendar: z.array(date).min(3).max(6000), producerOutput: nativeOutput, records: z.array(record).max(5000) }).strict();
const envelope = z.object({ runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id, output: artifact }).strict();
const selection = z.object({ scope: Scope, resultId: Id, recordId: Digest }).strict();
export type BreakoutAlertSelection = z.infer<typeof selection>;
export type BreakoutAlertReadPorts = {
  // Trusted server-composed ports must enforce CURRENT access on every call.
  // Bind to existing evidence/run/artifact reads; never accept ports from HTTP.
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const hash = (value: unknown) => bytesDigest(new TextEncoder().encode(canonical(value)));
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (code: string): never => { throw new Error(`breakout_alert_${code}`); };
function exact(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 10n ** 12n + BigInt(fraction.padEnd(12, "0"));
}
const fixed = (v: bigint) => `${v / 10n ** 12n}.${(v % 10n ** 12n).toString().padStart(12, "0")}`;

/** Reconstruct only structural event evidence and review availability. Returns,
 * volatility classification and false-alarm scoring are NOT recomputed here. */
async function validate(payload: z.infer<typeof artifact>, params: z.infer<typeof parameters>) {
  const c = params.input;
  const end = c.asOfIndex ?? c.bars.length - 1;
  if (end >= c.bars.length || c.outcomeHorizonBars < c.confirmationBars) fail("input_bounds");
  const bars = c.bars.slice(0, end + 1), calendar = params.calendar;
  if (!same(calendar, [...new Set(calendar)].sort()) || c.bars.some((b, i) =>
    !calendar.includes(b.date) || (i > 0 && c.bars[i - 1]!.date >= b.date)
    || exact(b.low) <= 0n || exact(b.low) > exact(b.close) || exact(b.close) > exact(b.high))) fail("source_calendar");
  if (!same(payload.context, params.context) || !same(payload.policy, params.policy) || !same(payload.calendar, calendar)
    || payload.configurationSha256 !== await hash(c) || payload.sourceSha256 !== await hash(c.bars)
    || payload.outputSha256 !== await hash(payload.producerOutput)
    || payload.producerOutput.configurationSha256 !== payload.configurationSha256
    || payload.producerOutput.asOf !== bars.at(-1)!.date) fail("source_binding");
  const choices = new Map(params.decisions.map(d => [`${d.eventDate}:${d.direction}`, d]));
  if (choices.size !== params.decisions.length) fail("duplicate_disposition");
  const until = { up: -1, down: -1 };
  let index = 0;
  for (let i = c.lookbackBars; i < bars.length; i++) {
    const prior = bars.slice(i - c.lookbackBars, i), observation = bars[i]!;
    const levels = { up: prior.map(b => exact(b.high)).reduce((a, b) => a > b ? a : b),
      down: prior.map(b => exact(b.low)).reduce((a, b) => a < b ? a : b) };
    for (const d of ["up", "down"] as const) {
      const beyond = (b: z.infer<typeof bar>) => d === "up" ? exact(b.close) > levels[d] : exact(b.close) < levels[d];
      if (!beyond(observation) || i <= until[d]) continue;
      let state: "pending" | "confirmed" | "failed" = "pending", observed: string | null = null;
      const confirmationObservations: z.infer<typeof bar>[] = [];
      for (let j = i + 1; j < Math.min(i + c.confirmationBars + 1, bars.length); j++) {
        confirmationObservations.push(bars[j]!);
        if (!beyond(bars[j]!)) { state = "failed"; observed = bars[j]!.date; break; }
        if (j === i + c.confirmationBars) { state = "confirmed"; observed = bars[j]!.date; }
      }
      until[d] = observed === null ? bars.length : bars.findIndex(b => b.date === observed);
      const structural = { eventDate: observation.date, direction: d, levelPrice: fixed(levels[d]), closePrice: fixed(exact(observation.close)),
        signalState: state, stateObservedAt: observed };
      const native = payload.producerOutput.events[index];
      if (!native || Object.entries(structural).some(([k, v]) => native[k] !== v)) fail("native_event_evidence");
      const choice = choices.get(`${observation.date}:${d}`);
      if (!choice) fail("missing_disposition");
      const expiresAt = calendar[calendar.indexOf(observation.date) + params.policy.expiresAfterSessions];
      if (!expiresAt) fail("expiry_calendar_incomplete");
      const last = payload.producerOutput.asOf < expiresAt ? payload.producerOutput.asOf : expiresAt;
      const present = new Set(bars.map(b => b.date));
      const missingSessions = calendar.slice(calendar.indexOf(prior[0]!.date), calendar.indexOf(last) + 1).filter(t => !present.has(t));
      const expired = payload.producerOutput.asOf >= expiresAt;
      const availability = missingSessions.length ? "data_gap" : expired ? "expired" : state === "confirmed" ? "available" : state;
      if (choice!.disposition === "accepted" && availability !== "available") fail("acceptance_unavailable");
      const body = { occurrenceKey: await hash({ instrument: params.context.instrument, eventDate: observation.date, direction: d }),
        ...structural, priorBars: prior, observation, confirmationObservations, expiresAt, missingSessions, expired, availability,
        disposition: choice!.disposition, reason: choice!.reason };
      const recordId = await hash({ format, evaluation: payload.evaluation, configurationSha256: payload.configurationSha256,
        sourceSha256: payload.sourceSha256, outputSha256: payload.outputSha256,
        context: params.context, policy: params.policy, calendar, record: body });
      if (!same(payload.records[index], { recordId, ...body })) fail("record_evidence");
      index++;
    }
  }
  if (index !== payload.records.length || index !== payload.producerOutput.events.length || index !== choices.size) fail("alert_population");
}

/** Read already-admitted synthetic research output. No admission/permission
 * issuer, mutable alert ledger, trading authorization or runnable model added. */
export async function readBreakoutAlert(ports: BreakoutAlertReadPorts, raw: BreakoutAlertSelection) {
  const selected = selection.parse(raw);
  const result = ExperimentResult.parse(await ports.getResult(selected.scope, selected.resultId));
  if (result.id !== selected.resultId || !same(result.scope, selected.scope) || result.wire.status !== "passed"
    || result.states.computation !== "passed") fail("result_identity");
  const run = await ports.getRun(selected.scope, result.wire.runId), manifest = await verifyManifest(run.manifest);
  const b = manifest.body, attempt = run.attempts.map(a => Attempt.parse(a)).find(a => a.id === result.attemptId);
  if (!attempt || attempt.runId !== result.wire.runId || attempt.manifestId !== manifest.manifestId
    || attempt.parentAttemptId !== result.parentAttemptId || result.manifestId !== manifest.manifestId || !same(b.scope, selected.scope)) fail("lineage");
  if (b.modelDefinitionId !== "model-breakout-signal-engine" || b.modelVersionId !== "breakout-1_0_0"
    || b.engine.sha256 !== BREAKOUT_PRODUCER_SHA256 || b.engine.mediaType !== "text/x-python"
    || b.numericalSemanticsId !== format || b.requestedAssurance !== "none") fail("model_identity");
  if (result.environmentDigest !== b.environmentDigest || result.wire.sourceRevision !== b.sourceRevision
    || result.configurationDigest !== await digest("configuration", b.parameters)
    || !same(result.dataVersions, b.datasets.map(d => d.snapshotId))) fail("provenance");
  const params = parameters.parse(b.parameters);
  const { receipt: rawReceipt, bytes } = await ports.retrieveArtifact(selected.scope, result.id, BREAKOUT_ALERT_ROLE);
  const receipt = OutputReceipt.parse(rawReceipt);
  if (!same(receipt.scope, selected.scope) || receipt.manifestId !== manifest.manifestId || receipt.modelVersionId !== b.modelVersionId
    || receipt.attemptId !== result.attemptId || receipt.runId !== result.wire.runId
    || !result.artifacts.some(a => a.role === BREAKOUT_ALERT_ROLE && a.receiptId === receipt.id)) fail("receipt_binding");
  if (bytes.length > Math.min(b.ceilings.artifactBytes, 1048576) || bytes.length !== receipt.artifact.bytes
    || await bytesDigest(bytes) !== receipt.artifact.sha256 || receipt.artifact.mediaType !== "application/json") fail("artifact_bytes");
  const parsed = envelope.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (parsed.runId !== attempt!.runId || parsed.attemptId !== attempt!.id || parsed.manifestId !== manifest.manifestId
    || parsed.modelVersionId !== b.modelVersionId || !same(parsed.output.evaluation,
      { runId: attempt!.runId, attemptId: attempt!.id, parentAttemptId: attempt!.parentAttemptId })) fail("evaluation_binding");
  await validate(parsed.output, params);
  const alert = parsed.output.records.find(r => r.recordId === selected.recordId);
  if (!alert) fail("selection_mismatch");
  // Late byte reads never establish access after a grant has been withdrawn.
  if (!same(await ports.getResult(selected.scope, selected.resultId), result)) fail("result_changed");
  return immutable({ resultId: result.id, runId: attempt!.runId, attemptId: attempt!.id, parentAttemptId: attempt!.parentAttemptId,
    manifestId: manifest.manifestId, receiptId: receipt.id, artifactSha256: receipt.artifact.sha256,
    modelVersion: parsed.output.modelVersion, configurationSha256: parsed.output.configurationSha256,
    sourceSha256: parsed.output.sourceSha256, context: parsed.output.context, asOf: parsed.output.producerOutput.asOf,
    alert: alert!, scope: parsed.output.scope });
}
