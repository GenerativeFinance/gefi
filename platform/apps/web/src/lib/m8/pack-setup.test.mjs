import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { addVersion, approveVersion, decideModel, PACK_VERSIONS, readModelChange, readSetup, setupProblem } from "./pack-setup.ts";

const P = "/api/control/v1/projects/prj_1", platform = new URL("../../../../../", import.meta.url);
const file = (experiment) => new Uint8Array(readFileSync(new URL(`ci/fixtures/gfm-admission-${experiment}.json`, platform)));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** Answers by "METHOD path"; anything else is a 404. Returns every request made. */
function serve(t, routes) {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (path, init = {}) => {
    const key = `${init.method ?? "GET"} ${path}`;
    seen.push({ key, body: init.body, headers: init.headers });
    const answer = routes[key];
    if (answer === "lost") throw new TypeError("network");
    return Response.json(answer?.[1] ?? { error: "not_found" }, { status: answer?.[0] ?? 404 });
  });
  return seen;
}
const base = (approved, activations = []) => ({
  "GET /api/control/v1/projects": [200, { organizationId: "org", projectIds: ["prj_1"] }], "GET /api/control/v1/models": [200, { items: [] }],
  [`GET ${P}/approved-model-versions`]: approved, [`GET ${P}/model-registry`]: [200, { definitions: [], versions: [], activations }] });
const items = (inProject) => PACK_VERSIONS.slice(0, 2).map(({ id }) => ({ id, definitionId: "d", name: id, version: "1", inProject }));

test("each version's step comes from the service, and only an active deterministic approval is ready", async (t) => {
  serve(t, base([200, { items: items(true) }], [{ versionId: PACK_VERSIONS[0].id, capability: "deterministic", definitionId: "d", activationId: "a" }, { versionId: PACK_VERSIONS[1].id, capability: "forecast" }]));
  const setup = await readSetup("prj_1");
  assert.equal(setup.kind, "ready");
  assert.deepEqual(setup.versions.map((row) => row.step), ["ready", "needs_approval", "not_released"]);
});
test("a refusal, an ended session and an outage are three different answers", async (t) => {
  for (const [status, kind] of [[403, "refused"], [401, "unavailable"], [503, "unavailable"]]) {
    serve(t, base([status, { error: "x" }]));
    const setup = await readSetup("prj_1");
    assert.deepEqual([setup.kind, setup.status], [kind, status === 403 ? undefined : status]);
    t.mock.restoreAll();
  }
});
test("a file for another version, or no evidence file, never leaves the browser", async (t) => {
  const seen = serve(t, {});
  assert.equal((await addVersion("prj_1", "vc-valuation-1_0_0", file("GF-M38"))).code, "evidence_for_another_version");
  for (const text of ["{}", "not json"]) assert.equal((await addVersion("prj_1", "vc-valuation-1_0_0", new TextEncoder().encode(text))).code, "not_an_evidence_file");
  assert.deepEqual(seen, []);
});
test("the exact file is sent, and the version is added only on the service's answer for that file", async (t) => {
  const bytes = file("GF-M38"), adopt = `POST ${P}/model-evidence/admission-bundles`, add = `POST ${P}/model-registry/runway-1_0_0`;
  const answer = { resultId: "result-1", version: { id: "runway-1_0_0" }, bundle: { sha256: sha(bytes) } };
  const seen = serve(t, { [adopt]: [200, answer], [add]: [200, { id: "runway-1_0_0" }] });
  assert.equal((await addVersion("prj_1", "runway-1_0_0", bytes)).ok, true);
  assert.deepEqual(seen.map((request) => request.key), [adopt, add]);
  assert.equal(sha(seen[0].body), sha(bytes));
  assert.deepEqual(JSON.parse(seen[1].body), { experimentResultId: "result-1" });
  for (const changed of [{ ...answer, bundle: { sha256: "0".repeat(64) } }, { ...answer, version: { id: "startup-1_0_0" } }]) {
    t.mock.restoreAll();
    const again = serve(t, { [adopt]: [200, changed] });
    assert.equal((await addVersion("prj_1", "runway-1_0_0", bytes)).code, "evidence_mismatch");
    assert.equal(again.length, 1);
  }
});
test("a lost answer is said to be unknown; a refusal is not", async (t) => {
  serve(t, { [`POST ${P}/model-evidence/admission-bundles`]: "lost" });
  const lost = await addVersion("prj_1", "runway-1_0_0", file("GF-M38"));
  assert.deepEqual([lost.ok, lost.unknown], [false, true]);
  assert.match(setupProblem(lost), /may have happened/);
  const missing = await approveVersion("prj_1", "runway-1_0_0", "why", "key");
  assert.deepEqual([missing.code, missing.unknown], ["not_found", false]);
  assert.match(setupProblem({ code: "something_new", unknown: false }), /something_new/);
});
test("a rejected or refused proposal is never applied, and another project's proposal is not shown", async (t) => {
  const id = "c1000000-0000-4000-8000-000000000001", change = { id, tool: "create_model", args: { name: "A", projectId: "prj_1" }, state: "cancelled" }, review = `POST /api/control/v1/ai/changes/${id}/review`;
  let seen = serve(t, { [review]: [200, change], [`GET /api/control/v1/ai/changes/${id}`]: [200, change] });
  assert.equal((await decideModel(id, "reject", "no")).ok, true);
  assert.deepEqual(seen.map((request) => request.key), [review]);
  assert.equal((await readModelChange("prj_2", id)).code, "not_found");
  t.mock.restoreAll();
  seen = serve(t, { [review]: [403, { error: "independent_reviewer_required" }] });
  assert.equal((await decideModel(id, "approve", "yes")).code, "independent_reviewer_required");
  assert.equal(seen.length, 1);
});
