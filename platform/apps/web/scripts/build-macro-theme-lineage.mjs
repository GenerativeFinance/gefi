import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";

const directory = new URL("../src/lib/m8/macro-theme-archive/", import.meta.url);
const output = new URL("../src/lib/m8/macro-theme-lineage.json", import.meta.url);
const revision = "385495ed7e53afa1d8ab35bc91c53485bf2eeaf8";
export const macroThemeSources = Object.freeze([
  { id: "base", sha256: "4694d1bcfc8381f1ae94e2789591f095b35d0dbbf8bd22792663da32ba551091" },
  { id: "revised", sha256: "ee5ec6b555a6b1a2431b47aa9fd7df83933e9ee6ed19b669f2d092f592353c85" },
  { id: "unresolved", sha256: "c1f51a5bf398d4f0a2b057ae84510ce4f02ae14dd814e55241e2a8b35c5832da" },
].map(source => ({ ...source, revision, path: `platform/evaluation/results/gfm55-theme-exposure/readbacks/${source.id}.json` })));
const sha256 = value => createHash("sha256").update(value).digest("hex");
const one = (rows, field) => { if (rows.length !== 1) throw new Error(`macro_theme_lineage_ambiguous:${field}`); return rows[0]; };

/** Read-only archival projection. Never selects vintages, runs a producer or recalculates an exposure. */
export function buildMacroThemeLineage(read = id => readFileSync(new URL(`${id}.json`, directory))) {
  const cases = macroThemeSources.map(source => {
    const bytes = read(source.id);
    if (sha256(bytes) !== source.sha256) throw new Error(`macro_theme_lineage_source_changed:${source.id}`);
    const record = JSON.parse(bytes.toString("utf8"));
    const { bundle, readback } = record;
    const artifact = JSON.parse(record.artifactContent), calculated = artifact.output;
    const projection = calculated.projection;
    if (sha256(record.artifactContent) !== readback.artifactSha256 ||
      artifact.attemptId !== readback.attemptId || artifact.manifestId !== readback.manifestId ||
      artifact.runId !== readback.runId || bundle.result.id !== readback.resultId ||
      !isDeepStrictEqual(projection, readback.projection)) throw new Error("macro_theme_lineage_binding_mismatch");
    const input = bundle.manifest.body.parameters.input;
    const event = one(calculated.nativeOutput.events, "event");
    const sources = event.inputsUsed.map((used, index) => {
      const configured = one(input.series.filter(row => row.id === used.series), "series");
      const releases = input.releases.map((row, i) => ({ ...row, pointer: `/bundle/manifest/body/parameters/input/releases/${i}` }))
        .filter(row => row.series === used.series && row.period === used.period);
      const first = one(releases.filter(row => row.publishedOn === used.firstPublishedOn), "first_release");
      const vintage = one(releases.filter(row => row.publishedOn === used.latestVintageOn), "recorded_vintage");
      const consensus = one(input.consensus.filter(row => row.series === used.series && row.period === used.period), "consensus");
      return { ...used, declaredTheme: configured.theme, declaredScale: configured.scale, first, vintage, consensus,
        inputPointer: `Decoded artifactContent: /output/nativeOutput/events/0/inputsUsed/${index}`,
        otherSuppliedVintages: releases.filter(row => row.publishedOn !== used.latestVintageOn).map(row => ({ ...row,
          relationToSignal: row.publishedOn > event.signalOn ? "after_recorded_signal_date" : "other_supplied_vintage" })) };
    });
    return { id: source.id, source: { ...source, url: `https://github.com/GenerativeFinance/gefi/blob/${revision}/${source.path}` },
      resultId: readback.resultId, runId: readback.runId, attemptId: readback.attemptId, receiptId: readback.receiptId,
      manifestId: readback.manifestId, artifactSha256: readback.artifactSha256, configurationSha256: readback.configurationSha256, sharedConfigurationDigest: bundle.result.configurationDigest,
      modelVersion: readback.modelVersion, outcome: bundle.result.wire.status, definitionId: projection.definitionId,
      definitionVersion: projection.definitionVersion, definitionSha256: projection.definitionSha256,
      effectiveFrom: projection.effectiveFrom, effectiveThrough: projection.effectiveThrough,
      eventId: projection.eventId, signalOn: projection.signalOn, tradeOn: projection.tradeOn,
      sources, themes: Object.entries(projection.themes).map(([theme, exposure]) => ({ theme, ...exposure,
        nativeAssetMap: projection.nativeThemes[theme],
        contributions: projection.constituents.map(row => ({ id: row.id, assetId: row.assetId,
          position: projection.positions[row.assetId], weight: row.weight, loading: row.loadings?.[theme] ?? null,
          contribution: row.themes?.[theme] ?? null })),
        pointer: `/readback/projection/themes/${theme}` })),
      unresolvedActiveGross: projection.unresolvedActiveGross,
      providerPublicationTime: null, providerIdentity: null, vendorVintageId: null, sourceDocumentUrl: null };
  });
  return { scope: "archived_synthetic_theme_lineage_not_authorized_runtime", candidatePR: 915, candidateRevision: revision,
    unit: "capital_x_theme_loading", formula: "position × constituent weight × declared theme loading",
    kernel: { revision: "e547a0e27ca83f3d1f86ca9b6ffd984da60e8347", version: "macro-signal-1.0.0",
      path: "platform/services/quant-engine/gefi_quant/macro_signal.py",
      sha256: "f4adf1c63eceac99c4d5df0791f0d01d0dee26ab672cd51fec38b8e9fdb35fcb" }, cases };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(buildMacroThemeLineage(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== text) throw new Error("macro_theme_lineage_projection_stale");
    console.log("Theme lineage matches three pinned archived readbacks; no producer or replay executed.");
  } else writeFileSync(output, text);
}
