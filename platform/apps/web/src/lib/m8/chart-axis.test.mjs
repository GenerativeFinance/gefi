import assert from "node:assert/strict";
import test from "node:test";
import { axisLabels, axisTicks, labelledPoints } from "./chart-axis.ts";

test("axis values are round, hold zero and every number, and stay few enough to read", () => {
  // A run that closes just below zero: the lowest value no longer prints on top of the zero.
  assert.deepEqual(axisTicks([5_100_000, -324_280]), [-2e6, 0, 2e6, 4e6, 6e6]);
  assert.deepEqual(axisTicks([5_100_000, 1_196_313]), [0, 2e6, 4e6, 6e6]);
  assert.deepEqual(axisTicks([-122_595.81, 80_363.1]), [-150e3, -100e3, -50e3, 0, 50e3, 100e3]);
  assert.deepEqual(axisTicks([4.1, -2.9]), [-4, -2, 0, 2, 4, 6]);
  for (const hi of [0.03, 0.7, 1, 9.99, 42, 1_001, 250_000, 7.3e8]) {
    for (const share of [0, 0.01, 0.4, 1, 3]) {
      const ticks = axisTicks([hi, -hi * share]);
      assert.ok(ticks.length >= 2 && ticks.length <= 6, `${hi} and ${-hi * share}: ${ticks}`);
      assert.ok(ticks.includes(0) && ticks[0] <= -hi * share && ticks.at(-1) >= hi, `${ticks} holds zero and the data`);
    }
  }
  assert.deepEqual(axisTicks([0, 0]), [0]);
});

test("axis labels keep one style per axis, with a true minus sign and the unit", () => {
  assert.deepEqual(axisLabels([-2e6, 0, 2.5e6]), ["−2M", "0", "2.5M"]);
  assert.deepEqual(axisLabels([-150e3, 0, 50e3]), ["−150K", "0", "50K"]);
  assert.deepEqual(axisLabels([-1000, -750, 0, 250]), ["−1,000", "−750", "0", "250"]);
  assert.deepEqual(axisLabels([-2.5, 0, 2.5], "%"), ["−2.5%", "0%", "2.5%"]);
});

test("labels never overlap and the last point always has one", () => {
  assert.deepEqual(labelledPoints(24, 690, 72), [0, 3, 6, 9, 12, 15, 18, 23]);
  assert.deepEqual(labelledPoints(24, 250, 64), [0, 6, 12, 23]);
  assert.deepEqual(labelledPoints(24, 170, 64), [0, 12, 23]);
  assert.deepEqual(labelledPoints(1, 170, 64), [0]);
  for (const count of [2, 6, 7, 12, 24, 36]) {
    for (const plot of [150, 250, 420, 690]) {
      const points = labelledPoints(count, plot, 64);
      assert.equal(points.at(-1), count - 1);
      points.slice(1).forEach((point, i) => assert.ok((point - points[i]) * (plot / (count - 1)) >= 64 - 1e-9, `${count} points on ${plot} px: ${points}`));
    }
  }
});
