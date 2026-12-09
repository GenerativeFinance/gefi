import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildMacroThemeLineage, macroThemeSources } from "../../../scripts/build-macro-theme-lineage.mjs";

const published = JSON.parse(readFileSync(new URL("./macro-theme-lineage.json", import.meta.url)));
const raw = id => readFileSync(new URL(`./macro-theme-archive/${id}.json`, import.meta.url));

test("theme lineage preserves the exact pinned January and February result identities", () => {
  const data = buildMacroThemeLineage();
  assert.deepEqual(data, published);
  assert.equal(data.scope, "archived_synthetic_theme_lineage_not_authorized_runtime");
  assert.equal(data.unit, "capital_x_theme_loading");
  assert.deepEqual(data.cases.map(row => [row.id, row.definitionVersion, row.signalOn, row.tradeOn, row.outcome]), [
    ["base", "v1", "2026-01-15", "2026-01-16", "passed"],
    ["revised", "v2", "2026-02-14", "2026-02-15", "passed"],
    ["unresolved", "v1", "2026-01-15", "2026-01-16", "inconclusive"],
  ]);
  const [base, revised] = data.cases;
  assert.notEqual(base.definitionSha256, revised.definitionSha256);
  assert.notEqual(base.artifactSha256, revised.artifactSha256);
  assert.notEqual(base.manifestId, revised.manifestId);
  assert.notEqual(base.configurationSha256, revised.configurationSha256);
  assert.equal(base.attemptId, "theme-attempt-base");
  assert.equal(revised.attemptId, "theme-attempt-revised");
});

test("a later December payroll revision cannot relabel the January first publication or used vintage", () => {
  const data = buildMacroThemeLineage();
  const base = data.cases[0];
  const payrolls = base.sources.find(row => row.series === "payrolls");
  assert.equal(payrolls.period, "2025-12");
  assert.deepEqual([payrolls.first.value, payrolls.firstPublishedOn, payrolls.vintage.value, payrolls.latestVintageOn],
    ["250", "2026-01-09", "250", "2026-01-09"]);
  assert.equal(payrolls.consensus.snapshotOn, "2026-01-05");
  assert.deepEqual(payrolls.otherSuppliedVintages.map(row => [row.value, row.publishedOn, row.relationToSignal]),
    [["100", "2026-02-06", "after_recorded_signal_date"]]);
  assert.deepEqual(base.themes.map(row => row.full), ["7/20", "1/2"]);
  const feb = data.cases[1].sources.find(row => row.series === "payrolls");
  assert.deepEqual([feb.period, feb.first.value, feb.firstPublishedOn], ["2026-01", "150", "2026-02-06"]);
  assert.deepEqual(feb.otherSuppliedVintages, []);
  assert.deepEqual(buildMacroThemeLineage().cases[0], base);
});

test("every visible exposure and contribution is copied from its own recorded artifact, with source pointers", () => {
  for (const record of buildMacroThemeLineage().cases) {
    const archived = JSON.parse(raw(record.id));
    const artifact = JSON.parse(archived.artifactContent);
    assert.equal(createHash("sha256").update(archived.artifactContent).digest("hex"), record.artifactSha256);
    for (const row of record.themes) {
      assert.equal(row.full, archived.readback.projection.themes[row.theme].full);
      assert.equal(row.knownPartial, archived.readback.projection.themes[row.theme].knownPartial);
      assert.equal(row.pointer, `/readback/projection/themes/${row.theme}`);
      assert.equal(row.nativeAssetMap, archived.readback.projection.nativeThemes[row.theme]);
      assert.deepEqual(row.contributions.map(item => item.contribution), archived.readback.projection.constituents.map(item => item.themes?.[row.theme] ?? null));
    }
    for (const [index, source] of record.sources.entries()) {
      const original = artifact.output.nativeOutput.events[0].inputsUsed[index];
      assert.equal(source.firstPublishedOn, original.firstPublishedOn);
      assert.equal(source.latestVintageOn, original.latestVintageOn);
      const pointerIndex = Number(source.first.pointer.split("/").at(-1));
      const input = archived.bundle.manifest.body.parameters.input.releases[pointerIndex];
      assert.deepEqual([source.first.series, source.first.period, source.first.value, source.first.publishedOn],
        [input.series, input.period, input.value, input.publishedOn]);
    }
  }
});

test("unresolved constituent detail remains unavailable while known partial and native aggregate stay distinct", () => {
  const record = buildMacroThemeLineage().cases.find(row => row.id === "unresolved");
  assert.equal(record.unresolvedActiveGross, "1/8");
  assert.deepEqual(record.themes.map(row => [row.full, row.knownPartial, row.nativeAssetMap]),
    [[null, "9/40", "7/20"], [null, "7/16", "1/2"]]);
  for (const row of record.themes) {
    const unknown = row.contributions.find(item => item.id === "usd-CA");
    assert.equal(unknown.loading, null);
    assert.equal(unknown.contribution, null);
    assert.equal(unknown.weight, "0.5");
  }
});

test("date-only synthetic records cannot invent provider timestamps, vintage IDs or source document links", () => {
  for (const row of buildMacroThemeLineage().cases) {
    assert.equal(row.providerPublicationTime, null);
    assert.equal(row.providerIdentity, null);
    assert.equal(row.vendorVintageId, null);
    assert.equal(row.sourceDocumentUrl, null);
    assert.equal(row.source.url, `https://github.com/GenerativeFinance/gefi/blob/${row.source.revision}/${row.source.path}`);
    assert.ok(!row.source.url.includes("/main/"));
  }
});

test("changed or unavailable archive bytes refuse projection rather than replacing recorded source dates", () => {
  assert.throws(() => buildMacroThemeLineage(() => { throw new Error("archive_unavailable"); }), /archive_unavailable/);
  assert.throws(() => buildMacroThemeLineage(() => Buffer.from("{}")), /source_changed:base/);
  assert.throws(() => buildMacroThemeLineage(id => id === "base"
    ? Buffer.from(raw(id).toString().replaceAll("2026-01-09", "2026-01-08")) : raw(id)), /source_changed:base/);
  assert.throws(() => buildMacroThemeLineage(id => raw(id === "base" ? "revised" : id)), /source_changed:base/);
});

test("all three saved-record pins and the unchanged kernel source match their exact bytes", () => {
  for (const source of macroThemeSources) assert.equal(createHash("sha256").update(raw(source.id)).digest("hex"), source.sha256);
  const data = buildMacroThemeLineage();
  const kernel = readFileSync(new URL(`../../../../../services/quant-engine/gefi_quant/macro_signal.py`, import.meta.url));
  assert.equal(createHash("sha256").update(kernel).digest("hex"), data.kernel.sha256);
});
