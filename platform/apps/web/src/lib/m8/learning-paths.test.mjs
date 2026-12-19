import assert from "node:assert/strict";
import test from "node:test";
import { EXAMPLE_MARKS, LEARNING_PATHS, pathProgress, stepScope, stepTitle } from "./learning-paths.ts";

test("paths are built only from existing guides and references", () => {
  for (const path of LEARNING_PATHS)
    for (const step of path.steps) assert.notEqual(stepTitle(step), step.id, `${path.id} names unknown content ${step.id}`);
  assert.deepEqual(LEARNING_PATHS.map((p) => p.steps.length), [3, 2]);
  const titles = LEARNING_PATHS.flatMap((p) => p.steps.map(stepTitle)).join(" ");
  assert.doesNotMatch(titles, /federation|FZKML|sharing/i, "no path names a data-sharing method");
});

test("the example marks give 2 of 3 on LP-01 (67%), 0 of 2 on LP-02, 2 of 5 overall and resume at LP-01 step 3", () => {
  const p = pathProgress(EXAMPLE_MARKS.map(stepScope));
  assert.equal(p.paths[0].marked, 2);
  assert.equal(p.paths[0].share, 67);
  assert.equal(p.paths[0].status, "2 of 3 marked · 67%");
  assert.equal(p.paths[1].status, "Not started · 0 of 2");
  assert.equal(p.marked, 2);
  assert.equal(p.total, 5);
  assert.equal(p.share, 40);
  assert.equal(p.started, 1);
  assert.deepEqual(p.resume, { path: "LP-01", step: 3, of: 3, title: "Distinguish scenarios, generated paths and forecasts", href: "/learn?doc=scenarios#learning-reference-heading" });
});

test("after a reload nothing is marked and no history is invented", () => {
  const p = pathProgress([]);
  assert.equal(p.marked, 0);
  assert.equal(p.started, 0);
  assert.equal(p.resume.path, "LP-01");
  assert.equal(p.resume.step, 1);
});

test("resume follows the path marked most recently; a fully marked path reads Path read", () => {
  const p = pathProgress(["runway", "doc:cash-review"]);
  assert.equal(p.resume.path, "LP-02");
  assert.equal(p.resume.step, 2);
  const all = pathProgress(["doc:cash-review", "doc:release"]);
  assert.equal(all.paths[1].status, "Path read");
  assert.equal(all.resume.path, "LP-01");
  const unrelated = pathProgress(["metadata", "doc:data"]);
  assert.equal(unrelated.marked, 0, "markers outside the paths are not counted");
});
