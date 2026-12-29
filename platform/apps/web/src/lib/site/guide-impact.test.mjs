import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GUIDE_LINKS, SECTION_PERMISSIONS, changedFields, guideImpact, recheckIssue } from "./guide-impact.ts";
import { GUIDE_SECTIONS, MODEL_GUIDES } from "./model-guide-index.ts";
import { GUIDE_TEXT, guideSources } from "./model-guides.ts";

const src = new URL("../../", import.meta.url), runway = "runway-1_0_0";
const staged = (versionId, edit) => { const next = structuredClone(guideSources(versionId).declaration); edit(next); return guideImpact({ kind: "declaration", versionId, next }); };

test("a unit or default change names the field, the example, the links and the search entries", () => {
  const [found, ...rest] = staged(runway, (next) => { next.inputSchema.properties.maxAgeDays.maximum = 7; });
  assert.deepEqual(rest, []);
  assert.deepEqual(found.fields, ["maxAgeDays"]);
  assert.deepEqual([found.sections, found.example], [["inputs", "refusals", "example"], true]);
  assert.deepEqual(found.links, ["app/(public)/resources/model-guides/page.tsx", "components/m8/run-record/run-record-view.tsx", "components/m8/venture-round-pack/round-pack-view.tsx", "lib/m8/model-register-record.ts", "components/site/publication.tsx"]);
  const { inputs, refusals } = GUIDE_TEXT[runway];
  assert.deepEqual(found.search, [inputs.find((field) => field.path === "maxAgeDays").label, ...refusals.map(({ code }) => `Refused: ${code}`), "Worked example"]);
});

test("a new, removed or newly optional field is found at any depth", () => {
  for (const { versionId } of MODEL_GUIDES) assert.deepEqual(staged(versionId, () => {}), [], versionId);
  const item = { type: "object", required: ["date"], properties: { date: { type: "string" } } }, list = (inner, rules = {}) => ({ type: "object", required: ["rows"], properties: { rows: { type: "array", items: inner, ...rules } } });
  assert.deepEqual(changedFields(list(item), list({ ...item, properties: { ...item.properties, note: { type: "string" } } })), ["rows[].note"]);
  assert.deepEqual(changedFields(list(item), list({ ...item, required: [] })), ["rows[].date"]);
  assert.deepEqual(changedFields(list(item), list(item, { maxItems: 3 })), ["rows[].date"]);
  assert.deepEqual(changedFields(list(item), { type: "object", properties: {} }), ["rows[].date"]);
  assert.deepEqual(changedFields({ oneOf: [item, list(item)] }, { oneOf: [item] }), ["rows[].date"]);
});

test("every part of a declaration has a place in the guide, and an unknown part affects all of it", () => {
  for (const { versionId } of MODEL_GUIDES) for (const key of Object.keys(guideSources(versionId).declaration)) {
    const [found] = staged(versionId, (next) => { next[key] = "changed"; });
    assert.ok(found, key);
    if (!["declaration", "modelDefinitionId", "experimentId"].includes(key)) assert.ok(found.sections.length < GUIDE_SECTIONS.length, key);
  }
  assert.deepEqual(staged(runway, (next) => { next.somethingNew = 1; })[0].sections, [...GUIDE_SECTIONS]);
  assert.deepEqual(staged(runway, (next) => { next.limitations = []; })[0].sections, ["limits"]);
});

test("a renamed label affects its own section, and the same label affects nothing", () => {
  const { path, label } = GUIDE_TEXT[runway].inputs[0];
  assert.deepEqual(guideImpact({ kind: "label", versionId: runway, path, next: label }), []);
  assert.deepEqual(guideImpact({ kind: "label", versionId: runway, path, next: "New name" }).map(({ sections, fields, example }) => ({ sections, fields, example })), [{ sections: ["inputs"], fields: [path], example: false }]);
});

test("a role rule affects the sections whose steps need it, in every guide", () => {
  assert.deepEqual(guideImpact({ kind: "role_rule", permission: "evidence:write" }).map(({ versionId, sections }) => [versionId, sections]).sort(), MODEL_GUIDES.map(({ versionId }) => [versionId, ["reproduce"]]).sort());
  assert.deepEqual(guideImpact({ kind: "role_rule", permission: "runs:write" })[0].sections, ["inputs", "refusals"]);
  assert.deepEqual(guideImpact({ kind: "role_rule", permission: "rewards:read" }), []);
});

test("a version that can no longer run withholds its whole guide; one without a guide affects none", () => {
  assert.deepEqual(guideImpact({ kind: "availability", versionId: runway, runnable: false })[0].sections, [...GUIDE_SECTIONS]);
  assert.deepEqual(guideImpact({ kind: "availability", versionId: runway, runnable: true }), []);
  assert.deepEqual(guideImpact({ kind: "availability", versionId: "runway-9_0_0", runnable: false }), []);
});

test("the permissions are the API's own, and the links are the ones in the source", () => {
  const reviews = readFileSync(new URL("../../../../api/src/evidence-reviews.ts", import.meta.url), "utf8");
  const read = JSON.parse(/EVIDENCE_READ = (\[[^\]]*\])/.exec(reviews)[1]);
  assert.match(reviews, /async request\([\s\S]{0,900}authorize\(access, scope, "evidence:write"\)/);
  assert.deepEqual(SECTION_PERMISSIONS.reproduce, ["evidence:write", ...read]);
  assert.match(readFileSync(new URL("../../../../api/src/valuation-runs.ts", import.meta.url), "utf8"), /"runs:write"/);

  const found = readdirSync(src, { recursive: true }).map((path) => path.replaceAll("\\", "/")).filter((path) => /\.tsx?$/.test(path) && path !== "lib/site/model-guide-index.ts" && !path.startsWith("lib/site/") && !path.includes("model-guides/[version]"))
    .flatMap((path) => [...readFileSync(new URL(path.split("/").map(encodeURIComponent).join("/"), src), "utf8").matchAll(/guideHref\([^,()]*(?:, "(\w+)")?\)/g)].map((match) => ({ from: path, section: match[1] ?? null })));
  const key = ({ from, section }) => `${from} ${section}`;
  assert.deepEqual([...new Set(found.map(key))].sort(), GUIDE_LINKS.map(key).sort());
});

test("a withheld guide returns only after a named person ran the example and saw a refusal on that declaration", () => {
  const digest = "a".repeat(64), record = { reviewer: "Synthetic reviewer", checkedOn: "2026-12-24", declarationSha256: digest, exampleMatched: true, refusalSeen: GUIDE_TEXT[runway].refusals[0].code };
  assert.equal(recheckIssue(runway, digest, record), null);
  for (const change of [{ reviewer: " " }, { checkedOn: "today" }, { declarationSha256: "b".repeat(64) }, { exampleMatched: false }, { refusalSeen: "SOMETHING" }]) assert.ok(recheckIssue(runway, digest, { ...record, ...change }), JSON.stringify(change));
  assert.ok(recheckIssue(runway, digest, null));
});
