import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bytesDigest, digest } from "../packages/schemas/src/domain/common.ts";
import type { ResearchOrigin } from "./gfm-research-admission.mts";
import { RESEARCH_CONTEXT, admissionReport, admitResearchStudy, registerStudySnapshot, type ResearchStudy } from "./gfm-research-study.mts";
import { DatasetRepository } from "../packages/schemas/src/domain/datasets.ts";

/**
 * Admit a registered research study from a producer's snapshot handoff (`eng28-snapshot-1.0.0` shape, #426).
 *
 * The handoff declares each unit's history as a month range with a digest of its reported record ids. This adapter
 * expands every unit into an explicit origin, recomputes that digest from the snapshot rows and refuses the handoff
 * if it differs (`research_handoff_history_mismatch`), so the admission checks per-origin availability on the actual
 * record ids. The protocol and the producer module are read at the registered commit from git. Registration and
 * evaluation times come from git commit timestamps (the protocol records only a date). Nothing is re-run or re-scored.
 */
type Unit = {
  id: string; stage: "development" | "final"; entity: string; originAt: string; openingCashRecordId: string; targetRecordIds: string[];
  history: { from: string; through: string; records: number; recordIdsSha256: string; unreportedMonths: string[] };
};
type Attempt = { attempt: number; stage: "development" | "final"; generatorVersion: string; sourceRevision: string; protocolCommit: string;
  decision: { status: string } };

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const git = (root: string, args: string[]) => execFileSync("git", args, { cwd: root, maxBuffer: 1 << 26 });
const months = (from: string, through: string) => {
  const out: string[] = [];
  let [year, month] = from.split("-").map(Number);
  for (let label = from; label <= through; label = `${year}-${String(month).padStart(2, "0")}`) {
    out.push(label);
    if (++month > 12) { month = 1; year++; }
  }
  return out;
};

export async function studyFromHandoff(root: string, options: { experimentDir?: string; handoffDir?: string; now?: string } = {}): Promise<ResearchStudy> {
  const results = resolve(root, options.experimentDir ?? "evaluation/results/eng28");
  const handoff = resolve(results, options.handoffDir ?? "handoff");
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const manifest = json(resolve(handoff, "manifest.json"));
  const split = json(resolve(handoff, "split.json"));
  const { units } = json(resolve(handoff, "units.json")) as { units: Unit[] };
  const rows = readFileSync(resolve(handoff, "snapshot-records.jsonl"));
  const fail = (code: string, detail?: string) => new Error(`${code}:${manifest.experimentId}${detail ? `:${detail}` : ""}`);
  for (const file of ["split.json", "units.json"]) {
    if (sha(readFileSync(resolve(handoff, file), "utf8")) !== manifest.files[file]) throw fail("research_handoff_file_mismatch", file);
  }

  // Each unit's history becomes explicit record ids; the handoff's digest of them must agree with the rows.
  const reported = new Set(rows.toString("utf8").split("\n").filter(Boolean).map(line => (JSON.parse(line) as { id: string }).id));
  const origins: ResearchOrigin[] = units.map(unit => {
    const history = months(unit.history.from, unit.history.through).map(month => `${unit.entity}-${month}`).filter(id => reported.has(id));
    if (history.length !== unit.history.records || sha(JSON.stringify(history)) !== unit.history.recordIdsSha256) {
      throw fail("research_handoff_history_mismatch", unit.id);
    }
    return { unitId: unit.id.replace("@", "_at_"), entity: unit.entity, stage: unit.stage, originAt: unit.originAt,
      history: [...history, unit.openingCashRecordId], targets: unit.targetRecordIds };
  });

  // The registered protocol and producer module, read at the commit the final attempt ran from.
  const final = json(resolve(results, "final-attempt-1.json")) as Attempt;
  const contract = json(resolve(results, "final-attempt-1.contract.json"));
  const protocolPath = manifest.protocol.path as string;
  const protocolBytes = git(root, ["show", `${final.protocolCommit}:platform/${protocolPath}`]);
  const protocolSha256 = await bytesDigest(protocolBytes);
  if (protocolSha256 !== manifest.protocol.sha256) throw fail("research_protocol_digest_mismatch", protocolSha256);
  const protocol = JSON.parse(protocolBytes.toString("utf8"));
  const generator = protocol.engine.generator as string;
  const module = generator.slice(0, generator.lastIndexOf("."));
  const modulePath = `platform/services/quant-engine/${module.replace(/\./g, "/")}.py`;
  const engine = git(root, ["show", `${final.protocolCommit}:${modulePath}`]);
  const commitTime = (revision: string) => new Date(git(root, ["log", "-1", "--format=%cI", revision]).toString().trim()).toISOString();
  const registeredAt = commitTime(final.protocolCommit);
  const finalRecorded = git(root, ["log", "--diff-filter=A", "--format=%cI", "--", `${results}/final-attempt-1.json`]).toString().trim().split("\n").pop()!;

  const attemptFiles = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `development-attempt-${n}.json`)
    .filter(file => { try { readFileSync(resolve(results, file)); return true; } catch { return false; } });
  const attempts = [...attemptFiles.map(file => ({ file, id: file.replace(".json", "") })), { file: "final-attempt-1.json", id: "final-attempt-1" }]
    .map(({ file, id }) => {
      const report = readFileSync(resolve(results, file));
      const attempt = JSON.parse(report.toString("utf8")) as Attempt;
      return { id, stage: attempt.stage, registeredStatus: attempt.decision.status, modelVersion: attempt.generatorVersion, report };
    });

  const snapshotId = split.snapshotId as string;
  const study: ResearchStudy = {
    experimentId: manifest.experimentId, experimentVersion: protocol.version, registeredAt, protocolSha256,
    criteria: contract.criteria, baseline: { id: protocol.baseline.id, description: `${protocol.baseline.kind}. ${protocol.baseline.information}` },
    dataset: { id: split.datasetId, providerId: manifest.dgp.version.replace(/\./g, "_"),
      name: `${manifest.dgp.version} seed ${manifest.dgp.seed}`, storageBoundary: "tenant",
      fields: [{ name: "receiptsMinor", type: "string", unit: "USD minor units" }, { name: "paymentsMinor", type: "string", unit: "USD minor units" },
        { name: "openingCashMinor", type: "string", unit: "USD minor units" }, { name: "stress", type: "boolean", unit: "flag" }] },
    // Recorded by Session 02 from the protocol's dataRights statement and the handoff's suggested policy.
    rights: { id: `${split.datasetId}-rights`, version: 1, validFrom: manifest.snapshot.interval.start, expiresAt: "2028-01-01T00:00:00Z",
      retentionUntil: "2028-01-01T00:00:00Z", revoked: false, permittedUses: manifest.snapshot.suggestedPolicy.permittedUses,
      permittedOutputs: manifest.snapshot.suggestedPolicy.permittedOutputs, existingArtifactAction: "quarantine" },
    snapshot: { id: snapshotId, asOf: manifest.snapshot.asOf, interval: manifest.snapshot.interval, quality: manifest.snapshot.quality,
      rows, declaredRowsSha256: manifest.files["snapshot-records.jsonl"] },
    split: { ...split, snapshotDigest: "", origins },
    model: { definitionId: protocol.id, module, version: protocol.engine.version, entry: protocol.engine.generator,
      engine: { id: module.replace(/\./g, "-"), sha256: await bytesDigest(engine), bytes: engine.length, mediaType: "text/x-python" } },
    attempts,
    final: { attemptId: "final-attempt-1", metrics: contract.metrics, registeredStatus: contract.registeredStatus,
      startedAt: registeredAt, completedAt: new Date(finalRecorded).toISOString(),
      limitations: [...contract.limitations,
        `Registration and evaluation times are git commit timestamps: protocol commit ${final.protocolCommit} (${registeredAt}); the final attempt ran from a clean tree at that commit and was recorded at ${finalRecorded}.`,
        ...manifest.admissionNotes.filter((note: string) => note.startsWith("The scenario condition")),
        "The rights policy was recorded at admission from the protocol's dataRights statement (explicit synthetic generating process only)."] },
    evaluationStartedAt: registeredAt, now: options.now ?? new Date().toISOString(), prior: [],
    source: { revision: final.sourceRevision, digest: (final as unknown as { sourceTreeSha256: string }).sourceTreeSha256 },
    environmentDigest: await digest("research-environment", (final as unknown as { environment: unknown }).environment),
    bindings: { handoff: { version: manifest.version, snapshotDigest: manifest.snapshot.snapshotDigest, files: manifest.files,
      dgp: manifest.dgp, checks: manifest.checks.length }, protocolDigest: (final as unknown as { protocolDigest: string }).protocolDigest,
      protocolCommit: final.protocolCommit },
  };
  (study.split as { snapshotDigest: string }).snapshotDigest =
    (await registerStudySnapshot(RESEARCH_CONTEXT, study, new DatasetRepository())).snapshot.snapshotDigest;
  return study;
}

/** `tsx ci/gfm-research-handoff.mts <platform root of a checkout holding the handoff>` */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const study = await studyFromHandoff(resolve(process.argv[2] ?? "."));
    console.log(JSON.stringify(admissionReport(study, await admitResearchStudy(RESEARCH_CONTEXT, study)), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ admitted: false, reason: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  }
}
