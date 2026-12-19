// #103: an index of the recorded studies by model-class protocol. It reads the drift-checked evaluation extract that
// /evaluation/evidence renders, plus retained study readers that have their own page (GF-M67), links each study to
// its recorded result and names its protocol identity. It never re-scores, re-labels a status or adds a study that
// neither source holds.
import { z } from "zod";

export const MODEL_CLASSES = [
  { id: "financial_reconciliation", label: "Financial reconciliation",
    asks: "Do deterministic calculations reproduce independently derived values and conserve amounts?" },
  { id: "predictive_evaluation", label: "Predictive evaluation",
    asks: "Do forecasts beat a declared baseline on held-out data, with uncertainty?" },
  { id: "generative_diagnostics", label: "Generative diagnostics",
    asks: "Do generated scenarios match the declared distribution targets better than a baseline?" },
  { id: "strategy_backtesting", label: "Strategy backtesting",
    asks: "How does a strategy perform on historical prices with costs, windows and execution constraints?" },
] as const;
export type ModelClassId = (typeof MODEL_CLASSES)[number]["id"];

export type IndexedStudy = Readonly<{
  experimentId: string;
  title: string;
  status: string;
  attempt: string;
  protocol: string;
  /** The pinned protocol file in the repository, the same link /evaluation/evidence gives under Sources. */
  protocolFile: string;
  protocolHref: string;
  resultHref: string;
}>;
export type ClassEntry = Readonly<{
  id: ModelClassId; label: string; asks: string; studies: readonly IndexedStudy[]; emptyNote: string | null;
}>;
export type ModelClassIndex =
  | { state: "available"; source: string; classes: readonly ClassEntry[] }
  | { state: "unavailable"; reason: string };

const digest = z.string().regex(/^[0-9a-f]{40,64}$/);
const pinned = z.object({ path: z.string().regex(/^platform\/[\w./-]+$/), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
// A study's sources must hold exactly one protocol file; the index links that file.
const protocolSource = z.record(z.string(), pinned).transform((files, ctx) => {
  const protocols = Object.values(files).filter((f) => /^platform\/evaluation\/(gfm_)?protocols\//.test(f.path));
  if (protocols.length !== 1) {
    ctx.addIssue({ code: "custom", message: "expected exactly one protocol source" });
    return z.NEVER;
  }
  return { protocol: protocols[0] };
});
// The same repository link the evidence page uses for its source files.
const REPO = "https://github.com/GenerativeFinance/gefi/blob/";
const extract = z.object({
  schema: z.literal("gefi.web.evaluation-evidence.v1"),
  runway: z.object({
    experiment: z.object({
      experimentId: z.string().min(1), protocolVersion: z.string().min(1), status: z.string().min(1),
      source: protocolSource,
    }),
  }),
  generator: z.object({
    experimentId: z.string().min(1), protocolId: z.string().min(1), protocolVersion: z.string().min(1),
    protocolCommit: digest, stage: z.string().min(1), attempt: z.union([z.string(), z.number()]), status: z.string().min(1),
    source: protocolSource,
  }),
  supplemental: z.array(z.object({
    experimentId: z.string().min(1), protocolId: z.string().min(1), protocolVersion: z.string().min(1),
    protocolCommit: digest, stage: z.string().min(1), attempt: z.union([z.string(), z.number()]), status: z.string().min(1),
    source: protocolSource,
  })),
});

const short = (value: string) => value.slice(0, 12);
// A study with a recorded protocol commit links the file at that commit, so the link opens the frozen protocol even
// if main later changes it. GF-M38 records only a SHA-256, so it links main and shows the hash to compare.
const file = (protocol: { path: string }, commit?: string) =>
  ({ protocolFile: protocol.path.replace(/^platform\//, ""), protocolHref: `${REPO}${commit ?? "main"}/${protocol.path}` });
// Which class each recorded protocol belongs to. A study the extract adds later stays out of the index until it is
// classified here, and the unit test fails so that it is not silently dropped.
export const PROTOCOL_CLASS: Record<string, ModelClassId> = {
  "GF-M38": "financial_reconciliation",
  "gfm50-stress-conservation": "financial_reconciliation",
  "gfm49-forecast-accuracy": "predictive_evaluation",
  "eng28-cashflow-generator": "generative_diagnostics",
  "gfm67-ranking-walk-forward": "strategy_backtesting",
};
const TITLE: Record<string, string> = {
  "GF-M38": "Runway reference cases",
  "gfm50-stress-conservation": "Securitization stress conservation",
  "gfm49-forecast-accuracy": "Working-capital cash-gap forecast accuracy",
  "eng28-cashflow-generator": "Cash-flow scenario generator",
  "gfm67-ranking-walk-forward": "Multifactor ranking walk-forward backtest",
};
const EMPTY_NOTE: Record<ModelClassId, string> = {
  financial_reconciliation: "No recorded reconciliation study is in the evaluation extract.",
  predictive_evaluation: "No recorded predictive study is in the evaluation extract.",
  generative_diagnostics: "No recorded generator study is in the evaluation extract.",
  strategy_backtesting: "No recorded strategy backtest is in the evaluation extract or a retained study reader.",
};

// A retained study reader with its own page. Its protocol file is linked at the commit its report records and must
// carry that report's protocol SHA-256, so a reader whose identity does not hold is refused rather than listed.
const retainedReader = z.object({
  experiment: z.string().min(1),
  attempt: z.string().min(1),
  status: z.string().min(1),
  protocolUrl: z.string(),
  protocolSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const READER_URL = /^https:\/\/github\.com\/GenerativeFinance\/gefi\/blob\/([0-9a-f]{40})\/(platform\/evaluation\/protocols\/([\w-]+)-v(\d+)\.json)$/;
export type RetainedStudy = Readonly<{ key: string; study: IndexedStudy }>;
export type RetainedResult = { state: "listed"; entry: RetainedStudy } | { state: "refused"; reason: string };

/** A retained reader as an index study, linked to its own result page. */
export function retainedStudy(reader: unknown, resultHref: string): RetainedResult {
  const parsed = retainedReader.safeParse(reader);
  const url = parsed.success ? READER_URL.exec(parsed.data.protocolUrl) : null;
  if (!parsed.success || !url) return { state: "refused", reason: "The retained reader does not name a pinned protocol file and SHA-256." };
  const [, commit, path, protocolId, version] = url;
  const r = parsed.data;
  return { state: "listed", entry: { key: protocolId, study: {
    experimentId: r.experiment, title: TITLE[protocolId] ?? protocolId, status: r.status, attempt: r.attempt,
    protocol: `${protocolId} v${version} · commit ${short(commit)} · sha256 ${short(r.protocolSha256)}`,
    ...file({ path }, commit), resultHref } } };
}

export function modelClassIndex(input: unknown, retained: readonly RetainedStudy[] = []): ModelClassIndex {
  const parsed = extract.safeParse(input);
  if (!parsed.success)
    return { state: "unavailable", reason: "The evaluation evidence extract does not match its schema, so no study is listed." };
  const data = parsed.data;
  const studies: { key: string; study: IndexedStudy }[] = [];
  const m38 = data.runway.experiment;
  studies.push({ key: m38.experimentId, study: {
    experimentId: m38.experimentId, title: TITLE[m38.experimentId] ?? m38.experimentId, status: m38.status, attempt: "registered study",
    protocol: `${m38.experimentId} ${m38.protocolVersion} · sha256 ${short(m38.source.protocol.sha256)}`,
    ...file(m38.source.protocol), resultHref: "/evaluation/evidence#m38-heading" } });
  const g = data.generator;
  studies.push({ key: g.protocolId, study: {
    experimentId: g.experimentId, title: TITLE[g.protocolId] ?? g.protocolId, status: g.status, attempt: `${g.stage} attempt ${g.attempt}`,
    protocol: `${g.protocolId} ${g.protocolVersion} · commit ${short(g.protocolCommit)}`,
    ...file(g.source.protocol, g.protocolCommit), resultHref: "/evaluation/evidence#eng28-heading" } });
  for (const s of data.supplemental) studies.push({ key: s.protocolId, study: {
    experimentId: s.experimentId, title: TITLE[s.protocolId] ?? s.protocolId, status: s.status, attempt: `${s.stage} attempt ${s.attempt}`,
    protocol: `${s.protocolId} ${s.protocolVersion} · commit ${short(s.protocolCommit)}`,
    ...file(s.source.protocol, s.protocolCommit), resultHref: `/evaluation/evidence#${s.experimentId.toLowerCase()}-heading` } });
  for (const r of retained)
    if (!studies.some(({ study }) => study.experimentId === r.study.experimentId)) studies.push({ key: r.key, study: r.study });
  const classes = MODEL_CLASSES.map((c) => {
    const inClass = studies.filter(({ key }) => PROTOCOL_CLASS[key] === c.id).map(({ study }) => study);
    return { ...c, studies: inClass, emptyNote: inClass.length ? null : EMPTY_NOTE[c.id] };
  });
  const source = "src/lib/m8/evaluation-evidence.json (gefi.web.evaluation-evidence.v1)" +
    retained.map((r) => ` and the retained ${r.study.experimentId} reader`).join("");
  return { state: "available", source, classes };
}

/** Protocol keys the extract holds that are not yet classified (should be empty). */
export function unclassified(input: unknown): string[] {
  const parsed = extract.safeParse(input);
  if (!parsed.success) return [];
  const keys = [parsed.data.runway.experiment.experimentId, parsed.data.generator.protocolId, ...parsed.data.supplemental.map((s) => s.protocolId)];
  return keys.filter((key) => !(key in PROTOCOL_CLASS));
}
