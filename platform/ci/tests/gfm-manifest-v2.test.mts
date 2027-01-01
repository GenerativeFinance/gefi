import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bytesDigest } from "../../packages/schemas/src/domain/common.ts";
import { manifestVersion, verifyManifest, type RunManifest } from "../../packages/schemas/src/domain/manifests.ts";
import { loadProtocols } from "../gfm-experiment-admission.mts";
import { correctsProducer, protocolVersions, sameExecutedProtocol } from "../gfm-protocol-revision.mts";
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

test("input origin is synthetic only for public synthetic hand-constructed or hand-typed data rights", async () => {
  const { protocol, bytes } = entry("GF-M38");
  const licensed = { ...(protocol as unknown as GfmProtocol), dataRights: "licensed vendor panel" };
  assert.deepEqual(await check(licensed, bytes), { experimentId: "GF-M38", error: "manifest_input_origin_undeclared" });
  for (const [dataRights, accepted] of [["public synthetic hand-typed prices", true], ["public synthetic prices", false], ["public hand-typed prices of an exchange", false]] as const) {
    assert.equal("manifestId" in await check({ ...(protocol as unknown as GfmProtocol), dataRights }, bytes), accepted, dataRights);
  }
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
  assert.deepEqual(summary, { checked: 76, valid: 76, invalid: {} });
  // Five v1 protocols mention simulation, seeds, pseudo-random paths or a stochastic model. Their newest version states the
  // randomness in a typed field (#1835); without it, v1 is refused as before.
  const folder = new URL("../../evaluation/gfm_protocols", import.meta.url).pathname;
  for (const id of ["GF-M65", "GF-M66", "GF-M88", "GF-M90", "GF-M92"]) {
    const versions = protocolVersions<GfmProtocol>(folder, id), v1 = versions[0], v2 = versions.at(-1)!;
    assert.deepEqual(await check(v1.protocol, v1.bytes), { experimentId: id, error: "manifest_randomness_undeclared" });
    assert.deepEqual(declaredRandomness(v2.protocol), id === "GF-M88" ? { kind: "seeded", seeds: [42, 7, 2026] } : { kind: "deterministic" });
    const { randomness: _randomness, ...untyped } = v2.protocol;
    assert.deepEqual(await check(untyped as GfmProtocol, v2.bytes), { experimentId: id, error: "manifest_randomness_undeclared" });
  }
});

// #1835. Digests of the v1 bytes as registered; a revision may never edit them.
const REVISED = {
  "GF-M65": "ea200fae7771608ccd2bb53aacac05a00ab88c562831149369c28a54a04f1dec",
  "GF-M66": "4bab5f0674a1de0bf8d69cb3003a5e03e17ac3410cfab406374fa7ed5ac97072",
  "GF-M88": "8cd2d6ef22122f223c9df2f2993c693469615e9034b17417511744adb6c78fc5",
  "GF-M90": "1f98aa06ce4b9702588ff2173a49e6384968c59a6b3b796bd53b4eeb2cdb953d",
  "GF-M92": "3195c02f6bdca8e7a9858655b90ce948acc785f0365539d4bff115262c4747ce",
};
/** Their newest version measures a corrected engine, in a plan of its own (#1232). */
const CORRECTED = ["GF-M17", "GF-M18", "GF-M24", "GF-M44", "GF-M62", "GF-M63", "GF-M66", "GF-M77", "GF-M85", "GF-M88", "GF-M92"];
const registered = new URL("../../evaluation/gfm_protocols", import.meta.url).pathname;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
type Document = Record<string, any>;
const newest = (id: string) => id === "GF-M88" ? "v3" : "v2";

test("each later version executes v1's population, criteria and measures, from v1 bytes that did not change", () => {
  assert.deepEqual(protocols.filter(p => p.protocol.version !== "v1").map(p => p.protocol.experimentId), [...new Set([...Object.keys(REVISED), ...CORRECTED])].sort());
  for (const [id, digest] of Object.entries(REVISED)) {
    // A corrected engine has the version after those that execute what v1 does.
    const all = protocolVersions<Document>(registered, id), versions = CORRECTED.includes(id) ? all.slice(0, -1) : all;
    assert.deepEqual(versions.map(v => v.protocol.version), id === "GF-M88" ? ["v1", "v2", "v3"] : ["v1", "v2"], id);
    const v1 = versions[0];
    for (const v2 of versions.slice(1)) {
      const document = JSON.parse(v2.bytes.toString("utf8")) as Document;
      assert.equal(sha(v1.bytes), digest, id);
      const { version: _a, registeredAt: _b, registeredBy: _c, ...before } = v1.protocol;
      const { version: _d, registeredAt: _e, registeredBy: _f, randomness, ...after } = v2.protocol;
      assert.deepEqual(after, before, id);
      assert.deepEqual(randomness, document.environment.randomness, id);
      assert.deepEqual(document.criteria.map(({ basis, rationale, ...criterion }: Document) => criterion), v1.protocol.criteria, id);
      assert.deepEqual(document.data.sources.map((s: Document) => [s.name, s.snapshotSha256]),
        [v1.protocol.population, ...(v1.protocol.population.additionalStudies ?? [])].map((s: Document) => [s.study, s.inputSha256]), id);
      assert.deepEqual([document.data.priorAccess.kind, document.data.priorAccess.designation], ["previously_viewed", "exploratory"], id);
      // A declaration that pins v1 (GF-M90's) still describes what v2 executes, and nothing else.
      assert.ok(sameExecutedProtocol(v1.protocol, v2.protocol), id);
      assert.ok(!sameExecutedProtocol({ ...v1.protocol, proofStatus: "x" }, v2.protocol), id);
      assert.ok(!sameExecutedProtocol(v1.protocol, { ...v2.protocol, extra: 1 }), id);
    }
  }
});

test("a revision that changes what v1 executes, or misstates its randomness, is refused by name", () => {
  const folder = mkdtempSync(join(tmpdir(), "gfm-revision-"));
  try {
    const refused = (id: string, reason: string, edit: (d: Document) => void, name = `${newest(id)}.${id}.json`) => {
      cpSync(registered, folder, { recursive: true });
      // The version after it measures a corrected engine, and would be read first.
      if (CORRECTED.includes(id)) for (const later of [`v4.${id}.json`, `plans/v4.${id}.json`]) rmSync(join(folder, later));
      const path = join(folder, name), document = JSON.parse(readFileSync(join(registered, `${newest(id)}.${id}.json`), "utf8")) as Document;
      edit(document);
      writeFileSync(path, JSON.stringify(document));
      assert.throws(() => loadProtocols(folder), new RegExp(`^Error: ${reason}$`), `${id} ${reason}`);
      rmSync(path);
    };
    const revision = (reason: string, id = "GF-M88") => `gfm_protocol_revision_${reason}:${id}:${newest(id)}`;
    const seeds = (list: number[]) => (d: Document) => { d.environment.randomness.seeds = list; };
    refused("GF-M88", revision("randomness"), seeds([42, 7]));
    refused("GF-M88", revision("randomness"), seeds([42, 7, 2027]));
    refused("GF-M88", revision("randomness"), seeds([42, 7, 2026, 1]));
    refused("GF-M88", revision("randomness"), d => { d.environment.randomness.generator = "mt19937"; });
    // The one replay on stream 55 has to be declared, and no stream may be declared that is not used.
    refused("GF-M88", revision("randomness"), d => { d.environment.randomness.streams = [54]; });
    refused("GF-M88", revision("randomness"), d => { d.environment.randomness.streams = [54, 55, 56]; });
    refused("GF-M88", revision("randomness"), d => { delete d.environment.randomness.streams; });
    refused("GF-M88", revision("randomness"), d => { d.environment.randomness = { kind: "deterministic" }; });
    refused("GF-M90", revision("randomness", "GF-M90"), d => { d.environment.randomness = { kind: "seeded", seeds: [1], generator: "x" }; });
    refused("GF-M88", revision("invalid_environment.randomness.generator"), d => { delete d.environment.randomness.generator; });
    refused("GF-M88", revision("invalid_environment.randomness"), d => { delete d.environment.randomness; });
    refused("GF-M88", revision("invalid_data.priorAccess.kind"), d => { d.data.priorAccess = { kind: "not_viewed", designation: "exploratory", statement: "x" }; });
    refused("GF-M88", revision("invalid_population"), d => { d.population = {}; });
    refused("GF-M88", revision("undeclared"), d => { delete d.catalogueRevision; });
    refused("GF-M88", revision("identity"), d => { d.version = "v4"; });
    refused("GF-M88", revision("identity"), d => { d.experimentId = "GF-M89"; });
    refused("GF-M88", revision("supersedes"), d => { d.catalogueRevision.supersedes.sha256 = "0".repeat(64); });
    refused("GF-M88", revision("supersedes"), d => { d.catalogueRevision.supersedes.path = "evaluation/gfm_protocols/GF-M89.json"; });
    refused("GF-M88", revision("criteria"), d => { d.criteria[3].threshold = 1e-6; });
    refused("GF-M88", revision("criteria"), d => { d.criteria.pop(); });
    refused("GF-M88", revision("metrics"), d => { d.metrics.pop(); });
    // A version with no predecessor, or a file named outside the scheme, is not silently ignored.
    refused("GF-M88", "gfm_protocol_unregistered:v5.GF-M88", () => {}, "v5.GF-M88.json");
    refused("GF-M88", "gfm_protocol_unregistered:GF-M88-v2", () => {}, "GF-M88-v2.json");
    // GF-M88's v2 may omit its streams only as registered.
    cpSync(registered, folder, { recursive: true });
    writeFileSync(join(folder, "v2.GF-M88.json"), readFileSync(join(registered, "v2.GF-M88.json"), "utf8") + " ");
    assert.throws(() => loadProtocols(folder), /gfm_protocol_revision_randomness:GF-M88:v2$/);
    // An edited v1 is refused by the revision that pins it.
    cpSync(registered, folder, { recursive: true });
    writeFileSync(join(folder, "GF-M88.json"), readFileSync(join(registered, "GF-M88.json"), "utf8") + " ");
    assert.throws(() => loadProtocols(folder), /gfm_protocol_revision_supersedes:GF-M88:v2$/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a corrected engine gets a plan of its own, which keeps every limit, and anything else is refused by name", () => {
  const [v1, v2] = protocolVersions<Document>(registered, "GF-M44") as [ReturnType<typeof protocolVersions<Document>>[0], ReturnType<typeof protocolVersions<Document>>[0]];
  assert.deepEqual([v1, v2].map(correctsProducer), [false, true]);
  assert.ok(!sameExecutedProtocol(v1.protocol, v2.protocol));
  assert.deepEqual([v1.protocol.population.study, v2.protocol.population.study], ["renewable-2026-12-04", "renewable-v1-1-2026-12-09"]);
  const limits = (p: Document) => p.criteria.filter((c: Document) => c.id !== "reference-check-agreement").map((c: Document) => [c.id, c.operator, c.threshold]);
  for (const limit of limits(v1.protocol)) assert.ok(limits(v2.protocol).some((l: unknown[]) => JSON.stringify(l) === JSON.stringify(limit)), String(limit[0]));
  const folder = mkdtempSync(join(tmpdir(), "gfm-corrected-"));
  try {
    const refused = (reason: string, editPlan: (p: Document) => void, edit: (d: Document) => void = () => {}, pin = true) => {
      cpSync(registered, folder, { recursive: true });
      const planFile = join(folder, "plans/v2.GF-M44.json"), file = join(folder, "v2.GF-M44.json");
      const plan = JSON.parse(readFileSync(planFile, "utf8")) as Document, document = JSON.parse(readFileSync(file, "utf8")) as Document;
      editPlan(plan);
      writeFileSync(planFile, JSON.stringify(plan));
      if (pin) document.catalogueRevision.plan.sha256 = sha(readFileSync(planFile));
      edit(document);
      writeFileSync(file, JSON.stringify(document));
      assert.throws(() => loadProtocols(folder), new RegExp(`^Error: gfm_protocol_revision_${reason}:GF-M44:v2$`), reason);
    };
    const same = () => {};
    refused("plan", p => { p.issue = 1; }, same, false);
    refused("plan", same, d => { delete d.catalogueRevision.plan; });
    refused("plan", p => { p.version = "v3"; });
    refused("invalid_catalogueRevision.plan.path", same, d => { d.catalogueRevision.plan.path = "evaluation/gfm_protocols/plans/v2.GF-M45.json"; });
    refused("plan_terms", p => { p.computeBounds.wallSeconds = 600; });
    refused("plan_terms", p => { p.statusRule = "passed"; });
    refused("plan_criteria", p => { p.criteria[1].threshold = 1; });
    refused("plan_criteria", p => { p.criteria[1].operator = "gte"; });
    refused("plan_criteria", p => { p.criteria.splice(1, 1); });
    refused("plan_metrics", p => { p.descriptiveMetrics.shift(); });
    refused("plan_producer", p => { p.population.study = "renewable-2026-12-04"; });
    refused("sources", p => { p.population.inputSha256 = "0".repeat(64); });
    refused("criteria", same, d => { d.criteria[1].threshold = 1; });
    // A plan that no protocol names is not silently ignored.
    cpSync(registered, folder, { recursive: true });
    writeFileSync(join(folder, "plans/v2.GF-M45.json"), "{}");
    assert.throws(() => loadProtocols(folder), /^Error: gfm_protocol_unregistered:plans\/v2\.GF-M45\.json$/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("a first version in the closed format executes its pinned plan, and a plan that differs is refused by name", () => {
  const [only, ...later] = protocolVersions<Document>(registered, "GF-M36");
  const plan = readFileSync(join(registered, "plans/GF-M36.json")), document = JSON.parse(only.bytes.toString("utf8")) as Document;
  assert.equal(later.length, 0);
  assert.equal(document.cataloguePlan.sha256, sha(plan));
  const { randomness, ...executed } = only.protocol;
  assert.deepEqual(executed, JSON.parse(plan.toString("utf8")));
  assert.deepEqual(randomness, { kind: "deterministic" });
  // It had already run when it was written, and says so.
  assert.deepEqual([document.data.priorAccess.kind, document.data.priorAccess.designation], ["previously_viewed", "exploratory"]);
  assert.ok(sameExecutedProtocol(only.protocol, only.protocol));
  assert.ok(!sameExecutedProtocol(only.protocol, { ...only.protocol, issue: 1 }));

  const folder = mkdtempSync(join(tmpdir(), "gfm-plan-"));
  try {
    const refused = (reason: string, edit: (d: Document) => void, change = () => {}) => {
      cpSync(registered, folder, { recursive: true });
      const copy = structuredClone(document);
      edit(copy);
      writeFileSync(join(folder, "GF-M36.json"), JSON.stringify(copy));
      change();
      assert.throws(() => loadProtocols(folder), new RegExp(`^Error: ${reason}$`), reason);
    };
    const v1 = (reason: string) => `gfm_protocol_revision_${reason}:GF-M36:v1`;
    refused(v1("plan"), () => {}, () => writeFileSync(join(folder, "plans/GF-M36.json"), Buffer.concat([plan, Buffer.from(" ")])));
    refused(v1("undeclared"), d => { delete d.cataloguePlan; });
    refused(v1("invalid_cataloguePlan.path"), d => { d.cataloguePlan.path = "evaluation/gfm_protocols/plans/GF-M35.json"; });
    refused(v1("identity"), d => { d.version = "v2"; });
    refused(v1("sources"), d => { d.data.sources[0].snapshotSha256 = "0".repeat(64); });
    refused(v1("criteria"), d => { d.criteria[0].threshold = 20; });
    refused(v1("metrics"), d => { d.metrics.pop(); });
    refused(v1("randomness"), d => { d.environment.randomness = { kind: "seeded", seeds: [1], generator: "x" }; });
    // A plan runs only through a closed protocol. One for a protocol in the older format is refused.
    cpSync(registered, folder, { recursive: true });
    writeFileSync(join(folder, "plans/GF-M19.json"), plan);
    assert.throws(() => loadProtocols(folder), /^Error: gfm_protocol_unregistered:plans\/GF-M19\.json$/);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("GF-M88's manifest records its seeds, and a different seed gives another manifest", async () => {
  const { protocol, bytes } = entry("GF-M88");
  const base = await check(protocol as unknown as GfmProtocol, bytes) as { manifestId: string };
  const reseeded = { ...protocol, randomness: { kind: "seeded", seeds: [42, 7, 2027], generator: "pcg32-xsh-rr-64-32-box-muller-v1" } };
  const other = await check(reseeded as unknown as GfmProtocol, bytes) as { manifestId: string };
  assert.ok(base.manifestId && other.manifestId);
  assert.notEqual(base.manifestId, other.manifestId);
});
