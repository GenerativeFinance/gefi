import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRuns } from "./model-workspace.ts";
import { checkDecision, earlierDecisions, reviewFindings } from "./review-packet.ts";

const [baseline, downside] = initialRuns();

test("the downside run carries a critical liquidity finding citing its first negative month", () => {
  const findings = reviewFindings(downside);
  const f1 = findings.find((f) => f.id === "F-1");
  assert.equal(f1.severity, "critical");
  assert.match(f1.statement, /^Closing cash first goes below zero in Aug 2028 \(USD −/);
  assert.deepEqual(f1.citation, { label: "RUN-2292/D-05/20", view: "builder", anchor: "period-20" });
  const override = findings.find((f) => f.id === "F-A-03");
  assert.match(override.statement, /A-03 Revenue growth is 2% per month from “Downside fixture override”, not 6% per month from “Board plan Nov 2026”/);
  assert.ok(findings.every((f) => f.origin === "Deterministic template"));
});

test("the baseline has no shortfall finding and its percentages read as percentages", () => {
  const findings = reviewFindings(baseline);
  assert.equal(findings.some((f) => f.id === "F-1"), false);
  assert.equal(findings.find((f) => f.id === "F-2").severity, "note");
  assert.equal(findings.some((f) => f.id.startsWith("F-A-")), false);
  assert.doesNotMatch(JSON.stringify(findings), /0\.06|0\.72|0\.01/);
});

test("a conditional approval is blocked until each critical finding is named", () => {
  const findings = reviewFindings(downside);
  assert.deepEqual(checkDecision("changes_requested", "  ", findings), {
    ok: false, field: "reason", message: "Enter a reason of at least 10 characters.", findingIds: [],
  });
  // Short text is refused like blank text; nine characters after trimming is still too short.
  assert.deepEqual(checkDecision("changes_requested", "  Too short ".slice(0, 11), findings), {
    ok: false, field: "reason", message: "Enter a reason of at least 10 characters.", findingIds: [],
  });
  assert.deepEqual(checkDecision("rejected", "  123456789  ", findings).ok, false);
  assert.deepEqual(checkDecision("rejected", "1234567890", findings), { ok: true });
  const blocked = checkDecision("approved_with_conditions", "Looks fine", findings);
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.findingIds, ["F-1"]);
  assert.match(blocked.message, /^Conditional approval blocked: F-1 is critical and open/);
  assert.deepEqual(checkDecision("approved_with_conditions", "Approve only once F-1 is funded by July 2028", findings), { ok: true });
  assert.deepEqual(checkDecision("changes_requested", "Fund the gap", findings), { ok: true });
  // F-10 does not count as naming F-1.
  const f10 = checkDecision("approved_with_conditions", "see F-10 for the condition", findings);
  assert.equal(f10.ok, false);
  assert.deepEqual(f10.findingIds, ["F-1"]);
});

test("a decision on another run of the model is kept and reported, not reused", () => {
  const decisions = { "RUN-2291": { choice: "changes_requested", reason: "Check A-05" } };
  assert.deepEqual(earlierDecisions("RUN-2292", decisions, [baseline, downside]), [
    { runId: "RUN-2291", choice: "changes_requested", reason: "Check A-05" },
  ]);
  assert.deepEqual(earlierDecisions("RUN-2291", decisions, [baseline, downside]), []);
});


test("findings give unassigned next-action roles without inventing a resolution or reviewer", () => {
  const frozen = JSON.stringify(downside);
  const findings = reviewFindings(downside);
  assert.deepEqual(findings.map(({ id, owner, suggestedRole, status }) => ({ id, owner, suggestedRole, status })), [
    { id: "F-1", owner: null, suggestedRole: "Model author", status: "open" },
    { id: "F-2", owner: null, suggestedRole: "Calculation maintainer", status: "no_arithmetic_action" },
    { id: "F-A-03", owner: null, suggestedRole: "Assumption author", status: "open" },
    { id: "F-3", owner: null, suggestedRole: "Reviewer", status: "open" },
  ]);
  assert.equal(JSON.stringify(downside), frozen);
  // A kept conditional draft is not a finding resolution or an arithmetic receipt.
  assert.deepEqual(checkDecision("approved_with_conditions", "F-1 must be funded", findings), { ok: true });
  assert.deepEqual(reviewFindings(downside), findings);
});

test("a reconciliation mismatch requires action, rather than inheriting the passing browser status", () => {
  const corrupted = { ...baseline, periods: baseline.periods.map((p, i) => i === 0 ? { ...p, cash: p.cash + 100 } : p) };
  const frozen = JSON.stringify(corrupted);
  const finding = reviewFindings(corrupted).find((f) => f.id === "F-2");
  assert.equal(finding.status, "open");
  assert.equal(finding.severity, "critical");
  assert.equal(finding.owner, null);
  assert.equal(finding.suggestedRole, "Calculation maintainer");
  assert.match(finding.remediation, /Recalculate/);
  assert.equal(checkDecision("approved_with_conditions", "Accept arithmetic", [finding]).ok, false);
  assert.equal(JSON.stringify(corrupted), frozen);
});


test("monthly finding checks the fixed horizon, finite values and strict USD 0.50 tolerance", () => {
  const altered = (delta) => ({ ...baseline, periods: baseline.periods.map((p, i) => i === 0 ? { ...p, cash: p.cash + delta } : p) });
  const status = (run) => reviewFindings(run).find((f) => f.id === "F-2").status;
  assert.equal(status(altered(0.49)), "no_arithmetic_action");
  assert.equal(status(altered(0.5)), "open");
  assert.equal(status(altered(-0.5)), "open");
  assert.equal(status(altered(NaN)), "open");
  assert.equal(status(altered(Infinity)), "open");
  assert.equal(status({ ...baseline, periods: baseline.periods.slice(0, 23) }), "open");
  assert.equal(status({ ...baseline, periods: baseline.periods.map((p, i) => i === 1 ? { ...p, month: 1 } : p) }), "open");
});
