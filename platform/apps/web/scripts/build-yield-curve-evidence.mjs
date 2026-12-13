import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const platform = fileURLToPath(new URL("../../../", import.meta.url));
const output = new URL("../src/lib/m8/yield-curve-evidence.json", import.meta.url);
export const yieldSources = Object.freeze([
  { id: "forecastProtocol", label: "Synthetic forecast protocol and population", revision: "09d5cb3d13d9a3b3b11c655f287e11a50a9e0646",
    path: "evaluation/protocols/gfm04-joint-scenarios-v1.json", sha256: "0b16194e6641bb53c4611f38acb48a443b860384527aaae51bfbe48bdce40b64" },
  { id: "forecastRecord", label: "Retained synthetic forecast inputs, draws and results", revision: "09d5cb3d13d9a3b3b11c655f287e11a50a9e0646",
    path: "evaluation/results/gfm04-joint-scenarios/final-attempt-1.json", sha256: "211affd618ff9f7e98d2990ed65993c54d21dda599909680c0ca3fb638b90d19" },
  { id: "qualification", label: "Source and repricing qualification: scope and remaining gates", revision: "d4d7ff95b24ff951fdaa8abba95aae1106f0eca4",
    path: "evaluation/GFM04-PUBLICATION-QUALIFICATION.md", sha256: "56cf1a71777039aaa889ee7377182c648d2d42256f70b0bbc50be1977759382c" },
  { id: "qualificationProtocol", label: "Invented source-timing and pricing conformance inputs", revision: "d4d7ff95b24ff951fdaa8abba95aae1106f0eca4",
    path: "evaluation/protocols/gfm04-publication-qualification-v1.json", sha256: "3c3eb52320bd34d7faa1cedb1db2ac335538729391dcc58615a2a7238e0ab678" },
]);

/** Read-only projection: no forecast, interval, source qualification or scoring execution. */
export function buildYieldCurveEvidence(read = path => readFileSync(resolve(platform, path))) {
  const files = new Map(yieldSources.map(source => {
    const bytes = read(source.path);
    if (createHash("sha256").update(bytes).digest("hex") !== source.sha256) throw new Error(`yield_source_changed:${source.id}`);
    return [source.id, bytes.toString("utf8")];
  }));
  const protocol = JSON.parse(files.get("forecastProtocol"));
  const report = JSON.parse(files.get("forecastRecord"));
  const domain = report.contract.metrics.find(metric => metric.id === "curve-domain-violations");
  if (protocol.experimentId !== report.experimentId || report.protocolSha256 !== yieldSources[0].sha256 ||
    report.observations.length !== protocol.data.final.size || domain.denominator !== protocol.data.final.size) {
    throw new Error("yield_record_binding_mismatch");
  }
  const methods = [
    ["conditionalJoint", "Regime-conditioned joint scenarios"],
    ["unchanged", "Unchanged curve"],
    ["forwardImplied", "Forward-implied comparison"],
  ];
  return {
    scope: "recorded_synthetic_study_not_selected_project_run",
    experimentId: report.experimentId, status: report.status, stage: report.stage,
    recordFile: "final-attempt-1.json", measurementSource: report.sourceRevision,
    horizonMonths: protocol.horizonMonths, scoredTenorsMonths: protocol.scoredTenors,
    curveAnchorMonths: protocol.tenors.filter(tenor => !protocol.scoredTenors.includes(tenor)),
    compounding: protocol.compounding, forecastOrigins: report.observations.length,
    methods: methods.map(([id, label]) => ({ id, label, energyBp: report.summary[id].energyBp,
      pointRmseBp: protocol.scoredTenors.map(tenor => ({ tenorMonths: tenor, value: report.summary[id].tenors[String(tenor)].rmseBp })) })),
    sources: yieldSources.map(source => ({ ...source,
      url: `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/platform/${source.path}` })),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(buildYieldCurveEvidence(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(output, "utf8") !== text) throw new Error("yield_projection_stale");
    console.log("Yield-curve projection matches four exact source artifacts.");
  } else writeFileSync(output, text);
}
