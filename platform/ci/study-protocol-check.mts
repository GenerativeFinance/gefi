import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { BenchmarkResult, hasRun } from "../packages/schemas/src/domain/benchmark-result.ts";
import { canonical } from "../packages/schemas/src/domain/common.ts";
import { protocolViolation } from "../packages/schemas/src/domain/research-protocol.ts";
import { discoverRegisteredStudies } from "./registered-studies.mts";

/**
 * Holds every newly registered study to the closed research-protocol schema (#1268). Read-only: it admits nothing and
 * changes no protocol, attempt or outcome. It reads study discovery's output (`registered-studies.mts`, #1225).
 *
 * A protocol is any `.json` in `evaluation/protocols/` or `evaluation/gfm_protocols/`, or a benchmark suite
 * `ci/benchmarks/*.json` (#1269). Each must validate, unless `study-protocol-grandfathered.json` lists its path and
 * sha256. That list only shrinks: an entry must be in the list as it first reached this history's first-parent line,
 * except the #1226 repair (an added `experimentId`, or a rename), whose bytes are compared with the original's.
 *
 * A suite keeps one result in `ci/benchmarks/results/`, bound to the suite's bytes in the same way.
 *
 * For a validated study, every attempt must record its protocol's digest, and the protocol's bytes must be those of the
 * first commit that added an attempt. So an edit after results fails even when the same change rewrites the digest the
 * attempt records, or replaces the attempt file. Without full history the check fails; it does not pass unread.
 *
 * Failures read `<code>:<file>[:<field>]`. All are collected, so one run names every faulty file.
 */
export const GRANDFATHERED = "ci/study-protocol-grandfathered.json";
const PROTOCOLS = "evaluation/protocols", GFM_PROTOCOLS = "evaluation/gfm_protocols", RESULTS = "evaluation/results", SUITES = "ci/benchmarks";
const ATTEMPT = /^(?:(?:development|final)-)?attempt-\d+\.json$/;

type Repair = { issue: 1226; from: { path: string; sha256: string } };
type Entry = { path: string; sha256: string; openPr?: number; repair?: Repair };
export type StudyProtocolReport = {
  validated: string[];
  /** Listed files present with their listed bytes. */
  grandfathered: number;
  /** Listed for a pull request open when the list was made; the file is not here yet. */
  pending: string[];
  failures: string[];
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const same = (a: Entry, b: { path: string; sha256: string }) => a.path === b.path && a.sha256 === b.sha256;

function entries(text: string): Entry[] {
  const list = JSON.parse(text) as { schemaVersion?: unknown; entries?: unknown };
  const digest = /^[a-f0-9]{64}$/;
  const valid = list.schemaVersion === "gefi.study-protocol-grandfathered.v1" && Array.isArray(list.entries)
    && (list.entries as Entry[]).every(e => typeof e.path === "string" && digest.test(e.sha256)
      && Object.keys(e).every(key => ["path", "sha256", "openPr", "repair"].includes(key))
      && (e.repair === undefined || (e.repair.issue === 1226 && typeof e.repair.from?.path === "string" && digest.test(e.repair.from.sha256))));
  if (!valid || new Set((list.entries as Entry[]).map(e => e.path)).size !== (list.entries as Entry[]).length) throw new Error(`grandfather_list_invalid:${GRANDFATHERED}`);
  return list.entries as Entry[];
}

/** `platform` is the directory holding `evaluation/` and `ci/`, inside a git work tree with full history. */
export function checkStudyProtocols(platform: string): StudyProtocolReport {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: platform, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
  /** The file's bytes at a commit, or null when it is not there. */
  const at = (commit: string, path: string): Buffer | null => {
    if (git("ls-tree", commit, "--", path).trim() === "") return null;
    return execFileSync("git", ["cat-file", "blob", `${commit}:./${path}`], { cwd: platform, maxBuffer: 1 << 28 });
  };
  if (git("rev-parse", "--is-shallow-repository").trim() !== "false") throw new Error("study_protocol_history_unavailable");
  const report: StudyProtocolReport = { validated: [], grandfathered: 0, pending: [], failures: [] };
  const fail = (code: string, ...detail: string[]) => { report.failures.push([code, ...detail].join(":")); };

  const listed = entries(readFileSync(join(platform, GRANDFATHERED), "utf8"));
  const anchor = git("log", "--first-parent", "-m", "--diff-filter=A", "--format=%H", "--", GRANDFATHERED).trim().split("\n").pop()!;
  const original = anchor ? entries(at(anchor, GRANDFATHERED)!.toString("utf8")) : listed;
  for (const entry of listed) {
    if (original.some(o => same(o, entry))) continue;
    const from = entry.repair?.from;
    if (!from || !original.some(o => same(o, from))) { fail("grandfather_entry_added", entry.path); continue; }
    if (listed.some(other => same(other, from))) { fail("grandfather_repair_duplicates_original", entry.path); continue; }
    const before = at(anchor, from.path);
    const now = existsSync(join(platform, entry.path)) ? readFileSync(join(platform, entry.path)) : null;
    // A protocol still in its pull request when the list was made has no original here to compare with.
    if (!before || sha256(before) !== from.sha256 || !now) { fail("grandfather_repair_unverifiable", entry.path); continue; }
    const strip = (bytes: Buffer) => { const { experimentId, ...rest } = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>; return { experimentId, rest: canonical(rest) }; };
    const [a, b] = [strip(before), strip(now)];
    if (a.rest !== b.rest || (a.experimentId !== undefined && a.experimentId !== b.experimentId)) fail("grandfather_repair_changes_protocol", entry.path);
  }

  const json = (folder: string) => existsSync(join(platform, folder))
    ? readdirSync(join(platform, folder), { withFileTypes: true }).filter(e => e.isFile() && e.name.endsWith(".json")).map(e => posix.join(folder, e.name)).sort() : [];
  const files = [...json(PROTOCOLS), ...json(GFM_PROTOCOLS), ...json(SUITES)];
  for (const entry of listed) {
    if (files.includes(entry.path)) continue;
    if (entry.openPr !== undefined) report.pending.push(entry.path);
    else fail("grandfather_entry_stale", entry.path);
  }
  for (const file of files) {
    const bytes = readFileSync(join(platform, file));
    if (listed.some(e => same(e, { path: file, sha256: sha256(bytes) }))) { report.grandfathered += 1; continue; }
    let value: unknown;
    try { value = JSON.parse(bytes.toString("utf8")); } catch { fail("research_protocol_invalid", file, "json"); continue; }
    const field = protocolViolation(value);
    if (field !== null) { fail("research_protocol_invalid", file, field); continue; }
    report.validated.push(file);
  }

  // GF-M experiments keep no attempts in the tree: the lane runs them. A benchmark suite keeps one result (#1269), which
  // records the suite's bytes. They must be the bytes the suite had when it first ran, as for a study's first attempt.
  const suites = json(SUITES), results = json(posix.join(SUITES, "results"));
  for (const file of results) if (!suites.includes(posix.join(SUITES, posix.basename(file)))) fail("benchmark_result_without_suite", file);
  for (const suite of suites.filter(f => report.validated.includes(f))) {
    const file = posix.join(SUITES, "results", posix.basename(suite));
    if (!results.includes(file)) { fail("benchmark_result_missing", suite); continue; }
    const read = (bytes: Buffer | null) => { try { return BenchmarkResult.safeParse(JSON.parse(bytes!.toString("utf8"))).data; } catch { return undefined; } };
    const result = read(readFileSync(join(platform, file)));
    if (!result || result.suite !== posix.basename(suite, ".json")) { fail("benchmark_result_invalid", file); continue; }
    const registered = sha256(readFileSync(join(platform, suite)));
    if (result.protocolSha256 !== registered) { fail("benchmark_result_unbound", file); continue; }
    const first = git("log", "--topo-order", "--reverse", "--format=%H", "--", file).split("\n").find(commit => { const then = commit && read(at(commit, file)); return then && hasRun(then); });
    const before = first ? at(first, suite) : null;
    if (first && (!before || sha256(before) !== registered)) fail("benchmark_suite_changed_after_run", suite, first);
  }

  // Discovery refuses an attempt that records another digest (`study_protocol_changed`); its refusal is one failure here.
  let discovered: ReturnType<typeof discoverRegisteredStudies>;
  try { discovered = discoverRegisteredStudies({ protocols: join(platform, PROTOCOLS), results: join(platform, RESULTS) }); }
  catch (error) { report.failures.push((error as Error).message); return report; }
  for (const file of report.validated.filter(f => posix.dirname(f) === PROTOCOLS)) {
    const study = discovered.studies.find(s => s.protocolFile === posix.basename(file));
    if (!study) { fail("research_protocol_undiscovered", file); continue; }
    if (discovered.studiesWithoutAttempts.some(s => s.protocolFile === study.protocolFile && s.state === "results_unread")) fail("research_protocol_results_unread", file);
    for (const attempt of study.attempts) if (attempt.protocolBinding !== "bound") fail("research_protocol_attempt_unbound", file, attempt.file);
    // Every folder discovery could give this study, so moving or deleting its attempts does not lose the first one.
    const words = study.studyId.split("-");
    const folders = words.map((_, i) => words.slice(0, i + 1).join("-")).map(f => posix.join(RESULTS, f));
    const first = git("log", "--topo-order", "--reverse", "--diff-filter=A", "--format=commit %H", "--name-only", "--", ...folders)
      .split("\n").reduce<{ commit: string; found: string | null }>((state, line) => line.startsWith("commit ") ? { ...state, commit: line.slice(7) }
        : state.found === null && ATTEMPT.test(posix.basename(line)) && folders.some(f => posix.dirname(line).endsWith(f)) ? { ...state, found: state.commit } : state, { commit: "", found: null }).found;
    if (first === null) continue; // No attempt was ever committed: the protocol may still change.
    const registered = at(first, file);
    if (registered === null) fail("research_protocol_registered_after_attempt", file, first);
    else if (sha256(registered) !== study.protocolSha256) fail("research_protocol_changed_after_attempt", file, first);
  }
  return report;
}
