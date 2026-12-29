import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTACT_DRAFT_COPY, contactDraftState } from "./contact-draft.ts";

// G01-S03: before sending, the form says whether it is ready, and never more.

test("required fields decide between empty and draft", () => {
  const ok = { topic: "access", name: "Priya Nair", email: "priya.nair@northwind.example", organisation: "", message: "" };
  assert.equal(contactDraftState(ok, true), "draft");
  assert.equal(contactDraftState({ ...ok, name: "   " }, true), "empty");
  assert.equal(contactDraftState({ ...ok, email: "priya" }, true), "empty");
  assert.equal(contactDraftState({ ...ok, email: " priya.nair@northwind.example " }, true), "draft");
  assert.equal(contactDraftState({ ...ok, name: "", email: "" }, true), "empty");
  // A message that is too long is not "ready to send".
  assert.equal(contactDraftState({ ...ok, message: "x".repeat(5001) }, true), "invalid");
});

test("offline overrides both", () => {
  assert.equal(contactDraftState({ topic: "access", name: "Priya Nair", email: "priya.nair@northwind.example", organisation: "", message: "" }, false), "offline");
  assert.equal(contactDraftState({ topic: "access", name: "", email: "", organisation: "", message: "" }, false), "offline");
});

test("copy never claims a booking, a reply time or granted access", () => {
  for (const { heading, message } of Object.values(CONTACT_DRAFT_COPY)) {
    const text = `${heading} ${message}`;
    assert.doesNotMatch(text, /\b(booked|granted|accepted|we will reply|reply within)\b/i);
    assert.doesNotMatch(text, /\d/);
  }
  assert.match(CONTACT_DRAFT_COPY.draft.heading, /not sent/);
});
