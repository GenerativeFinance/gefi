import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bytesDigest } from "../../packages/schemas/src/domain/common.ts";
import { manifestVersion, verifyManifest, type RunManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { loadProtocols } from "../gfm-experiment-admission.mts";
import { declaredRandomness, gfmManifestV2, summarizeManifestV2, type GfmProtocol } from "../gfm-manifest-v2.mts";

// The GF-M38 bundle's v1 admission manifest, exported by the financial tier.
const admitted = (JSON.parse(readFileSync(new URL("../fixtures/gfm-admission-GF-M38.json", import.meta.url), "utf8")) as { manifest: RunManifest }).manifest;
const protocols = loadProtocols(new URL("../../evaluation/gfm_protocols", import.meta.url).pathname);
const entry = (id: string) => protocols.find(p => p.protocol.experimentId === id)!;
const runtimeProfile = { interpreter: "Python 3.12.3", executableSha256: "a".repeat(64), arch: "x64", platform: "linux", imageDigest: null };
const lockfileSha256 = "b".repeat(64);
const check = async (protocol: GfmProtocol, bytes: Uint8Array, manifest = admitted) =>
  gfmManifestV2({ admitted: manifest, protocol, protocolSha256: await bytesDigest(bytes), runtimeProfile, lockfileSha256 });

test("GF-M38 gets a valid v2 manifest pinning protocol bytes, split, lockfile, runtime and synthetic inputs (#1263)", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const result = await check(protocol as unknown as GfmProtocol, bytes);
  assert.ok("manifestId" in result, JSON.stringify(result));
  assert.notEqual(result.manifestId, admitted.manifestId);
  // The admitted v1 manifest is untouched and still verifies as v1.
  assert.equal(manifestVersion(await verifyManifest(admitted)), "v1");
});

test("a protocol change, a different lockfile or a different interpreter changes the v2 manifest id", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const base = await check(protocol as unknown as GfmProtocol, bytes) as { manifestId: string };
  const edited = await check(protocol as unknown as GfmProtocol, Buffer.concat([bytes, Buffer.from(" ")])) as { manifestId: string };
  const lock = await gfmManifestV2({ admitted, protocol: protocol as unknown as GfmProtocol, protocolSha256: await bytesDigest(bytes),
    runtimeProfile, lockfileSha256: "c".repeat(64) }) as { manifestId: string };
  const interp = await gfmManifestV2({ admitted, protocol: protocol as unknown as GfmProtocol, protocolSha256: await bytesDigest(bytes),
    runtimeProfile: { ...runtimeProfile, executableSha256: "d".repeat(64) }, lockfileSha256 }) as { manifestId: string };
  assert.equal(new Set([base.manifestId, edited.manifestId, lock.manifestId, interp.manifestId]).size, 4);
});

test("randomness is not guessed: a protocol mentioning a seed or simulation is refused until it declares one", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const seeded = { ...(protocol as unknown as GfmProtocol), seedPolicy: "seeded simulation" } as GfmProtocol;
  assert.equal(declaredRandomness(seeded), null);
  assert.deepEqual(await check(seeded, bytes), { experimentId: "GF-M38", error: "manifest_randomness_undeclared" });
  // A case id naming a seed is not a seed declaration.
  const caseSeed = { ...(protocol as unknown as GfmProtocol), population: { ...protocol.population, caseIds: ["reference-hires-and-seed"] } } as GfmProtocol;
  assert.deepEqual(declaredRandomness(caseSeed), { kind: "deterministic" });
});

test("input origin is synthetic only for public synthetic hand-constructed data rights", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const licensed = { ...(protocol as unknown as GfmProtocol), dataRights: "licensed vendor panel" };
  assert.deepEqual(await check(licensed, bytes), { experimentId: "GF-M38", error: "manifest_input_origin_undeclared" });
});

test("an admission that is already v2 is refused rather than rebuilt", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const v2 = { ...admitted, body: { ...admitted.body, manifestVersion: "gefi.manifest.v2" } } as unknown as RunManifest;
  assert.deepEqual(await check(protocol as unknown as GfmProtocol, bytes, v2), { experimentId: "GF-M38", error: "manifest_admission_not_v1" });
});

test("every registered protocol is classified, and the summary names each invalid experiment", async () => {
  const checks = await Promise.all(protocols.map(({ protocol, bytes }) => check(protocol as unknown as GfmProtocol, bytes)));
  const summary = summarizeManifestV2(checks);
  assert.equal(summary.checked, protocols.length);
  assert.equal(summary.valid + Object.keys(summary.invalid).length, protocols.length);
  assert.deepEqual(summary.invalid, {});
});

test("the five protocols whose v1 text mentions seeds or simulation declare their randomness in v2 (#1835)", async () => {
  const v1 = (id: string) => readFileSync(new URL(`../../evaluation/gfm_protocols/${id}.json`, import.meta.url));
  for (const id of ["GF-M65", "GF-M66", "GF-M88", "GF-M90", "GF-M92"]) {
    const { protocol } = entry(id);
    assert.equal(protocol.version, "v2");
    assert.deepEqual(protocol.randomness, id === "GF-M88" ? { kind: "seeded", seeds: [42, 7, 2026] } : { kind: "deterministic" }, id);
    // The v1 text alone is still refused: nothing is inferred from it.
    assert.deepEqual(await check(JSON.parse(v1(id).toString("utf8")), v1(id)), { experimentId: id, error: "manifest_randomness_undeclared" });
  }
  // The declared seeds are exactly the ones the grid and the frozen reference cases run.
  const study = JSON.parse(readFileSync(new URL("../../services/quant-engine/tests/reference_studies/monte-carlo-2026-12-04-inputs.json", import.meta.url), "utf8"));
  const used = new Set<number>(study.cases.map((c: { input: { seed: string } }) => Number(c.input.seed)));
  JSON.stringify((entry("GF-M88").protocol.population as unknown as { perturbationGrid: unknown }).perturbationGrid, (key, value) => {
    if (key === "seed" || key === "seeds") for (const seed of [value].flat()) used.add(Number(seed));
    return value;
  });
  assert.deepEqual([...used].sort((a, b) => a - b), [7, 42, 2026]);
});
