import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { LEARNING_DOCS, LEARNING_EVENTS, PUBLISHED_METHODS, searchLearningDocs, searchPublishedMethods, searchTerms, learningEventState, learningEventTime } from "./learning-content.ts";

test("documentation search matches all terms across real reading content and recovers from empty results", () => {
  const before = structuredClone(LEARNING_DOCS);
  assert.deepEqual(searchLearningDocs("   "), LEARNING_DOCS);
  assert.deepEqual(searchLearningDocs("  CASH  pending ").map(d => d.id), ["cash-review"]);
  assert.deepEqual(searchLearningDocs("nonesuch guide 9182"), []);
  assert.deepEqual(searchLearningDocs(""), LEARNING_DOCS);
  assert.deepEqual(LEARNING_DOCS, before);
});
test("questions about cash turning negative find the runway method and the runway reference first", () => {
  for (const query of ["cash turns negative", "When did cash first turn negative", "when does cash run out", "shortfall", "first shortfall", "negative cash", "When did cash first turn negative?", "“shortfall”"]) {
    assert.deepEqual(searchPublishedMethods(query).map(m => m.href), ["/resources/methods/runway-calculation"], query);
    assert.equal(searchLearningDocs(query)[0]?.id, "runway", query);
  }
});
test("search words drop only the punctuation around them", () => {
  assert.deepEqual(searchTerms(" Is 12-month MDL-0007 v1.3, (runway)? "), ["is", "12-month", "mdl-0007", "v1.3", "runway"]);
  assert.deepEqual(searchTerms(" "), []);
  assert.deepEqual(searchPublishedMethods("???"), [], "punctuation alone does not list everything");
});
test("every published method page is searchable under its own title", () => {
  const root = new URL("../../app/(public)/resources/methods/", import.meta.url);
  const pages = readdirSync(root).filter(name => existsSync(new URL(`${name}/page.tsx`, root)));
  assert.deepEqual(PUBLISHED_METHODS.map(m => m.href).sort(), pages.map(name => `/resources/methods/${name}`).sort());
  for (const method of PUBLISHED_METHODS) {
    const source = readFileSync(new URL(`${method.href.split("/").at(-1)}/page.tsx`, root), "utf8");
    const h1 = source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replaceAll("&amp;", "&").replace(/\s+/g, " ").trim();
    assert.equal(method.title, h1);
    assert.ok(searchPublishedMethods(method.title).includes(method));
  }
  assert.deepEqual(searchPublishedMethods(" "), PUBLISHED_METHODS);
  assert.deepEqual(searchPublishedMethods("GF-M06").map(m => m.href), ["/resources/methods/credit-oracle"]);
  assert.deepEqual(searchPublishedMethods("nonesuch guide 9182"), []);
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
