/**
 * The editorial record of research publications (#1534), kept apart from any product release. A study has numbered
 * revisions that never change once published, and a list of dated events. Its status is worked out from the events, so an
 * old address, a guide, a search answer and a citation cannot disagree about it.
 */
import { z } from "zod";
import data from "./publications.json" with { type: "json" };
import drill from "./publications-drill.json" with { type: "json" };
import type { GuideHit } from "./guide-search.ts";

const Day = z.iso.date(), Text = z.string().min(1), Sha = z.string().regex(/^[0-9a-f]{64}$/);
const Figure = z.object({ id: z.string().regex(/^[A-Za-z]+$/), label: Text, case: Text, path: Text, show: z.enum(["text", "months"]) }).strict();
const Revision = z.object({
  revision: z.number().int().positive(), title: Text, question: Text, summary: Text, also: Text, findings: z.array(Text).min(1), figures: z.array(Figure).min(1),
  source: z.object({ file: z.string().regex(/^services\/quant-engine\/tests\/reference_studies\/[\w.-]+\.json$/), sha256: Sha }).strict(),
  model: z.object({ versionId: Text, catalogueId: z.string().regex(/^GF-M\d\d$/), producer: Text }).strict(), codeRevision: z.string().regex(/^[0-9a-f]{40}$/),
  method: z.object({ sample: Text, comparator: Text, exclusions: Text, costs: Text, uncertainty: Text, tolerance: Text }).strict(),
  limits: z.array(Text).min(1), materials: z.object({ public: z.array(Text), restricted: z.array(Text), unavailable: z.array(Text) }).strict(),
  inputVintage: Text, dataCutoff: Day, evidenceType: z.enum(["synthetic_calculation", "synthetic_experiment"]), reviewType: z.enum(["none", "internal", "independent"]),
  author: Text, reviewer: Text.nullable(), reviewedOn: Day.nullable(), conflicts: Text.nullable(), funding: Text.nullable(), rights: Text.nullable(),
}).strict();
const Event = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("published"), revision: z.number().int().positive(), on: Day, by: Text, contentSha256: Sha }).strict(),
  z.object({ kind: z.literal("corrected"), revision: z.number().int().positive(), on: Day, by: Text, contentSha256: Sha, reason: Text, material: z.boolean() }).strict(),
  z.object({ kind: z.literal("withdrawn"), on: Day, by: Text, reason: Text }).strict(),
]);
const Study = z.object({ id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), revisions: z.array(Revision).min(1), events: z.array(Event) }).strict();
const Registry = z.object({ $comment: z.string().optional(), studies: z.array(Study) }).strict();
export type Revision = z.infer<typeof Revision>;
export type Study = z.infer<typeof Study>;

/** What a digest covers: the whole revision, with its keys in a fixed order. */
export function revisionContent(revision: Revision): string {
  const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, sorted(inner)])) : value;
  return JSON.stringify(sorted(revision));
}

/** Reads a registry and refuses one that breaks an editorial rule. `sha256` is passed in, so this stays free of Node. */
export function readRegistry(input: unknown): Study[] {
  const { studies } = Registry.parse(input);
  if (new Set(studies.map((study) => study.id)).size !== studies.length) throw new Error("publication_id_repeated");
  for (const { id, revisions, events } of studies) {
    const fail = (code: string): never => { throw new Error(`${id}: ${code}`); };
    revisions.forEach((row, index) => {
      if (row.revision !== index + 1) fail("revision_order");
      const used = [...row.findings.join(" ").matchAll(/\{(\w+)\}/g)].map((match) => match[1]!), known = row.figures.map((figure) => figure.id);
      if (new Set(known).size !== known.length || used.some((name) => !known.includes(name))) fail("figure_unknown_or_repeated");
      // A number typed into a finding has no source. Only a figure may state one.
      const typed = `${row.title} ${row.summary} ${row.findings.join(" ").replaceAll(/\{\w+\}/g, "")}`.match(/\d+/g) ?? [];
      const allowed = new Set(row.figures.flatMap((figure) => figure.case.match(/\d+/g) ?? []));
      if (typed.some((number) => !allowed.has(number))) fail("number_without_figure");
    });
    let next = 1, last = "";
    events.forEach((event, index) => {
      if (event.on < last) fail("event_order");
      last = event.on;
      if (event.kind === "withdrawn") { if (next === 1 || index !== events.length - 1) fail("withdrawal_out_of_place"); return; }
      if (event.revision !== next || (event.kind === "published") !== (next === 1)) fail("event_revision");
      next++;
      const row = revisions[event.revision - 1] ?? fail("event_revision");
      if (row.reviewType === "none" || !row.reviewer || !row.reviewedOn || !row.conflicts || !row.funding || !row.rights) fail("published_without_review_record");
      if (row.reviewer === row.author || row.reviewedOn! > event.on || row.dataCutoff > row.reviewedOn!) fail("review_not_valid");
    });
    if (revisions.length > next) fail("more_than_one_draft");
  }
  return studies;
}

export type Standing = "draft" | "current" | "corrected" | "withdrawn";
export const STANDING_TEXT: Readonly<Record<Standing, string>> = { draft: "Draft, not published", current: "Current", corrected: "Replaced by a correction", withdrawn: "Withdrawn" };
type Told = Extract<Study["events"][number], { on: string }>;

/** The newest published revision, or null while a study is only a draft. */
export const publishedRevision = (study: Study) => study.events.filter((event) => event.kind !== "withdrawn").length || null;
export const eventOf = (study: Study, revision: number): Told | undefined => study.events.find((event) => event.kind !== "withdrawn" && event.revision === revision);
export const withdrawal = (study: Study) => study.events.find((event) => event.kind === "withdrawn") as Extract<Study["events"][number], { kind: "withdrawn" }> | undefined;

/** The status of one revision today, whichever revision a link names. */
export function standing(study: Study, revision: number): Standing {
  const newest = publishedRevision(study);
  if (newest === null || revision > newest) return "draft";
  return withdrawal(study) ? "withdrawn" : revision < newest ? "corrected" : "current";
}

export const publicationHref = (id: string, revision?: number) => `/publications/${id}${revision ? `/${revision}` : ""}`;

/** A build made with GEFI_PUBLICATION_DRILL=1 shows invented studies, to rehearse a correction and a withdrawal. */
export const DRILL = typeof process !== "undefined" && process.env.GEFI_PUBLICATION_DRILL === "1";
export const STUDIES: readonly Study[] = readRegistry(DRILL ? drill : data);
export const findStudy = (id: string, studies = STUDIES) => studies.find((study) => study.id === id) ?? null;

/** Studies for a model version, for its guide. A withdrawn study stays linked with its status; a draft is never linked. */
export const studiesFor = (versionId: string, studies = STUDIES) =>
  studies.filter((study) => publishedRevision(study) !== null && study.revisions[publishedRevision(study)! - 1]!.model.versionId === versionId);

/** What search may offer: published studies that stand. Drafts and withdrawn studies never appear, not even as a snippet. */
export function publicationPassages(studies = STUDIES): GuideHit[] {
  return studies.flatMap((study) => {
    const newest = publishedRevision(study);
    if (newest === null || withdrawal(study)) return [];
    const row = study.revisions[newest - 1]!, on = eventOf(study, newest)!.on;
    return [{ title: `Study: ${row.title}`, also: row.also, text: row.summary, href: publicationHref(study.id), where: `Published study · ${on} · ${row.model.catalogueId} · ${row.model.versionId}${newest > 1 ? ` · corrected, revision ${newest}` : ""}` }];
  });
}
