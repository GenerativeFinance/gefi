// Derives src/lib/m8/evaluation-evidence.json from the recorded evidence files (run from platform/apps/web):
//   node scripts/build-evaluation-evidence.mjs
// The extract keeps the worker bundle small; src/lib/m8/evaluation-evidence.test.mjs re-derives it and fails on drift.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { generatorEvidence, recordedExperiment, runwayExperiment, runwayStudy } from "../src/lib/m8/evaluation-evidence.ts";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
export const SOURCES = {
  runwayInputs: "services/quant-engine/tests/reference_studies/runway-2026-12-04-inputs.json",
  runwayObserved: "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json",
  runwayProtocol: "evaluation/gfm_protocols/GF-M38.json",
  runwayResults: "evaluation/GFM-EXPERIMENTS-S03.md",
  generatorProtocol: "evaluation/protocols/eng28-cashflow-generator-v1.json",
  generatorFinal: "evaluation/results/eng28/final-attempt-1.json",
  generatorDevelopment1: "evaluation/results/eng28/development-attempt-1.json",
  generatorDevelopment2: "evaluation/results/eng28/development-attempt-2.json",
  generatorDevelopment3: "evaluation/results/eng28/development-attempt-3.json",
  generatorDevelopment4: "evaluation/results/eng28/development-attempt-4.json",
};

export function buildEvidence() {
  const bytes = Object.fromEntries(Object.entries(SOURCES).map(([key, path]) => [key, readFileSync(resolve(platform, path))]));
  const json = (key) => JSON.parse(bytes[key].toString("utf8"));
  const cite = (key) => ({ path: `platform/${SOURCES[key]}`, sha256: createHash("sha256").update(bytes[key]).digest("hex") });
  const study = runwayStudy(json("runwayInputs"), json("runwayObserved"), { inputs: cite("runwayInputs"), observed: cite("runwayObserved") });
  const experiment = runwayExperiment(json("runwayProtocol"), recordedExperiment(bytes.runwayResults.toString("utf8"), "GF-M38"),
    { protocol: cite("runwayProtocol"), results: cite("runwayResults") });
  const generator = generatorEvidence(json("generatorProtocol"), json("generatorFinal"),
    [1, 2, 3, 4].map((n) => json(`generatorDevelopment${n}`)),
    Object.fromEntries(Object.keys(SOURCES).filter((key) => key.startsWith("generator")).map((key) => [key, cite(key)])));
  return { schema: "gefi.web.evaluation-evidence.v1", runway: { study, experiment }, generator };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = resolve(platform, "apps/web/src/lib/m8/evaluation-evidence.json");
  writeFileSync(target, JSON.stringify(buildEvidence(), null, 1) + "\n");
  console.log(`wrote ${target}`);
}
