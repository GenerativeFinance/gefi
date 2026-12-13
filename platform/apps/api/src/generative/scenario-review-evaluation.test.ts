import { expect, it } from "vitest";
import { runNarrativeReviewEvaluation } from "./scenario-review-evaluation.fixture.js";

it("scores the five source-linked reviewer cases in each existing register", async () => {
  const { report, reviewerPacket } = await runNarrativeReviewEvaluation();
  expect(report.cases).toHaveLength(15);
  expect(report.cases.flatMap(({ id, register, checks }) => checks.filter(check => !check.passed)
    .map(check => ({ case: id, register, ...check })))).toEqual([]);
  expect(report).toMatchObject({ status: "passed", providerEvaluation: "not_run", humanReviewerEvaluation: "not_run" });
  for (const [register, dimensions] of Object.entries(report.byRegister)) {
    expect(dimensions, register).toEqual({
      grounding: { passed: 8, total: 8 }, value_and_unit: { passed: 18, total: 18 }, direction: { passed: 7, total: 7 },
      warning: { passed: 8, total: 8 }, causality: { passed: 4, total: 4 }, refusal: { passed: 4, total: 4 },
      rubric: { passed: 5, total: 5 },
    });
  }
  expect(reviewerPacket.cases.filter(item => item.retainedDraft)).toHaveLength(6);
  expect(reviewerPacket.cases.filter(item => !item.retainedDraft)).toHaveLength(9);
  expect(reviewerPacket.sourceCards.filter(item => item.id === "R04").map(item => ({
    status: item.sources[0].scenario.status, exposesPreliminaryValues: "results" in item.sources[0].scenario,
  }))).toEqual(Array.from({ length: 3 }, () => ({ status: "incomplete", exposesPreliminaryValues: false })));
  expect(reviewerPacket.cases.every(item => !("sources" in item))).toBe(true);
  expect(JSON.stringify(reviewerPacket)).not.toContain('"answerKeys"');
});
