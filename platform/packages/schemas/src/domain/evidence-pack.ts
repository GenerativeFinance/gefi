import { z } from "zod";
import { modelDisplayLabel, registerEntryFromRow } from "../evidence-status";
import { canonical } from "./common";
import { EVIDENCE_ITEMS, EvidenceBundle, type EvidenceRecords, ReviewScope, ReviewRecord, SubjectKind } from "./evidence-bundle";
import { type ExportMember, buildEvidenceExport, readEvidenceExport } from "./evidence-export";
import { ExperimentResult } from "./evidence";
import { OutputReceipt, RunManifest } from "./manifests";
import type { ReplayReceipt } from "./replay";

/**
 * The pack one approved result leaves the platform in (#1267): the evidence bundle, the records it references, the
 * output and a summary, in the archive of `evidence-export.ts`. Pure: the caller decides who may export, which review
 * covers the evidence and whether the output's bytes may leave.
 *
 * Each record is stored as the canonical JSON the bundle's reference was computed from, so a record member's SHA-256 in
 * `contents.json` is the SHA-256 in the bundle.
 */
export type ReviewStates = Record<ReviewScope, string>;
export type EvidencePackInput = {
  bundle: EvidenceBundle;
  /** The records the bundle was built from, with only the reviews that cover this exact evidence. */
  records: EvidenceRecords;
  /** The use the export is for, and the state of every use. */
  scope: ReviewScope; states: ReviewStates;
  /** The model's row in the model evidence register, or null when it could not be read. */
  registerRow: unknown;
  /** Why the output's bytes must stay. Null when they may leave. */
  withheld: { snapshotId: string | null; reason: string } | null;
};

export const PACK_STATEMENT = "Analysis, not investment advice. Inputs as labelled.";
export const ORIGIN_NOT_RECORDED = "Input origin not recorded";
/** A longer list stays in the artifact; the summary says how many entries it holds. */
const LONGEST_LIST = 24;

const encoder = new TextEncoder();
const json = (value: unknown) => encoder.encode(canonical(value));
const parse = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
const byId = <T>(rows: readonly T[], id: (row: T) => string) => [...rows].sort((a, b) => (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0));
const SubjectRecord = z.object({ kind: SubjectKind, createdBy: z.string(), hasUnscopedReview: z.boolean() }).strict();
/** What the summary prints that no other record holds. Kept so that a reader can render the summary again and compare. */
const SummaryRecord = z.object({ scope: ReviewScope, label: z.string().min(1), states: z.record(ReviewScope, z.enum(["none", "pending", "approved", "rejected", "stale"])) }).strict();
type SummaryRecord = z.infer<typeof SummaryRecord>;
type SummaryInput = Pick<EvidencePackInput, "bundle" | "records" | "withheld"> & SummaryRecord;

export async function buildEvidencePack(input: EvidencePackInput) {
  const { bundle, records, withheld } = input;
  const receipt = records.receipt === null ? null : OutputReceipt.parse(records.receipt);
  if (receipt && !withheld && !records.artifact) throw new Error("evidence_output_unavailable");
  // Evidence only: a project activation can be revoked later, and would change the bytes of an unchanged export.
  const label = modelDisplayLabel(input.registerRow === null || input.registerRow === undefined ? null : registerEntryFromRow(input.registerRow));
  const shown = SummaryRecord.parse({ scope: input.scope, label, states: input.states });
  const record = (name: string, bundleItem: number | null, value: unknown): ExportMember => ({ path: `records/${name}.json`, role: "record", bundleItem, bytes: json(value) });
  const members: ExportMember[] = [
    { path: "bundle.json", role: "bundle", bundleItem: null, bytes: json(bundle) },
    record("subject", null, { kind: records.kind, createdBy: records.createdBy, hasUnscopedReview: records.hasUnscopedReview ?? false }),
    record("manifest", 7, records.manifest), record("plan", 7, records.plan), record("attempt", 7, records.attempt), record("result", 7, records.result),
    ...(receipt ? [record("receipt", 7, receipt)] : []),
    ...(records.reproduction ? [record("reproduction", 12, records.reproduction)] : []),
    ...byId(records.reviews as ReviewRecord[], row => row.id).map((row, index) => record(`review-${index + 1}`, 11, row)),
    ...byId(records.replays, row => row.requestAttemptId).map((row, index) => record(`replay-${index + 1}`, null, row)),
    ...(records.protocol ? [{ path: "records/protocol.json", role: "record" as const, bundleItem: 3, bytes: records.protocol }] : []),
    record("summary", null, shown),
    { path: "summary.md", role: "summary", bundleItem: null, bytes: encoder.encode(renderSummary({ bundle, records, withheld, ...shown })) },
  ];
  if (receipt) {
    const { sha256, bytes, mediaType } = receipt.artifact;
    const path = `artifacts/output.${mediaType === "application/json" ? "json" : "bin"}`;
    members.push(withheld ? { path, role: "artifact", bundleItem: 7, withheld: { sha256, bytes, ...withheld } }
      : { path, role: "artifact", bundleItem: 7, bytes: records.artifact! });
  }
  return buildEvidenceExport({ bundleDigest: bundle.bundleDigest, members });
}

/** A state the summary prints must agree with the decisions in the archive. A use without a decision here cannot be approved or rejected. */
function statesAgree({ scope, states }: SummaryRecord, reviews: ReviewRecord[]) {
  return states[scope] === "approved" && Object.entries(states).every(([use, state]) => {
    const decisions = reviews.filter(review => review.scope === use).map(review => review.decision);
    if (state === "rejected") return decisions.includes("reject");
    return !decisions.includes("reject") && (state !== "approved" || decisions.includes("approve"));
  });
}

/** Reads a pack back into its bundle and records. Throws `<member>|<code>` when the archive does not verify. */
export async function readEvidencePack(archive: Uint8Array): Promise<{ bundle: EvidenceBundle; records: EvidenceRecords }> {
  const { contents, files } = await readEvidenceExport(archive);
  const one = (path: string) => { const bytes = files.get(path); if (!bytes) throw new Error(`${path}|export_member_missing`); return bytes; };
  const record = (name: string) => parse(one(`records/${name}.json`));
  const optional = (name: string) => (files.has(`records/${name}.json`) ? record(name) : null);
  const numbered = (name: string) => [...files.keys()].filter(path => new RegExp(`^records/${name}-\\d+\\.json$`).test(path)).map(path => parse(files.get(path)!));
  const bundle = EvidenceBundle.parse(parse(one("bundle.json")));
  if (bundle.bundleDigest !== contents.bundleDigest) throw new Error("bundle.json|export_bundle_digest_mismatch");
  const artifact = files.get("artifacts/output.json") ?? files.get("artifacts/output.bin");
  const records: EvidenceRecords = { ...SubjectRecord.parse(record("subject")), manifest: record("manifest"), plan: record("plan"), attempt: record("attempt"),
    result: record("result"), receipt: optional("receipt"), protocol: files.get("records/protocol.json") ?? null,
    reproduction: optional("reproduction") as EvidenceRecords["reproduction"], reviews: numbered("review"), replays: numbered("replay") as ReplayReceipt[],
    ...(artifact && { artifact }) };
  // The summary is what most people read, so it must say what the records say.
  const shown = SummaryRecord.parse(record("summary"));
  if (!statesAgree(shown, records.reviews.map(review => ReviewRecord.parse(review)))) throw new Error("records/summary.json|export_review_state_mismatch");
  const held = contents.members.find(member => member.inclusion === "digest_only");
  const withheld = held?.inclusion === "digest_only" ? { snapshotId: held.snapshotId, reason: held.reason } : null;
  if (new TextDecoder().decode(one("summary.md")) !== renderSummary({ bundle, records, withheld, ...shown })) throw new Error("summary.md|export_summary_mismatch");
  return { bundle, records };
}

/* The summary: a fixed template over recorded fields. It holds no generated prose, and names no figure without its source. */

type Figure = { field: string; value: string; unit: string };

// Names and texts come from records a caller can influence, so nothing in them may start markup.
const plain = (text: string) => text.replace(/\s+/g, " ").replace(/[\\`*_{}[\]<>|#~&]/g, "\\$&");
const code = (text: string) => "`" + text.replace(/[\s\p{Cc}]+/gu, " ").replaceAll("`", "'").replaceAll("|", "\\|") + "`";
const row = (...cells: string[]) => `| ${cells.join(" | ")} |`;

/** Every number in the output, in the output's own order, with the place it was read from. */
function outputFigures(value: unknown, field: string, currency: string | null, figures: Figure[], long: string[]) {
  if (Array.isArray(value)) {
    if (value.length > LONGEST_LIST) long.push(`${code(field)} has ${value.length} entries. They are in the output artifact.`);
    else value.forEach((entry, index) => outputFigures(entry, `${field}[${index}]`, currency, figures, long));
  } else if (value !== null && typeof value === "object") {
    const own = (value as { currency?: unknown }).currency;
    const known = typeof own === "string" && /^[A-Z]{3}$/.test(own) ? own : currency;
    for (const [key, entry] of Object.entries(value)) outputFigures(entry, `${field}.${key}`, known, figures, long);
  } else if (typeof value === "number" || typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value)) {
    const minor = /Minor(?:\[\d+\])*$/.test(field);
    figures.push({ field, value: String(value), unit: minor ? `${currency ? currency + " " : ""}minor units` : "Not stated" });
  }
}

function renderSummary({ bundle, records, scope, states, label, withheld }: SummaryInput) {
  const { subject, items } = bundle;
  const { body } = RunManifest.parse(records.manifest);
  const result = ExperimentResult.parse(records.result);
  const inputs = "manifestVersion" in body ? body.inputs : [];
  const origin = inputs.length ? [...new Set(inputs.map(input => input.origin))].sort().join(", ") : ORIGIN_NOT_RECORDED;

  const figures: Figure[] = [], long: string[] = [];
  if (!withheld) {
    for (const metric of result.metrics) {
      const parts = [metric.unit, ...(metric.denominator === null ? [] : [`denominator ${metric.denominator}`]), ...(metric.interval === null ? [] : [`interval ${canonical(metric.interval)}`])];
      figures.push({ field: `result.metrics.${metric.id}`, value: String(metric.value), unit: parts.join(", ") });
    }
    // An experiment's report repeats its metrics among large populations; a run's output is the figures themselves.
    if (records.kind !== "gfm_experiment" && records.artifact) {
      const artifact = parse(records.artifact) as Record<string, unknown>;
      const root = records.kind === "cash_run" ? "result" : "output";
      outputFigures(artifact[root], `artifact.${root}`, null, figures, long);
    }
  }
  const run = code(subject.runId);
  const absent = EVIDENCE_ITEMS.flatMap(name => { const item = items[name]; return "absent" in item ? [`- ${code(name)}: ${code(item.absent.reason)}`] : []; });
  const reviews = byId(records.reviews as ReviewRecord[], review => review.id);

  return [
    "# Evidence summary", "", PACK_STATEMENT, "",
    `This summary repeats recorded fields. An approval covers this exact evidence for ${code(scope)} only. It is not a proof.`, "",
    "## Result", "",
    row("Field", "Recorded value"), row("---", "---"),
    row("Kind", code(subject.kind)), row("Run", run), row("Status", code(subject.status)), row("Model", code(subject.modelDefinitionId)),
    row("Model version", code(subject.modelVersionId)), row("Model evidence label", label), row("Source revision", code(body.sourceRevision)),
    row("Subject digest", code(bundle.subjectDigest)), row("Bundle digest", code(bundle.bundleDigest)), "",
    "## Inputs", "",
    ...(inputs.length ? [row("Input", "Origin", "As of", "SHA-256"), row("---", "---", "---", "---"),
      ...inputs.map(input => row(code(input.name), input.origin, input.asOf ?? "Not dated", code(input.sha256)))] : [ORIGIN_NOT_RECORDED + "."]), "",
    "## Figures", "",
    ...(withheld ? [`The output is withheld (${code(withheld.reason)}${withheld.snapshotId ? `, snapshot ${code(withheld.snapshotId)}` : ""}). Its figures are not shown.`]
      : figures.length ? ["Values are printed as recorded. Minor units are the smallest unit of the currency.", "",
        row("Figure", "Value", "Unit", "Model evidence label", "Input origin", "Source"), row("---", "---", "---", "---", "---", "---"),
        ...figures.map((figure, index) => row(code(figure.field), code(figure.value), plain(figure.unit), label, origin, `[^${index + 1}]`))]
        : ["The run recorded no figures."]),
    ...long.map(line => `\n${line}`), "",
    "## Reviews", "",
    row("Use", "State"), row("---", "---"), ...ReviewScope.options.map(use => row(code(use), states[use])), "",
    ...reviews.map(review => `- ${code(review.scope)}: ${review.decision} by ${code(review.reviewerId)} at ${review.decidedAt}. Reason: ${plain(review.reason)}`), "",
    "## Limitations", "", ...result.limitations.map(limitation => `- ${plain(limitation)}`), "",
    "## Not recorded", "", ...(absent.length ? absent : ["Every item is recorded."]), "",
    "## Check and reproduce", "",
    "From the `platform` folder of a GeFi checkout that holds this model version, after `pnpm install`:", "",
    "```sh", "pnpm evidence:verify <this archive>", ...(records.reproduction ? ["pnpm evidence:reproduce <this archive>"] : []), "```", "",
    ...(records.reproduction ? [`Recorded replay: ${code(records.reproduction.command)} (${code(records.reproduction.replayClass)}).`, ""] : []),
    ...figures.map((figure, index) => `[^${index + 1}]: Run ${run}, field ${code(figure.field)}.`),
  ].join("\n").trimEnd() + "\n";
}
