import {test} from "node:test";
import assert from "node:assert/strict";
import {calculateRunwayForm} from "./runway-inputs.ts";
import {baselineDraft, reportBundle, sourceBoundExplanation, summarizeRun} from "../m8/model-workspace.ts";

// #113 G09: a month that closes at exactly $0 is not a breach. The reference below is exact rational arithmetic over the
// decimal form inputs (BigInt numerators and denominators); it calls nothing from the model under test.
//
// The grid sits on the boundary on purpose: opening cash $999.99, $1,000.00 and $1,000.01; revenue $100,000 growing 10 %
// a month; gross margin m = 1..100 %; costs $1,000 x (m + 1), flat. January's net cash flow is exactly -$1,000.
//
// KNOWN_G09 lists the cases where the shipped float path disagrees with the exact reference today. It is pinned, not
// accepted: which precision rule fixes it is an owner decision on #113 (comment 7683712590), and that change lands with
// #1249's Atlas expectations. The fix empties this list, and the test then requires all 300 cases to agree. Any other
// divergence fails now.
const KNOWN_G09 = {"1000.00": [29, 57, 58]};

const OPENING = ["999.99", "1000.00", "1000.01"];
const HORIZON = 24;

/** First month whose exact closing cash is below zero, or null when none is within the horizon. */
function exactFirstNegative(opening, margin) {
  const [whole, cents] = opening.split(".");
  let num = BigInt(whole) * 100n + BigInt(cents), den = 100n;
  for (let month = 1; month <= HORIZON; month++) {
    const growth = 11n ** BigInt(month - 1), scale = 10n ** BigInt(month - 1);
    // revenue x margin - costs = (100000 x 1.1^(k-1)) x m/100 - 1000 (m + 1)
    const netNum = 1000n * BigInt(margin) * growth - 1000n * BigInt(margin + 1) * scale;
    num = num * scale + netNum * den;
    den *= scale;
    if (num < 0n) return month;
  }
  return null;
}

const form = (opening, margin) => ({...baselineDraft(), "A-01": opening, "A-02": "100000", "A-03": "10", "A-04": String(margin),
  "A-05": String(1000 * (margin + 1)), "A-06": "0"});

test("#113 G09: the reference is exact and puts January at exactly $0 for a $1,000.00 opening", () => {
  for (const margin of [1, 29, 57, 58, 100]) {
    // January closes at 1000 - 1000 = 0 exactly; a negative month never follows for margin >= 10.
    assert.equal(exactFirstNegative("1000.00", margin), margin < 10 ? 2 : null, `margin ${margin}`);
    assert.equal(exactFirstNegative("999.99", margin), 1, `margin ${margin}`);
  }
});

test("#113 G09: the 300-case boundary grid agrees with the exact reference except the pinned known cases", () => {
  const disagreements = {};
  let compared = 0;
  for (const opening of OPENING) {
    for (let margin = 1; margin <= 100; margin++) {
      const result = calculateRunwayForm(form(opening, margin), margin);
      assert.ok(result.ok, `${opening} ${margin}`);
      const summary = summarizeRun(result.run);
      const first = exactFirstNegative(opening, margin);
      const expected = first === null ? "24+" : String(first - 1);
      compared++;
      if (summary.runway !== expected || (first === null) !== (summary.firstNegative == null)) (disagreements[opening] ??= []).push(margin);
    }
  }
  assert.equal(compared, 300);
  assert.deepEqual(disagreements, KNOWN_G09);
});

test("#113 G09: a real one-cent deficit stays a breach in month 1 on every surface", () => {
  for (const margin of [29, 57, 58]) {
    const result = calculateRunwayForm(form("999.99", margin), 1);
    assert.ok(result.ok);
    const summary = summarizeRun(result.run), bundle = reportBundle(result.run);
    assert.equal(summary.runway, "0");
    assert.equal(summary.firstNegative?.month, 1);
    assert.deepEqual([bundle.summary.runway, bundle.summary.firstNegative?.month], ["0", 1]);
    assert.equal(sourceBoundExplanation(result.run).runId, bundle.runId);
  }
});
