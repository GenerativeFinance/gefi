// Reproduces the result an evidence bundle describes (#1265).
// From platform/: pnpm evidence:reproduce <bundle-file.json | export.tar> [--python <path>] [--allow-environment-difference]
// Prints one JSON result; `pnpm -s` keeps pnpm's own lines out of it.
// Exit codes: 0 identical, 1 different, 2 not reproducible, inconclusive or invalid use.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { pinnedCashProducer } from "../apps/api/src/cash-producer.ts";
import { valuationOptionsFromEnvironment } from "../apps/api/src/valuation-producer.ts";
import { environmentIdentity, sourceIdentity } from "../ci/financial-identity.mts";
import { loadProtocols, producerIdentity } from "../ci/gfm-experiment-admission.mts";
import { protocolVersions } from "../ci/gfm-protocol-revision.mts";
import { WALL_CLOCK_METRICS, replayGfmExperiments } from "../ci/gfm-replay.mts";
import { bytesDigest, canonical, digest, type Admission } from "../packages/schemas/src/domain/common.ts";
import { EVIDENCE_ITEMS, EvidenceBundle, Reproduction, buildEvidenceBundle, type EvidenceRecords } from "../packages/schemas/src/domain/evidence-bundle.ts";
import { readEvidencePack } from "../packages/schemas/src/domain/evidence-pack.ts";
import { Attempt, ManifestRepository, OutputReceipt, RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { CashFlowArtifactV1, CashInputV1 } from "../packages/schemas/src/financial-cash-v1.ts";

/**
 * A bundle holds references only, so the file carries the records it references beside it. The command rebuilds the
 * bundle from the records, compares it with the given one item by item, then executes the run again from this checkout
 * and compares the output with the receipt. It reads and prints; it stores nothing and changes no record.
 */
export const BUNDLE_FILE_VERSION = "gefi.evidence-bundle-file.v1" as const;
export const REPRODUCTION_VERSION = "gefi.evidence-reproduction.v1" as const;

const platform = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string) => join(platform, path);

type Item = (typeof EVIDENCE_ITEMS)[number] | "replays" | "bundle";
type Difference = "environment" | "source";
export type Reproduced = {
  version: typeof REPRODUCTION_VERSION;
  /** `inconclusive` is an approximate rerun: it is never a reproduction, whether or not the outputs match. */
  outcome: "identical" | "different" | "not_reproducible" | "inconclusive";
  bundleDigest?: string;
  subject?: EvidenceBundle["subject"];
  /** The first differing item, in the bundle's order; `replays` and `bundle` come after the twelve. */
  item?: Item;
  reason?: string;
  detail?: string;
  /** What this runner does not share with the original run. */
  runnerDifferences?: Difference[];
  outputMatch?: boolean;
  expectedOutput?: string;
  observedOutput?: string;
};

/** Stops with a reason: the run cannot be executed here, which says nothing about its result. */
class NotReproducible extends Error {
  constructor(readonly reason: string, readonly detail?: string, readonly runnerDifferences?: Difference[]) { super(reason); }
}

const base64 = (bytes: Uint8Array | null | undefined) => (bytes ? Buffer.from(bytes).toString("base64") : null);
const fromBase64 = (value: unknown) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || Buffer.from(value, "base64").toString("base64") !== value) throw new Error("base64");
  return new Uint8Array(Buffer.from(value, "base64"));
};

/** Builds the bundle and the file content `pnpm evidence:reproduce` reads. */
export async function evidenceBundleFile(records: EvidenceRecords, given?: EvidenceBundle) {
  const bundle = given ?? await buildEvidenceBundle(records);
  return { version: BUNDLE_FILE_VERSION, bundle, records: { ...records, artifact: base64(records.artifact), protocol: base64(records.protocol) } };
}

function readBundleFile(input: unknown): { bundle: EvidenceBundle; records: EvidenceRecords } {
  try {
    const { version, bundle, records } = input as { version: unknown; bundle: unknown; records: Record<string, unknown> };
    if (version !== BUNDLE_FILE_VERSION) throw new Error("version");
    return { bundle: EvidenceBundle.parse(bundle),
      records: { ...records, artifact: fromBase64(records.artifact) ?? undefined, protocol: fromBase64(records.protocol) } as EvidenceRecords };
  } catch {
    throw new NotReproducible("bundle_file_invalid");
  }
}

/** The first item whose references differ from the records', or null when the records are the bundle's. */
async function firstDifference(bundle: EvidenceBundle, records: EvidenceRecords): Promise<{ item: Item; detail?: string } | null> {
  let rebuilt: EvidenceBundle;
  try {
    rebuilt = await buildEvidenceBundle(records);
  } catch (error) {
    // The records no longer belong together, so there is no second bundle to compare: compare what each record states.
    const item = await changedRecord(bundle, records);
    const code = error instanceof Error && /^(?:evidence_bundle|manifest)_[a-z_]+$/.test(error.message) ? error.message : "evidence_records_invalid";
    if (!item) throw new NotReproducible("records_inconsistent", code);
    return { item, detail: code };
  }
  const item = EVIDENCE_ITEMS.find(name => canonical(rebuilt.items[name]) !== canonical(bundle.items[name]));
  if (item) return { item };
  if (canonical(rebuilt.replays) !== canonical(bundle.replays)) return { item: "replays" };
  return rebuilt.bundleDigest === bundle.bundleDigest && canonical(rebuilt) === canonical(bundle) ? null : { item: "bundle" };
}

async function changedRecord(bundle: EvidenceBundle, records: EvidenceRecords): Promise<Item | null> {
  const recorded = async (record: unknown) => {
    try { return await bytesDigest(new TextEncoder().encode(canonical(record))); } catch { return null; }
  };
  const body = (records.manifest as { body?: Partial<RunManifest["body"]> } | null)?.body ?? {};
  const stated: [Item, string, string | null | undefined][] = [
    ["modelVersion", "engine", body.engine?.sha256],
    ["cutoffAndSplit", "protocol", records.protocol && await bytesDigest(records.protocol)],
    ["configuration", "configuration", await digest("configuration", body.parameters ?? null).catch(() => null)],
    ["runtime", "source", body.sourceDigest],
    ["runtime", "environment", body.environmentDigest],
    ["validation", "manifest", await recorded(records.manifest)],
    ["validation", "plan", await recorded(records.plan)],
    ["validation", "attempt", await recorded(records.attempt)],
    ["validation", "result", await recorded(records.result)],
    ["validation", "receipt", records.receipt === null ? null : await recorded(records.receipt)],
    ["validation", "artifact", records.artifact && await bytesDigest(records.artifact)],
  ];
  for (const [name, kind, sha256] of stated) {
    const item = bundle.items[name as (typeof EVIDENCE_ITEMS)[number]];
    const reference = "bound" in item ? item.bound.find(ref => ref.kind === kind) : undefined;
    // Artifact bytes may be left out of the records; a reference without them is not a difference.
    if (kind === "artifact" && !records.artifact) continue;
    if ((reference?.sha256 ?? null) !== (sha256 ?? null)) return name;
  }
  return null;
}

type Runner = {
  differences: Difference[];
  /** True when a metric of this result is elapsed time, so no rerun can be exact. */
  wallClock?: boolean;
  execute(exact: boolean): Promise<Uint8Array | { failure: string }>;
};
type Run = { manifest: RunManifest; attempt: Attempt; receipt: OutputReceipt; records: EvidenceRecords };

/** The producers check their own module bytes against the approved digests when they load. */
async function load<T>(producer: () => Promise<T>): Promise<T> {
  try {
    return await producer();
  } catch (error) {
    const missing = error as { code?: unknown; path?: unknown } | null;
    // A missing file is named by its place in this checkout, so that the reader knows what to restore.
    if (missing?.code === "ENOENT" && typeof missing.path === "string") throw new NotReproducible("producer_unavailable", `missing:${relative(platform, missing.path)}`);
    throw new NotReproducible("producer_unavailable", error instanceof Error && /^[\w:.,-]{1,200}$/.test(error.message) ? error.message : undefined);
  }
}
const requireSame = (pairs: [string, unknown, unknown][]) => {
  const changed = pairs.filter(([, now, then]) => canonical(now ?? null) !== canonical(then ?? null)).map(([name]) => name);
  if (changed.length) throw new NotReproducible("producer_differs", changed.join(","));
};
const outcomeBytes = (reason: string) => {
  // An upper-case code is the model refusing the input. Anything else is this runner failing to run it.
  if (/^[A-Z_]+$/.test(reason)) return { failure: reason };
  throw new NotReproducible("execution_failed", reason);
};

async function cashRunner({ manifest: { body, manifestId }, attempt }: Run, python: string): Promise<Runner> {
  const producer = await load(() => pinnedCashProducer(python));
  requireSame([["engine", producer.engineDigest, body.engine.sha256], ["source_revision", producer.sourceRevision, body.sourceRevision],
    ["source", producer.engineDigest, body.sourceDigest]]);
  const input = CashInputV1.safeParse(body.parameters.input);
  if (!input.success) throw new NotReproducible("input_not_in_bundle");
  return {
    differences: producer.environmentDigest === body.environmentDigest ? [] : ["environment"],
    async execute() {
      // The artifact names its environment. The original's is used, so that a rerun elsewhere compares what was computed;
      // `runnerDifferences` says that the environment was another one. The artifact is compared, never stored.
      const outcome = await producer.produce(input.data, { scope: body.scope, runId: attempt.runId, attemptId: attempt.id, manifestId,
        sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: body.environmentDigest });
      if ("reason" in outcome) return outcomeBytes(outcome.reason);
      const artifact = CashFlowArtifactV1.safeParse(outcome.artifact);
      if (!artifact.success) throw new NotReproducible("execution_failed", "cash_artifact_invalid");
      return new TextEncoder().encode(canonical(artifact.data));
    },
  };
}

async function valuationRunner({ manifest: { body, manifestId }, attempt }: Run, python: string): Promise<Runner> {
  const producers = await load(async () => (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python }))!);
  const producer = producers.get(body.modelVersionId);
  if (!producer) throw new NotReproducible("producer_unavailable", "valuation_version_unsupported");
  requireSame([["model_definition", producer.definitionId, body.modelDefinitionId], ["engine", producer.engine, body.engine],
    ["source_revision", producer.sourceRevision, body.sourceRevision], ["source", producer.sourceDigest, body.sourceDigest],
    ["declaration", producer.configuration, body.parameters.configuration]]);
  // A snapshot-bound run records only its input's SHA-256.
  const { input } = body.parameters;
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new NotReproducible("input_not_in_bundle");
  return {
    differences: producer.environmentDigest === body.environmentDigest ? [] : ["environment"],
    async execute() {
      const outcome = await producer.produce(input as Record<string, unknown>);
      if ("reason" in outcome) return outcomeBytes(outcome.reason);
      return new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId, modelVersionId: body.modelVersionId, output: outcome.output }));
    },
  };
}

async function gfmRunner({ manifest, attempt, receipt, records }: Run, python: string): Promise<Runner> {
  const { body } = manifest;
  const { experimentId, measurement, producer: frozen } = body.parameters as { experimentId?: string;
    measurement?: { module: string; sha256: string; dependencies: { module: string; sha256: string }[] };
    producer?: { additional?: { module: string; sha256: string }[] } };
  const protocols = at("evaluation/gfm_protocols");
  const current = loadProtocols(protocols).find(({ protocol }) => protocol.experimentId === experimentId);
  if (!current || !experimentId) throw new NotReproducible("producer_unavailable", "gfm_experiment_not_registered");
  // A bundle is reproduced under the protocol version it ran, which stays registered beside any later one (#1835).
  let registered = current;
  for (const version of protocolVersions<typeof current.protocol>(protocols, experimentId)) {
    if (await bytesDigest(new Uint8Array(version.bytes)) === body.parameters.protocolSha256) registered = version;
  }
  const run = (runner: string, args: string[]) => {
    try {
      return execFileSync(python, [at(`evaluation/${runner}`), ...args], { cwd: platform, encoding: "utf8", timeout: 300_000,
        maxBuffer: 1 << 24, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PYTHONPATH: at("services/quant-engine"), PYTHONDONTWRITEBYTECODE: "1" } });
    } catch {
      throw new NotReproducible("execution_failed", "gfm_runner_failed");
    }
  };
  const producer = await load(() => producerIdentity(registered.protocol, JSON.parse(readFileSync(at("ci/financial-owner-reference-plans.json"), "utf8")), at("services/quant-engine")));
  const additional = producer.producer.additional.map(({ module, sha256 }) => ({ module, sha256 }));
  // File names come from this checkout's runner, never from the bundle.
  const measured = JSON.parse(run("gfm_protocol_versions.py", ["--measures", `${experimentId}@${registered.protocol.version}`]))[experimentId] as NonNullable<typeof measurement>;
  const protocol = new Uint8Array(registered.bytes);
  requireSame([["engine", producer.engine, body.engine], ["model_version", producer.modelVersionId, body.modelVersionId],
    ["additional_producer", additional, (frozen?.additional ?? []).map(({ module, sha256 }) => ({ module, sha256 }))],
    ["protocol", await bytesDigest(protocol), body.parameters.protocolSha256], ["measurement", measured, measurement]]);
  const [source, environment] = [await sourceIdentity(platform), await environmentIdentity(platform, python)];
  // The source identity is HEAD's, so uncommitted changes are a difference from any recorded source.
  const clean = execFileSync("git", ["status", "--porcelain", "--", "."], { cwd: platform, encoding: "utf8" }).trim() === "";
  const differences: Difference[] = [
    ...(environment.environmentDigest === body.environmentDigest ? [] : ["environment" as const]),
    ...(clean && source.revision === body.sourceRevision && source.sourceDigest === body.sourceDigest ? [] : ["source" as const]),
  ];
  const evaluation = (module: string) => new Uint8Array(readFileSync(join(at("evaluation"), module)));
  const rerun = () => {
    const reports = mkdtempSync(join(tmpdir(), "gefi-reproduce-"));
    try {
      run("gfm_protocol_versions.py", [reports, `${experimentId}@${registered.protocol.version}`]);
      return new Uint8Array(readFileSync(join(reports, `${experimentId}.json`)));
    } finally {
      rmSync(reports, { recursive: true, force: true });
    }
  };
  return {
    differences,
    wallClock: (WALL_CLOCK_METRICS[experimentId] ?? []).length > 0,
    async execute(exact) {
      const observed = rerun();
      // The replay lifecycle retrieves the original report, so it needs the bytes; the digest comparison does not.
      if (!exact || !records.artifact || await bytesDigest(observed) !== receipt.artifact.sha256) return observed;
      const context: Admission = { subjectId: "evidence-reproduce", tenantId: body.scope.tenantId, projectIds: [body.scope.projectId], permissions: ["runs:read", "runs:write"] };
      const runs = new ManifestRepository();
      await runs.admit(context, manifest);
      runs.attempt(context, { ...attempt, parentAttemptId: null });
      await runs.recordOutput(context, receipt, records.artifact);
      await replayGfmExperiments({ runs, context, admitted: [{ id: experimentId, experimentId, manifest, receipt }],
        inputs: () => ({ protocol, measurement: evaluation(measured.module), dependencies: measured.dependencies.map(({ module }) => ({ module, bytes: evaluation(module) })) }),
        stored: () => records.artifact,
        runner: async () => ({ sourceRevision: source.revision, sourceDigest: source.sourceDigest, environmentDigest: environment.environmentDigest,
          engine: producer.engine, modelVersionId: producer.modelVersionId, additional }),
        execute: () => observed });
      return observed;
    },
  };
}

const RUNNERS = { cash_run: cashRunner, valuation_run: valuationRunner, gfm_experiment: gfmRunner };

/** Reproduces one bundle file. `python` is the interpreter the original run used, as a name or a path. */
export async function reproduce(file: unknown, options: { python: string; allowEnvironmentDifference?: boolean }): Promise<Reproduced> {
  let known: Pick<Reproduced, "bundleDigest" | "subject"> = {};
  try {
    const { bundle, records } = readBundleFile(file);
    known = { bundleDigest: bundle.bundleDigest, subject: bundle.subject };
    const changed = await firstDifference(bundle, records);
    if (changed) return { version: REPRODUCTION_VERSION, outcome: "different", ...known, item: changed.item, reason: "record_digest_mismatch", ...(changed.detail && { detail: changed.detail }) };

    if (records.reproduction === null) throw new NotReproducible("no_replay_class");
    const { replayClass } = Reproduction.parse(records.reproduction);
    if (records.receipt === null) throw new NotReproducible("no_output_recorded");
    const run: Run = { manifest: RunManifest.parse(records.manifest), attempt: Attempt.parse(records.attempt), receipt: OutputReceipt.parse(records.receipt), records };
    const runner = await RUNNERS[bundle.subject.kind](run, interpreter(options.python));
    const { differences } = runner;
    if (differences.length && !options.allowEnvironmentDifference) {
      throw new NotReproducible(differences.includes("environment") ? "environment_differs" : "source_differs", undefined, differences);
    }
    const exact = replayClass === "exact_replay" && !differences.length && !runner.wallClock;
    const observed = await runner.execute(exact);
    const expectedOutput = run.receipt.artifact.sha256;
    const failure = "failure" in observed ? observed.failure : undefined;
    const observedOutput = observed instanceof Uint8Array ? await bytesDigest(observed) : undefined;
    const outputMatch = observedOutput === expectedOutput;
    const compared = { outputMatch, expectedOutput, ...(observedOutput && { observedOutput }), ...(failure && { detail: failure }) };
    if (!exact) {
      return { version: REPRODUCTION_VERSION, outcome: "inconclusive", ...known, ...compared, ...(differences.length && { runnerDifferences: differences }),
        reason: differences.length ? "approximate_rerun_runner_differs" : runner.wallClock ? "approximate_rerun_wall_clock_metric" : "approximate_rerun" };
    }
    return outputMatch ? { version: REPRODUCTION_VERSION, outcome: "identical", ...known, ...compared }
      : { version: REPRODUCTION_VERSION, outcome: "different", ...known, item: "validation", reason: failure ? "producer_refused_input" : "output_digest_mismatch", ...compared };
  } catch (error) {
    if (!(error instanceof NotReproducible)) throw error;
    return { version: REPRODUCTION_VERSION, outcome: "not_reproducible", ...known, reason: error.reason, ...(error.detail && { detail: error.detail }),
      ...(error.runnerDifferences && { runnerDifferences: error.runnerDifferences }) };
  }
}

/** The interpreter's own absolute path; the producers refuse a relative one. */
function interpreter(python: string) {
  try {
    return execFileSync(python, ["-I", "-c", "import sys; print(sys.executable)"], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new NotReproducible("python_unavailable");
  }
}

export const EXIT = { identical: 0, different: 1, not_reproducible: 2, inconclusive: 2 } as const;

/** A bundle file is a JSON object. Anything else is read as an export archive (#1267), which carries the same records. */
async function readFileOrArchive(bytes: Uint8Array): Promise<unknown> {
  if (bytes[0] === 0x7b) return JSON.parse(new TextDecoder().decode(bytes));
  const { bundle, records } = await readEvidencePack(new Uint8Array(bytes));
  return evidenceBundleFile(records, bundle);
}

const RUN_KINDS = ["cash_run", "valuation_run", "gfm_experiment"];
export type RunSource = { api: string; project: string; kind: string; scope: string; id: string; token: string };

/** The export route's address. The token leaves only over HTTPS, or to this machine. */
export function runAddress({ api, project, kind, scope, id }: Omit<RunSource, "token">) {
  const origin = new URL(api);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && !(origin.protocol === "http:" && local)) throw new Error("api_not_https");
  if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/") throw new Error("api_not_origin");
  if (!RUN_KINDS.includes(kind)) throw new Error("kind");
  return `${origin.origin}/v1/projects/${encodeURIComponent(project)}/evidence-exports/${kind}/${encodeURIComponent(id)}?scope=${encodeURIComponent(scope)}`;
}

/** Reads one approved run through the project API (#1265). The API decides who may read it; nothing is written here. */
export async function readRun(source: RunSource, request: (url: string, init: RequestInit) => Response | Promise<Response> = fetch): Promise<Uint8Array> {
  let response: Response, archive: Uint8Array;
  try {
    response = await request(runAddress(source), { headers: { Authorization: `Bearer ${source.token}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
    archive = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new NotReproducible("run_unavailable", "api_unreachable");
  }
  if (!response.ok) {
    let code: unknown;
    try { code = JSON.parse(new TextDecoder().decode(archive)).error; } catch { /* The status is enough. */ }
    throw new NotReproducible("run_unavailable", `${response.status}${typeof code === "string" && /^[a-z_]{1,80}$/.test(code) ? `:${code}` : ""}`);
  }
  if (response.headers.get("x-content-sha256") !== await bytesDigest(archive)) throw new NotReproducible("run_unavailable", "archive_digest_mismatch");
  return archive;
}

const USAGE = `usage: pnpm evidence:reproduce <bundle-file.json | export.tar> [options]
       GEFI_API_TOKEN=… pnpm evidence:reproduce <run-id> --api <https origin> --project <id> --kind <${RUN_KINDS.join(" | ")}> --scope <approved use> [options]
options: [--python <path>] [--allow-environment-difference]`;

async function main(args: string[]) {
  let path: string, python: string, allowEnvironmentDifference: boolean, run: RunSource | null = null;
  try {
    const { values, positionals } = parseArgs({ args, allowPositionals: true,
      options: { python: { type: "string" }, "allow-environment-difference": { type: "boolean", default: false },
        api: { type: "string" }, project: { type: "string" }, kind: { type: "string" }, scope: { type: "string" } } });
    if (positionals.length !== 1) throw new Error("arguments");
    // pnpm runs the script in another folder; INIT_CWD is where the caller typed the path.
    path = resolve(process.env.INIT_CWD ?? process.cwd(), positionals[0]!);
    python = values.python ?? process.env.GEFI_PYTHON ?? "python3";
    allowEnvironmentDifference = values["allow-environment-difference"]!;
    const { api, project, kind, scope } = values, token = process.env.GEFI_API_TOKEN;
    if (api || project || kind || scope) {
      if (!api || !project || !kind || !scope || !token) throw new Error("arguments");
      run = { api, project, kind, scope, id: positionals[0]!, token };
      runAddress(run);
    }
  } catch {
    console.error(USAGE);
    return 2;
  }
  let file: unknown = null;
  try {
    if (run) file = await readFileOrArchive(Buffer.from(await readRun(run)));
    else if (statSync(path).isFile()) file = await readFileOrArchive(readFileSync(path));
  } catch (error) {
    // An unreadable file is reported as an invalid one, below.
    if (error instanceof NotReproducible) {
      console.log(JSON.stringify({ version: REPRODUCTION_VERSION, outcome: "not_reproducible", reason: error.reason, detail: error.detail } satisfies Reproduced));
      return EXIT.not_reproducible;
    }
  }
  const result = await reproduce(file, { python, allowEnvironmentDifference });
  console.log(JSON.stringify(result));
  return EXIT[result.outcome];
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
