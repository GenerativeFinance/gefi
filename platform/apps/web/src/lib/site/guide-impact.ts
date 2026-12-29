/**
 * What help a staged change affects (#1533): the sections, fields, worked example, links and search entries of a guide.
 * It is worked out from the two declarations and the guide itself, so a new field cannot be missed by an old list.
 */
import { GUIDE_SECTIONS, guideEntry, type GuideSection } from "./model-guide-index.ts";
import { GUIDE_TEXT, guidePassages, guideSources } from "./model-guides.ts";

type Json = Record<string, unknown>;
export type StagedChange =
  | { kind: "declaration"; versionId: string; next: Json }
  | { kind: "label"; versionId: string; path: string; next: string }
  | { kind: "role_rule"; permission: string }
  | { kind: "availability"; versionId: string; runnable: boolean };
export type GuideImpact = { versionId: string; sections: GuideSection[]; fields: string[]; example: boolean; links: string[]; /** Search entries to rewrite. */ search: string[] };

/** Where each part of a declaration is explained. A part that is not listed affects every section. */
const EXPLAINED_IN: Readonly<Record<string, readonly GuideSection[]>> = {
  inputSchema: ["inputs", "refusals", "example"], outputSchema: ["outputs", "example"], producer: ["steps", "outputs", "refusals", "example", "reproduce"],
  units: ["inputs", "outputs", "example"], rounding: ["steps", "outputs", "example"], horizon: ["inputs", "refusals", "limits"], missingValues: ["inputs", "outputs", "limits"],
  policy: ["inputs", "outputs", "refusals"], permittedUse: ["purpose"], limitations: ["limits"], capability: ["purpose"], evidence: ["example", "limits"], issue: [],
};
/**
 * The project permission behind the steps a section describes: `runs:write` to calculate and be refused, and the last four to ask
 * for a review and export. guide-impact.test.mjs compares these names with the API's own source.
 */
export const SECTION_PERMISSIONS: Readonly<Partial<Record<GuideSection, readonly string[]>>> = {
  inputs: ["runs:write"], refusals: ["runs:write"], reproduce: ["evidence:write", "models:read", "runs:read", "evidence:read"],
};
/** Pages outside the guide that link to it, and the section they open. guide-impact.test.mjs finds these in the source. */
export const GUIDE_LINKS: readonly { from: string; section: GuideSection | null }[] = [
  { from: "app/(public)/resources/model-guides/page.tsx", section: null }, { from: "components/m8/run-record/run-record-view.tsx", section: null },
  { from: "components/m8/venture-round-pack/round-pack-view.tsx", section: "inputs" }, { from: "components/m8/venture-round-pack/round-pack-view.tsx", section: "outputs" },
  { from: "lib/m8/model-register-record.ts", section: null },
  { from: "components/site/publication.tsx", section: null },
];

/** Every field of a schema with the rules on it, as the guides name fields: `cash.events[].date`. */
export function schemaFields(schema: unknown, path = "", required = true): Map<string, string> {
  const fields = new Map<string, string>(), node = (schema ?? {}) as Json;
  const add = (inner: Map<string, string>) => { for (const [key, rules] of inner) fields.set(key, fields.has(key) ? [fields.get(key), rules].sort().join("|") : rules); };
  const { oneOf, properties, items, required: names, ...rules } = node as { oneOf?: unknown[]; properties?: Json; items?: unknown; required?: string[] } & Json;
  if (oneOf) for (const option of oneOf) add(schemaFields(option, path, required));
  else if (properties) for (const [key, value] of Object.entries(properties)) add(schemaFields(value, path ? `${path}.${key}` : key, names?.includes(key) ?? false));
  else if (items) for (const [key, inner] of schemaFields(items, `${path}[]`, required)) fields.set(key, `${JSON.stringify(rules)}${inner}`);
  else fields.set(path, `${required ? "required" : "optional"}${JSON.stringify(rules)}`);
  return fields;
}
export function changedFields(before: unknown, after: unknown): string[] {
  const old = schemaFields(before), now = schemaFields(after);
  return [...new Set([...old.keys(), ...now.keys()])].filter((path) => old.get(path) !== now.get(path)).sort();
}

function impact(versionId: string, sections: Iterable<GuideSection>, fields: readonly string[] = []): GuideImpact {
  const wanted = new Set(sections), ordered = GUIDE_SECTIONS.filter((section) => wanted.has(section)), text = GUIDE_TEXT[versionId]!;
  const labels = new Set([...text.inputs, ...text.outputs].filter(({ path }) => fields.includes(path)).map(({ label }) => label));
  const passages = guidePassages().filter(({ where }) => where.endsWith(` · ${versionId}`));
  return { versionId, sections: ordered, fields: [...fields], example: wanted.has("example"),
    links: [...new Set(GUIDE_LINKS.filter(({ section }) => section === null || wanted.has(section)).map(({ from }) => from))],
    search: passages.filter(({ title, href }) => {
      const section = href.slice(href.indexOf("#") + 1) as GuideSection;
      return wanted.has(section) && (!labels.size || (section !== "inputs" && section !== "outputs") || labels.has(title));
    }).map(({ title }) => title) };
}

/** The guides a change affects, each with what to check. Each is withheld, and leaves the search, until `recheckIssue` finds nothing. */
export function guideImpact(change: StagedChange): GuideImpact[] {
  if (change.kind === "role_rule") {
    const sections = GUIDE_SECTIONS.filter((section) => SECTION_PERMISSIONS[section]?.includes(change.permission));
    return sections.length ? Object.keys(GUIDE_TEXT).map((versionId) => impact(versionId, sections)) : [];
  }
  const entry = guideEntry(change.versionId), sources = guideSources(change.versionId), text = GUIDE_TEXT[change.versionId];
  if (!entry || !sources || !text) return [];
  if (change.kind === "availability") return change.runnable ? [] : [impact(change.versionId, GUIDE_SECTIONS)];
  if (change.kind === "label") {
    const inInputs = text.inputs.some(({ path, label }) => path === change.path && label !== change.next), inOutputs = text.outputs.some(({ path, label }) => path === change.path && label !== change.next);
    return inInputs || inOutputs ? [impact(change.versionId, [...(inInputs ? ["inputs" as const] : []), ...(inOutputs ? ["outputs" as const] : [])], [change.path])] : [];
  }
  const before = sources.declaration as unknown as Json;
  const parts = [...new Set([...Object.keys(before), ...Object.keys(change.next)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(change.next[key]));
  if (!parts.length) return [];
  const sections = parts.flatMap((key) => (Object.hasOwn(EXPLAINED_IN, key) ? EXPLAINED_IN[key]! : GUIDE_SECTIONS));
  // Any change gives the declaration another digest, and a guide belongs to one digest.
  return [impact(change.versionId, sections, [...changedFields(before.inputSchema, change.next.inputSchema), ...changedFields(before.outputSchema, change.next.outputSchema)])];
}

export type GuideRecheck = { reviewer: string; checkedOn: string; declarationSha256: string; exampleMatched: boolean; refusalSeen: string };
/** Whether a withheld guide may be shown again: a named person ran the example and saw a refusal, on exactly this declaration. */
export function recheckIssue(versionId: string, declarationSha256: string, record: GuideRecheck | null): string | null {
  if (!record || !record.reviewer.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(record.checkedOn)) return "A named reviewer has not checked this guide again.";
  if (record.declarationSha256 !== declarationSha256) return "The reviewer checked another declaration.";
  if (!record.exampleMatched) return "The worked example did not give the recorded result.";
  if (!GUIDE_TEXT[versionId]?.refusals.some(({ code }) => code === record.refusalSeen)) return "The reviewer did not see one of this version's refusals.";
  return null;
}
