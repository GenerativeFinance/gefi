import assert from "node:assert/strict";
import test from "node:test";
import { Screen } from "./issue-screens/i1571.mjs";

// The owner's rule of 25 Dec 2026: an approval that was valid when it was made still counts for that exact content after the
// reviewer's right to review ends, the record shows that the right ended, and a new revision needs a current reviewer.
const pick = (s, who) => s.renderVals().setWho({ target: { value: who } });
const clock = (s, label) => s.renderVals().cks.find((c) => c.t.includes(label)).go();
const step = (s, label) => {
  const item = s.renderVals().td.find((t) => t.b.includes(label));
  assert.ok(item, `no step “${label}” in: ${s.renderVals().td.map((t) => t.b || t.t).join(" | ")}`);
  item.go();
};
const text = (rows) => JSON.stringify(rows);

/** Revision for notice revision 4, approved by M. Haddad on 18 Dec 2026, with the match confirmed and no file yet. */
function approved() {
  const s = new Screen();
  clock(s, "planned day for a second review");
  pick(s, "lindqvist");
  for (const label of ["Attach the letter", "Add the travel plan", "Replace the budget workbook", "Confirm I read", "Lower "]) step(s, label);
  step(s, "Ask for the review");
  pick(s, "haddad");
  s.renderVals().seeF();
  s.renderVals().demoT();
  s.renderVals().decide();
  pick(s, "okafor");
  step(s, "Answer QST-0011");
  assert.match(s.renderVals().hT, /is approved, but its file is not made yet/);
  return s;
}

test("#1571: an approval still counts after the reviewer's right ends, and the record shows it", () => {
  const s = approved();
  const ahead = s.renderVals().lk.find((e) => /right to review of M\. Haddad ended/.test(e.b));
  assert.equal(ahead.c, "No new reason. The approval still counts for this exact content.");

  clock(s, "right of M. Haddad ended");
  let v = s.renderVals();
  assert.match(v.hT, /is approved, but its file is not made yet/);
  assert.match(v.hP, /The right to review of M\. Haddad ended on 31 Jan 2027\. The approval still counts for this exact content\./);
  assert.match(text(v.dcs), /Approved by M\. Haddad\. The right to review of M\. Haddad ended on 31 Jan 2027\./);
  assert.equal(v.chks.filter((c) => c.s === "Stops the file").length, 0);

  v.make();
  v = s.renderVals();
  assert.equal(v.fl, "Ready for manual submission");
  assert.match(v.hT, /^Yes\./);
});

test("#1571: a new revision after the right ended goes to a current reviewer only", () => {
  const s = approved();
  clock(s, "right of M. Haddad ended");
  pick(s, "lindqvist");
  s.renderVals().setRq({ target: { value: "54,000.00" } });
  s.renderVals().saveA();
  assert.match(s.renderVals().hT, /^No\./);
  step(s, "Set the request to");
  step(s, "Ask for the review");
  assert.match(s.renderVals().rh, /waits for a decision by K\. Osei\./);
  pick(s, "haddad");
  s.renderVals().seeF();
  s.renderVals().demoT();
  s.renderVals().decide();
  assert.match(s.renderVals().rh, /waits for a decision by K\. Osei\./, "M. Haddad cannot decide on the new revision");
});

test("#1571: every refusal test behaves as expected, including a decision made after the right ended", () => {
  const v = new Screen().renderVals();
  assert.deepEqual(v.all.filter((t) => t.c !== "As expected"), []);
  assert.match(v.all.find((t) => t.a.startsWith("M. Haddad’s right ends after approving")).b, /The file can be made/);
  assert.match(v.all.find((t) => t.a.startsWith("M. Haddad decides after")).b, /was not valid at the time of the decision/);
});
