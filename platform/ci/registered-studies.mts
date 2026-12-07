import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { immutable } from "../packages/schemas/src/domain/common.ts";
import { evaluate, type ExperimentPlan, type ExperimentResult } from "../packages/schemas/src/domain/evidence.ts";

/**
 * Discovery of registered research studies (`evaluation/protocols/*.json`) and the attempts they retain
 * (`evaluation/results/<study>/`), so that a study's recorded outcome is visible beside the model it measures even
 * when it has not been admitted as an `ExperimentResult`.
 *
 * Nothing here admits a result or changes an outcome. A study's outcome is the status its own attempt recorded; it is
 * reported with `admission: "not_admitted"`, because admission (`gfm-research-study.mts`) needs the population as a
 * dataset snapshot and a research split, which these studies do not all hand off.
 *
 * Fails the run:
 * - a protocol with no derivable experiment id, or two protocols claiming one results folder;
 * - a results folder holding attempt files with no registered protocol;
 * - an attempt that records another protocol digest (`protocolSha256`) or another experiment id than its protocol;
 * - a #73 contract mapping (`<attempt>.contract.json`) whose protocol or report digest is not the registered one, whose
 *   `registeredStatus` differs from the attempt's own recorded status, or is not what the shared criteria rule gives
 *   on its metrics.
 *
 * Reported, not failed (the studies belong to their producers): an attempt that records no protocol digest
 * (`protocolBinding: "unrecorded"`), and an attempt that records no status.
 */

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ATTEMPT = /^(?:(development|final)-)?attempt-(\d+)\.json$/;
const CONTRACT = /^((?:(?:development|final)-)?attempt-\d+)\.contract\.json$/;

export type StudyAttempt = {
  file: string; stage: "development" | "final" | "single"; ordinal: number; sha256: string;
  /** The status the attempt recorded (top-level `status`, else `decision.status`), verbatim; null if none. */
  recordedStatus: string | null;
  protocolBinding: "bound" | "unrecorded";
  contract: { file: string; registeredStatus: string; recomputedStatus: string } | null;
};
export type RegisteredStudy = {
  protocolFile: string; protocolSha256: string; studyId: string; experimentId: string;
  /** The catalogue experiment the study measures (`GF-M49-FA` -> `GF-M49`), or null for a study outside the catalogue. */
  catalogueExperimentId: string | null;
  registeredAt: string | null; resultsFolder: string | null;
  attempts: StudyAttempt[];
  /** The latest final attempt, else the latest single attempt; development attempts never stand in for an outcome. */
  outcome: { attempt: string; recordedStatus: string | null; kind: "final" | "single" } | null;
  admission: "not_admitted";
};

function recordedStatus(report: unknown): string | null {
  if (typeof report !== "object" || report === null) return null;
  const r = report as Record<string, unknown>;
  const decision = r.decision as Record<string, unknown> | undefined;
  const status = typeof r.status === "string" ? r.status : typeof decision?.status === "string" ? decision.status : null;
  return status;
}

export function discoverRegisteredStudies(opts: { protocols: string; results: string }) {
  const protocolFiles = readdirSync(opts.protocols).filter(name => name.endsWith(".json")).sort();
  const folders = existsSync(opts.results)
    ? readdirSync(opts.results).filter(name => statSync(join(opts.results, name)).isDirectory()
      && readdirSync(join(opts.results, name)).some(file => ATTEMPT.test(file))).sort()
    : [];
  const claimed = new Map<string, string>();
  const studies: RegisteredStudy[] = [];
  for (const name of protocolFiles) {
    const bytes = readFileSync(join(opts.protocols, name));
    const fail = (code: string, detail = "") => new Error(`${code}:${name}${detail ? `:${detail}` : ""}`);
    let protocol: Record<string, unknown>;
    try { protocol = JSON.parse(bytes.toString("utf8")); } catch { throw fail("study_protocol_invalid"); }
    const studyId = name.replace(/-v\d+\.json$/, "");
    // The experiment id is declared; a protocol that omits it is named after its catalogue experiment (`gfm13-...`).
    const declared = typeof protocol.experimentId === "string" ? protocol.experimentId : null;
    const derived = studyId.match(/^gfm(\d{2})-/)?.[1];
    const experimentId = declared ?? (derived ? `GF-M${derived}` : null);
    if (!experimentId || !/^[A-Z][A-Z0-9]*-[A-Z0-9-]+$/.test(experimentId)) throw fail("study_protocol_invalid", "experimentId");
    const protocolSha256 = sha256(bytes);
    // The results folder is the study id, or the shortest prefix of it at a word boundary (`eng28` for `eng28-...`).
    const candidates = folders.filter(folder => studyId === folder || studyId.startsWith(`${folder}-`));
    if (candidates.length > 1) throw fail("study_results_ambiguous", candidates.join(","));
    const folder = candidates[0] ?? null;
    if (folder) {
      if (claimed.has(folder)) throw fail("study_results_ambiguous", `${folder}:${claimed.get(folder)}`);
      claimed.set(folder, name);
    }
    const attempts: StudyAttempt[] = [];
    if (folder) {
      const files = readdirSync(join(opts.results, folder)).sort();
      for (const file of files.filter(f => ATTEMPT.test(f))) {
        const [, stage, ordinal] = file.match(ATTEMPT)!;
        const attemptBytes = readFileSync(join(opts.results, folder, file));
        let report: Record<string, unknown>;
        try { report = JSON.parse(attemptBytes.toString("utf8")); } catch { throw fail("study_attempt_invalid", file); }
        if (typeof report.protocolSha256 === "string" && report.protocolSha256 !== protocolSha256) throw fail("study_protocol_changed", file);
        if (typeof report.experimentId === "string" && report.experimentId !== experimentId) throw fail("study_identity_mismatch", file);
        const status = recordedStatus(report);
        attempts.push({ file, stage: (stage ?? "single") as StudyAttempt["stage"], ordinal: Number(ordinal), sha256: sha256(attemptBytes),
          recordedStatus: status, protocolBinding: typeof report.protocolSha256 === "string" ? "bound" : "unrecorded", contract: null });
      }
      // A #73 contract mapping restates an attempt in the shared criteria form; it must agree with that attempt.
      for (const file of files.filter(f => CONTRACT.test(f))) {
        const attempt = attempts.find(a => a.file === `${file.match(CONTRACT)![1]}.json`);
        if (!attempt) throw fail("study_contract_orphaned", file);
        const contract = JSON.parse(readFileSync(join(opts.results, folder, file), "utf8")) as {
          registeredStatus?: unknown; criteria?: ExperimentPlan["criteria"]; metrics?: ExperimentResult["metrics"];
          sourceProtocolSha256?: unknown; sourceReportSha256?: unknown };
        if (contract.sourceProtocolSha256 !== undefined && contract.sourceProtocolSha256 !== protocolSha256) throw fail("study_contract_mismatch", `${file}:protocol`);
        if (contract.sourceReportSha256 !== undefined && contract.sourceReportSha256 !== attempt.sha256) throw fail("study_contract_mismatch", `${file}:report`);
        if (typeof contract.registeredStatus !== "string" || !Array.isArray(contract.criteria) || !contract.criteria.length || !Array.isArray(contract.metrics)) {
          throw fail("study_contract_invalid", file);
        }
        if (attempt.recordedStatus !== null && attempt.recordedStatus !== contract.registeredStatus) throw fail("study_status_contradiction", `${file}:${attempt.recordedStatus}!=${contract.registeredStatus}`);
        const recomputed = evaluate({ criteria: contract.criteria } as ExperimentPlan, contract.metrics);
        if (recomputed !== contract.registeredStatus) throw fail("study_outcome_contradiction", `${file}:${contract.registeredStatus}!=${recomputed}`);
        attempt.contract = { file, registeredStatus: contract.registeredStatus, recomputedStatus: recomputed };
      }
    }
    const pick = (stage: StudyAttempt["stage"]) => attempts.filter(a => a.stage === stage).sort((a, b) => b.ordinal - a.ordinal)[0];
    const latest = pick("final") ?? pick("single");
    const base = experimentId.match(/^GF-M\d{2}/)?.[0] ?? null;
    studies.push({ protocolFile: name, protocolSha256, studyId, experimentId, catalogueExperimentId: base,
      registeredAt: typeof protocol.registeredAt === "string" ? protocol.registeredAt : null, resultsFolder: folder,
      attempts, outcome: latest ? { attempt: latest.file, recordedStatus: latest.recordedStatus, kind: latest.stage as "final" | "single" } : null,
      admission: "not_admitted" });
  }
  const orphaned = folders.filter(folder => !claimed.has(folder));
  if (orphaned.length) throw new Error(`study_protocol_missing:${orphaned.join(",")}`);
  const outcome = (status: string) => studies.filter(s => s.outcome?.recordedStatus === status).length;
  return immutable({
    studies,
    totals: {
      studies: studies.length, withAttempts: studies.filter(s => s.attempts.length).length,
      finalPassed: outcome("passed"), finalFailed: outcome("failed"), finalInconclusive: outcome("inconclusive"),
      outcomeOther: studies.filter(s => s.outcome && !["passed", "failed", "inconclusive"].includes(String(s.outcome.recordedStatus))).length,
      noAttempt: studies.filter(s => !s.outcome).length,
      attemptsUnboundToProtocol: studies.reduce((n, s) => n + s.attempts.filter(a => a.protocolBinding === "unrecorded").length, 0),
      contractsVerified: studies.reduce((n, s) => n + s.attempts.filter(a => a.contract).length, 0),
      admitted: 0,
    },
  });
}
