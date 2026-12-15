import { describe, expect, it } from "vitest";
import { DOMAIN_VERSION, Status } from "./common";
import { MANIFEST_V2, ManifestV2Error, buildManifest, buildManifestV2, manifestVersion, verifyManifest } from "./manifests";
import v1Example from "../../../../domain/examples/run-manifest.v1.json";
import v2Example from "../../../../domain/examples/run-manifest.v2.json";

// #1263 PR A: manifest v2 types protocol, cutoff, split, randomness, dependencies, runtime profile and input origin.
const h = (c: string) => c.repeat(64);
const snapshot = { datasetId: "dataset-a", snapshotId: "snapshot-a", snapshotDigest: h("1"), schemaDigest: h("2"), policyDigest: h("3") };
const v1Body = structuredClone(v1Example.manifest.body);
const base = () => structuredClone({
  ...v1Body, manifestVersion: MANIFEST_V2, datasets: [snapshot],
  protocol: { id: "GF-M17", version: "v1", sha256: h("4") },
  cutoff: "2026-11-30T00:00:00.000Z",
  split: { sha256: h("5") },
  randomness: { kind: "seeded", seeds: [42] },
  dependencies: { kind: "stdlib_only", modules: [{ name: "gefi_quant.regulatory_change", sha256: h("6") }] },
  runtimeProfile: { interpreter: "CPython 3.12.14", executableSha256: h("7"), arch: "x86_64", platform: "linux", imageDigest: null },
  inputs: [
    { name: "population", origin: "source_snapshot", sha256: h("8"), asOf: "2026-11-30T00:00:00.000Z", dataset: snapshot },
    { name: "assumptions", origin: "caller_supplied", sha256: h("9"), asOf: null, dataset: null },
  ],
}) as Record<string, any>;
const build = (body: Record<string, any>, datedInputs: string[] = ["population"]) => buildManifestV2(body, { datedInputs });

describe("manifest v2 identity", () => {
  it("changes the manifest id for each identity-relevant field", async () => {
    const changes: [string, (b: Record<string, any>) => void][] = [
      ["protocol", (b) => { b.protocol.sha256 = h("a"); }],
      ["protocol absent", (b) => { b.protocol = null; }],
      ["cutoff", (b) => { b.cutoff = "2026-12-01T00:00:00.000Z"; }],
      ["split", (b) => { b.split.sha256 = h("b"); }],
      ["seed", (b) => { b.randomness.seeds = [43]; }],
      ["deterministic", (b) => { b.randomness = { kind: "deterministic" }; }],
      ["dependency digest", (b) => { b.dependencies.modules[0].sha256 = h("c"); }],
      ["lockfile", (b) => { b.dependencies = { kind: "lockfile", sha256: h("c") }; }],
      ["runtime executable", (b) => { b.runtimeProfile.executableSha256 = h("d"); }],
      ["runtime interpreter", (b) => { b.runtimeProfile.interpreter = "CPython 3.13.0"; }],
      ["runtime image", (b) => { b.runtimeProfile.imageDigest = `sha256:${h("e")}`; }],
      ["input origin", (b) => { b.inputs[1].origin = "synthetic"; }],
      ["input as-of", (b) => { b.inputs[0].asOf = "2026-11-29T00:00:00.000Z"; }],
      ["input bytes", (b) => { b.inputs[1].sha256 = h("f"); }],
    ];
    const original = (await build(base())).manifestId;
    const ids = new Map<string, string>([["base", original]]);
    for (const [name, change] of changes) {
      const body = base();
      change(body);
      const { manifestId } = await build(body);
      expect(manifestId, name).not.toBe(original);
      ids.set(name, manifestId);
    }
    expect(new Set(ids.values()).size).toBe(changes.length + 1);
  });
  it("builds the committed v2 example to its recorded id, labels it v2 and verifies it", async () => {
    const built = await build(v2Example.manifest.body);
    expect(built.manifestId).toBe(v2Example.manifest.manifestId);
    expect(manifestVersion(await verifyManifest(v2Example.manifest))).toBe("v2");
  });
  it("refuses a v2 body under a tampered id or with its version removed", async () => {
    const built = await build(base());
    await expect(verifyManifest({ ...built, body: { ...built.body, cutoff: "2026-12-01T00:00:00.000Z" } })).rejects.toThrow("manifest_digest_mismatch");
    const { manifestVersion: _drop, ...rest } = built.body as Record<string, unknown>;
    await expect(verifyManifest({ ...built, body: rest })).rejects.toThrow();
  });
});

describe("manifest v1 is unchanged", () => {
  it("parses, verifies and labels the stored v1 example under its recorded id", async () => {
    const manifest = await verifyManifest(v1Example.manifest);
    expect(manifest.manifestId).toBe(v1Example.manifest.manifestId);
    expect(manifestVersion(manifest)).toBe("v1");
    expect((await buildManifest(v1Body)).manifestId).toBe(v1Example.manifest.manifestId);
  });
  it("never gives a v2 body the id of a v1 body", async () => {
    const v1 = await buildManifest(v1Body);
    const v2 = await build({ ...base(), datasets: [], inputs: [] }, []);
    expect(v2.manifestId).not.toBe(v1.manifestId);
  });
  it("keeps DOMAIN_VERSION and Status", () => {
    expect(DOMAIN_VERSION).toBe("gefi.domain.v1");
    expect(Status.options).toEqual(["not_run", "blocked", "failed", "passed", "inconclusive"]);
  });
});

describe("manifest v2 input origin", () => {
  it("accepts exactly the four origins", async () => {
    for (const origin of ["generated", "caller_supplied", "synthetic"]) {
      const body = base(); body.inputs[1].origin = origin;
      await expect(build(body)).resolves.toBeDefined();
    }
    const body = base(); body.inputs[1].origin = "licensed";
    await expect(build(body)).rejects.toThrow();
  });
  it("refuses a source-snapshot input without a dataset binding", async () => {
    const body = base(); body.inputs[0].dataset = null;
    await expect(build(body)).rejects.toThrow(ManifestV2Error.datasetRequired);
  });
  it("refuses a dataset binding on every other origin", async () => {
    for (const origin of ["generated", "caller_supplied", "synthetic"]) {
      const body = base(); body.inputs[1] = { ...body.inputs[1], origin, dataset: snapshot };
      await expect(build(body), origin).rejects.toThrow(ManifestV2Error.datasetUnexpected);
    }
  });
  it("refuses datasets that differ from the source-snapshot bindings", async () => {
    const other = { ...snapshot, datasetId: "dataset-b" };
    for (const datasets of [[], [snapshot, other], [other], [{ ...snapshot, snapshotDigest: h("0") }]]) {
      const body = base(); body.datasets = datasets;
      await expect(build(body)).rejects.toThrow(ManifestV2Error.datasetsMismatch);
    }
  });
  it("refuses a dated input without as-of, and a dated name with no input", async () => {
    const body = base(); body.inputs[0].asOf = null;
    await expect(build(body)).rejects.toThrow(ManifestV2Error.asOfRequired);
    await expect(build(base(), ["population", "rates"])).rejects.toThrow(ManifestV2Error.datedInputUnknown);
    await expect(build(body, [])).resolves.toBeDefined();
  });
  it("refuses duplicate input names and duplicate dependency modules", async () => {
    const body = base(); body.inputs.push({ ...body.inputs[1] });
    await expect(build(body)).rejects.toThrow(ManifestV2Error.duplicateInput);
    const deps = base(); deps.dependencies.modules.push({ ...deps.dependencies.modules[0] });
    await expect(build(deps)).rejects.toThrow("manifest_duplicate_module");
  });
});
