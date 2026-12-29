import { z } from "zod";

/** What the application sends to ask for a qualified, model-specific specialist (#1602). The Python reference is
 * `ci/intelligence/specialists/application.py`; both are tested against the same cases.
 *
 * A request has no authority. The server takes the project, the permitted models and the datasets from the signed-in
 * user's session, and refuses what the request adds to them. It can ask for more evidence than the minimum, never less.
 *
 * Send `JSON.stringify` of the parsed result, not the text you received: `JSON.parse` reads `1.0` as 1, and Python does not. */
const Ident = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/);
const Pinned = z.string().regex(/^[a-z0-9][a-z0-9._+-]{0,127}$/).refine(v => !["latest", "main", "head"].includes(v), "Name an exact version.");
const Digest = z.string().regex(/^[a-f0-9]{64}$/);

const MAX_DEPTH = 32;
const wellFormed = (text: string) => !/\p{Surrogate}/u.test(text);
/** JSON that both languages read the same way. Exact decimals travel as text, so there are no fractions. */
const exact = (value: unknown, depth = 0): boolean => typeof value === "number" ? Number.isSafeInteger(value)
  : typeof value === "string" ? wellFormed(value)
  : value === null || typeof value === "boolean" ? true
  : typeof value !== "object" || depth > MAX_DEPTH ? false
  : Array.isArray(value) ? value.every(item => exact(item, depth + 1))
  : Object.entries(value).every(([key, item]) => key !== "__proto__" && wellFormed(key) && exact(item, depth + 1));
const distinct = (values: readonly string[]) => new Set(values).size === values.length;

export const SpecialistRequest = z.strictObject({
  schema: z.literal("gefi.intel.application-request.v1"),
  request_id: Ident,
  project: Ident,
  model: z.strictObject({ model_id: Ident, version: Pinned }),
  specialist: z.strictObject({ role: Ident, subrole: Ident.nullable(), tool: Ident }),
  datasets: z.array(z.strictObject({ dataset_id: Ident, revision: Pinned, sha256: Digest, use: z.enum(["analysis", "backtest", "reporting"]) }))
    .min(1).max(16).refine(rows => distinct(rows.map(r => r.dataset_id)), "Name each dataset once."),
  evidence: z.strictObject({
    requires: z.array(z.enum(["fault_tests", "independent_reference", "independent_review", "registered_study"])).refine(distinct, "Name each kind once."),
    max_age_days: z.int().min(1).max(365),
  }),
  // `z.record` would drop a `__proto__` key without a word, so this checks the value as received.
  arguments: z.custom<Record<string, unknown>>(v => typeof v === "object" && v !== null && !Array.isArray(v) && exact(v),
    "Use plain JSON, with fractions as text."),
}).refine(r => new TextEncoder().encode(JSON.stringify(r)).length <= 16_384, "The request is too large.");
export type SpecialistRequest = z.infer<typeof SpecialistRequest>;
