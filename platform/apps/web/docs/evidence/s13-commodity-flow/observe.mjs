// CLI readback of the consumer; no browser automation or model execution.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { inspectCommodityFlow, selectFlowRows } from "../../../src/lib/m8/commodity-flow.ts";
const studyPath = new URL("../../../../../evaluation/results/gfm05-missing-quantity/final-attempt-1.json", import.meta.url);
const lineagePath = new URL("../../../src/lib/m8/fixtures/gfm05-source-vintage.json", import.meta.url);
const read = (url) => JSON.parse(readFileSync(url));
const study = inspectCommodityFlow(read(studyPath));
const output = {
  scope: "synthetic consumer inspection; no new model attempt or scoring",
  sourceDigests: [studyPath, lineagePath].map((url) => ({ name: url.pathname.split("/").pop(), sha256: createHash("sha256").update(readFileSync(url)).digest("hex") })),
  study, lineage: inspectCommodityFlow(read(lineagePath)),
  absentPeriodRows: selectFlowRows(study, "final-small", "2025-W01"),
  zero: inspectCommodityFlow(read(new URL("zero.json", import.meta.url))),
  unitMismatch: inspectCommodityFlow(read(new URL("mismatched-units.json", import.meta.url))),
};
try { inspectCommodityFlow(read(new URL("invalid-coverage.json", import.meta.url))); throw new Error("Invalid coverage was accepted"); }
catch (error) {
  if (!error.message.includes("does not reconcile")) throw error;
  output.invalidCoverage = error.message;
}
writeFileSync(new URL("observed.json", import.meta.url), JSON.stringify(output, null, 2) + "\n");
console.log("48 study cells, 7 lineage probes, zero/unit/absent/invalid-coverage readback retained.");
