/**
 * #1541: what the model evidence register records for one workspace definition, what it does not record, and which
 * records are missing before a run could be considered. Read from the committed register by slug, never by number.
 * Server only: the register is a large file and must not reach the browser bundle.
 *
 * Nothing here says that a model can run. The page has no capability service and no project, so the strongest
 * statement it can make is that a routed API version is recorded.
 */
import { MODEL_EVIDENCE_REGISTER, REGISTER_PATH, modelEvidenceFor, type ModelEvidence, type RegisterFile } from "../site/model-evidence.ts";
import { guideHref, guideState } from "../site/model-guide-index.ts";
import { evidenceStateLabel } from "./model-register-filter.ts";
import { rankingBacktest } from "./retained-ranking-backtest.ts";

const REPOSITORY = "https://github.com/GenerativeFinance/gefi";
const BLOB = `${REPOSITORY}/blob/main/`;
export const REGISTER_HREF = BLOB + REGISTER_PATH;

/** How a declared version relates to the registered experiment (ci/model-declarations.mts, docs/financial/experiment-coverage.md). */
export const VERSION_RELATIONS: Readonly<Record<string, string>> = Object.freeze({
  admitted_version: "The experiment measured this version",
  revision_of_admitted: "Another version of the measured module. The experiment did not measure this one",
  separate_producer: "A separate module. The experiment says nothing about it",
  no_registered_experiment: "No result is admitted for the experiment that this file names",
});

export type DeclaredVersion = Readonly<{ version: string; file: string; sha256: string; relation: string; meaning: string; href: string }>;

export type RegisterRecord = Readonly<{
  slug: string;
  /** False when the register has no row for the slug; then nothing else is assumed. */
  loaded: boolean;
  evidence: ModelEvidence;
  /** The evidence state's own label, when the headline label comes from the catalogue entry instead. */
  stateLabel: string | null;
  versions: readonly DeclaredVersion[];
  routedApiVersions: readonly string[];
  issue: Readonly<{ number: number; href: string }> | null;
  /** The accountable owner that every declared version names, else null. An owner is not a reviewer or an approval. */
  owner: string | null;
  /** Without one owner for the model: the versions that have their own. */
  ownedVersions: readonly Readonly<{ version: string; owner: string }>[];
}>;

/**
 * Pages on this site that read one registered study's committed report (#1549), by study id. Add a study only after
 * checking that the page reads that exact study; model-register-study-page.test.mjs checks each route exists.
 */
export const STUDY_PAGES: Readonly<Record<string, string>> = Object.freeze({
  "gfm67-ranking-walk-forward": "/evaluation/ranking-backtest",
});

const bp = (ratio: number) => (ratio * 10_000).toFixed(1);
const { advantage } = rankingBacktest;
/** What a study with its own page measured, in that page's words. Figures come from the study's committed report only. */
export const STUDY_SUMMARIES: Readonly<Record<string, string>> = Object.freeze({
  "gfm67-ranking-walk-forward": `${rankingBacktest.scoredWindows} of ${rankingBacktest.declaredWindows} windows scored on ${rankingBacktest.firms} synthetic firms. `
    + `Paired net advantage ${bp(advantage.value)} bp, ${advantage.confidence * 100}% interval ${bp(advantage.low)} to ${bp(advantage.high)} bp. Market performance was unmeasured.`,
});

/** The study id and in-app page of a register item, or null when the item is not a registered study with its own page. */
export function studyPageFor(item: Readonly<{ kind: string; id: string }>): Readonly<{ studyId: string; href: string }> | null {
  if (item.kind !== "registered_study") return null;
  const studyId = item.id.split(" · ")[0];
  return Object.hasOwn(STUDY_PAGES, studyId) ? { studyId, href: STUDY_PAGES[studyId] } : null;
}

/** Things #1541 asks an entry to state that the register has no field for. */
export const UNRECORDED_FIELDS: readonly string[] = ["The decision the model is meant to support", "The datasets it depends on", "A user guide"];

export function registerRecordFor(slug: string, source: RegisterFile | null = MODEL_EVIDENCE_REGISTER): RegisterRecord {
  const row = source?.models.find((model) => model.slug === slug) ?? null;
  const evidence = modelEvidenceFor(slug, source);
  if (!row) return { slug, loaded: false, evidence, stateLabel: null, versions: [], routedApiVersions: [], issue: null, owner: null, ownedVersions: [] };
  const facts = row as typeof row & { routedApiVersions: string[]; issue: number | null; owner: string };
  const stateLabel = evidenceStateLabel(row.evidenceState);
  return {
    slug, loaded: true, evidence,
    stateLabel: stateLabel === evidence.headline.label ? null : stateLabel,
    versions: (row.declaredVersions as unknown as { version: string; file: string; sha256: string; relation: string }[]).map((declared) => {
      const meaning = VERSION_RELATIONS[declared.relation];
      if (!meaning) throw new Error(`register_relation_unknown:${slug}:${declared.relation}`);
      return { version: declared.version, file: declared.file, sha256: declared.sha256, relation: declared.relation, meaning,
        href: `${BLOB}platform/services/quant-engine/declarations/${declared.file}` };
    }),
    routedApiVersions: facts.routedApiVersions,
    issue: facts.issue === null ? null : { number: facts.issue, href: `${REPOSITORY}/issues/${facts.issue}` },
    owner: facts.owner === "unassigned" ? null : facts.owner,
    ownedVersions: facts.owner === "unassigned" ? row.declaredVersions.flatMap(({ version, owner }) => owner === null ? [] : [{ version, owner }]) : [],
  };
}

export type RunRecords = Readonly<{
  /** Missing records in the order they are needed; the first is the one to name first. */
  missing: readonly string[];
  /** Said when a routed version is recorded. It is not an approval. */
  routed: string | null;
}>;

export const NOT_CONNECTED = "This page is not connected to the capability service and cannot read project approval, so it cannot start a model.";

export function runRecords(record: RegisterRecord): RunRecords {
  if (!record.loaded) return { missing: ["The register row for this model could not be read, so nothing is assumed."], routed: null };
  const label = record.stateLabel ?? record.evidence.headline.label;
  const passed = record.evidence.headline.label === "Synthetic experiment passed";
  const missing = [
    record.versions.length === 0 && "No version of this model is declared.",
    !passed && `No passed result is recorded for this model’s own experiment. The register says: ${label}.`,
    passed && record.versions.length > 0 && !record.versions.some((version) => version.relation === "admitted_version")
      && "The passed experiment did not measure any version declared here.",
    record.routedApiVersions.length === 0 && "No API version is routed for this model.",
  ].filter((reason): reason is string => Boolean(reason));
  return {
    missing,
    routed: record.routedApiVersions.length
      ? `A routed API version is recorded: ${record.routedApiVersions.join(", ")}. This page cannot read whether a project may use it.` : null,
  };
}

const PACK = { href: "/venture-round-pack", name: "Venture round pack" };
const ON_A_DATASET = { href: "/workspace/datasets", name: "Run with a dataset snapshot" };
const MODELS = { href: "/workspace/models", name: "Authorized models" };
/** The page that starts and saves a run of one exact version on a project. Every other routed version gets its form from the
 * contract that the service returns, on the page of authorized models (#1542). The ids are written out: importing them from those pages would bring their API client into every model page. The test compares them. */
const RUN_PAGES: Readonly<Record<string, Readonly<{ href: string; name: string }>>> = {
  "vc-valuation-1_0_0": PACK, "runway-1_0_0": PACK, "startup-1_0_0": PACK,
  "liquidation-1_0_0": ON_A_DATASET, "real-options-1_0_0": ON_A_DATASET,
};
export type RunPath = Readonly<{ versionId: string; page: Readonly<{ href: string; name: string }>; guide: string | null }>;

/** Where a routed version is used and explained. A guide written for another declaration of the version is not linked. */
export function runPaths(record: RegisterRecord): readonly RunPath[] {
  return record.routedApiVersions.map((versionId) => {
    const declared = record.versions.find(({ version }) => version.replaceAll(".", "_") === versionId);
    return { versionId, page: RUN_PAGES[versionId] ?? MODELS,
      guide: guideState(versionId, declared?.sha256 ?? null) === "current" ? guideHref(versionId) : null };
  });
}

/** Catalogue-wide figures, counted from the rows. The register file's own totals are not used. */
export function registerCoverage(source: RegisterFile = MODEL_EVIDENCE_REGISTER) {
  const records = source.models.map((model) => registerRecordFor(model.slug, source));
  return {
    total: records.length,
    withDeclaredVersion: records.filter((record) => record.versions.length > 0).length,
    withRoutedApiVersion: records.filter((record) => record.routedApiVersions.length > 0).length,
    withOwner: records.filter((record) => record.owner !== null).length,
    withOwnerForSomeVersions: records.filter((record) => record.ownedVersions.length > 0).length,
  };
}
