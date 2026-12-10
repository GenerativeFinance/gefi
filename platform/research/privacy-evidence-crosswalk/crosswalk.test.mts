// Read-only check of crosswalk.json against the working tree (#64), plus staleness controls on synthetic copies of the
// cited files. It reads and writes only a temporary directory: no service, network or database.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verify, type Crosswalk } from "./crosswalk.mts";

const platform = join(dirname(fileURLToPath(import.meta.url)), "../..");
const crosswalk = JSON.parse(readFileSync(join(platform, "research/privacy-evidence-crosswalk/crosswalk.json"), "utf8")) as Crosswalk;
const rows = [...crosswalk.labels, ...crosswalk.missingBackends];
const cited = [...new Set(["ci/run.py", "ci/aggregate.py", "apps/api/src/index.ts", "services/fl-coordinator/coordinator.py",
  "services/privacy-accountant/mechanism/mechanism.py", ...rows.flatMap((r) => [r.source.file, ...r.evidence.map((e) => e.file)]),
  ...crosswalk.pending.map((p) => p.file)])];

/** A synthetic tree holding only the cited files, changed by `edit`, then verified. */
function verifyCopy(edit: (root: string) => void, walk: Crosswalk = crosswalk) {
  const root = mkdtempSync(join(tmpdir(), "gefi-crosswalk-"));
  try {
    // A pending PR's file may not exist on main yet; only files that exist are copied.
    for (const file of cited) if (existsSync(join(platform, file))) cpSync(join(platform, file), join(root, file), { recursive: true });
    edit(root);
    return verify(root, walk);
  } finally { rmSync(root, { recursive: true, force: true }); }
}
const change = (root: string, file: string, from: string | RegExp, to: string) => {
  const text = readFileSync(join(root, file), "utf8"); const next = text.replace(from, to);
  assert.notEqual(next, text, `fixture edit did not apply to ${file}`); writeFileSync(join(root, file), next);
};

test("every runtime label is present at its source and each counted row is asserted by a Required check", () => {
  assert.ok(crosswalk.labels.length >= 10 && crosswalk.missingBackends.length >= 5);
  assert.ok(rows.every((r) => r.evidence.every((e) => e.file === "ci/run.py" || typeof e.definedTests === "number")), "every cited test file records its test count");
  assert.deepEqual(verify(platform, crosswalk), []);
});

test("an unchanged copy of the cited files verifies cleanly", () => {
  assert.deepEqual(verifyCopy(() => {}), []);
});

test("a changed test count in a cited file is reported as stale", () => {
  const removed = verifyCopy((root) => change(root, "services/privacy-accountant/tests/test_handoff.py", /\n    def test_[a-z_]+\(self\):/, "\n    def helper_removed(self):"));
  assert.deepEqual(removed, ["L7: services/privacy-accountant/tests/test_handoff.py defines 3 tests, crosswalk records 4"]);
  const added = verifyCopy((root) => change(root, "apps/api/src/index.test.ts", /$/, "\nit(\"synthetic extra\", () => {});\n"));
  assert.deepEqual(added, ["L1: apps/api/src/index.test.ts defines 8 tests, crosswalk records 7", "L2: apps/api/src/index.test.ts defines 8 tests, crosswalk records 7",
    "M5: apps/api/src/index.test.ts defines 8 tests, crosswalk records 7"]);
});

test("missing evidence, a removed assertion or a renamed check is reported for each row that cites it", () => {
  assert.deepEqual(verifyCopy((root) => unlinkSync(join(root, "services/secure-aggregation/packet-transport/tests/test_v2_gate.py"))),
    ["M4: evidence services/secure-aggregation/packet-transport/tests/test_v2_gate.py is missing"]);
  assert.deepEqual(verifyCopy((root) => change(root, "services/privacy-accountant/tests/test_accountant.py", "require_production_release()\n", "pass\n")),
    ["L3: services/privacy-accountant/tests/test_accountant.py does not assert require_production_release()"]);
  assert.deepEqual(verifyCopy((root) => change(root, "ci/aggregate.py", "\"python-privacy-mechanism-tests\"", "\"python-privacy-mechanism-renamed\"")),
    ["L5: python-privacy-mechanism-tests is not a measured Required check", "L6: python-privacy-mechanism-tests is not a measured Required check",
      "M2: python-privacy-mechanism-tests is not a measured Required check"]);
  assert.deepEqual(verifyCopy((root) => change(root, "apps/api/src/index.ts", "differentialPrivacy: \"not_established\"", "differentialPrivacy: \"established\"")),
    ["L2: apps/api/src/index.ts lacks differentialPrivacy: \"not_established\"", "apps/api/src/index.ts claims established differential privacy"]);
  const noEvidence = structuredClone(crosswalk); noEvidence.missingBackends[0]!.evidence = [];
  assert.deepEqual(verifyCopy(() => {}, noEvidence), ["M1: missing backend without counted evidence"]);
});

test("runtime-label drift at any row's source is reported against exactly that row", () => {
  for (const row of rows) {
    const [literal] = row.source.contains;
    const problems = verifyCopy((root) => change(root, row.source.file, literal!, "DRIFTED_LABEL"));
    const own = problems.filter((p) => p.startsWith(`${row.id}: ${row.source.file} lacks`));
    assert.ok(own.length > 0, `${row.id}: drift not reported (${problems.join("; ")})`);
    // A drifted literal may be shared by rows citing the same line; nothing unrelated is reported.
    const sharing = rows.filter((r) => r.source.file === row.source.file && r.source.contains.some((c) => literal!.includes(c) || c.includes(literal!))).map((r) => r.id);
    for (const p of problems) assert.ok(sharing.some((id) => p.startsWith(`${id}: `)) || / claims /.test(p), `${row.id}: unrelated report ${p}`);
  }
});

test("merge order of #1080 and #1106 does not change the report", () => {
  const land1080 = (root: string) => change(root, "packages/schemas/src/index.ts", /"Raw training data[\s\S]*?private\.";/,
    "\"Ordinary private aggregation, enforced differential privacy and full-workload proof assurance are unavailable. \";");
  const land1106 = (root: string) => writeFileSync(join(root, "ci/tests/test_public_privacy_copy.py"), "# LEGACY_ACCOUNTING fixture\n");
  const expected = [
    "L10: packages/schemas/src/index.ts lacks \"Individual updates are protected through secure aggregation. \"",
    "L10: packages/schemas/src/index.ts lacks \"The released model is subject to an explicitly tracked (ε,δ)-differential \"",
    "#1080 has landed: move it from pending into labels or missingBackends",
    "#1106 has landed: move it from pending into labels or missingBackends",
  ];
  assert.deepEqual(verifyCopy((root) => { land1080(root); land1106(root); }), expected);
  assert.deepEqual(verifyCopy((root) => { land1106(root); land1080(root); }), expected);
  assert.deepEqual(verifyCopy(land1106), ["#1106 has landed: move it from pending into labels or missingBackends"]);
});

test("pending rows are not yet on main, and each one is named when its change lands", () => {
  assert.deepEqual(verifyCopy((root) => change(root, "ci/run.py", /$/, "\n# postgres-privacy-mechanism\n")),
    ["#1058 has landed: move it from pending into labels or missingBackends"]);
  assert.deepEqual(verifyCopy((root) => {
    change(root, "packages/schemas/src/index.ts", /"Raw training data[\s\S]*?private\.";/,
      "\"Ordinary private aggregation, enforced differential privacy and full-workload proof assurance are unavailable. \";");
  }), [
    "L10: packages/schemas/src/index.ts lacks \"Individual updates are protected through secure aggregation. \"",
    "L10: packages/schemas/src/index.ts lacks \"The released model is subject to an explicitly tracked (ε,δ)-differential \"",
    "#1080 has landed: move it from pending into labels or missingBackends",
  ]);
});
