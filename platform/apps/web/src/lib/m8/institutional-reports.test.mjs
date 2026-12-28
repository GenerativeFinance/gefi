import { test } from "node:test";
import assert from "node:assert/strict";
import { endsReading, explain, sweepSummary } from "./institutional-reports.ts";

test("lost access clears the page, and a refused action does not", () => {
  for (const [status, code] of [[401, "unauthorized"], [404, "report_not_found"], [410, "report_content_deleted"], [503, "report_history_changed"]])
    assert.equal(endsReading(status, code, false), true, code);
  // A removed member gets 403 on whatever they try next.
  assert.equal(endsReading(403, "not_a_member", false), true);
  assert.equal(endsReading(403, "permission_denied", true), true);
  for (const code of ["permission_denied", "reviewer_role_required", "assigned_independent_reviewer_required", "report_recipient_not_a_member"]) assert.equal(endsReading(403, code, false), false, code);
  assert.equal(endsReading(409, "report_pending", true), false);
});

test("every reason a copy is refused has a sentence", () => {
  for (const code of ["revoked", "superseded", "expired", "report_unavailable", "purpose_mismatch", "redistribution_not_permitted", "copy_rejected", "awaiting_copy_approval", "recipient_not_a_member", "report_too_many_groups_to_check", "reviewer_role_required"])
    assert.doesNotMatch(explain(code), /The service answered/, code);
});

test("a sweep says, month by month, what it prepared and what still needs a person", () => {
  assert.equal(sweepSummary([]), "No month was due.");
  const said = sweepSummary([{ period: "2027-01", outcome: "issued" }, { period: "2027-02", outcome: "several_approved_runs", candidates: [{}, {}] }, { period: "2027-03", outcome: "no_approved_run" }]);
  assert.match(said, /2027-01: report prepared\./);
  assert.match(said, /2027-02: 2 approved runs cover this month, so a person has to choose\./);
  assert.match(said, /2027-03: no approved run covers this month\./);
});
