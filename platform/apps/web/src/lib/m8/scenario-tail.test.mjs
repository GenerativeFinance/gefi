import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeControlledPair, ranked } from "./scenario-controlled-comparison.ts";
import { closingTail } from "./scenario-tail.ts";

const pair = decodeControlledPair(JSON.parse(readFileSync(new URL("../../../public/scenario-stress-worked-pair.json", import.meta.url), "utf8")));

test("the June tail is read from every recorded path, lowest first with ties by path number", () => {
  for (const condition of ["normal", "stress"]) {
    const output = pair.variants[condition].output;
    const tail = closingTail(output);
    assert.equal(tail.month, "2025-06");
    assert.equal(tail.paths, 40);
    assert.equal(tail.sorted.length, 40);
    assert.deepEqual(new Set(tail.sorted.map(item => item.path)), new Set(Array.from({ length: 40 }, (_, i) => i + 1)));
    for (let i = 1; i < 40; i++) {
      const [a, b] = [tail.sorted[i - 1], tail.sorted[i]];
      assert.ok(a.closingMinor < b.closingMinor || (a.closingMinor === b.closingMinor && a.path < b.path));
    }
    for (const item of tail.sorted) assert.equal(item.closingMinor, BigInt(output.paths[item.path - 1].closingCashMinor[5]));
    assert.equal(tail.range, tail.sorted[39].closingMinor - tail.sorted[0].closingMinor);
    assert.equal(tail.atOrBelowZero, output.projectedZeroCash.pathsCrossing);
  }
});

test("quantiles match the recorded nearest-rank values and the beyond-p5/p95 paths are exact", () => {
  const output = pair.variants.stress.output;
  const tail = closingTail(output);
  const opening = BigInt(pair.variants.stress.input.openingCashMinor);
  assert.equal(tail.p5 - opening, BigInt(output.cumulativeNetMinorQuantiles["0.05"]));
  assert.equal(tail.p50 - opening, BigInt(output.cumulativeNetMinorQuantiles["0.5"]));
  assert.equal(tail.p95 - opening, BigInt(output.cumulativeNetMinorQuantiles["0.95"]));
  assert.ok(tail.beyondP5.every(item => item.closingMinor < tail.p5));
  assert.ok(tail.beyondP95.every(item => item.closingMinor > tail.p95));
  // Nearest rank on 40 values: p5 is the 2nd lowest, p95 the 38th, so at most one path lies beyond each.
  assert.ok(tail.beyondP5.length <= 1 && tail.beyondP95.length <= 2);
  assert.deepEqual(tail.lowest.map(item => item.path), [17, 6, 26]);
  assert.equal(tail.lowest[0].closingMinor, 8576348n);
  assert.equal(tail.highest[0].path, 24);
});

test("stress lowers the whole June population, not only its median", () => {
  const normal = closingTail(pair.variants.normal.output), stress = closingTail(pair.variants.stress.output);
  assert.ok(stress.sorted[39].closingMinor < normal.sorted[0].closingMinor);
  assert.equal(ranked(normal.sorted.map(item => item.closingMinor), .5), normal.p50);
});

test("a month outside the horizon or an empty population is refused", () => {
  const output = pair.variants.normal.output;
  assert.throws(() => closingTail(output, 6), /outside the recorded output/);
  assert.throws(() => closingTail(output, -1), /outside the recorded output/);
  assert.throws(() => closingTail({ ...output, paths: [] }), /No recorded paths/);
  assert.equal(closingTail(output, 0).month, "2025-01");
});
