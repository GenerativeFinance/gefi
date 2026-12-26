// #1260: builds the run-record board's data and its generated tables from the records they describe, so no digest,
// status or figure on the board is typed by hand.
//   node --import ./scripts/ts-extension-hook.mjs scripts/run-record-board.mjs --write
//   node --import ./scripts/ts-extension-hook.mjs scripts/run-record-board.mjs --check   # exit 1 when a file is stale
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AbsentReason, EVIDENCE_ITEMS } from "@gefi/schemas/domain/evidence-bundle";
import { statusMapping } from "@gefi/schemas";
import { ASM_0007_V4, ORG, PROJECT, RUNS } from "../src/lib/m8/fixtures.ts";
import { NOT_FOUND_OR_NOT_SHARED, NOT_RECORDED, RUN_AGAIN_LABEL, RUN_RECORD_ITEMS } from "../src/lib/m8/run-record.ts";

const platform = new URL("../../../", import.meta.url);
const bytes = (path) => readFileSync(new URL(path, platform));
const json = (path) => JSON.parse(bytes(path).toString("utf8"));
const sha256 = (path) => createHash("sha256").update(bytes(path)).digest("hex");
export const DATA = "docs/design/g11-workbench/data/g11-run-record.json";
export const BOARD = "docs/design/g11-workbench/g11-run-record.md";
const PROTOCOL = "evaluation/gfm_protocols/GF-M32.json";
const EVIDENCE = "apps/web/src/lib/m8/vc-valuation-evidence.json";
const DECLARATION = "services/quant-engine/declarations/vc-valuation-1.0.0.json";
const REGISTER = "docs/financial/model-evidence-register.json";

/** Printed text for each `AbsentReason` of the bundle contract. A reason without text here fails the build. */
export const REASON_TEXT = {
  no_dataset_input: "No dataset: inputs entered by the analyst.",
  cutoff_or_split_not_recorded: "The run manifest does not record both a cutoff and a data split.",
  randomness_not_declared: "This manifest version does not declare a seed or a runtime profile.",
  logs_not_recorded: "No run kind records redacted logs yet.",
  baseline_not_recorded: "Only a registered study names a baseline.",
  not_reviewed: "No review decision is recorded.",
  review_scope_not_recorded: "A review exists, but it was recorded without a scope, so it cannot fill this item.",
  review_stale: "The evidence changed after the review. A new review is needed.",
  reproduction_not_available: "No way to repeat this kind of run is recorded.",
};
/** Reasons for records that have no evidence bundle. They are board text, not contract codes. */
export const NO_BUNDLE_TEXT = {
  demo_not_stored: "Demo run: calculated in the browser and never stored.",
  study_file_silent: "The two study files do not record it, and no evidence bundle for this study is stored in the repository.",
};

/** Bundle item → page item, with where the builder reads the value. Order is the contract's order. */
const SOURCES = {
  modelVersion: ["model_version", ["model_version", "engine"], "manifest `modelDefinitionId`, `modelVersionId`, `engine`"],
  datasets: ["dataset_rights", ["dataset_snapshot", "dataset_policy"], "manifest `datasets[]`: `snapshotId`, `snapshotDigest`, `datasetId`, `policyDigest`"],
  cutoffAndSplit: ["cutoff_split", ["protocol", "cutoff", "split"], "a study's protocol file, or version-2 manifest `cutoff` and `split`"],
  configuration: ["configuration", ["configuration", "input"], "result `configurationDigest`; version-2 manifest `inputs[]`"],
  runtime: ["runtime_dependencies", ["source", "environment", "dependencies"], "manifest `sourceRevision`, `sourceDigest`, `environmentDigest`; version-2 `dependencies`"],
  randomness: ["seed_runtime_profile", ["randomness", "runtime_profile"], "version-2 manifest `randomness`, `runtimeProfile`"],
  validation: ["schema_validation", ["manifest", "plan", "attempt", "result", "receipt", "artifact"], "each stored record that passed its closed schema"],
  logs: ["redacted_logs", [], "none: no record type exists"],
  baseline: ["baseline", ["baseline"], "a study's protocol `baseline`"],
  outcome: ["limitations", ["outcome"], "result `wire.status`, `wire.reason`, `states`, `limitations`"],
  review: ["reviewer_decision", ["review.numerical_validation", "review.scientific_evaluation", "review.research_use", "review.paper_use"], "`ReviewRecord` whose `subjectDigest` is this bundle's"],
  reproduction: ["reproduction_command", ["reproduction"], "`Reproduction`: `replayClass`, `command`"],
};

const label = (key) => RUN_RECORD_ITEMS.find((item) => item.key === key).label;
const recorded = (value, source) => ({ recorded: true, value, source });
const missing = (reason) => ({ recorded: false, text: NOT_RECORDED, reason, detail: REASON_TEXT[reason] ?? NO_BUNDLE_TEXT[reason] });

function demoRun(runId) {
  const run = RUNS[runId];
  const changes = Object.entries(run.overrides).map(([id, value]) => {
    const input = ASM_0007_V4.find((a) => a.id === id);
    return `${input.name} ${input.value} → ${value} (${input.unit}, as a fraction)`;
  });
  const items = Object.fromEntries(EVIDENCE_ITEMS.map((key) => [key, missing("demo_not_stored")]));
  items.modelVersion = recorded("MDL-0007 v1.3", "src/lib/m8/fixtures.ts");
  items.configuration = recorded(`ASM-0007 v4 · ${changes.length ? changes.join("; ") : "no changed inputs"}`, "src/lib/m8/fixtures.ts `RUNS`");
  items.datasets = missing("no_dataset_input");
  items.logs = missing("logs_not_recorded");
  return {
    key: runId, heading: `${runId} · ${run.scenario}`, scope: "Fictional fixture", project: `${PROJECT.id} ${PROJECT.name}`,
    identity: { runId, bundleDigest: null, manifestId: null }, origin: "open question on #1255 part 3: Demo or Synthetic fixture",
    outcome: null, storage: "Not a stored run", items,
  };
}

function study() {
  const protocol = json(PROTOCOL), evidence = json(EVIDENCE), declaration = json(DECLARATION);
  const row = json(REGISTER).models.find((m) => m.experimentId === evidence.model);
  const protocolSha256 = sha256(PROTOCOL);
  for (const value of [evidence.sources.protocolSha256, declaration.evidence.protocolSha256, row.experiment.protocolSha256])
    if (value !== protocolSha256) throw new Error("GF-M32 protocol digest disagrees between the files that bind it");
  if (evidence.sources.declarationSha256 !== sha256(DECLARATION)) throw new Error("GF-M32 declaration digest is stale");
  if (evidence.experimentStatus !== row.experiment.status) throw new Error("GF-M32 outcome disagrees with the register");
  const items = {
    modelVersion: recorded(`${evidence.version} · declaration ${evidence.sources.declarationSha256} · producer ${declaration.producer.sha256}`, `${EVIDENCE}; ${DECLARATION}`),
    datasets: { ...missing("no_dataset_input"), detail: `No dataset: ${evidence.dataRights}.` },
    cutoffAndSplit: recorded(`${protocol.informationCutoff} Test set: ${protocol.dataSplit.test}. Protocol ${protocolSha256}`, `${PROTOCOL} \`informationCutoff\`, \`dataSplit\``),
    configuration: recorded(`Study ${protocol.population.study} · ${protocol.population.caseIds.length} cases · input ${protocol.population.inputSha256}`, `${PROTOCOL} \`population\``),
    runtime: missing("study_file_silent"),
    randomness: missing("study_file_silent"),
    validation: missing("study_file_silent"),
    logs: missing("logs_not_recorded"),
    baseline: recorded(`${protocol.baseline.kind}: ${protocol.baseline.source}`, `${PROTOCOL} \`baseline\``),
    outcome: recorded(`${statusMapping("outcome", evidence.experimentStatus).label} · ${evidence.checks} reference checks, ${evidence.executions} executions · ${declaration.limitations.join(" ")}`, `${EVIDENCE}; ${DECLARATION} \`limitations\``),
    review: missing("not_reviewed"),
    reproduction: recorded(`python ci/run.py financial (from platform/) · the register calls its replay "${row.experiment.replay}", which is not a replay class of the bundle contract`, `${REGISTER} \`regenerate\`, \`experiment.replay\``),
  };
  return {
    key: "GF-M32", heading: "VC Method Valuation · recorded study", scope: "Repository record on synthetic inputs",
    project: null, identity: { runId: null, runIdText: NOT_RECORDED, studyId: evidence.study, experiment: `${evidence.model} ${evidence.experimentVersion}`, protocolSha256, bundleDigest: null },
    origin: "Synthetic fixture", outcome: evidence.experimentStatus, storage: "Repository evidence", items,
  };
}

function complete() {
  const items = Object.fromEntries(EVIDENCE_ITEMS.map((key) => [key, recorded("Example value", "layout example")]));
  return {
    key: "FICTIONAL-COMPLETE", heading: "Every item recorded · layout example", scope: "Fictional record · not a stored run", project: `${PROJECT.id} ${PROJECT.name}`,
    identity: { runId: "FICTIONAL-RUN", bundleDigest: null }, origin: "Fictional record", outcome: null, storage: "Not a stored run",
    note: "Cannot occur today: no run kind records redacted logs, so the bundle's `complete` is always false.", items,
  };
}

/** [id, label, source condition, what the reader sees, main action, focus, status] */
const STATES = [
  ["G11-S10.loading", "Loading", "requests in flight", "Loading the run record", "none", "stays where it was", "ready"],
  ["G11-S10.complete", "Complete", "`complete: true`", "All twelve items are recorded. This does not mean the run passed or was approved.", "Ask for a review", "page heading on arrival by link", "contract has no such run yet"],
  ["G11-S10.partial", "Partial", "`complete: false`", "<n> of 12 items recorded. Each missing item says why.", "Go to the first missing item", "page heading", "blocked: no route returns the evidence bundle (#1264)"],
  ["G11-S10.unsaved", "Not stored", "demo or browser-only run", "This run is not stored. Most evidence items cannot be shown.", "Calculate it in a project", "page heading", "ready"],
  ["G11-S10.failed", "Failed, kept", "attempt evidence `status: failed`", "Failed · <recorded reason>. The attempt and its records are kept.", "Read stored evidence", "page heading", "ready"],
  ["G11-S10.superseded", "Superseded", "no field exists", "A corrected run replaces this one. This record stays readable.", "Open the corrected run", "page heading", "blocked: no supersession field"],
  ["G11-S10.stalereview", "Review out of date", "review item absent with `review_stale`", "The evidence changed after the review. A new review is needed.", "Ask for a new review", "review item heading", "blocked: no route returns the evidence bundle or a review (#1264)"],
  ["G11-S10.invalid", "Invalid link", "`invalid_link`", "This link does not name a project and a run.", "Go to your projects", "message heading", "ready"],
  ["G11-S10.noaccess", "No current access", "`no_current_access`", "You do not have access to this project now. The service does not say whether access was removed, expired or never given.", "Ask a project owner", "message heading", "ready"],
  ["G11-S10.signin", "Session ended", "`unavailable` with status 401", "Your session has ended. Nothing from the record is shown.", "Sign in again", "message heading", "ready"],
  ["G11-S10.notfound", "Not found", "`not_found`", `${NOT_FOUND_OR_NOT_SHARED}.`, "Check the link with the person who sent it", "message heading", "ready"],
  ["G11-S10.unavailable", "Unavailable", "`unavailable`, any other status", "The run service did not answer. Nothing is shown in its place.", "Try again", "message heading", "ready"],
  ["G11-S14.idle", "Nothing asked yet", "no request made", "No stored evidence has been read and no run has been asked for.", "Read stored evidence", "unchanged", "ready"],
  ["G11-S14.match", "Stored evidence matches", "artifact digest equals the receipt's", "Stored evidence matches this record. It was read back; nothing was calculated.", "Open the stored output", "read result", "ready"],
  ["G11-S14.mismatch", "Stored evidence differs", "`artifact_*_mismatch`", "Stored evidence does not match the opened result. The output is withheld.", "Copy the two digests", "read result", "ready"],
  ["G11-S14.rerun", "New run recorded", "run request accepted, `replayed: false`", `${RUN_AGAIN_LABEL}. The new run has its own id; this record is unchanged.`, "Compare the two runs", "run-again result", "ready"],
  ["G11-S14.repeated", "Repeated request", "`replayed: true`", "Stored result for a repeated request. No new run was made.", "Open the stored run", "run-again result", "ready"],
  ["G11-S14.replay", "Replay attempt", "attempt with `parentAttemptId`", "A new attempt of this run, listed under the attempt it repeats, with its own outcome.", "Compare output digests", "run-again result", "blocked: valuation replay route (#1265)"],
  ["G11-S14.refused", "Run again refused", "the service refuses the run request", "The owner did not run it: <recorded reason>. Nothing was added.", "Read stored evidence", "run-again result", "ready"],
  ["G11-S16.empty", "No runs yet", "no run for this model version", "No runs of this model version in this project.", "Open the model", "unchanged", "ready for valuation runs"],
  ["G11-S16.diff", "Two runs compared", "two bundles of one model", "<n> items differ. Each row says same, changed, or recorded in one run only.", "Open the other run", "comparison heading", "blocked: no route returns the evidence bundle (#1264)"],
];

export async function build() {
  const reasons = AbsentReason.options;
  if (JSON.stringify([...reasons].sort()) !== JSON.stringify(Object.keys(REASON_TEXT).sort())) throw new Error("REASON_TEXT does not cover the contract's AbsentReason values");
  if (JSON.stringify(Object.keys(SOURCES)) !== JSON.stringify(EVIDENCE_ITEMS)) throw new Error("SOURCES does not follow the contract's item order");
  const data = {
    identity: `Fictional fixture: ${ORG.name} / ${PROJECT.id} ${PROJECT.name}; GF-M32 is a repository record on synthetic inputs`,
    meta: { g: "G11", title: "Run record: where a result came from", issues: ["#1260", "#1292", "#1262", "#103"], route: "/workspace/runs?project=<project id>&run=<run id>", generatedBy: "apps/web/scripts/run-record-board.mjs" },
    items: EVIDENCE_ITEMS.map((key, i) => ({ n: i + 1, bundleField: `items.${key}`, pageItem: SOURCES[key][0], label: label(SOURCES[key][0]), recordKinds: SOURCES[key][1], readFrom: SOURCES[key][2] })),
    absentReasons: REASON_TEXT, noBundleReasons: NO_BUNDLE_TEXT,
    records: [demoRun("RUN-2291"), demoRun("RUN-2292"), study(), complete()],
    states: STATES.map(([id, name, condition, message, action, focus, support]) => ({ id, label: name, condition, message, action, focus, support })),
  };
  return data;
}

const cell = (text) => String(text).replaceAll("|", "\\|");
export const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
export function tables(data) {
  const value = (item) => (item.recorded ? item.value : `${item.text}: ${item.detail}`);
  const [a, b, c] = data.records;
  return {
    items: table(["#", "Item", "Bundle field", "Record kinds it can hold", "Read from"], data.items.map((i) => [i.n, i.label, `\`${i.bundleField}\``, i.recordKinds.map((k) => `\`${k}\``).join(", ") || "none", i.readFrom])),
    reasons: table(["Contract reason", "Printed text"], Object.entries(data.absentReasons).map(([k, v]) => [`\`${k}\``, v])),
    records: table(["Item", a.key, b.key, `${c.key} study record`], data.items.map((i) => { const k = i.bundleField.slice(6); return [i.label, value(a.items[k]), value(b.items[k]), value(c.items[k])]; })),
    states: table(["State ID", "State", "Shown when", "Message", "Main action", "Focus", "Support on main"], data.states.map((s) => [`\`${s.id}\``, s.label, s.condition, s.message, s.action, s.focus, s.support])),
  };
}
export function fill(markdown, blocks) {
  return Object.entries(blocks).reduce((text, [name, block]) => {
    const pattern = new RegExp(`(<!-- generated:${name} -->\\n)[^]*?(<!-- /generated:${name} -->)`);
    if (!pattern.test(text)) throw new Error(`board has no generated:${name} block`);
    return text.replace(pattern, (_, open, close) => `${open}${block}\n${close}`);
  }, markdown);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = await build();
  const want = { [DATA]: `${JSON.stringify(data, null, 1)}\n`, [BOARD]: fill(bytes(BOARD).toString("utf8"), tables(data)) };
  if (process.argv.includes("--write")) for (const [path, text] of Object.entries(want)) writeFileSync(new URL(path, platform), text);
  else {
    const stale = Object.entries(want).filter(([path, text]) => { try { return bytes(path).toString("utf8") !== text; } catch { return true; } }).map(([path]) => path);
    if (stale.length) { console.error(`Stale: ${stale.join(", ")}. Run with --write.`); process.exit(1); }
    console.log("The run-record board matches its sources.");
  }
}
