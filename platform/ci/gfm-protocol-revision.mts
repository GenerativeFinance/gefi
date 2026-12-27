import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { canonical } from "../packages/schemas/src/domain/common.ts";
import { protocolViolation, type ResearchProtocol } from "../packages/schemas/src/domain/research-protocol.ts";

/**
 * Later versions of a GF-M catalogue protocol (#1835). `GF-M88.json` is v1 and is never edited; `v2.GF-M88.json` beside
 * it is a closed research protocol whose `catalogueRevision` pins v1's bytes. A revision states its randomness in a typed
 * field and changes nothing else that is executed: the resolved protocol is the superseded one with the revision's
 * version, registration and randomness. `evaluation/gfm_protocol_versions.py` (`load_protocol`) resolves by the same rules.
 *
 * A protocol registered since the schema closed (#1268) is a closed document from its first version. Its `cataloguePlan`
 * pins the bytes in `plans/` that hold what is executed, and is resolved in the same way.
 *
 * Refusals read `gfm_protocol_revision_<reason>:<experimentId>:<version>`.
 */
export type TypedRandomness = ResearchProtocol["environment"]["randomness"];
type Json = Record<string, unknown>;
type Criterion = { id: string; metricId: string; unit: string };
/** The fields of a resolved protocol that come from the revision; every other field is the superseded version's. */
export const REVISED_FIELDS = ["version", "registeredAt", "registeredBy", "randomness"] as const;

export type ProtocolVersion<P> = { protocol: P & { randomness?: TypedRandomness }; bytes: Buffer; file: string };

export type FoundRandomness = { seeds: string[]; generators: string[]; streams: string[] };

/** Every value under a `seed`, `seeds`, `stream` or `rng` key, at any depth: what the population hands to a generator. */
export function populationRandomness(value: unknown): FoundRandomness {
  const seeds = new Set<string>(), generators = new Set<string>(), streams = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      if (key === "seed" || key === "seeds") for (const seed of [child].flat()) seeds.add(String(seed));
      else if (key === "stream") streams.add(String(child));
      else if (key === "rng") generators.add(String(child));
      else walk(child);
    }
  };
  walk(value);
  return { seeds: [...seeds].sort(), generators: [...generators].sort(), streams: [...streams].sort() };
}

/**
 * v2.GF-M88 was registered before streams could be typed, and v3 supersedes it to state them. Only these bytes may omit
 * them: `STREAMS_UNSTATED` in evaluation/gfm_protocol_versions.py holds the same digest.
 */
const STREAMS_UNSTATED = new Set(["6a42f1e8ad59d742b4853e6b46e850af0c67e4fff62e2069922d915ed736d677"]);

/** Whether the typed declaration names exactly the seeds, generator and streams found, or none for a deterministic protocol. */
export function randomnessAgrees(declared: TypedRandomness, found: FoundRandomness, protocolSha256: string): boolean {
  const distinct = (values: number[]) => [...new Set(values.map(String))].sort();
  const expected = declared.kind === "seeded"
    ? { seeds: distinct(declared.seeds), generators: [declared.generator], streams: distinct(declared.streams ?? []) }
    : { seeds: [], generators: [], streams: [] };
  const compared = STREAMS_UNSTATED.has(protocolSha256) ? { ...found, streams: [] } : found;
  return canonical(expected as never) === canonical(compared as never);
}

type Study = { study: string; inputSha256: string };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** `previous` is the superseded version, or the pinned plan of a first version. */
function resolve<P>(previous: ProtocolVersion<P>, experimentId: string, version: string, bytes: Buffer, file: string): ProtocolVersion<P> {
  const refuse = (reason: string): never => { throw new Error(`gfm_protocol_revision_${reason}:${experimentId}:${version}`); };
  const document = JSON.parse(bytes.toString("utf8")) as ResearchProtocol;
  const violation = protocolViolation(document);
  if (violation !== null) refuse(`invalid_${violation}`);
  if (document.experimentId !== experimentId || document.version !== version) refuse("identity");
  const before = previous.protocol as unknown as Json & { version: string; criteria: Criterion[]; descriptiveMetrics: { metricId: string; unit: string }[] };
  const path = `evaluation/gfm_protocols/${previous.file}`;
  if (version === "v1") {
    const plan = document.cataloguePlan ?? refuse("undeclared");
    if (plan.path !== path || plan.sha256 !== sha256(previous.bytes) || before.version !== version || before.experimentId !== experimentId) refuse("plan");
    const population = before.population as Study & { additionalStudies?: Study[] };
    if (canonical(document.data.sources.map(s => [s.name, s.snapshotSha256]) as never)
        !== canonical([population, ...(population.additionalStudies ?? [])].map(s => [s.study, s.inputSha256]) as never)) refuse("sources");
  } else {
    const { supersedes } = document.catalogueRevision ?? refuse("undeclared");
    if (supersedes.path !== path || supersedes.version !== before.version || supersedes.sha256 !== sha256(previous.bytes)) refuse("supersedes");
  }
  const criteria = document.criteria.map(({ basis: _basis, rationale: _rationale, ...criterion }) => criterion);
  if (canonical(criteria as never) !== canonical(before.criteria as never)) refuse("criteria");
  const metrics = (list: { id: string; unit: string }[]) => canonical(list.map(({ id, unit }) => [id, unit]) as never);
  if (metrics(document.metrics) !== metrics([...before.criteria, ...before.descriptiveMetrics].map(m => ({ id: m.metricId, unit: m.unit })))) refuse("metrics");
  const { randomness } = document.environment;
  if (!randomnessAgrees(randomness, populationRandomness(before.population), sha256(bytes))) refuse("randomness");
  return { bytes, file, protocol: { ...before, version, registeredAt: document.registeredAt.slice(0, 10), registeredBy: document.registeredBy, randomness } as never };
}

/** Every registered version of one experiment, oldest first. The last is the one executed and admitted. */
export function protocolVersions<P>(folder: string, experimentId: string): ProtocolVersion<P>[] {
  const file = `${experimentId}.json`, bytes = readFileSync(join(folder, file));
  const read = (from: Buffer, name: string): ProtocolVersion<P> => ({ protocol: JSON.parse(from.toString("utf8")) as P & { randomness?: TypedRandomness }, bytes: from, file: name });
  const first = read(bytes, file), plan = `plans/${file}`;
  const versions = ["schemaVersion" in (first.protocol as object) ? resolve(read(readFileSync(join(folder, plan)), plan), experimentId, "v1", bytes, file) : first];
  for (let n = 2; existsSync(join(folder, `v${n}.${experimentId}.json`)); n += 1) {
    const next = `v${n}.${experimentId}.json`;
    versions.push(resolve(versions.at(-1)!, experimentId, `v${n}`, readFileSync(join(folder, next)), next));
  }
  return versions;
}

/** Whether `resolved` is `pinned` itself, or a later version of it: equal in every field a revision cannot change. */
export function sameExecutedProtocol(pinned: Json, resolved: Json): boolean {
  const { randomness: _randomness, ...unrevised } = resolved;
  if (resolved.randomness === undefined) return canonical(pinned as never) === canonical(resolved as never);
  return canonical({ ...unrevised, ...Object.fromEntries(REVISED_FIELDS.filter(f => f in pinned).map(f => [f, pinned[f]])) } as never) === canonical(pinned as never);
}
