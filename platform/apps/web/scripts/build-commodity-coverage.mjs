import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const platform = fileURLToPath(new URL("../../../", import.meta.url));
const output = new URL("../src/lib/site/commodity-coverage.json", import.meta.url);
const studyRevision = "6fa0c47724ce9fd8c89939b7d92f4a115f08b992";
const qualificationRevision = "afece1c7b997d0d60df6f30970e215c17c90454f";
export const commodityCoverageSources = Object.freeze([
  { id: "studyProtocol", label: "Fictional port-week population and split", revision: studyRevision,
    path: "evaluation/protocols/gfm05-missing-quantity-v1.json", sha256: "4fa98b754fb4bb2a1e7bc2fc81892e88d26488ed58ce9fa0cd94c25a9158e94a" },
  { id: "studyRecord", label: "Retained synthetic port-week experiment record", revision: studyRevision,
    path: "evaluation/results/gfm05-missing-quantity/final-attempt-1.json", sha256: "b11da262d7a363285aead0c6e20c562d4d9047987bfb999ec58dcfe0b611bcfc" },
  { id: "probeRecord", label: "Fictional source-vintage probes and UTC cutoffs", revision: qualificationRevision,
    path: "evaluation/results/gfm05-source-vintage/attempt-1.json", sha256: "16aece87e7740a00f23f0afe688b7f0b87a02e147c357c14454654e2316307ee" },
  { id: "metadata", label: "Archived official NOAA and USDA metadata inventory", revision: qualificationRevision,
    path: "evaluation/results/gfm05-source-vintage/provider-metadata.json", sha256: "a7ca4c05f6f950f050af9b6bb760f4260f78ef84334826d1c85e08f4526d6d8b" },
  { id: "probeFixture", label: "Invented ports, source labels and receiver-roster controls", revision: qualificationRevision,
    path: "evaluation/fixtures/gfm05-source-vintage-v1.json", sha256: "8eb7c7253c5c0c2f4bd40bd8fa27dfc1e21c483c2f5e5a23dd4333e430fffdeb" },
  { id: "inspectionRecord", label: "Published USDA inspection reference: regions, editions and capture date", revision: qualificationRevision,
    path: "evaluation/results/point-in-time-source-qualification/usda-grain-inspections.json", sha256: "4baf4066fe8d894c2ba78e2dfc4ec50c43d292c7e3e69d6fb253a1ae36d7c815" },
  { id: "probeProtocol", label: "Source-vintage conformance protocol", revision: qualificationRevision,
    path: "evaluation/protocols/gfm05-source-vintage-v1.json", sha256: "1c6ccac3b5ff8589226b3debcec45ecd11fcb269cb5049542ef1387e0e14a34b" },
]);
const range = values => { const sorted = [...new Set(values)].sort(); return { first: sorted[0], last: sorted.at(-1) }; };
const categories = rows => rows.map(({ portRegion, commodity }) => ({ portRegion, commodity }));

/** Coverage-description projection only: no quantities, forecasts or source eligibility decisions. */
export function buildCommodityCoverage(read = path => readFileSync(resolve(platform, path))) {
  const records = new Map(commodityCoverageSources.map(source => {
    const bytes = read(source.path);
    if (createHash("sha256").update(bytes).digest("hex") !== source.sha256) throw new Error(`commodity_coverage_source_changed:${source.id}`);
    return [source.id, JSON.parse(bytes.toString("utf8"))];
  }));
  const protocol = records.get("studyProtocol"), report = records.get("studyRecord");
  const probes = records.get("probeRecord"), fixture = records.get("probeFixture");
  const metadata = records.get("metadata"), inspections = records.get("inspectionRecord");
  if (report.protocolSha256 !== commodityCoverageSources[0].sha256 ||
    report.observations.length !== protocol.data.final.weeks * protocol.data.final.ports.length ||
    probes.protocolSha256 !== commodityCoverageSources[6].sha256 || probes.population.fixtureSha256 !== commodityCoverageSources[4].sha256) {
    throw new Error("commodity_coverage_record_binding_mismatch");
  }
  const noaa = metadata.sources.find(row => row.id === "noaa-inport-73064");
  const dictionary = metadata.sources.find(row => row.id === "noaa-ais-dictionary");
  const usda = metadata.sources.find(row => row.id === "usda-grain-inspections-view");
  const partitions = [...new Map(probes.cases.map(row => [JSON.stringify(row.partition), row.partition])).values()];
  return {
    scope: "public_coverage_explanation_not_live_port_map_or_source_admission",
    fictionalStudy: { experimentId: report.experimentId,
      phases: Object.entries(protocol.data).map(([phase, design]) => ({ phase, firstWeekStart: design.firstMonday, weeks: design.weeks, ports: design.ports })),
      finalPorts: [...new Set(report.observations.map(row => row.origin.port))],
      cargoClasses: [...new Set(report.observations.map(row => row.asOfObserved.cargoClass))],
      finalWeekStarts: range(report.observations.map(row => row.origin.weekStart)),
      finalTargetMaturityDates: range(report.observations.map(row => row.origin.availableOn)),
      finalIsoWeeks: range(report.observations.map(row => row.asOfObserved.week)),
    },
    fictionalProbes: { partitions: partitions.map(partition => ({ ...partition,
      cutoffs: [...new Set(probes.cases.filter(row => JSON.stringify(row.partition) === JSON.stringify(partition)).map(row => row.asOf))].sort() })),
      sourceLabels: fixture.sources.map(row => ({ sourceId: row.sourceId, recordKind: row.recordKind })),
    },
    noaa: { observationPeriod: noaa.observationPeriod, cataloguePublicationDate: noaa.cataloguePublicationDate,
      scopeNote: noaa.scopeNote, dictionaryUpdated: dictionary.documentUpdated, measuredCargoQuantity: dictionary.measuredCargoQuantity,
      historicalDeliveryClocks: noaa.recordPublicationTimes, verifiedPortList: null },
    usdaMetadata: { fields: usda.fields, qualifiedReference: usda.useReview.qualifiedReference,
      utcDischargeTime: usda.utcDischargeTime, stableVoyageId: usda.stableVoyageId },
    inspections: {
      historical: { weekEnding: inspections.historicalComparison.weekEnding,
        editions: inspections.historicalComparison.editions.map(({ editionDate, availableAt }) => ({ editionDate, availableAt })),
        categories: categories(inspections.historicalComparison.observations) },
      captured: { weekEnding: inspections.prospectiveCapture.weekEnding, editionDate: inspections.prospectiveCapture.editionDate,
        availableAt: inspections.prospectiveCapture.availableAt, categories: categories(inspections.prospectiveCapture.observations) },
    },
    recordedAdmittedSourcesForEmpiricalReplay: metadata.admittedSourcesForEmpiricalReplay,
    sources: commodityCoverageSources.map(source => ({ ...source,
      url: `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/platform/${source.path}` })),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(buildCommodityCoverage(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== text) throw new Error("commodity_coverage_projection_stale");
    console.log("Commodity coverage projection matches seven pinned evidence files.");
  } else writeFileSync(output, text);
}
