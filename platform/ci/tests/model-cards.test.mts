import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { CARD_DIRECTORY, CARD_VERSIONS, modelCard, staleCards } from "../model-cards.mts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const temporary = mkdtempSync(join(tmpdir(), "gefi-model-cards-"));
after(() => rmSync(temporary, { recursive: true, force: true }));
const register = "docs/financial/model-evidence-register.json";
const pack = "packages/db/tests/fixtures/venture-round-pack.json";
const declarations = "services/quant-engine/declarations";
const version = "vc-valuation-1.0.0";
let copies = 0;

/** A copy of the cards and their sources, so that the checkout is not edited. */
function copy() {
  const platform = join(temporary, String(copies++));
  for (const path of [CARD_DIRECTORY, register, pack, ...CARD_VERSIONS.flatMap(name => [`${declarations}/${name}.json`, `${declarations}/accountability/${name}.json`])]) {
    mkdirSync(dirname(join(platform, path)), { recursive: true });
    cpSync(join(root, path), join(platform, path), { recursive: true });
  }
  return platform;
}
function edit(platform: string, path: string, change: (value: any) => void) {
  const value = JSON.parse(readFileSync(join(platform, path), "utf8"));
  change(value);
  writeFileSync(join(platform, path), JSON.stringify(value));
}
const row = (value: any) => value.models.find((model: any) => model.experimentId === "GF-M32");

test("the committed cards match their sources", () => {
  assert.deepEqual(staleCards(root), []);
});

test("a changed source field makes its card stale", () => {
  const accountability = `${declarations}/accountability/${version}.json`;
  for (const [path, change] of [
    [accountability, (value: any) => { value.owner = "Someone else"; }],
    [accountability, (value: any) => { value.prohibitedUses.pop(); }],
    [accountability, (value: any) => { value.dataRequirement = "snapshot"; }],
    [register, (value: any) => { row(value).referenceStudies[0].status = "failed"; }],
    [register, (value: any) => { row(value).experiment.replay = "not_run"; }],
    [pack, (value: any) => { value["GF-M32"].outputSha256 = "0".repeat(64); }],
  ] as const) {
    const platform = copy();
    assert.deepEqual(staleCards(platform), []);
    edit(platform, path, change);
    assert.deepEqual(staleCards(platform), [`${version}.md`]);
  }
});

test("an edited, missing or unlisted card is stale", () => {
  const platform = copy();
  writeFileSync(join(platform, CARD_DIRECTORY, `${version}.md`), `${modelCard(platform, version)}Added by hand.\n`);
  rmSync(join(platform, CARD_DIRECTORY, "runway-1.0.0.md"));
  writeFileSync(join(platform, CARD_DIRECTORY, "other.md"), "x");
  assert.deepEqual(staleCards(platform), ["other.md", "runway-1.0.0.md", `${version}.md`]);
  rmSync(join(platform, CARD_DIRECTORY), { recursive: true });
  assert.equal(staleCards(platform).length, CARD_VERSIONS.length);
});

test("a failed experiment stays beside a passed study, and is never merged with it", () => {
  const platform = copy();
  edit(platform, register, value => { Object.assign(row(value), { evidenceState: "experiment_failed" }); row(value).experiment.status = "failed"; });
  const card = modelCard(platform, version);
  assert.match(card, /\*\*Evidence label:\*\* Experiment failed\./);
  assert.match(card, /\| Experiment GF-M32 \| Experiment failed \|/);
  assert.match(card, /\| Reference study `vc-valuation-2026-12-04` \| Passed in a recorded evidence check \|/);
});

test("sources that disagree, or lack a field, stop the generator", () => {
  const cases = [
    [`${declarations}/${version}.json`, (value: any) => { value.horizon = "x"; }, /model_card_accountability_mismatch/],
    [register, (value: any) => { row(value).declaredVersions[0].sha256 = "0".repeat(64); }, /model_card_register_mismatch/],
    [register, (value: any) => { row(value).experimentId = "GF-M33"; }, /model_card_register_mismatch/],
    [register, (value: any) => { row(value).evidenceState = "experiment_failed"; }, /disagrees with evidenceState/],
    [`${declarations}/accountability/${version}.json`, (value: any) => { value.owner = " "; }, /model_card_field_missing:owner/],
    [`${declarations}/accountability/${version}.json`, (value: any) => { value.prohibitedUses = []; }, /model_card_field_missing:prohibitedUses/],
    [pack, (value: any) => { delete value["GF-M32"]; }, /model_card_field_missing:pack.inputSha256/],
    [pack, (value: any) => { value["GF-M32"].outputSha256 = "abc"; }, /model_card_field_invalid:pack.outputSha256/],
  ] as const;
  for (const [path, change, error] of cases) {
    const platform = copy();
    edit(platform, path, change);
    assert.throws(() => modelCard(platform, version), error);
  }
});

test("the cards print the digests that the pack's CI suite checks", () => {
  const frozen = JSON.parse(readFileSync(join(root, pack), "utf8"));
  for (const [name, experiment] of [["startup-1.0.0", "GF-M31"], ["vc-valuation-1.0.0", "GF-M32"], ["runway-1.0.0", "GF-M38"]] as const) {
    for (const digest of [frozen[experiment].inputSha256, frozen[experiment].outputSha256]) assert.ok(modelCard(root, name).includes(`| \`${digest}\` | \`${pack}\` |`));
  }
  assert.match(readFileSync(join(root, "scripts/test-venture-round-pack.sh"), "utf8"), /run_suite postgres-venture-round-pack /);
});

test("the claims lint finds only one known negation, copied from a declaration", () => {
  const { stdout, stderr } = spawnSync(process.env.GEFI_PYTHON ?? "python3", ["ci/design_claims.py", CARD_DIRECTORY], { cwd: root, encoding: "utf8" });
  // The declaration's digest is bound, so its sentence cannot be reworded. The lint does not read "No …, live data" as a negation.
  const hits = stdout.split("\n").flatMap(line => { const hit = /^(docs\/\S+\.md):(\d+): \[([\w-]+)\]/.exec(line); return hit ? [[readFileSync(join(root, hit[1]!), "utf8").split("\n")[Number(hit[2]) - 1], hit[3]]] : []; });
  assert.deepEqual(hits, [["- Scenario labels carry no probabilities. No historical fit, live data, investment recommendation or complete-workload proof.", "live"]], stdout + stderr);
  assert.match(stdout, /^1 new claim phrase\(s\)/m);
});
