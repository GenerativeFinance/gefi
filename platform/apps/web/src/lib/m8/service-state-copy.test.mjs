import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { NO_ANSWER, SIGNED_OUT, SIGN_IN_OPTIONS, serviceAnswer } from "./service-state-copy.ts";

test("the two states are told apart in plain words, without a code or a builder's word", () => {
  const words = [...Object.values(SIGNED_OUT), ...Object.values(NO_ANSWER)];
  assert.equal(new Set(words).size, 5);
  for (const sentence of words) assert.doesNotMatch(sentence, /HTTP|\b\d{3}\b|_|\bAPI\b|browser session|deployment|owner/i, sentence);
  assert.match(SIGNED_OUT.text, /sign in/);
  assert.doesNotMatch(NO_ANSWER.text, /sign in|refused|not found/i);
  // An error is an answer too, so the sentence may not say that none came.
  assert.doesNotMatch(NO_ANSWER.text, /did not answer/);
  // Only the sentence for reads may claim that nothing was changed.
  assert.equal(NO_ANSWER.readText, `${NO_ANSWER.text} Nothing was changed.`);
  assert.doesNotMatch(NO_ANSWER.title + NO_ANSWER.text, /chang/i);
});

test("the next step for a signed-out reader is a page of this app", () => {
  assert.ok(existsSync(new URL(`../../app/(services)${SIGN_IN_OPTIONS.href}/page.tsx`, import.meta.url)));
});

test("the answer for closed details keeps the exact status and code, and says when nothing arrived", () => {
  assert.equal(serviceAnswer(403, "permission_denied"), "HTTP 403 · permission_denied");
  assert.equal(serviceAnswer(503), "HTTP 503");
  assert.equal(serviceAnswer(null), "No answer received");
  assert.equal(serviceAnswer(0, "control_api_unavailable"), "No answer received · control_api_unavailable");
});
