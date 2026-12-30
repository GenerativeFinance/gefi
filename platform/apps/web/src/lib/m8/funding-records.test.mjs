// What the funding page says and offers, and that its lists match the service's rules (#1568-#1573).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DETAIL, explainFunding, gapResponse, nextRecords, RECORD, STAGE, toUnits } from "./funding-records.ts";

const source = (file) => readFileSync(new URL(`../../../../../${file}`, import.meta.url), "utf8");
const api = source("apps/api/src/funding-records.ts") + source("apps/api/src/funding-gaps.ts") + source("apps/api/src/funding-routes.ts") + source("apps/api/src/grant-shortlist.ts") + source("apps/api/src/award-accounts.ts") + source("apps/api/src/sponsored-work.ts");
const workflow = source("packages/schemas/src/domain/funding-workflow.ts"), lifecycle = source("packages/schemas/src/domain/funding-lifecycle.ts"), gaps = source("packages/schemas/src/domain/project-funding-gap.ts");
const codes = (text, ...patterns) => patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[1]));

test("every refusal and reason of the service has a sentence", () => {
  const shortlist = codes(source("packages/schemas/src/domain/grant-shortlist.ts"), /"(grant_[a-z_]+)"/g);
  assert.equal(new Set(shortlist).size, 3);
  const found = [...shortlist, ...codes(api, /new Error\("([a-z_]+)"\)/g, /AccessError\(\d+, "([a-z_]+)"\)/g, /error: "([a-z_]+)"/g), ...codes(gaps + source("packages/schemas/src/domain/financing-comparison.ts"), /refuse\("([A-Z_]+)"/g).map((code) => `funding_gap_${code.toLowerCase()}`),
    ...codes(workflow.slice(workflow.indexOf("Application package (#1571)")), /push\("([a-z_]+)"\)/g, /push\(`([a-z_]+):/g, /no\("([a-z_]+)"\)/g), ...codes(lifecycle, /push\("([a-z_]+)"\)/g, /push\(`([a-z_]+):/g, /no\("([a-z_]+)"\)/g, /return \["([a-z_]+)"\]/g)];
  assert.ok(found.length > 90, `${found.length} codes found`);
  for (const code of new Set(found)) assert.ok(!explainFunding(code).includes("The service answered"), code);
  assert.equal(explainFunding("claim_unsupported:c-1"), "A statement has no source: c-1.");
  assert.equal(explainFunding("funding_not_allowed_from_declined"), explainFunding("not_allowed_from_x"));
  assert.match(explainFunding("something_new"), /something_new/);
});

test("every state a funder's answer can lead to is named", () => {
  const states = [...workflow.match(/SubmissionState = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).filter((state) => !["none", "returned_for_changes", "withdrawn", "declined"].includes(state));
  for (const state of [...states, ...codes(lifecycle, /detail: "([a-z_]+)"/g)]) assert.ok(DETAIL[state], state);
  for (const stage of [...lifecycle.match(/FundingStage = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1])) assert.ok(STAGE[stage], stage);
});

test("a submission is offered only for a file made from the current version", () => {
  const at = (kinds, state) => nextRecords({ submission: state ? { state } : null, history: kinds.map((kind, i) => ({ kind, sequence: i + 1 })) });
  assert.deepEqual(at(["package", "notice", "review"]), []);
  assert.deepEqual(at(["package", "review", "export"]), ["submission_stated"]);
  assert.deepEqual(at(["package", "export", "package"]), []);
  assert.deepEqual(at(["package", "export", "submission"], "returned_for_changes"), ["submission_stated", "withdrawn"]);
  assert.deepEqual(at(["package", "export", "submission", "submission", "submission", "package"], "returned_for_changes"), ["withdrawn"]);
  assert.deepEqual(at(["package", "export", "submission"], "award_disputed"), []);
  for (const state of ["submission_stated", "discrepancy", "acknowledged", "conditional_award", "confirmed_award"]) for (const kind of at(["package"], state)) assert.ok(RECORD[kind], kind);
});

test("amounts are exact, and anything unclear is refused", () => {
  assert.equal(toUnits("1,250.5", 2), "125050");
  assert.equal(toUnits("0", 2), "0");
  assert.equal(toUnits("9007199254740993.01", 2), "900719925474099301");
  for (const text of ["", "-1", "1.234", "1,25", "1e3", "1.", "12 000"]) assert.equal(toUnits(text, 2), null, text);
});

test("the stored calculation is kept whole for the application, and a damaged one is not shown", () => {
  const gap = JSON.parse(source("services/quant-engine/tests/fixtures/project-funding-gap.expected.json")), id = "15690000-0000-4000-8000-000000000001";
  const row = { id, gap, calculatedBy: id, calculatedAt: "2027-01-05T09:00:00.000Z", planIsIndependent: true, request: { datedRunId: id, planRunId: id, entityId: "company", cutoff: "2027-01-01", start: "2027-01-01", reserveMinor: "1", restrictedOpeningMinor: "0", restrictedOpeningSource: "none", datedReceipts: [], planReceipts: [], contributions: [] } };
  assert.deepEqual(gapResponse.parse(row).raw, gap);
  assert.throws(() => gapResponse.parse({ ...row, gap: { ...gap, base: { ...gap.base, minimumTimelyContributionMinor: null } } }));
});
