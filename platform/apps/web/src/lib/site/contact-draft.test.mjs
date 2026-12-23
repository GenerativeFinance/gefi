import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTACT_DRAFT_COPY, CONTACT_EMAIL, contactDraftState } from "./contact-draft.ts";

// G01-S03: before sending, the form says whether it is ready, and never more.

test("required fields decide between empty and draft", () => {
  const ok = { name: "Priya Nair", email: "priya.nair@northwind.example", online: true };
  assert.equal(contactDraftState(ok), "draft");
  assert.equal(contactDraftState({ ...ok, name: "   " }), "empty");
  assert.equal(contactDraftState({ ...ok, email: "priya" }), "empty");
  assert.equal(contactDraftState({ ...ok, email: " priya.nair@northwind.example " }), "draft");
  assert.equal(contactDraftState({ name: "", email: "", online: true }), "empty");
});

test("offline overrides both", () => {
  assert.equal(contactDraftState({ name: "Priya Nair", email: "priya.nair@northwind.example", online: false }), "offline");
  assert.equal(contactDraftState({ name: "", email: "", online: false }), "offline");
});

test("the email rule matches the server action", () => {
  assert.equal(CONTACT_EMAIL.source, "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
});

test("copy never claims a booking, a reply time or granted access", () => {
  for (const { heading, message } of Object.values(CONTACT_DRAFT_COPY)) {
    const text = `${heading} ${message}`;
    assert.doesNotMatch(text, /\b(booked|granted|accepted|we will reply|reply within)\b/i);
    assert.doesNotMatch(text, /\d/);
  }
  assert.match(CONTACT_DRAFT_COPY.draft.heading, /not sent/);
});
