import { z } from "zod";
import manifest from "./scenario-reference-manifest.json" with { type: "json" };
import { scenarioDraftErrors, type ScenarioDraft } from "./scenario-reference.ts";

export const SCENARIO_PRODUCER = "cashflow-generator-1.3.1";
export const SCENARIO_DRAFT_STORAGE_KEY = "gefi:scenario-configurations";
export const MAX_SCENARIO_VARIANTS = 25;

const configuration = z.strictObject({
  task: z.string(), data: z.string(), horizon: z.string(), paths: z.string(),
  seed: z.string(), condition: z.string(), assurance: z.string(),
}).refine(draft => Object.keys(scenarioDraftErrors(draft)).length === 0);
const id = z.string().regex(/^LOCAL-DRAFT-[1-9][0-9]{0,9}$/);
const cases = z.strictObject({
  schema: z.literal(1),
  producer: z.string(),
  source: z.string(),
  next: z.number().int().min(1).max(10_000_000_000),
  selected: id.nullable(),
  variants: z.array(z.strictObject({ id, configuration })).max(MAX_SCENARIO_VARIANTS),
});

export type ScenarioSession = Pick<z.infer<typeof cases>, "next" | "selected" | "variants">;
export const emptyScenarioSession = (): ScenarioSession => ({ next: 1, selected: null, variants: [] });

export function sameScenarioDraft(left: ScenarioDraft, right: ScenarioDraft) {
  return (Object.keys(left) as (keyof ScenarioDraft)[]).every(key => left[key] === right[key]);
}

export function decodeScenarioSession(raw: string | null, source = manifest.source.sha256) {
  if (raw === null) return { kind: "ready" as const, session: emptyScenarioSession() };
  // The greatest valid collection is substantially smaller than this bound.
  if (raw.length > 16_384) return { kind: "invalid" as const };
  try {
    const parsed = cases.safeParse(JSON.parse(raw));
    if (!parsed.success) return { kind: "invalid" as const };
    const { producer, source: storedSource, selected, next, variants } = parsed.data;
    if (producer !== SCENARIO_PRODUCER || storedSource !== source) return { kind: "stale" as const };
    const ids = new Set(variants.map(variant => variant.id));
    if (ids.size !== variants.length || (selected !== null && !ids.has(selected)) ||
        variants.some(variant => Number(variant.id.slice("LOCAL-DRAFT-".length)) >= next)) {
      return { kind: "invalid" as const };
    }
    return { kind: "ready" as const, session: { selected, next, variants } };
  } catch {
    return { kind: "invalid" as const };
  }
}

export function encodeScenarioSession(session: ScenarioSession) {
  return JSON.stringify({ schema: 1, producer: SCENARIO_PRODUCER, source: manifest.source.sha256, ...session });
}

export function keepScenarioVariant(session: ScenarioSession, draft: ScenarioDraft): ScenarioSession | null {
  const checked = configuration.safeParse(draft);
  if (!checked.success) return null;
  const existing = session.variants.find(item => sameScenarioDraft(item.configuration, checked.data));
  if (existing) return { ...session, selected: existing.id };
  if (session.variants.length >= MAX_SCENARIO_VARIANTS || session.next >= 10_000_000_000) return null;
  const selected = `LOCAL-DRAFT-${session.next}`;
  return {
    selected,
    next: session.next + 1,
    variants: [...session.variants, { id: selected, configuration: checked.data }],
  };
}
