import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { canonical } from "../../packages/schemas/src/domain/common.ts";
import { discoverRegisteredStudies } from "../registered-studies.mts";

const platform = fileURLToPath(new URL("../..", import.meta.url));
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const PROTOCOL = JSON.stringify({ experimentId: "GF-M42-XY", registeredAt: "2026-12-01" }) + "\n";
const CRITERIA = [{ id: "error", metricId: "error", unit: "ratio", operator: "lte", threshold: 0.1, description: "Error bound" }];
const NONE = { exact: [], inexact: [], unmapped: [] };
const metrics = (value: number) => [{ id: "error", unit: "ratio", value, denominator: 10, interval: null }];

/** A temporary evaluation/ with the given protocols and results files; returns discovery's result or throws. */
function discover(protocols: Record<string, string>, results: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), "gefi-studies-"));
  try {
    mkdirSync(join(root, "protocols"));
    mkdirSync(join(root, "results"));
    for (const [name, text] of Object.entries(protocols)) writeFileSync(join(root, "protocols", name), text);
    for (const [path, body] of Object.entries(results)) {
      mkdirSync(dirname(join(root, "results", path)), { recursive: true });
      writeFileSync(join(root, "results", path), typeof body === "string" ? body : JSON.stringify(body));
    }
    return discoverRegisteredStudies({ protocols: join(root, "protocols"), results: join(root, "results") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const final = (status: string, extra: Record<string, unknown> = {}) => ({ experimentId: "GF-M42-XY", protocolSha256: sha(PROTOCOL), status, ...extra });
const contract = (registeredStatus: string, value: number, extra: Record<string, unknown> = {}) =>
  ({ registeredStatus, criteria: CRITERIA, metrics: metrics(value), sourceProtocolSha256: sha(PROTOCOL), ...extra });

test("reports a study's final outcome beside its development attempts, and never admits it", () => {
  const result = discover({ "gfm42-xy-v1.json": PROTOCOL, "gfm13-probe-v1.json": "{}" }, {
    "gfm42-xy/development-attempt-1.json": final("passed"),
    "gfm42-xy/development-attempt-2.json": { decision: { status: "failed" } },
    "gfm42-xy/final-attempt-1.json": final("failed"),
    "gfm42-xy/final-attempt-1.contract.json": contract("failed", 0.3),
    "gfm42-xy/notes.json": {},
    "gfm13-probe/attempt-1.json": { decision: { status: "inconclusive" } },
  });
  const [probe, study] = result.studies;
  assert.deepEqual([study.studyId, study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.registeredAt],
    ["gfm42-xy", "GF-M42-XY", "GF-M42", sha(PROTOCOL), "2026-12-01"]);
  // Development attempts stay in the record but never stand in for the outcome.
  assert.deepEqual(study.attempts.map(a => [a.file, a.stage, a.recordedStatus, a.protocolBinding, a.contract?.recomputedStatus ?? null]), [
    ["development-attempt-1.json", "development", "passed", "bound", null],
    ["development-attempt-2.json", "development", "failed", "unrecorded", null],
    ["final-attempt-1.json", "final", "failed", "bound", "failed"],
  ]);
  assert.deepEqual(study.outcome, { attempt: "final-attempt-1.json", recordedStatus: "failed", kind: "final" });
  // A protocol named for its catalogue experiment needs no declared id; a lone attempt is the outcome.
  assert.deepEqual([probe.experimentId, probe.outcome], ["GF-M13", { attempt: "attempt-1.json", recordedStatus: "inconclusive", kind: "single" }]);
  assert.equal(study.admission, "not_admitted");
  assert.deepEqual(result.totals, { studies: 2, withAttempts: 2, finalPassed: 0, finalFailed: 1, finalInconclusive: 1, outcomeOther: 0,
    noAttempt: 0, noResults: 0, resultsUnread: 0, attemptsUnboundToProtocol: 2, contractsVerified: 1,
    strictProjectionsExact: 0, strictProjectionsInexact: 0, strictCriteriaUnmapped: 0, admitted: 0 });
  // A registered study with no attempts yet is listed with no outcome; a results folder at a word-boundary prefix is found.
  const pending = discover({ "gfm42-xy-v1.json": PROTOCOL, "eng99-generator-v1.json": '{"experimentId":"ENG-99"}' },
    { "eng99/final-attempt-2.json": { status: "passed" }, "eng99/final-attempt-1.json": { status: "failed" } });
  assert.deepEqual(pending.studies.map(s => [s.experimentId, s.resultsFolder, s.catalogueExperimentId, s.outcome?.attempt ?? null]),
    [["ENG-99", "eng99", null, "final-attempt-2.json"], ["GF-M42-XY", null, "GF-M42", null]]);
  assert.equal(pending.totals.noAttempt, 1);
});

test("fails an attempt or contract that contradicts its registered protocol, its own status or the criteria", () => {
  const study = (results: Record<string, unknown>, protocols: Record<string, string> = { "gfm42-xy-v1.json": PROTOCOL }) =>
    () => discover(protocols, Object.fromEntries(Object.entries(results).map(([k, v]) => [`gfm42-xy/${k}`, v])));
  const cases: [RegExp, () => unknown][] = [
    [/study_protocol_invalid:gfm42-xy-v1\.json$/, () => discover({ "gfm42-xy-v1.json": "{" }, {})],
    [/study_protocol_invalid:study-v1\.json:experimentId/, () => discover({ "study-v1.json": "{}" }, {})],
    [/study_attempt_invalid:gfm42-xy-v1\.json:final-attempt-1\.json/, study({ "final-attempt-1.json": "{" })],
    [/study_protocol_changed/, study({ "final-attempt-1.json": final("passed", { protocolSha256: "0".repeat(64) }) })],
    [/study_identity_mismatch/, study({ "final-attempt-1.json": final("passed", { experimentId: "GF-M42-ZZ" }) })],
    [/study_contract_orphaned:.*final-attempt-2\.contract\.json/, study({ "final-attempt-1.json": final("failed"), "final-attempt-2.contract.json": contract("failed", 0.3) })],
    [/study_contract_mismatch:.*:protocol/, study({ "final-attempt-1.json": final("failed"), "final-attempt-1.contract.json": contract("failed", 0.3, { sourceProtocolSha256: "1".repeat(64) }) })],
    [/study_contract_mismatch:.*:report/, study({ "final-attempt-1.json": final("failed"), "final-attempt-1.contract.json": contract("failed", 0.3, { sourceReportSha256: "2".repeat(64) }) })],
    [/study_contract_invalid/, study({ "final-attempt-1.json": final("failed"), "final-attempt-1.contract.json": contract("failed", 0.3, { criteria: [] }) })],
    [/study_status_contradiction:.*failed!=passed/, study({ "final-attempt-1.json": final("failed"), "final-attempt-1.contract.json": contract("passed", 0.05) })],
    [/study_outcome_contradiction:.*failed!=passed/, study({ "final-attempt-1.json": final("failed"), "final-attempt-1.contract.json": contract("failed", 0.05) })],
    [/study_results_ambiguous/, () => discover({ "gfm42-xy-v1.json": PROTOCOL, "gfm42-xy-copy-v1.json": PROTOCOL },
      { "gfm42-xy/final-attempt-1.json": final("passed") })],
    [/study_protocol_missing:gfm77-orphan/, () => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm77-orphan/final-attempt-1.json": { status: "passed" } })],
  ];
  for (const [pattern, run] of cases) assert.throws(run, pattern, String(pattern));
});

test("refuses two attempt files of one stage that read as the same ordinal, whichever status each records", () => {
  const study = (files: Record<string, unknown>) => () =>
    discover({ "gfm42-xy-v1.json": PROTOCOL }, Object.fromEntries(Object.entries(files).map(([k, v]) => [`gfm42-xy/${k}`, v])));
  // `01` and `1` are one ordinal. Before this was refused the leading-zero file was shown, so swapping only the two
  // statuses switched the study's outcome between passed and failed.
  const duplicate = /^study_attempt_ordinal_duplicate:gfm42-xy-v1\.json:results\/gfm42-xy:final attempt 1:final-attempt-01\.json,final-attempt-1\.json$/;
  assert.throws(study({ "final-attempt-01.json": final("passed"), "final-attempt-1.json": final("failed") }), { message: duplicate });
  assert.throws(study({ "final-attempt-01.json": final("failed"), "final-attempt-1.json": final("passed") }), { message: duplicate });
  // The same holds within the development stage and for unstaged attempts, and is found before either file is read.
  assert.throws(study({ "final-attempt-1.json": final("passed"), "development-attempt-002.json": "{", "development-attempt-2.json": "{" }),
    { message: /^study_attempt_ordinal_duplicate:gfm42-xy-v1\.json:results\/gfm42-xy:development attempt 2:development-attempt-002\.json,development-attempt-2\.json$/ });
  assert.throws(study({ "attempt-1.json": final("passed"), "attempt-0001.json": final("passed") }),
    { message: /^study_attempt_ordinal_duplicate:gfm42-xy-v1\.json:results\/gfm42-xy:single attempt 1:attempt-0001\.json,attempt-1\.json$/ });
  // One ordinal in each stage is three attempts, not a duplicate, and ordinals compare as numbers: 10 follows 9.
  const staged = study({ "development-attempt-1.json": final("failed"), "attempt-1.json": final("failed"), "final-attempt-1.json": final("passed") })().studies[0];
  assert.deepEqual([staged.attempts.length, staged.outcome], [3, { attempt: "final-attempt-1.json", recordedStatus: "passed", kind: "final" }]);
  assert.deepEqual(study({ "final-attempt-9.json": final("failed"), "final-attempt-10.json": final("passed") })().studies[0].outcome,
    { attempt: "final-attempt-10.json", recordedStatus: "passed", kind: "final" });
  // A lone leading-zero spelling stays readable as its ordinal: only a second spelling of it is a conflict.
  assert.deepEqual(study({ "final-attempt-01.json": final("passed") })().studies[0].attempts.map(a => [a.file, a.ordinal]), [["final-attempt-01.json", 1]]);
});

test("names a registered study no attempt was read for, and whether it retains nothing or results left unread", () => {
  const protocol = (experimentId: string) => JSON.stringify({ experimentId }) + "\n";
  const result = discover({
    "gfm42-xy-v1.json": PROTOCOL, "gfm43-planned-v1.json": protocol("GF-M43-PL"), "gfm44-nested-v1.json": protocol("GF-M44-NE"),
    "gfm45-versioned-v2.json": protocol("GF-M45-VE"), "gfm46-prefixed-v1.json": protocol("GF-M46-PR"), "gfm47-draft-v1.json": protocol("GF-M47-DR"),
    "gfm48-report-v1.json": protocol("GF-M48-RE"),
  }, {
    "gfm42-xy/final-attempt-1.json": final("passed"),
    // Evidence the reader does not read: an attempt kept as a folder, a versioned folder, a version-prefixed attempt,
    // and a single report named for the protocol file.
    "gfm44-nested/attempt-1/result.json": { status: "failed" }, "gfm44-nested/development-attempt-1/result.json": { status: "passed" },
    "gfm45-versioned-v2/summary.json": { status: "failed" },
    "gfm46-prefixed/v1-attempt-2.json": { status: "failed" }, "gfm46-prefixed/v1-attempt-1.json": { status: "passed" },
    "gfm48-report-v1.json": { status: "failed" },
    // Only development attempts: attempts were read, so it is not listed, though it has no outcome yet.
    "gfm47-draft/development-attempt-1.json": { status: "passed" },
    // Results under another name are not guessed to be the planned study's.
    "gfm43/notes.json": {}, "gfm43-planned-reader/summary.json": {},
  });
  assert.deepEqual(result.studiesWithoutAttempts, [
    { protocolFile: "gfm43-planned-v1.json", studyId: "gfm43-planned", experimentId: "GF-M43-PL", state: "no_results", unread: [] },
    { protocolFile: "gfm44-nested-v1.json", studyId: "gfm44-nested", experimentId: "GF-M44-NE", state: "results_unread",
      unread: ["gfm44-nested/attempt-1/", "gfm44-nested/development-attempt-1/"] },
    { protocolFile: "gfm45-versioned-v2.json", studyId: "gfm45-versioned", experimentId: "GF-M45-VE", state: "results_unread",
      unread: ["gfm45-versioned-v2/summary.json"] },
    { protocolFile: "gfm46-prefixed-v1.json", studyId: "gfm46-prefixed", experimentId: "GF-M46-PR", state: "results_unread",
      unread: ["gfm46-prefixed/v1-attempt-1.json", "gfm46-prefixed/v1-attempt-2.json"] },
    { protocolFile: "gfm48-report-v1.json", studyId: "gfm48-report", experimentId: "GF-M48-RE", state: "results_unread", unread: ["gfm48-report-v1.json"] },
  ]);
  // Unread results never become an attempt or an outcome; they are counted apart from a study with nothing retained.
  for (const listed of result.studiesWithoutAttempts) {
    const study = result.studies.find(s => s.protocolFile === listed.protocolFile)!;
    assert.deepEqual([study.attempts.length, study.outcome, study.resultsFolder], [0, null, null], listed.protocolFile);
  }
  const { studies, withAttempts, noAttempt, noResults, resultsUnread } = result.totals;
  assert.deepEqual([studies, withAttempts, noAttempt, noResults, resultsUnread], [7, 2, 5, 1, 4]);
  assert.equal(studies, withAttempts + noResults + resultsUnread);
});

test("finds unread results kept under another name only by the protocol digest a retained JSON records", () => {
  const planned = JSON.stringify({ experimentId: "GF-M43-PL", b: 1, a: 2 }) + "\n";
  const at = (results: Record<string, unknown>) => discover({ "gfm42-xy-v1.json": PROTOCOL, "gfm43-planned-v1.json": planned },
    { "gfm42-xy/final-attempt-1.json": final("passed"), ...results });
  const listed = (results: Record<string, unknown>) => at(results).studiesWithoutAttempts[0];
  const base = { protocolFile: "gfm43-planned-v1.json", studyId: "gfm43-planned", experimentId: "GF-M43-PL" };
  const found = (unread: string[]) => ({ ...base, state: "results_unread", unread, foundBy: "protocol_digest" });
  const none = { ...base, state: "no_results", unread: [] };
  // The digest of the bytes or of the canonical JSON binds, at any depth of a value, in the folder or in an attempt folder.
  for (const digest of [sha(planned), sha(canonical(JSON.parse(planned)))]) {
    assert.deepEqual(listed({ "planned-v1/attempt-1/receipt.json": { protocol: { sha256: digest }, status: "passed" }, "planned-v1/log.txt": "x" }),
      found(["planned-v1/attempt-1/", "planned-v1/log.txt"]));
  }
  assert.deepEqual(listed({ "planned-v1/summary.json": { files: [sha(planned)] } }), found(["planned-v1/summary.json"]));
  // Its outcome is still not read, and the folder's own name still takes precedence over a binding elsewhere.
  const bound = at({ "planned-v1/attempt-1/receipt.json": { protocolSha256: sha(planned), status: "passed" } });
  assert.deepEqual([bound.studies[1].attempts, bound.studies[1].outcome, bound.totals.resultsUnread, bound.totals.noResults], [[], null, 1, 0]);
  assert.deepEqual(listed({ "gfm43-planned/notes.json": {}, "other/receipt.json": { protocolSha256: sha(planned) } }),
    { ...base, state: "results_unread", unread: ["gfm43-planned/notes.json"] });
  // Not a binding: another protocol's digest, a digest inside other text or a key, a file that is not JSON, or a deeper folder.
  for (const results of [{ "planned-v1/receipt.json": { protocolSha256: sha(PROTOCOL) } }, { "planned-v1/receipt.json": { note: `not ${sha(planned)}` } },
    { "planned-v1/receipt.json": { [sha(planned)]: 1 } }, { "planned-v1/receipt.json": `{ "protocolSha256": "${sha(planned)}"` },
    { "planned-v1/receipt.txt": sha(planned) }, { "planned-v1/attempt-1/raw/receipt.json": { protocolSha256: sha(planned) } }]) {
    assert.deepEqual(listed(results), none, JSON.stringify(results));
  }
  // A successor's receipt names the protocol it replaces: a folder of another registered study is not this study's evidence.
  const receipt = { protocolSha256: sha(PROTOCOL), predecessorProtocolSha256: sha(planned) };
  for (const [successor, folder] of [["gfm44-next-v1", "gfm44-next"], ["gfm44-next-v1", "gfm44-next-v1"], ["gfm44-next-v1", "gfm44"], ["gfm43-planned-v2", "gfm43-planned-v2"]]) {
    const { studiesWithoutAttempts } = discover({ "gfm43-planned-v1.json": planned, [`${successor}.json`]: JSON.stringify({ experimentId: "GF-M44-NX" }) },
      { [`${folder}/attempt-1/receipt.json`]: receipt });
    assert.deepEqual(studiesWithoutAttempts.find(s => s.protocolFile === "gfm43-planned-v1.json"), none, folder);
  }
  // A name that both studies share decides nothing, so the recorded digest does.
  assert.deepEqual(discover({ "gfm43-planned-v1.json": planned, "gfm43-other-v1.json": JSON.stringify({ experimentId: "GF-M43-OT" }) },
    { "gfm43/receipt.json": { protocolSha256: sha(planned) } }).studiesWithoutAttempts.map(s => s.unread), [[], ["gfm43/receipt.json"]]);
});

test("lists version-prefixed attempts without a registered study without reading their outcomes", () => {
  const result = discover({ "gfm42-xy-v1.json": PROTOCOL }, {
    "credit-decision-review/v1-attempt-1.json": { status: "passed" },
    "credit-decision-review/v1-attempt-2.json": { status: "failed" },
    "credit-decision-review/development-check-1.json": {},
    "gfm42-xy/v1-attempt-1.json": { status: "passed" },
    "gfm42-xy-v1/v1-attempt-2.json": { status: "failed" },
  });
  assert.deepEqual(result.unmatchedVersionedAttempts, [
    "credit-decision-review/v1-attempt-1.json", "credit-decision-review/v1-attempt-2.json",
  ]);
  assert.deepEqual(result.studies[0].attempts, []);
  assert.equal(result.studies[0].outcome, null);
});

test("names the file and field at fault when a protocol has no identity or an attempt has no protocol", () => {
  const message = (run: () => unknown) => { try { run(); } catch (error) { return (error as Error).message; } return "no failure"; };
  // A protocol that neither declares an experiment id nor is named for a catalogue experiment.
  assert.equal(message(() => discover({ "tax-rule-context-v1.json": JSON.stringify({ id: "tax-rule-context-v1" }) }, {})),
    "study_protocol_invalid:tax-rule-context-v1.json:experimentId:protocols/tax-rule-context-v1.json declares no experimentId and is not named gfmNN-... (two digits) to derive one");
  // One that declares an id of another type is not told it declares none.
  assert.equal(message(() => discover({ "study-v1.json": '{"experimentId":42}' }, {})),
    "study_protocol_invalid:study-v1.json:experimentId:protocols/study-v1.json declares an experimentId that is not a string and is not named gfmNN-... (two digits) to derive one");
  assert.equal(message(() => discover({ "study-v1.json": '{"experimentId":"gf m42"}' }, {})),
    'study_protocol_invalid:study-v1.json:experimentId:protocols/study-v1.json declares "gf m42", not an id such as GF-M42 or GF-M42-XY');
  // A declared id is never replaced by the derived one: an empty one is quoted, not reported as an unnamed file.
  assert.equal(message(() => discover({ "gfm42-xy-v1.json": '{"experimentId":""}' }, {})),
    'study_protocol_invalid:gfm42-xy-v1.json:experimentId:protocols/gfm42-xy-v1.json declares "", not an id such as GF-M42 or GF-M42-XY');
  assert.equal(message(() => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy/final-attempt-1.json": final("passed", { experimentId: "GF-M42-ZZ" }) })),
    'study_identity_mismatch:gfm42-xy-v1.json:final-attempt-1.json:experimentId:results/gfm42-xy/final-attempt-1.json records "GF-M42-ZZ", protocols/gfm42-xy-v1.json registers GF-M42-XY');
  // Attempts in a folder named for the protocol file rather than for the study it registers: the protocol is named.
  assert.equal(message(() => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy-v1/attempt-2.json": final("failed"), "gfm42-xy-v1/attempt-1.json": final("passed") })),
    "study_protocol_missing:gfm42-xy-v1:results/gfm42-xy-v1/attempt-1.json has no registered protocol; protocols/gfm42-xy-v1.json registers study gfm42-xy, read from results/gfm42-xy/");
  // Attempts whose plan sits outside protocols/ (or nowhere): every such folder is listed, the first one explained.
  assert.equal(message(() => discover({ "gfm42-xy-v1.json": PROTOCOL },
    { "gfm77-orphan/final-attempt-1.json": { status: "passed" }, "gfm06-threshold/final-attempt-1.json": { status: "passed" } })),
    "study_protocol_missing:gfm06-threshold,gfm77-orphan:results/gfm06-threshold/final-attempt-1.json has no registered protocol; expected a protocol such as protocols/gfm06-threshold-v1.json");
  // Each stays on one line and within the 500 characters a failed financial summary keeps of its first error. The job
  // summary renders it as Markdown, which drops anything in angle brackets, so no failure spells a placeholder that way.
  const failures = [
    () => discover({ ["x".repeat(120) + "-v1.json"]: "{}" }, {}),
    () => discover({ "study-v1.json": '{"experimentId":"gf m42"}' }, {}),
    () => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy/final-attempt-1.json": final("passed", { experimentId: "GF-M42-ZZ" }) }),
    () => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy-v1/attempt-1.json": final("passed") }),
    () => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm06-threshold/final-attempt-1.json": { status: "passed" } }),
    () => discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy/attempt-01.json": final("passed"), "gfm42-xy/attempt-1.json": final("passed") }),
  ].map(message);
  for (const text of failures) {
    assert.match(text, /^study_[a-z_]+:/);
    assert.ok(text.length < 500 && !/[<>\n]/.test(text), text);
  }
});

test("accepts a protocol bound by its canonical JSON and verifies a contract embedded in the attempt", () => {
  const canonicalSha = sha(canonical(JSON.parse(PROTOCOL)));
  const embedded = (computation: string, value: number, outcomes: Record<string, unknown> | undefined = { error: computation }) => ({
    experimentId: "GF-M42-XY", protocolSha256: canonicalSha,
    contract: { criteria: CRITERIA, metrics: metrics(value), ...(outcomes ? { criterionOutcomes: outcomes } : {}),
      states: { computation, proof: "not_run", privacy: "not_run", review: "unreviewed" } } });
  const result = discover({ "gfm42-xy-v1.json": PROTOCOL }, {
    "gfm42-xy/development-attempt-1.json": embedded("passed", 0.05),
    "gfm42-xy/final-attempt-1.json": embedded("failed", 0.3),
  });
  const [study] = result.studies;
  // The status is the embedded contract's computation state, and the rule gives the same overall and per criterion.
  assert.deepEqual(study.attempts.map(a => [a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract]), [
    ["passed", "bound", "canonical_json", { file: "development-attempt-1.json#contract", registeredStatus: "passed", recomputedStatus: "passed", strictCriteria: NONE }],
    ["failed", "bound", "canonical_json", { file: "final-attempt-1.json#contract", registeredStatus: "failed", recomputedStatus: "failed", strictCriteria: NONE }],
  ]);
  assert.deepEqual(study.outcome, { attempt: "final-attempt-1.json", recordedStatus: "failed", kind: "final" });
  assert.equal(result.totals.contractsVerified, 2);
  const one = (attempt: unknown, extra: Record<string, unknown> = {}) => () =>
    discover({ "gfm42-xy-v1.json": PROTOCOL }, { "gfm42-xy/final-attempt-1.json": attempt, ...extra });
  assert.throws(one(embedded("passed", 0.3)), /study_outcome_contradiction:gfm42-xy-v1\.json:final-attempt-1\.json#contract:passed!=failed/);
  assert.throws(one(embedded("failed", 0.3, { error: "passed" })), /study_outcome_contradiction:.*#contract:error:passed!=failed/);
  assert.throws(one({ ...embedded("failed", 0.3), contract: { criteria: [], metrics: [], states: { computation: "failed" } } }), /study_contract_invalid:.*#contract/);
  assert.throws(one({ ...embedded("failed", 0.3), contract: { criteria: CRITERIA, metrics: metrics(0.3), states: {} } }), /study_contract_invalid/);
  // An attempt states its contract once: embedded, or in a separate mapping, never both.
  assert.throws(one(embedded("failed", 0.3), { "gfm42-xy/final-attempt-1.contract.json": contract("failed", 0.3) }), /study_contract_invalid:.*attempt embeds a contract/);
  // A digest of neither the bytes nor the canonical JSON is another protocol.
  assert.throws(one({ ...embedded("failed", 0.3), protocolSha256: sha(PROTOCOL.trim() + " ") }), /study_protocol_changed/);
  // Without criterion outcomes, the overall state is still checked.
  assert.equal(one(embedded("failed", 0.3, undefined))().totals.contractsVerified, 1);
});

test("checks each projection of a registered strict rule, and refuses one that disagrees at the boundary (#633)", () => {
  const protocol = JSON.stringify({ experimentId: "GF-M42-XY", criteria: [
    { id: "error-below", metricId: "error-change", unit: "ratio", operator: "interval_below_zero", threshold: 0 },
    { id: "gain-above", metricId: "gain", unit: "ratio", operator: "interval_above_zero", threshold: 0 }] }) + "\n";
  const criterion = (id: string, metricId: string, operator: string) => ({ id, metricId, unit: "ratio", operator, threshold: 0, description: id });
  const run = (below: string, above: string | null, interval: [number, number], status: string) => discover({ "gfm42-xy-v1.json": protocol }, {
    "gfm42-xy/final-attempt-1.json": { experimentId: "GF-M42-XY", protocolSha256: sha(protocol), status },
    "gfm42-xy/final-attempt-1.contract.json": { registeredStatus: status, sourceProtocolSha256: sha(protocol),
      criteria: [criterion("error-below", "error-change", below), ...(above ? [criterion("gain-above", "gain", above)] : [])],
      metrics: [{ id: "error-change", unit: "ratio", value: interval[0], denominator: null, interval }, { id: "gain", unit: "ratio", value: 0.2, denominator: null, interval: [0.1, 0.3] }] },
  }).studies[0].attempts[0].contract!.strictCriteria;
  // The shared strict operators state the registered rule exactly.
  assert.deepEqual(run("lt", "gt", [-0.2, 0], "inconclusive"), { exact: ["error-below", "gain-above"], inexact: [], unmapped: [] });
  // An inclusive projection is reported, and accepted while it agrees with the registered rule on the observation.
  assert.deepEqual(run("lte", "gte", [-0.2, -0.1], "passed"), { exact: [], inexact: ["error-below", "gain-above"], unmapped: [] });
  assert.deepEqual(run("lt", null, [-0.2, -0.1], "passed"), { exact: ["error-below"], inexact: [], unmapped: ["gain-above"] });
  // On [-0.2, 0] the inclusive lte 0 passes while the registered strict rule is inconclusive: refused.
  assert.throws(() => run("lte", "gt", [-0.2, 0], "passed"),
    /study_projection_boundary:gfm42-xy-v1\.json:final-attempt-1\.contract\.json:error-below:lte 0 gives passed, registered interval_below_zero gives inconclusive/);
});

test("discovers the repository's registered studies with every retained contract verified", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  assert.ok(result.totals.studies >= 9, JSON.stringify(result.totals));
  assert.equal(result.totals.studies, result.totals.withAttempts + result.totals.noAttempt);
  // Every study no attempt was read for is named with its state, and no other study is: none is silently absent.
  assert.deepEqual(result.studiesWithoutAttempts.map(s => s.protocolFile), result.studies.filter(s => !s.attempts.length).map(s => s.protocolFile));
  assert.equal(result.totals.noResults + result.totals.resultsUnread, result.totals.studies - result.totals.withAttempts);
  for (const listed of result.studiesWithoutAttempts) {
    assert.equal(listed.state, listed.unread.length ? "results_unread" : "no_results", listed.protocolFile);
    // What is listed as unread exists, under the study's own name unless it was found by the recorded protocol digest,
    // and none of it is an attempt file the reader reads.
    for (const path of listed.unread) {
      assert.ok(existsSync(join(platform, "evaluation/results", path)), path);
      assert.ok(listed.foundBy === "protocol_digest" || [listed.studyId, listed.protocolFile.replace(/\.json$/, "")].some(stem => path === `${stem}.json` || path.startsWith(`${stem}/`)), path);
      assert.doesNotMatch(path, /^[^/]+\/(?:(?:development|final)-)?attempt-\d+\.json$/);
    }
  }
  // Retained layouts this reader does not read stay visible until it reads them: an attempt kept as a folder, a
  // folder named for the protocol version or found by the digest its receipt records, and a single report named for the protocol file.
  for (const [studyId, path] of [["gfm10-development-trace", "gfm10-development-trace/attempt-1/"],
    ["gfm15-kyb-registry-corrections", "kyb-registry-corrections-v1/attempt-1/"],
    ["gfm73-synthetic-execution", "gfm73-synthetic-execution-v1/summary.json"], ["gfm61-merger-availability", "gfm61-merger-availability-v1.json"]]) {
    const listed = result.studiesWithoutAttempts.find(s => s.studyId === studyId);
    assert.ok((result.studies.find(s => s.studyId === studyId)?.attempts.length ?? 0) > 0 || (listed?.state === "results_unread" && listed.unread.includes(path)), studyId);
  }
  assert.ok(result.totals.contractsVerified >= 3);
  // Every historical inexact projection of a strict rule agrees with it on its recorded observation (else discovery throws).
  assert.ok(result.totals.strictProjectionsInexact >= 14);
  assert.equal(result.totals.admitted, 0);
  for (const study of result.studies) {
    assert.equal(study.admission, "not_admitted");
    for (const attempt of study.attempts) if (attempt.contract) assert.equal(attempt.contract.registeredStatus, attempt.recordedStatus);
  }
});

// #156: GF-M44-V11, the separate GF-M44 revision measuring renewable-1.1.0, reads back beside the unchanged v1.
test("reads back the GF-M44 renewable-1.1.0 revision study as passed, not admitted", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm44-renewable-v1-1")!;
  assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
    ["GF-M44-V11", "GF-M44", "dc36debf520761bc8f5c5c3cfbe9ac22251c49fcb0132bcd5c560052f5da5361", "gfm44-renewable-v1-1", "not_admitted"]);
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract?.recomputedStatus]),
    [["attempt-1.json", "13be9e7125dde90be07b048fd4fa1d1ad9e0242bb613fb79f89c4939ef4ab769", "passed", "bound", "bytes", "passed"]]);
  assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: "passed", kind: "single" });
});

// #171: the retained #832 convertible paper-stress report, moved unchanged into its study's results folder, reads back.
test("reads back the retained GF-M59 convertible paper-stress study at its exact bytes as passed, not admitted", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm59-convertible-paper-stress")!;
  assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
    ["GF-M59", "GF-M59", "231c60b5f6ad03d1a0f4138119ff0373f9dd317be981b2dc15bee4189b237d0d", "gfm59-convertible-paper-stress", "not_admitted"]);
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract]),
    [["attempt-1.json", "7ec56051a7d7d72397ea286cc3d2f7cf8074648466eb3c046fab0612d6872638", "passed", "bound", "bytes", null]]);
  assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: "passed", kind: "single" });
});

// #172: the retained #830 fixed-income paper-stress report, moved unchanged into its study's results folder, reads back.
test("reads back the retained GF-M60 fixed-income paper-stress study at its exact bytes as passed, not admitted", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm60-fixed-income-paper-stress")!;
  assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
    ["GF-M60", "GF-M60", "836b53d34948d21993ff7e38af4155f006fc9a2e6358d48f110b2727c4239f02", "gfm60-fixed-income-paper-stress", "not_admitted"]);
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract]),
    [["attempt-1.json", "997ba0b7d50323fd0baa1e0e599cd39e535077305c599cd513369dec56342e6c", "passed", "bound", "bytes", null]]);
  assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: "passed", kind: "single" });
});

// #166 / #168 / #170: the retained GF-M54, GF-M56 and GF-M58 studies read back exactly through the shared reader.
const DIRECTIONAL = [
  ["gfm54-purged-replay", "GF-M54-PURGED", "0cac16e3028c549eb7791aae7a70c379d758024c616b0044ebed675df453d5ac", "d0ece3b0bf9ca2dedbddf6157b30749deec8636bfd03c521687b9abeefc7e244", "passed"],
  ["gfm56-carry-paper", "GF-M56-PAPER", "e2f999b9cf335074ce267af00ec21e04f2411783b0c7d2ba5520fa70eec2dab0", "ffb4e1089e4f38547760158d45a51ab36e690caa91947bdd6d384e9170bf63bf", "passed"],
  ["gfm58-frozen-pairs", "GF-M58", "0ed08cb29c8df2627c1d8826366fb6c3c5010a16bbfd5323a3a5f9878a03880e", "af0be139aa8e997c4c80ba432342dbd3ea12c02aeaf749dab9e7423615e8f3c9", "inconclusive"],
] as const;

test("reads back the retained GF-M54, GF-M56 and GF-M58 studies at their exact bytes and recorded outcomes", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  for (const [studyId, experimentId, protocolSha256, attemptSha256, status] of DIRECTIONAL) {
    const study = result.studies.find(s => s.studyId === studyId)!;
    assert.deepEqual([study.experimentId, study.protocolSha256, study.admission], [experimentId, protocolSha256, "not_admitted"], studyId);
    assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding]),
      [["attempt-1.json", attemptSha256, status, "bound"]], studyId);
    assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: status, kind: "single" }, studyId);
  }
});

test("verifies the GF-M58 attempt contract: the shared rule recomputes the recorded inconclusive (#170)", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm58-frozen-pairs")!;
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256.slice(0, 8), a.recordedStatus, a.contract]), [["attempt-1.json", "af0be139", "inconclusive",
    { file: "attempt-1.contract.json", registeredStatus: "inconclusive", recomputedStatus: "inconclusive", strictCriteria: { exact: [], inexact: [], unmapped: [] } }]]);
  assert.deepEqual([study.outcome?.recordedStatus, study.admission], ["inconclusive", "not_admitted"]);
});

test("reads a synthetic study's recorded outcome without inventing one, and refuses a changed GF-M58 protocol", () => {
  const PROTOCOL_58 = JSON.stringify({ studyId: "gfm58-frozen-pairs" }) + "\n";
  const attempt = (extra: Record<string, unknown>) => ({ protocolSha256: sha(PROTOCOL_58), ...extra });
  const read = (extra: Record<string, unknown>) =>
    discover({ "gfm58-frozen-pairs-v1.json": PROTOCOL_58 }, { "gfm58-frozen-pairs/attempt-1.json": attempt(extra) }).studies[0].outcome?.recordedStatus;
  assert.equal(read({ syntheticOutcome: "inconclusive" }), "inconclusive");
  assert.equal(read({ syntheticOutcome: "failed" }), "failed");
  // An unrecognised value stays unrecorded rather than becoming an outcome, and an explicit status takes precedence.
  assert.equal(read({ syntheticOutcome: "promising" }), null);
  assert.equal(read({ syntheticOutcome: "inconclusive", status: "failed" }), "failed");
  assert.throws(() => discover({ "gfm58-frozen-pairs-v1.json": PROTOCOL_58 },
    { "gfm58-frozen-pairs/attempt-1.json": { protocolSha256: sha("{}\n"), syntheticOutcome: "passed" } }), /study_protocol_changed:gfm58-frozen-pairs-v1\.json:attempt-1\.json/);
  assert.throws(() => discover({ "gfm58-frozen-pairs-v1.json": PROTOCOL_58 },
    { "gfm58-frozen-pairs/attempt-1.json": attempt({ experimentId: "GF-M56", syntheticOutcome: "passed" }) }), /study_identity_mismatch/);
});

// #119: the GF-M06 policy threshold sensitivity plan, registered beside its population in fixtures/, is exposed at
// its unchanged bytes as the study's protocol so the retained final attempt reads back bound to it.
test("reads back the retained GF-M06 policy threshold sensitivity study at its exact bytes as passed, not admitted", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm06-policy-threshold-sensitivity")!;
  assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
    ["GF-M06", "GF-M06", "92a8a2a1c8a65862f50efad02d0397f8e85a0caae82045d1a274fd0ac15b8290", "gfm06-policy-threshold-sensitivity", "not_admitted"]);
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract]),
    [["final-attempt-1.json", "1edfffd813154c27403f0a550aa89e8622cbaca267ccff4bea1ba7fdb0aa27e8", "passed", "bound", "bytes", null]]);
  assert.deepEqual(study.outcome, { attempt: "final-attempt-1.json", recordedStatus: "passed", kind: "final" });
});

// #140: GF-M27-FP, the separate GF-M27 revision measuring recapitalization-1.1.0, reads back beside the unchanged v1.
test("reads back the GF-M27 funding-priority study measuring recapitalization-1.1.0 as passed, not admitted", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  const study = result.studies.find(s => s.studyId === "gfm27-funding-priority")!;
  assert.deepEqual([study.experimentId, study.catalogueExperimentId, study.protocolSha256, study.resultsFolder, study.admission],
    ["GF-M27-FP", "GF-M27", "ad9670e6b8f116d69f79290706649ff0cc3888d0b84c1c3a4e8d4374643e9368", "gfm27-funding-priority", "not_admitted"]);
  assert.deepEqual(study.attempts.map(a => [a.file, a.sha256, a.recordedStatus, a.protocolBinding, a.protocolDigest, a.contract?.recomputedStatus]),
    [["attempt-1.json", "be3030f197580bfe3e20116fd6f8252ea022585e235c55f2faab2a0120df92aa", "passed", "bound", "bytes", "passed"]]);
  assert.deepEqual(study.outcome, { attempt: "attempt-1.json", recordedStatus: "passed", kind: "single" });
});

// #1225: an input-only file kept in protocols/ is not a study and does not fail discovery; it is listed as an input file.
// A protocol file without a version suffix gets a study id without `.json`.
test("keeps input-only files out of protocol discovery and names an unversioned protocol without .json", () => {
  const result = discover({ "readback-v1.json": '{"experimentId":"ENG-77"}', "readback-v1-inputs.json": '{"rows":[]}',
    "gfm42-plain.json": PROTOCOL }, { "readback/attempt-1.json": { decision: { status: "passed" } } });
  assert.deepEqual(result.inputFiles, ["readback-v1-inputs.json"]);
  assert.deepEqual(result.studies.map(s => [s.protocolFile, s.studyId]).sort(),
    [["gfm42-plain.json", "gfm42-plain"], ["readback-v1.json", "readback"]]);
  assert.deepEqual(result.studiesWithoutAttempts.map(s => s.studyId), ["gfm42-plain"]);
  assert.equal(result.totals.studies, 2);
  assert.equal(result.totals.studies, result.totals.withAttempts + result.totals.noResults + result.totals.resultsUnread);
  // An input file with no protocol of its own is still only listed, never read.
  assert.deepEqual(discover({ "orphan-v1-inputs.json": "not json" }, {}).inputFiles, ["orphan-v1-inputs.json"]);
});

// The tree: the one input-only file on main is listed, not counted as a study, and no study id ends in `.json`.
test("the evaluation tree's input-only files are listed and no study id keeps .json", () => {
  const result = discoverRegisteredStudies({ protocols: join(platform, "evaluation/protocols"), results: join(platform, "evaluation/results") });
  assert.ok(result.inputFiles.includes("gfm73-synthetic-execution-v1-inputs.json"));
  assert.equal(result.studies.filter(s => s.studyId.endsWith(".json")).length, 0);
  assert.equal(result.studies.filter(s => /-inputs$/.test(s.studyId)).length, 0);
});
