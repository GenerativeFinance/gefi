// Retain reporting projections; no scan, quote assessment, model execution or new study scoring.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFxCashArchive, fxCashBridge } from "../src/lib/m8/fx-cash-bridge.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const inputs = ["platform/apps/web/src/lib/m8/fx-cash-bridge-evidence.json", "platform/evaluation/fixtures/gfm62-cash-bridge-fee-erasure-v1.json"];
const bytes = inputs.map((p) => readFileSync(resolve(root, p)));
const archive = await readFxCashArchive(JSON.parse(bytes[0]));
if (archive.state !== "available") throw new Error(archive.reason);
const fixture = JSON.parse(bytes[1]);
const project = (r) => {
  const view = fxCashBridge(r);
  if (view.state === "unavailable") return { id: r.id, sourcePointer: r.sourcePointer, ...view };
  const { record, ...projection } = view;
  return { id: record.id, sourcePointer: record.sourcePointer, ...projection };
};
const observations = archive.archive.records.map(project);
const control = project(fixture.record);
if (observations.filter((r) => r.state === "available").length !== 22 || control.state !== "available" || !control.feeErasesMargin)
  throw new Error("cash_bridge_observation_failed");
const output = {
  kind: "consumer_readback_observation_not_shared_admission", observedAt: new Date().toISOString(), node: process.version,
  sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  sourceInputs: inputs.map((path, i) => ({ path, sha256: createHash("sha256").update(bytes[i]).digest("hex") })),
  archive: { studyId: archive.archive.studyId, attemptId: archive.archive.attemptId, sources: archive.archive.sources, empiricalStatus: "not_run" },
  observations, independentReportingControl: { expected: fixture.expected, observed: control, scope: fixture.scope },
};
const target = resolve(root, "platform/evaluation/results/gfm62-cash-bridge/reader-observed.json");
mkdirSync(resolve(target, ".."), { recursive: true });
writeFileSync(target, JSON.stringify(output, null, 1) + "\n");
console.log("retained 22 complete ledger views, one unavailable case and one independent reporting-only control");
