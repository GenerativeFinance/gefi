import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateFundingScope, fundingInstruments } from "@gefi/schemas/domain/funding-scope-reference";
import {
  FUNDING_ACTIONS, FUNDING_CONTEXTS, FUNDING_KIND_LABELS, FUNDING_PLACEHOLDERS, FUNDING_REASON_TEXT, FUNDING_SCOPE_UNAVAILABLE,
  PARTNER_REFERRAL_NEEDS, fundingScopeAnswer, readFundingScope,
} from "./funding-scope-view.ts";

const [product, fixture] = FUNDING_CONTEXTS;
const REASONS = ["invalid_request", "activity_disabled", "outside_fixture_scope", "invalid_policy", "scope_not_reviewed", "scope_review_inactive",
  "scope_review_conflict", "blocked_by_review", "isolated_review_only"];

test("the rule accepts each of the 16 local action names and each of the six kinds", () => {
  assert.equal(FUNDING_ACTIONS.length, 16);
  assert.equal(new Set(FUNDING_ACTIONS.map((action) => action.id)).size, 16);
  assert.deepEqual(Object.keys(FUNDING_KIND_LABELS), [...fundingInstruments]);
  assert.equal(fundingInstruments.length, 6);
  for (const context of FUNDING_CONTEXTS) for (const kind of fundingInstruments) for (const action of FUNDING_ACTIONS) {
    const evidence = fundingScopeAnswer(context, kind, action.id);
    assert.notEqual(evidence.reason, "invalid_request", `${context.id} ${kind} ${action.id}`);
    assert.equal(evidence.outcome, "blocked");
    assert.equal(evidence.policyRevision, null);
  }
  // A name the rule does not know is refused as a request, so the check above is not vacuous.
  assert.equal(fundingScopeAnswer(product, "grant", "invented_action").reason, "invalid_request");
});

test("exactly 11 actions are refused for every kind, in both contexts", () => {
  for (const context of FUNDING_CONTEXTS) for (const kind of fundingInstruments) {
    const reasons = FUNDING_ACTIONS.map((action) => fundingScopeAnswer(context, kind, action.id).reason);
    assert.equal(reasons.filter((reason) => reason === "activity_disabled").length, 11, `${context.id} ${kind}`);
  }
});

test("the product as it runs is blocked throughout; the invented notice reaches only 'no reviewed policy'", () => {
  for (const kind of fundingInstruments) for (const action of FUNDING_ACTIONS) {
    assert.ok(["activity_disabled", "outside_fixture_scope"].includes(fundingScopeAnswer(product, kind, action.id).reason));
    const expected = kind === "grant" && action.id === "review" ? "scope_not_reviewed" : null;
    const reason = fundingScopeAnswer(fixture, kind, action.id).reason;
    if (expected) assert.equal(reason, expected);
    else assert.ok(["activity_disabled", "outside_fixture_scope"].includes(reason), `${kind} ${action.id} ${reason}`);
  }
});

test("the answers do not depend on the placeholder values", () => {
  const other = { tenantId: "t2", sellerId: "s2", institutionId: "i2", territory: "x2", projectRole: "r2", intendedUse: "u2", evaluatedOn: "2031-02-03" };
  for (const context of FUNDING_CONTEXTS) for (const kind of fundingInstruments) for (const action of FUNDING_ACTIONS) {
    assert.equal(fundingScopeAnswer(context, kind, action.id, other).reason, fundingScopeAnswer(context, kind, action.id).reason);
  }
  assert.equal(FUNDING_PLACEHOLDERS.evaluatedOn, "2026-12-25");
});

test("real records are never permitted, even when a policy that allows the fixture review is supplied", () => {
  const scope = { ...FUNDING_PLACEHOLDERS, instrument: "grant", action: "review" };
  const { evaluatedOn, ...context } = scope;
  const allow = [{ revision: "r1", context, effectiveFrom: "2026-01-01", effectiveUntilExclusive: "2027-01-01", reviewRef: "invented-review", disposition: "allow_fixture_review" }];
  // The allow rule does work in the isolated context, which is what makes the two refusals below meaningful.
  assert.equal(evaluateFundingScope({ ...scope, mode: "isolated_fixture", dataClass: "synthetic" }, allow).outcome, "fixture_review_permitted");
  for (const [mode, dataClass] of [["pilot", "synthetic"], ["isolated_fixture", "customer_financial"], ["pilot", "customer_financial"], ["institutional", "customer_financial"]]) {
    const evidence = evaluateFundingScope({ ...scope, evaluatedOn, mode, dataClass }, allow);
    assert.equal(evidence.outcome, "blocked");
    assert.equal(evidence.reason, "outside_fixture_scope");
  }
});

test("every reason has plain display text and none reads as a permission except the one the page can never reach", () => {
  assert.deepEqual(Object.keys(FUNDING_REASON_TEXT).sort(), [...REASONS].sort());
  for (const [reason, { word, text }] of Object.entries(FUNDING_REASON_TEXT)) {
    assert.ok(text.length > 20, reason);
    assert.equal(word === "Review only", reason === "isolated_review_only");
  }
});

test("the view lists six rows per context and never a permission", () => {
  const view = readFundingScope();
  assert.equal(view.kind, "ready");
  assert.equal(view.blocked.length, 11);
  for (const context of view.contexts) {
    assert.equal(context.rows.length, 6);
    for (const row of context.rows) {
      assert.equal(row.answers.reduce((sum, answer) => sum + answer.actions.length, 0), 16);
      assert.ok(row.answers.every((answer) => answer.word !== "Review only"));
    }
  }
  const grant = view.contexts[1].rows[0];
  assert.deepEqual(grant.answers.find((answer) => answer.reason === "scope_not_reviewed").actions, ["Review"]);
  assert.equal(view.contexts[0].rows.flatMap((row) => row.answers).some((answer) => answer.reason === "scope_not_reviewed"), false);
});

test("held functions are text with a reason, and the section has no control", () => {
  assert.equal(PARTNER_REFERRAL_NEEDS.length, 7);
  assert.ok(FUNDING_SCOPE_UNAVAILABLE.every((item) => /^(Unavailable|Closed)\./.test(item.reason)));
  const source = readFileSync(new URL("../../components/m8/funding-scope-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /<(button|input|select|textarea|form|Form|Link|a)\b/);
  assert.match(source, /Legal counsel has not reviewed this answer, and nothing in the product applies it/);
  assert.match(source, /No server enforces this rule/);
  assert.doesNotMatch(source, /certif|complian/i);
});
