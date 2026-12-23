import { z } from "zod";
import { Digest, Id, InputOrigin, Status, Timestamp } from "./common";
import { Criterion } from "./evidence";

/**
 * The closed research-protocol schema (#1268): what a study registers before its first attempt. An unknown key fails at
 * every level, here and in the exported `research-protocol.schema.json`. `ci/study-protocol-check.mts` holds every
 * newly registered protocol to it; protocols registered earlier are grandfathered by digest and never rewritten.
 *
 * Two fields follow the owner's answer to #1258 (23 December 2026, rows 1 and 2):
 * - row 1: every threshold belongs to its protocol, is fixed before execution and carries a rationale; an exact
 *   invariant is an `eq` criterion;
 * - row 2: a study whose author had already viewed the data is `exploratory`, never `confirmatory`.
 *
 * A protocol states no result. The only outcome words here are #1289's (`Status`).
 */
export const RESEARCH_PROTOCOL_VERSION = "gefi.research-protocol.v1" as const;

const Text = z.string().regex(/\S/);
const Texts = z.array(Text).min(1);

/** The four model classes of the web's `MODEL_CLASSES` index; `ci/tests/study-protocol-check.test.mts` holds them equal. */
export const ModelClass = z.enum(["financial_reconciliation", "predictive_evaluation", "generative_diagnostics", "strategy_backtesting"]);

/** What the author knew of the data at registration. `previously_viewed` can only be exploratory (#1258 row 2). */
const PriorAccess = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_viewed"), designation: z.enum(["confirmatory", "exploratory"]), statement: Text }).strict(),
  z.object({ kind: z.literal("registered_before_access"), designation: z.enum(["confirmatory", "exploratory"]), accessLog: Text }).strict(),
  z.object({ kind: z.literal("previously_viewed"), designation: z.literal("exploratory"), statement: Text }).strict(),
]);

const InformationCutoff = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("timestamp"), at: Timestamp }).strict(),
  z.object({ kind: z.literal("not_applicable"), reason: Text }).strict(),
]);

const Split = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("held_out"), train: Text, validation: Text, test: Text, leakageControls: Texts }).strict(),
  z.object({ kind: z.literal("no_fitting"), test: Text, rationale: Text, leakageControls: Texts }).strict(),
]);

const Randomness = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("deterministic") }).strict(),
  z.object({ kind: z.literal("seeded"), seeds: z.array(z.number().int().nonnegative()).min(1) }).strict(),
]);

const Dependencies = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stdlib_only") }).strict(),
  z.object({ kind: z.literal("lockfile"), path: Text, sha256: Digest }).strict(),
]);

export const ProtocolCriterion = Criterion.extend({ basis: z.enum(["exact_invariant", "preregistered_threshold"]), rationale: Text }).strict();

const duplicates = (ids: string[]) => new Set(ids).size !== ids.length;

export const ResearchProtocol = z.object({
  schemaVersion: z.literal(RESEARCH_PROTOCOL_VERSION),
  /** The form study discovery (`ci/registered-studies.mts`) accepts, such as GF-M42 or GF-M42-XY. */
  experimentId: z.string().regex(/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/),
  version: Id,
  /** The earlier registered version this one is based on, by the digest of its file. It keeps that version's executable
   * fields (for a GF-M experiment its population, grid and descriptive metrics), which this schema does not hold. */
  extends: z.object({ version: Id, sha256: Digest }).strict().optional(),
  title: Text,
  registeredAt: Timestamp,
  registeredBy: Text,
  declaredBeforeExecution: z.literal(true),
  researchQuestion: z.object({ question: Text, rationale: Text }).strict(),
  hypothesis: z.object({ statement: Text, null: Text }).strict(),
  use: z.object({ intended: Text, prohibited: Texts }).strict(),
  modelClass: ModelClass,
  data: z.object({
    sources: z.array(z.object({ name: Id, origin: InputOrigin, rights: Text, snapshotSha256: Digest.nullable() }).strict()).min(1),
    informationCutoff: InformationCutoff,
    priorAccess: PriorAccess,
  }).strict(),
  split: Split,
  metrics: z.array(z.object({ id: Id, unit: z.string().min(1), description: Text, uncertaintyMethod: Text }).strict()).min(1),
  baselines: z.array(z.object({ id: Id, kind: Text, source: Text }).strict()).min(1),
  criteria: z.array(ProtocolCriterion).min(1),
  selection: z.object({ experimentCount: z.number().int().positive(), process: Text }).strict(),
  environment: z.object({ runtime: Text, command: Text, dependencies: Dependencies, randomness: Randomness }).strict(),
  limitations: Texts,
  deploymentConditions: Texts,
  reviewRequirement: Text,
  /** `onEarlyStop` is the outcome an early stop records. A study stopped early never passes. */
  stoppingRule: z.object({ rule: Text, onEarlyStop: Status.extract(["blocked", "failed", "inconclusive"]) }).strict(),
}).strict().superRefine((p, ctx) => {
  // Cross-field rules. JSON Schema cannot state these, so the exported schema omits them; CI validates with this one.
  const reject = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (p.extends?.version === p.version) reject(["extends", "version"], "a version cannot extend itself");
  if (duplicates(p.data.sources.map(s => s.name))) reject(["data", "sources"], "duplicate source name");
  if (duplicates(p.metrics.map(m => m.id))) reject(["metrics"], "duplicate metric id");
  if (duplicates(p.baselines.map(b => b.id))) reject(["baselines"], "duplicate baseline id");
  if (duplicates(p.criteria.map(c => c.id))) reject(["criteria"], "duplicate criterion id");
  p.criteria.forEach((criterion, i) => {
    const metric = p.metrics.find(m => m.id === criterion.metricId);
    if (!metric) reject(["criteria", i, "metricId"], "criterion names no registered metric");
    else if (metric.unit !== criterion.unit) reject(["criteria", i, "unit"], "criterion unit differs from its metric");
    if (criterion.basis === "exact_invariant" && criterion.operator !== "eq") reject(["criteria", i, "operator"], "an exact invariant is an eq criterion");
  });
  p.data.sources.forEach((source, i) => {
    if (source.origin === "source_snapshot" && source.snapshotSha256 === null) reject(["data", "sources", i, "snapshotSha256"], "a source snapshot needs its digest");
  });
  if (p.data.informationCutoff.kind !== "timestamp" && p.data.sources.some(s => s.origin === "source_snapshot")) {
    reject(["data", "informationCutoff"], "a source snapshot needs a dated information cutoff");
  }
});
export type ResearchProtocol = z.infer<typeof ResearchProtocol>;

/** The first violation as `field` or `field.sub.0.leaf` (an unknown key is named itself), or null when valid. */
export function protocolViolation(value: unknown): string | null {
  const parsed = ResearchProtocol.safeParse(value);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0]!;
  const path = [...issue.path, ...(issue.code === "unrecognized_keys" ? [issue.keys[0]!] : [])];
  return path.map(String).join(".") || "document";
}

/** JSON Schema 2020-12 of the structural rules; `research-protocol.schema.json` is this value, checked for drift. */
export const researchProtocolJsonSchema = () => ({ ...z.toJSONSchema(ResearchProtocol), title: "GeFi research protocol", $id: RESEARCH_PROTOCOL_VERSION });
