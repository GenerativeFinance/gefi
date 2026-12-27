import assert from "node:assert/strict";
import test from "node:test";
import { hasUnsentText, markSent, textIn } from "./cash-unsent-text.ts";

const field = (name, value, type = "text") => ({ name, value, type });

test("only typed text counts, not spaces, choices or buttons", () => {
  assert.equal(hasUnsentText([]), false);
  assert.equal(hasUnsentText([{ elements: [field("reason", "  "), field("decision", "approve", "radio"), field("key", "monthly_payments", "select-one"), field("", "x", "submit")] }]), false);
  assert.equal(hasUnsentText([{ elements: [field("reason", "")] }, { elements: [field("source", "Board plan")] }]), true);
  assert.equal(hasUnsentText([{ elements: [field("note", "x", "textarea")] }]), true);
});

test("confirming one form clears that form only, until it is edited again", () => {
  const proposal = { elements: [field("value", "2500.00"), field("source", "Plan")] };
  const request = { elements: [field("reason", "Board check")] };
  const submitted = textIn(proposal);
  markSent(proposal, submitted);
  assert.equal(hasUnsentText([proposal]), false);
  assert.equal(hasUnsentText([proposal, request]), true);
  proposal.elements[1].value = "Plan v2";
  assert.equal(hasUnsentText([proposal]), true);
});

test("text edited while the request was in flight stays unsent", () => {
  const form = { elements: [field("reason", "First")] };
  const submitted = textIn(form);
  form.elements[0].value = "First, then more";
  markSent(form, submitted);
  assert.equal(hasUnsentText([form]), true);
});
