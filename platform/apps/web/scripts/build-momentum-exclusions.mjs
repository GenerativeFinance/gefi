import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const platform = fileURLToPath(new URL("../../../", import.meta.url));
const output = new URL("../src/lib/m8/momentum-exclusions.json", import.meta.url);
const revision = "9ed73a1594c3c183196fe627add1766035c16279";
export const momentumExclusionSources = [
  { id: "guarded", path: "evaluation/results/gfm68-point-in-time-replay/final-attempt-2.json", sha256: "79f8475c5f1b27f2cf4640a63030e13990f68ca71b24525005f3a609d48c9386" },
  { id: "failed", path: "evaluation/results/gfm68-point-in-time-replay/final-attempt-1.json", sha256: "27884862ffd5d5bef085de1025cd88ffcad99abbc71a740e2c9559335f13aa2f" },
  { id: "manifest", path: "evaluation/results/gfm68-point-in-time-replay/manifest.json", sha256: "3b2e53439d24c42b1cc36c0cf350364a716c9089229134dde2582b2039ca9b94" },
  { id: "kernel", path: "services/quant-engine/gefi_quant/momentum_screener.py", sha256: "2851407c66935b3a911cf180a8e07b21c687df992ba501564d344a7cd28db55d" },
].map(source => ({ ...source, revision, url: `https://github.com/GenerativeFinance/gefi/blob/${revision}/platform/${source.path}` }));
/** Projection of already recorded membership/reasons only. No source-selection, price/action arithmetic or replay. */
export function buildMomentumExclusions(read = path => readFileSync(resolve(platform, path))) {
  const records = new Map(momentumExclusionSources.map(source => {
    const bytes = read(source.path);
    if (createHash("sha256").update(bytes).digest("hex") !== source.sha256) throw new Error(`momentum_exclusion_source_changed:${source.id}`);
    return [source.id, source.id === "kernel" ? null : JSON.parse(bytes.toString("utf8"))];
  }));
  const report = records.get("guarded"), failed = records.get("failed");
  return { scope: "retained_synthetic_ranking_absence_explanation", sources: momentumExclusionSources,
    failedOutcome: failed.contract.states.computation, recoveryOutcome: report.contract.states.computation,
    records: report.observations.map((observation, index) => {
      const screen = observation.screen;
      return { id: `attempt-${report.attempt}:${observation.id}`, attempt: report.attempt, originId: observation.id,
        asOfDate: screen.asOfDate, cutoff: observation.cutoff, outcome: report.contract.states.computation,
        modelVersion: screen.modelVersion, configurationSha256: screen.configurationSha256,
        pointer: `/observations/${index}/screen`, windowStart: screen.window.start,
        inputUniverse: screen.input.securities.map((security, i) => ({ ...security, pointer: `/observations/${index}/screen/input/securities/${i}` })),
        rankings: screen.rankings,
        components: screen.securities.map((security, i) => ({ id: security.id,
          priceMomentumRecorded: security.priceMomentum !== null, earningsSurpriseRecorded: security.earningsSurprise !== null,
          pricePercentileRecorded: security.pricePercentile !== null, surprisePercentileRecorded: security.surprisePercentile !== null,
          combinedPercentileRecorded: security.combinedPercentile !== null, pointer: `/observations/${index}/screen/securities/${i}` })),
        excluded: screen.excluded.map((row, i) => ({ ...row, pointer: `/observations/${index}/screen/excluded/${i}` })),
      };
    }) };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(buildMomentumExclusions(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== text) throw new Error("momentum_exclusion_projection_stale");
    console.log("Six retained origins match four pinned sources; zero producer, action-arithmetic or replay calls.");
  } else writeFileSync(output, text);
}
