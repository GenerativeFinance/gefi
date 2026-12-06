import { test } from "node:test";
import assert from "node:assert/strict";
import { LEARNING_DOCS, LEARNING_EVENTS, searchLearningDocs, learningEventState, learningEventTime } from "./learning-content.ts";

test("documentation search matches all terms across real reading content and recovers from empty results", () => {
  const before = structuredClone(LEARNING_DOCS);
  assert.deepEqual(searchLearningDocs("   "), LEARNING_DOCS);
  assert.deepEqual(searchLearningDocs("  CASH  pending ").map(d => d.id), ["cash-review"]);
  assert.deepEqual(searchLearningDocs("nonesuch guide 9182"), []);
  assert.deepEqual(searchLearningDocs(""), LEARNING_DOCS);
  assert.deepEqual(LEARNING_DOCS, before);
});
test("event state respects UTC boundaries, historical schedules and explicit cancellation/recording limits", () => {
  const event = LEARNING_EVENTS[0];
  assert.equal(learningEventState(event, Date.parse(event.startsAt) - 1), "Upcoming · example");
  assert.equal(learningEventState(event, Date.parse(event.startsAt)), "In progress · example");
  assert.equal(learningEventState(event, Date.parse(event.endsAt)), "Registration closed");
  assert.equal(learningEventState(LEARNING_EVENTS[1], Date.parse("2026-12-06T00:00:00Z")), "Registration closed");
  assert.equal(learningEventState(LEARNING_EVENTS[2], 0), "Cancelled");
  assert.equal(learningEventState(LEARNING_EVENTS[3], Date.now()), "Recording unavailable");
  assert.equal(learningEventState(event, NaN), "Schedule unavailable");
  assert.equal(learningEventState({ ...event, endsAt: event.startsAt }, Date.now()), "Schedule unavailable");
});
test("displaying user zones preserves the instant across day rollover and DST", () => {
  const instant = "2026-12-10T15:00:00Z";
  assert.match(learningEventTime(instant, "UTC"), /15:00/);
  assert.match(learningEventTime(instant, "Europe/Zurich"), /16:00/);
  assert.match(learningEventTime(instant, "America/New_York"), /10:00/);
  assert.match(learningEventTime(instant, "Asia/Tokyo"), /11 Dec 2026, 00:00/);
  assert.match(learningEventTime("2026-03-29T00:30:00Z", "Europe/Zurich"), /01:30/);
  assert.match(learningEventTime("2026-03-29T01:30:00Z", "Europe/Zurich"), /03:30/);
  assert.throws(() => learningEventTime(instant, "not/a-zone"), RangeError);
});
