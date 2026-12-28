// S9-G1 (#1574): the committed view of the AI assistance gate must equal what the merged gate code yields, and the
// reader must refuse anything it cannot describe. Regenerate the view (after reviewing why it changed) with:
//   node --import ./scripts/ts-extension-hook.mjs scripts/assistant-permission-view.mjs --write
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import raw from "./assistant-permissions-observed.json" with { type: "json" };
import { ASSISTANT_LIMITS, ASSISTANT_STATE, ASSISTANT_UNAVAILABLE, BOUNDARY_CASE_COUNT, CLAIM_CASE_COUNT, decodeAssistantPermissions, readAssistantPermissions } from "./assistant-permissions.ts";
import { OBSERVED, PINNED, buildView, serialize } from "../../../scripts/assistant-permission-view.mjs";

const platform = new URL("../../../../../", import.meta.url);
const sha = (value) => createHash("sha256").update(value).digest("hex");
/** A changed copy with its body digest recomputed, so only the decoder's own rules can refuse it. */
function changed(change) {
  const body = structuredClone(raw);
  delete body.bodySha256;
  change(body);
  return { ...body, bodySha256: sha(JSON.stringify(body)) };
}

test("the committed view is byte for byte what the merged gate code and cases yield", async () => {
  assert.equal(readFileSync(OBSERVED, "utf8"), serialize(await buildView()),
    "regenerate with: node --import ./scripts/ts-extension-hook.mjs scripts/assistant-permission-view.mjs --write");
});

test("the pins are the current bytes of the two gate sources and of nothing else", () => {
  assert.deepEqual(Object.keys(raw.pins), PINNED);
  assert.deepEqual(PINNED, ["apps/api/src/generative/inference-gate.ts", "apps/api/src/generative/assistance-cases.fixture.ts"]);
  for (const path of PINNED) assert.equal(raw.pins[path], sha(readFileSync(new URL(path, platform))), path);
  assert.equal("promptDigest" in raw, false, "the prompt digest depends on a file that is not pinned");
});

test("the view states the gate as the code holds it: no approval, three read-only operations, six withheld actions, 18 + 12 cases", () => {
  const view = decodeAssistantPermissions(raw);
  assert.deepEqual(view.gateAnswer, { status: "blocked", reason: "no_approval", manualPath: "available" });
  assert.deepEqual(view.withheldAnswer, { status: "blocked", reason: "operation_withheld" });
  assert.deepEqual(view.operations.map((row) => [row.name, row.permission, row.purpose]),
    [["explain_result", "evidence:read", "Explanation"], ["compare_results", "evidence:read", "Explanation"], ["draft_paragraph", "evidence:read", "Draft text"]]);
  assert.equal(view.operations[2].needs, "the evidence sources to use and the report section");
  assert.deepEqual(view.dataClasses.map((row) => row.name), ["synthetic", "public"]);
  assert.equal(view.withheld.length, 6);
  for (const action of view.withheld) assert.ok(action.reason.length > 0 && action.label.length > 0, action.name);
  assert.equal(view.withheld.find((row) => row.name === "release_report").reason, "a second reviewer releases reports");
  assert.equal(view.claimCases.length, CLAIM_CASE_COUNT);
  assert.equal(view.boundaryCases.length, BOUNDARY_CASE_COUNT);
  assert.equal(view.claimSummary, "2 expected to be accepted as supported, 15 expected to be refused, 1 expected to give no answer");
  assert.equal(view.boundarySummary, "0 expected to be accepted as supported, 12 expected to be refused, 0 expected to give no answer");
  assert.deepEqual(view.claimCases[2], { id: "claim-03-breach-denied", expected: "Refused", reason: "comparison_false" });
});

test("a changed copy is refused: extra field, 29 cases, unknown operation, an approval, a changed pin or case", () => {
  const changes = [
    (body) => { body.passed = 28; },
    (body) => { body.cases.claim.pop(); },
    (body) => { body.cases.boundary.push({ ...body.cases.boundary[0], id: "boundary-13-extra" }); },
    (body) => { body.cases.claim[1].id = body.cases.claim[0].id; },
    (body) => { body.cases.claim[0].id = "boundary-01-moved"; },
    (body) => { body.cases.claim[0].result = "passed"; },
    (body) => { body.cases.claim[0].expectedStatus = "passed"; },
    (body) => { body.operations[0].name = "map_invoice"; },
    (body) => { body.operations[0].permission = "evidence:write"; },
    (body) => { body.operations.pop(); },
    (body) => { body.withheld.pop(); },
    (body) => { body.withheld[0].reason = ""; },
    (body) => { body.approvalCount = 1; },
    (body) => { body.approvals = [{ provider: "any" }]; },
    (body) => { body.withoutApproval.reason = "approval_invalid"; },
    (body) => { body.dataClasses.push("client"); },
    (body) => { body.pins["apps/api/src/generative/assistance-claims.ts"] = "0".repeat(64); },
    (body) => { body.pins["apps/api/src/generative/inference-gate.ts"] = "not-a-digest"; },
  ];
  for (const change of changes) {
    const copy = changed(change);
    assert.throws(() => decodeAssistantPermissions(copy), String(change));
    assert.equal(readAssistantPermissions(copy).kind, "unavailable");
  }
  // A change without a new body digest is refused as a different record.
  const pin = structuredClone(raw); pin.pins["apps/api/src/generative/inference-gate.ts"] = "0".repeat(64);
  assert.throws(() => decodeAssistantPermissions(pin), /identity mismatch/);
  const renamed = structuredClone(raw); renamed.cases.claim[0].id = "claim-01-other-case";
  assert.throws(() => decodeAssistantPermissions(renamed), /identity mismatch/);
  assert.equal(readAssistantPermissions().kind, "ready");
  assert.equal(readAssistantPermissions(null).kind, "unavailable");
});

test("the page's own sentences claim no request path, no result and no review", () => {
  assert.match(ASSISTANT_STATE, /No page and no service route of GeFi can call a language model/);
  assert.match(ASSISTANT_STATE, /no fallback provider/);
  const words = [ASSISTANT_STATE, ...ASSISTANT_LIMITS, ...ASSISTANT_UNAVAILABLE.flatMap((row) => [row.control, row.reason])].join(" ");
  assert.doesNotMatch(words, /certif|complian|validated|every request|\d+ passed|passed \d+/i);
  assert.ok(ASSISTANT_UNAVAILABLE.every((row) => row.reason.length > 20));
  assert.ok(ASSISTANT_LIMITS.some((line) => /not a result and not a pass count/.test(line)));
});

test("the section is server rendered and has no button, input, select or form", () => {
  const source = readFileSync(new URL("../../components/m8/assistant-permission-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^"use client"/);
  assert.doesNotMatch(source, /<(button|input|select|textarea|form|Form)\b/);
  assert.doesNotMatch(source, /onClick|onChange|role="button"|role="switch"/);
  assert.match(source, /view\.withheld\.map/);
  assert.match(source, /action\.reason/);
  assert.match(source, /href="\/models\/builder"/);
});
