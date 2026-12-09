/** Independent teaching examples, never observations of DATASETS or a control-API round. */
export type ExampleConfig = Readonly<{ quorum: 3 | 4; aggregation: "fedavg" | "secure"; proof: boolean }>;
export const EXAMPLE_CONFIG: ExampleConfig = { quorum: 3, aggregation: "fedavg", proof: false };
export const EXAMPLE_BINDING = Object.freeze({
  runId: "SIM-FED-03", modelVersion: "MDL-0012 v0.5", configuration: "C-12", policyVersion: "SIM-AGR-FED-03 v2",
});
export const EXAMPLE_MEMBERS = [
  { name: "Harbor", version: "SIM-HARBOR@1" },
  { name: "Fjord", version: "SIM-FJORD@1" },
  { name: "Lakeside", version: "SIM-LAKESIDE@1" },
  { name: "Meridian", version: "SIM-MERIDIAN@1" },
] as const;

export function exampleConfigErrors(config: ExampleConfig): string[] {
  const errors: string[] = [];
  if (config.quorum !== 3 && config.quorum !== 4) errors.push("Choose a quorum of 3 or 4 for this four-participant example.");
  if (config.aggregation !== "fedavg") errors.push("Secure aggregation is not implemented by this example. Choose the FedAvg illustration.");
  if (config.proof !== false) errors.push("Classifier-training verification is not integrated. This example cannot meet a proof requirement.");
  return errors;
}

export const EXAMPLE_STATES = [
  "training", "dropout", "quorum", "stalled", "partial", "aggregation_failed",
  "verification_failed", "completed", "canceled", "disconnected", "stale",
] as const;
export type ExampleState = typeof EXAMPLE_STATES[number];
export type Lane = Readonly<{ name: string; status: string }>;
export type ExampleFrame = Readonly<{
  id: string; binding: typeof EXAMPLE_BINDING; state: ExampleState; title: string; rounds: number; ready: number | null;
  consequence: string; recovery: string; lanes: readonly Lane[];
}>;

const details: Record<ExampleState, { title: string; rounds: number; ready: number | null; consequence: string; recovery: string; training: string; aggregation: string; evaluation: string }> = {
  training: { title: "Training in progress", rounds: 7, ready: 4, training: "Round 8: 4 contributions pending", aggregation: "Waiting for round 8 contributions", evaluation: "Not run", consequence: "7 of 10 planned rounds aggregated in this fixed story. Pending contribution counts and losses are unknown, not zero.", recovery: "Inspect the dropout or failure examples. There is no timer or background execution." },
  dropout: { title: "Participant dropout", rounds: 7, ready: 3, training: "Round 8 paused: Meridian offline", aggregation: "Round 8 not aggregated", evaluation: "Not run", consequence: "Harbor, Fjord and Lakeside remain; Meridian has no current contribution. A quorum of 3 can continue; a quorum of 4 cannot.", recovery: "Preview restoring Meridian, continuing when quorum holds, or retrying from the round-4 checkpoint." },
  quorum: { title: "Quorum failure", rounds: 7, ready: 2, training: "Harbor and Fjord available; 2 participants offline", aggregation: "Round 8 discarded: no accepted aggregate", evaluation: "Not run", consequence: "2 participants cannot meet either supported quorum. Earlier 7 rounds remain in the original story.", recovery: "A custodian and operator must restore eligibility. The retry example assumes rechecked metadata; it does not reconnect anyone." },
  stalled: { title: "Stalled round", rounds: 7, ready: 3, training: "Round 8: contributions late", aggregation: "Waiting; no completed round 8", evaluation: "Not run", consequence: "A fixed stalled-status illustration, not a measured 45-minute timeout. Elapsed time and remaining duration are unknown.", recovery: "If quorum holds, preview continuing this attempt. A live retry requires an owner service response." },
  partial: { title: "Partial aggregate", rounds: 7, ready: 2, training: "2 of 4 contributions received in the story", aggregation: "Partial update not accepted: quorum unmet", evaluation: "Not run", consequence: "A partial update is not an accepted model version. No metric, downloadable artifact or verification receipt is created.", recovery: "Inspect participant eligibility, then preview a new attempt. The original partial story is retained unchanged." },
  aggregation_failed: { title: "Aggregation failed", rounds: 7, ready: 3, training: "Contributions received in the story", aggregation: "Rejected: incompatible configuration C-11", evaluation: "Not run", consequence: "A mismatched update cannot be combined with C-12. No accepted round-8 output exists.", recovery: "Correct the configuration and recheck the roster in a live service. Previewing retry creates a different attempt, not a new model version." },
  verification_failed: { title: "Verification failed (illustration only)", rounds: 7, ready: 3, training: "No current observation", aggregation: "Historical illustration only; not an accepted output", evaluation: "Withheld: verification requirement unresolved", consequence: "This is a failure-design example for a future verifier adapter. The current classifier workload has no integrated verifier, so this is not a failed proof response.", recovery: "The proof owner must supply a supported relation and evidence. No retry or bypass control can manufacture verification." },
  completed: { title: "Completed simulation", rounds: 10, ready: 4, training: "10 story rounds complete", aggregation: "10 story rounds aggregated (FedAvg illustration)", evaluation: "Not run: no model artifact was produced", consequence: "The narrative is complete. This does not train, publish, approve or evaluate a model, and no new registry version exists.", recovery: "Inspect the immutable example record and the separately scoped model/evidence pages." },
  canceled: { title: "Canceled simulation", rounds: 7, ready: 3, training: "Canceled before round 8", aggregation: "No round-8 output accepted", evaluation: "Not run", consequence: "The canceled record retains its 7 completed story rounds. It cannot be resumed or edited.", recovery: "A retry is a new attempt from the round-4 checkpoint. The canceled source record stays unchanged." },
  disconnected: { title: "Service outage example", rounds: 7, ready: null, training: "Current status unavailable", aggregation: "Current status unavailable", evaluation: "Current status unavailable", consequence: "Hypothetical connection loss after a last-known 7/10 snapshot. Current quorum is unknown, so continuation is withheld. This is distinct from an adapter that was never connected.", recovery: "Preview a status refresh to a fixed training snapshot. No network recheck occurs." },
  stale: { title: "Stale status example", rounds: 7, ready: null, training: "Last-known round 8; current status unknown", aggregation: "Last-known 7/10; current status unknown", evaluation: "Current status unknown", consequence: "A cached snapshot does not establish current participant permissions or connectivity. Unknown readiness is never counted as zero or eligible.", recovery: "Preview a status refresh before considering continuation. No live status is inferred." },
};

export function exampleFrame(state: ExampleState): ExampleFrame {
  const row = details[state];
  return {
    id: `${EXAMPLE_BINDING.runId}-${state.toUpperCase()}`, binding: EXAMPLE_BINDING, state, title: row.title, rounds: row.rounds, ready: row.ready,
    consequence: row.consequence, recovery: row.recovery,
    lanes: [
      { name: "Local training", status: row.training }, { name: "Aggregation", status: row.aggregation },
      { name: "Verification", status: "Not integrated for this classifier workload" },
      { name: "Evaluation", status: row.evaluation },
    ],
  };
}

function restoredDropoutFrame(): ExampleFrame {
  const source = exampleFrame("dropout");
  return {
    ...source,
    title: "Meridian restored (fixture)",
    ready: 4,
    consequence: "Meridian is available in this fixture. The original attempt is still paused at round 8, with 7 story rounds aggregated.",
    recovery: "Preview retry from the round-4 checkpoint.",
    lanes: source.lanes.map((lane) => lane.name === "Local training"
      ? { ...lane, status: "Meridian available in the fixture; round 8 remains paused" }
      : lane),
  };
}

export type ExampleTransition = Readonly<{ source: ExampleFrame; result: ExampleFrame; config: ExampleConfig; kind: "continue" | "restore" | "retry" | "refresh"; checkpoint: number | null }>;
export function transitionExample(source: ExampleFrame, config: ExampleConfig, kind: ExampleTransition["kind"], sequence: number): ExampleTransition | null {
  if (exampleConfigErrors(config).length || !Number.isSafeInteger(sequence) || sequence < 1 || sequence > 50) return null;
  if (!EXAMPLE_STATES.includes(source.state)) return null;
  const restored = kind === "retry" && source.state === "dropout" && JSON.stringify(source) === JSON.stringify(restoredDropoutFrame());
  if (JSON.stringify(source) !== JSON.stringify(exampleFrame(source.state)) && !restored) return null;
  if (kind === "restore") {
    if (source.state !== "dropout") return null;
    return { source, config: { ...config }, kind, checkpoint: null, result: restoredDropoutFrame() };
  }
  if (kind === "continue") {
    if (!["dropout", "stalled"].includes(source.state) || source.ready === null || source.ready < config.quorum) return null;
    return { source, config: { ...config }, kind, checkpoint: null,
      result: { ...exampleFrame("training"), id: source.id, ready: source.ready, title: "Same-attempt continuation preview",
        lanes: exampleFrame("training").lanes.map(lane => lane.name === "Local training" ? { ...lane, status: `Round 8: ${source.ready} contributions pending; offline participants excluded` } : lane) } };
  }
  if (kind === "refresh") {
    if (!["disconnected", "stale"].includes(source.state)) return null;
    return { source, config: { ...config }, kind, checkpoint: null,
      result: { ...exampleFrame("training"), id: source.id, title: "Refreshed status preview" } };
  }
  if (!["dropout", "quorum", "stalled", "partial", "aggregation_failed", "canceled"].includes(source.state)) return null;
  return { source, config: { ...config }, kind, checkpoint: 4,
    result: { ...exampleFrame("training"), id: `${source.binding.runId}-RETRY-${sequence}`, rounds: 4, ready: 4, title: "New-attempt retry preview",
      consequence: restored ? "New attempt queued after the simulated restore. The round-4 checkpoint is retained; round 5 has no output yet."
        : "New attempt queued after a hypothetical roster recheck. Starts from round-4 checkpoint; no round-5 output yet.",
      lanes: [{ name: "Local training", status: "Round 5 queued; contributions unknown" }, { name: "Aggregation", status: "Round 5 not aggregated" }, { name: "Verification", status: "Not integrated for this classifier workload" }, { name: "Evaluation", status: "Not run" }] } };
}
