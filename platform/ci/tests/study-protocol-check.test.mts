import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MODEL_CLASSES } from "../../apps/web/src/lib/m8/model-class-index.ts";
import { ModelClass } from "../../packages/schemas/src/domain/research-protocol.ts";
import { checkStudyProtocols, GRANDFATHERED } from "../study-protocol-check.mts";

const platform = fileURLToPath(new URL("../..", import.meta.url));
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
type Json = Record<string, any>;
const template = JSON.parse(readFileSync(join(platform, "domain/examples/research-protocol.template.v1.json"), "utf8")) as Json;
const text = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const PROTOCOL = "evaluation/protocols/example-ledger-v1.json", ATTEMPT = "evaluation/results/example-ledger/attempt-1.json";
const LEGACY = "evaluation/protocols/gfm42-old-v1.json", legacy = text({ criteria: [], registeredAt: "2026-12-01" });
const attempt = (protocol: string, extra: Json = {}) => text({ experimentId: "EXAMPLE-LEDGER-01", protocolSha256: sha(protocol), status: "passed", ...extra });
const list = (...entries: Json[]) => text({ schemaVersion: "gefi.study-protocol-grandfathered.v1", entries });
const LISTED = { path: LEGACY, sha256: sha(legacy) };

/** A scratch repository whose `platform/` starts with one grandfathered protocol. `commit(null)` values delete files. */
function scratch(run: (repo: { root: string; write: (files: Record<string, string | null>) => void; commit: (files: Record<string, string | null>) => string;
  git: (...args: string[]) => string; check: () => ReturnType<typeof checkStudyProtocols> }) => void) {
  const top = mkdtempSync(join(tmpdir(), "gefi-study-protocols-")), root = join(top, "platform");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: top, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (files: Record<string, string | null>) => {
    for (const [path, body] of Object.entries(files)) {
      if (body === null) { rmSync(join(root, path)); continue; }
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), body);
    }
  };
  const commit = (files: Record<string, string | null>) => { write(files); git("add", "-A"); git("commit", "-q", "-m", "x"); return git("rev-parse", "HEAD"); };
  try {
    git("init", "-q", "-b", "main");
    commit({ [LEGACY]: legacy, [GRANDFATHERED]: list(LISTED) });
    run({ root, write, commit, git, check: () => checkStudyProtocols(root) });
  } finally { rmSync(top, { recursive: true, force: true }); }
}

test("main: every protocol validates or is grandfathered, with no failure", t => {
  const report = checkStudyProtocols(platform);
  t.diagnostic(JSON.stringify({ validated: report.validated.length, grandfathered: report.grandfathered, pending: report.pending, failures: report.failures }));
  assert.deepEqual(report.failures, []);
  const listed = (JSON.parse(readFileSync(join(platform, GRANDFATHERED), "utf8")) as { entries: unknown[] }).entries.length;
  assert.equal(report.grandfathered + report.pending.length, listed);
});

test("the schema's model classes are the web index's four ids", () => {
  assert.deepEqual([...ModelClass.options].sort(), MODEL_CLASSES.map(c => c.id).sort());
});

test("a new study must validate: the template passes, and a legacy shape fails by file and field", () => scratch(({ commit, check }) => {
  commit({ [PROTOCOL]: text(template) });
  assert.deepEqual(check(), { validated: [PROTOCOL], grandfathered: 1, pending: [], failures: [] });
  commit({ "evaluation/protocols/gfm43-new-v1.json": legacy, "evaluation/gfm_protocols/GF-M99.json": "{", "ci/benchmarks/pack.json": text({ ...template, extra: 1 }) });
  assert.deepEqual(check().failures, ["research_protocol_invalid:evaluation/protocols/gfm43-new-v1.json:schemaVersion",
    "research_protocol_invalid:evaluation/gfm_protocols/GF-M99.json:json", "research_protocol_invalid:ci/benchmarks/pack.json:extra"]);
}));

test("each required field, removed from the template, fails and is named", () => scratch(({ write, check }) => {
  const fields = Object.keys(template);
  assert.equal(fields.length, 22);
  for (const field of fields) {
    const { [field]: _, ...rest } = template;
    write({ [PROTOCOL]: text(rest) });
    assert.deepEqual(check().failures[0], `research_protocol_invalid:${PROTOCOL}:${field}`);
  }
}));

test("a grandfathered file whose bytes change must validate", () => scratch(({ commit, check }) => {
  commit({ [LEGACY]: legacy + " " });
  assert.deepEqual(check().failures, [`research_protocol_invalid:${LEGACY}:schemaVersion`]);
}));

test("the grandfathered count can only fall: an added or re-digested entry fails, and a removed file must leave the list", () => scratch(({ commit, check }) => {
  const added = "evaluation/protocols/gfm43-new-v1.json";
  commit({ [added]: legacy, [GRANDFATHERED]: list(LISTED, { path: added, sha256: sha(legacy) }) });
  assert.deepEqual(check().failures, [`grandfather_entry_added:${added}`]);
  commit({ [added]: null, [LEGACY]: legacy + " ", [GRANDFATHERED]: list({ ...LISTED, sha256: sha(legacy + " ") }) });
  assert.deepEqual(check().failures, [`grandfather_entry_added:${LEGACY}`]);
  commit({ [LEGACY]: null, [GRANDFATHERED]: list(LISTED) });
  assert.deepEqual(check().failures, [`grandfather_entry_stale:${LEGACY}`]);
  commit({ [GRANDFATHERED]: list() });
  assert.deepEqual(check().failures, []);
}));

test("the list is anchored where it reached the first-parent line, so a branch cannot re-anchor it", () => scratch(({ commit, git, check }) => {
  const added = "evaluation/protocols/gfm43-new-v1.json";
  // Deleting and re-adding the list on a branch keeps the original anchor.
  git("checkout", "-q", "-b", "side");
  commit({ [GRANDFATHERED]: null });
  commit({ [added]: legacy, [GRANDFATHERED]: list(LISTED, { path: added, sha256: sha(legacy) }) });
  assert.deepEqual(check().failures, [`grandfather_entry_added:${added}`]);
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "m", "side");
  assert.deepEqual(check().failures, [`grandfather_entry_added:${added}`]);
}));

test("a list revised on its own branch is anchored at the merge that brought it in", () => scratch(({ commit, git, check }) => {
  const added = "evaluation/protocols/gfm43-new-v1.json";
  git("checkout", "-q", "--orphan", "fresh");
  commit({ [GRANDFATHERED]: null });
  git("checkout", "-q", "-b", "side");
  commit({ [GRANDFATHERED]: list(LISTED) });
  // Another study reaches the target branch before the list does, so the list's branch adds it.
  commit({ [added]: legacy, [GRANDFATHERED]: list(LISTED, { path: added, sha256: sha(legacy) }) });
  git("checkout", "-q", "fresh");
  git("merge", "-q", "--no-ff", "-m", "m", "side");
  assert.deepEqual(check().failures, []);
}));

test("a protocol listed for an open pull request is pending until it arrives with those bytes", () => scratch(({ git, commit, check }) => {
  const path = "evaluation/protocols/gfm44-open-v1.json";
  commit({ [GRANDFATHERED]: null });
  // A fresh history in which the list always held the pending entry.
  git("checkout", "-q", "--orphan", "fresh");
  commit({ [GRANDFATHERED]: list(LISTED, { path, sha256: sha(legacy), openPr: 1 }) });
  assert.deepEqual([check().pending, check().failures], [[path], []]);
  commit({ [path]: legacy });
  assert.deepEqual(check(), { validated: [], grandfathered: 2, pending: [], failures: [] });
  commit({ [path]: legacy + " " });
  assert.deepEqual(check().failures, [`research_protocol_invalid:${path}:schemaVersion`]);
}));

test("the #1226 repair keeps a protocol grandfathered; any other change in it does not", () => scratch(({ commit, check }) => {
  const renamed = "evaluation/protocols/old-v1.json", repair = { issue: 1226, from: LISTED };
  const repaired = text({ criteria: [], registeredAt: "2026-12-01", experimentId: "GF-M42-OLD" });
  commit({ [LEGACY]: null, [renamed]: repaired, [GRANDFATHERED]: list({ path: renamed, sha256: sha(repaired), repair }) });
  assert.deepEqual(check(), { validated: [], grandfathered: 1, pending: [], failures: [] });
  const altered = text({ criteria: [{ threshold: 9 }], registeredAt: "2026-12-01", experimentId: "GF-M42-OLD" });
  commit({ [renamed]: altered, [GRANDFATHERED]: list({ path: renamed, sha256: sha(altered), repair }) });
  assert.deepEqual(check().failures, [`grandfather_repair_changes_protocol:${renamed}`]);
  commit({ [LEGACY]: legacy, [renamed]: repaired, [GRANDFATHERED]: list(LISTED, { path: renamed, sha256: sha(repaired), repair }) });
  assert.deepEqual(check().failures, [`grandfather_repair_duplicates_original:${renamed}`]);
}));

const looser = text({ ...template, criteria: template.criteria.map((c: Json) => c.id === "beats-flat-forecast" ? { ...c, threshold: 2 } : c) });

test("thresholds edited after the first result fail, also when the same change rewrites the attempt's digest", () => scratch(({ commit, check }) => {
  const protocol = text(template);
  // Before any attempt the protocol may still change.
  commit({ [PROTOCOL]: looser });
  commit({ [PROTOCOL]: protocol });
  const first = commit({ [ATTEMPT]: attempt(protocol) });
  assert.deepEqual(check().failures, []);
  commit({ [PROTOCOL]: looser });
  assert.deepEqual(check().failures, ["study_protocol_changed:example-ledger-v1.json:attempt-1.json"]);
  const changed = [`research_protocol_changed_after_attempt:${PROTOCOL}:${first}`];
  commit({ [ATTEMPT]: attempt(looser) });
  assert.deepEqual(check().failures, changed);
  // A second attempt under the edited protocol does not become the reference point.
  commit({ "evaluation/results/example-ledger/attempt-2.json": attempt(looser) });
  assert.deepEqual(check().failures, changed);
  commit({ "evaluation/results/example-ledger/attempt-2.json": null });
  // Replacing the attempt, or moving it to a shorter folder name, does not lose the first one.
  commit({ [ATTEMPT]: null, "evaluation/results/example-ledger/final-attempt-1.json": attempt(looser) });
  assert.deepEqual(check().failures, changed);
  commit({ "evaluation/results/example-ledger/final-attempt-1.json": null, "evaluation/results/example/attempt-1.json": attempt(looser) });
  assert.deepEqual(check().failures, changed);
  commit({ "evaluation/results/example/attempt-1.json": null });
  assert.deepEqual(check().failures, changed);
}));

test("an attempt without the digest, an unread result and a protocol registered after its attempt fail", () => {
  scratch(({ commit, check }) => {
    commit({ [PROTOCOL]: text(template) });
    commit({ [ATTEMPT]: attempt(text(template), { protocolSha256: undefined }) });
    assert.deepEqual(check().failures, [`research_protocol_attempt_unbound:${PROTOCOL}:attempt-1.json`]);
  });
  scratch(({ commit, check }) => {
    commit({ [PROTOCOL]: text(template), "evaluation/results/example-ledger/v1-attempt-1.json": "{}" });
    assert.deepEqual(check().failures, [`research_protocol_results_unread:${PROTOCOL}`]);
  });
  scratch(({ commit, check }) => {
    const first = commit({ [ATTEMPT]: attempt(text(template)) });
    commit({ [PROTOCOL]: text(template) });
    assert.deepEqual(check().failures, [`research_protocol_registered_after_attempt:${PROTOCOL}:${first}`]);
  });
});

test("missing history fails instead of passing", () => scratch(({ root, commit, git }) => {
  commit({ [PROTOCOL]: text(template) });
  const shallow = join(dirname(root), "shallow");
  git("clone", "-q", "--depth", "1", `file://${dirname(root)}`, shallow);
  assert.ok(existsSync(shallow));
  assert.throws(() => checkStudyProtocols(join(shallow, "platform")), /study_protocol_history_unavailable/);
}));

test("a benchmark suite keeps one result, bound to the bytes it had when it first ran (#1269)", () => scratch(({ commit, check }) => {
  const SUITE = "ci/benchmarks/pack.json", RESULT = "ci/benchmarks/results/pack.json", suite = text(template), later = text({ ...template, title: "Changed" });
  const result = (protocol: string, ran: boolean, extra: Json = {}) => text({ version: "gefi.benchmark-result.v1", suite: "pack", experimentId: "EXAMPLE-LEDGER-01",
    protocolSha256: sha(protocol), modelVersionId: "m", declarationSha256: "0".repeat(64), inputSha256: "0".repeat(64), referenceSha256: "0".repeat(64),
    sourceRevision: ran ? "0".repeat(40) : null, runtime: ran ? "test" : null,
    comparisons: [{ baselineId: "b", baselineKind: "k", outcome: ran ? "failed" : "not_run", reason: "r", tolerance: [], observed: null }], ...extra });
  const failures = (files: Record<string, string | null>) => { commit(files); return check().failures; };
  assert.deepEqual(failures({ [SUITE]: suite }), [`benchmark_result_missing:${SUITE}`]);
  assert.deepEqual(failures({ [RESULT]: result(suite, false) }), []);
  assert.deepEqual(failures({ [RESULT]: "{}" }), [`benchmark_result_invalid:${RESULT}`]);
  assert.deepEqual(failures({ [RESULT]: result(suite, false, { suite: "other" }) }), [`benchmark_result_invalid:${RESULT}`]);
  assert.deepEqual(failures({ [RESULT]: result(suite, false), "ci/benchmarks/results/gone.json": "{}" }), ["benchmark_result_without_suite:ci/benchmarks/results/gone.json"]);
  // Before its first run a suite may still change, with its result.
  assert.deepEqual(failures({ [SUITE]: later, "ci/benchmarks/results/gone.json": null }), [`benchmark_result_unbound:${RESULT}`]);
  assert.deepEqual(failures({ [RESULT]: result(later, false) }), []);
  const first = commit({ [RESULT]: result(later, true) });
  assert.deepEqual(check().failures, []);
  // Afterwards it may not, even when the result is rewritten or reset to not_run in the same change.
  for (const ran of [true, false]) assert.deepEqual(failures({ [SUITE]: suite, [RESULT]: result(suite, ran) }), [`benchmark_suite_changed_after_run:${SUITE}:${first}`]);
}));
