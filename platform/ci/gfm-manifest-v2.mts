import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { buildManifestV2, MANIFEST_V2, manifestVersion, type RunManifest } from "../packages/schemas/src/domain/manifests.ts";
import { digest } from "../packages/schemas/src/domain/common.ts";
import type { TypedRandomness } from "./gfm-protocol-revision.mts";

/**
 * #1263 PR B: a manifest v2 body for each admitted GF-M experiment, built from its committed protocol and the producer
 * identity its v1 admission manifest froze, and validated by `buildManifestV2`. Reported in `summary.json` as
 * `manifestV2: {checked, invalid}`. The admission manifests and bundles stay v1; nothing here is stored.
 *
 * Fields the protocol does not declare in a typed form are not guessed:
 * - `cutoff`: every protocol states `informationCutoff` as prose, not a timestamp, so it is null.
 * - `randomness`: a protocol version registered under the closed schema has a typed field (#1835), and only that field is
 *   read. A v1 protocol has none: `deterministic` is recorded only where it states it is deterministic and mentions no
 *   seed, randomness, simulation or stochastic element once its case ids are removed; otherwise the experiment is
 *   invalid with `manifest_randomness_undeclared`, and its protocol needs a typed value.
 * - input origin: `synthetic` only where `dataRights` begins "public synthetic hand-constructed" or "public synthetic hand-typed"; any other wording is
 *   invalid with `manifest_input_origin_undeclared`.
 */
export type GfmProtocol = {
  experimentId: string; version: string; dataRights: string; dataSplit: unknown; randomness?: TypedRandomness;
  population: { study: string; inputSha256: string; caseIds: string[]; additionalStudies?: { study: string; inputSha256: string }[] };
};
export type V2Check = { experimentId: string; manifestId: string } | { experimentId: string; error: string };

const SYNTHETIC = /^public synthetic hand-(constructed|typed)\b/;
const RANDOM = /\b(seed(ed|s)?|random|pseudo-random|monte carlo|simulat\w*|stochastic)\b/i;
const DETERMINISTIC = /\bdeterministic(ally)?\b/i;

/** The protocol's text with every case identifier removed wherever it appears (`reference-hires-and-seed` is not a seed). */
function prose(protocol: GfmProtocol): string {
  const ids = [...protocol.population.caseIds].sort((a, b) => b.length - a.length);
  return ids.reduce((text, id) => text.split(id).join(""), JSON.stringify(protocol));
}

/** The generator and its streams are not manifest fields: the manifest binds them through the protocol digest. */
export function declaredRandomness(protocol: GfmProtocol): { kind: "deterministic" } | { kind: "seeded"; seeds: number[] } | null {
  const typed = protocol.randomness;
  if (typed) return typed.kind === "seeded" ? { kind: "seeded", seeds: typed.seeds } : { kind: "deterministic" };
  const text = prose(protocol);
  return DETERMINISTIC.test(text) && !RANDOM.test(text) ? { kind: "deterministic" } : null;
}

export async function gfmManifestV2(input: {
  admitted: RunManifest; protocol: GfmProtocol; protocolSha256: string;
  runtimeProfile: { interpreter: string; executableSha256: string; arch: string; platform: string; imageDigest: null };
  lockfileSha256: string;
}): Promise<V2Check> {
  const { admitted, protocol } = input;
  const experimentId = protocol.experimentId;
  try {
    if (manifestVersion(admitted) !== "v1") throw new Error("manifest_admission_not_v1");
    if (!SYNTHETIC.test(protocol.dataRights)) throw new Error("manifest_input_origin_undeclared");
    const randomness = declaredRandomness(protocol);
    if (!randomness) throw new Error("manifest_randomness_undeclared");
    const studies = [{ study: protocol.population.study, inputSha256: protocol.population.inputSha256 }, ...(protocol.population.additionalStudies ?? [])];
    const manifest = await buildManifestV2({
      ...admitted.body, manifestVersion: MANIFEST_V2,
      protocol: { id: experimentId, version: protocol.version, sha256: input.protocolSha256 },
      cutoff: null, split: { sha256: await digest("gfm-data-split", protocol.dataSplit as never) }, randomness,
      dependencies: { kind: "lockfile", sha256: input.lockfileSha256 }, runtimeProfile: input.runtimeProfile,
      inputs: studies.map(({ study, inputSha256 }) => ({ name: study.replace(/[^A-Za-z0-9_-]/g, "_"), origin: "synthetic", sha256: inputSha256, asOf: null, dataset: null })),
    }, { datedInputs: [] });
    return { experimentId, manifestId: manifest.manifestId };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A schema refusal is reported by its first issue's message, which names the v2 error where there is one.
    const named = /^\[/.test(message) ? (JSON.parse(message) as { message: string; path: unknown[] }[]).map(i => `${i.path.join(".")}:${i.message}`)[0] : message;
    return { experimentId, error: named };
  }
}

export function summarizeManifestV2(checks: V2Check[]) {
  return { checked: checks.length, valid: checks.filter(c => "manifestId" in c).length,
    invalid: Object.fromEntries(checks.flatMap(c => "error" in c ? [[c.experimentId, c.error]] : [])) };
}

export function fileSha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
