import { z } from "zod";
import { Digest, Id, Status } from "./common";
import { ProtocolCriterion } from "./research-protocol";

/**
 * The result a benchmark suite keeps (#1269). `ci/benchmarks/<suite>.json` is the registered protocol and
 * `ci/benchmarks/results/<suite>.json` its result: `not_run` when registered, then what the command observed.
 * Each baseline has its own outcome. There is no overall one, so a comparison that was not run cannot hide behind a pass.
 */
export const BENCHMARK_RESULT_VERSION = "gefi.benchmark-result.v1" as const;

const Observation = z.object({ case: z.string().min(1), path: z.string().min(1), expected: z.json(), observed: z.json() }).strict();
export const Comparison = z.object({
  baselineId: Id, baselineKind: z.string().min(1), outcome: Status, reason: z.string().min(1).nullable(),
  /** The registered criteria this comparison is judged by, with their rationale. Empty when it has none. */
  tolerance: z.array(ProtocolCriterion),
  observed: z.object({
    compared: z.number().int().nonnegative(),
    differences: z.array(Observation),
    /** Registered checks the producer's interface does not return. They are neither passed nor failed. */
    notObserved: z.array(Observation.omit({ observed: true }).strict()),
  }).strict().nullable(),
}).strict().superRefine((c, ctx) => {
  const reject = (message: string) => ctx.addIssue({ code: "custom", message });
  if (c.outcome !== "passed" && c.reason === null) reject("an outcome other than passed needs its reason");
  if (c.outcome === "passed" && (c.reason !== null || !c.tolerance.length || !c.observed?.compared || c.observed.differences.length)) reject("a pass needs compared checks without a difference");
  if (c.outcome === "not_run" && c.observed !== null) reject("a comparison that was not run observed nothing");
});
export const BenchmarkResult = z.object({
  version: z.literal(BENCHMARK_RESULT_VERSION),
  suite: Id, experimentId: Id, protocolSha256: Digest,
  modelVersionId: Id, declarationSha256: Digest,
  /** Digests of what the references hold now: the case inputs, and the expected values. */
  inputSha256: Digest, referenceSha256: Digest,
  /** The commit the suite ran at, and the interpreter. Null until it runs. */
  sourceRevision: z.string().regex(/^[a-f0-9]{40}$/).nullable(), runtime: z.string().min(1).nullable(),
  comparisons: z.array(Comparison).min(1),
}).strict().superRefine((r, ctx) => {
  if (r.comparisons.some(c => c.outcome !== "not_run") && (r.sourceRevision === null || r.runtime === null)) {
    ctx.addIssue({ code: "custom", message: "a run needs its source revision and runtime" });
  }
});
export type BenchmarkResult = z.infer<typeof BenchmarkResult>;

export const hasRun = (result: BenchmarkResult) => result.sourceRevision !== null;
