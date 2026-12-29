// What the page says about questions on results and applications (#1558).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { explainQuestion, pointsAt, questionHref, questionsPath, standingOf } from "./project-questions.ts";

const source = (path) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
const value = (minor) => ({ minor, currency: "USD", minorDigits: 2 }), target = (asked, now) => ({ target: { type: "assumption", id: "reserve", label: "Reserve to keep", asked, now } });

test("every refusal of the service has a sentence", () => {
  const service = source("apps/api/src/project-questions.ts") + source("apps/api/src/question-records.ts") + source("apps/api/src/question-routes.ts"), rules = source("packages/schemas/src/domain/project-handoffs.ts");
  const own = [...service.matchAll(/"((?:question|questions|invalid|cash)_[a-z_]+)"/g)].map((m) => m[1]).filter((code) => !["cash_result", "cash_artifact_integrity_failed"].includes(code));
  const results = [...rules.match(/type HandoffResult = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).filter((code) => !["recorded", "not_found", "resolver_not_permitted"].includes(code)).map((code) => `question_${code}`);
  assert.ok(own.length > 8 && results.length > 8);
  for (const code of [...own, ...results]) assert.doesNotMatch(explainQuestion(code), /The service answered/, code);
});

test("a question shows the amount it was asked about beside the amount now", () => {
  assert.equal(pointsAt(target(value("90000000"), value("80000050"))), "Reserve to keep: 900,000.00 USD when it was asked, 800,000.50 USD now");
  assert.equal(pointsAt(target(value("100"), value("100"))), "Reserve to keep: 1.00 USD");
  assert.equal(pointsAt(target(value("100"), null)), "Reserve to keep: 1.00 USD when it was asked, not in this version");
  assert.equal(pointsAt(target(null, null)), "Reserve to keep"); assert.equal(pointsAt({ target: null }), "");
});

test("only an important question that is not answered for this version stops an approval", () => {
  const says = (state, blocks, material = true, closed = false) => standingOf({ state, blocks, material }, closed);
  for (const blocks of ["unresolved", "assignee_left"]) assert.match(says("open", blocks), /Nobody can approve/);
  assert.match(says("resolved", "asked_of_older_revision"), /Ask it again/); assert.match(says("open", null, false), /does not stop an approval/);
  assert.equal(says("resolved", null), "Answered"); assert.equal(says("open", "unresolved", true, true), "Not answered");
});

test("names from the service are encoded in addresses", () => {
  assert.equal(questionsPath("a/b", "funding_application", "x?y"), "/v1/projects/a%2Fb/questions/funding-applications/x%3Fy");
  assert.equal(questionHref({ projectId: "p&q", subjectType: "cash_result", subjectId: "r" }), "/reviews/cash?project=p%26q&run=r");
  assert.equal(questionHref({ projectId: "p", subjectType: "funding_application", subjectId: "a b" }), "/funding/applications?project=p&application=a+b");
});
