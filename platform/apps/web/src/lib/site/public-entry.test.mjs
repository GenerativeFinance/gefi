import { test } from "node:test";
import assert from "node:assert/strict";
import { ENTRY_CARDS, ENTRY_STATE_COPY, entryHeaderLink, entryState } from "./public-entry.ts";

// G01-S01: the public home says only what the access check's HTTP status supports.

test("access status maps to the entry state", () => {
  const cases = [
    [true, 200, false, "returned"],
    [true, 200, true, "returned"],
    [true, 401, false, "firstvisit"],
    [true, 401, true, "expired"],
    [true, 403, true, "unchecked"],
    [true, 403, false, "unchecked"],
    [true, 503, true, "unchecked"],
    [true, null, false, "unchecked"],
  ];
  for (const [online, accessStatus, hadSession, expected] of cases) {
    assert.equal(entryState({ online, accessStatus, hadSession }), expected, `${accessStatus} ${hadSession}`);
  }
  for (const status of [200, 401, 403, 503, null]) {
    for (const hadSession of [true, false]) {
      assert.equal(entryState({ online: false, accessStatus: status, hadSession }), "offline");
    }
  }
});

test("every header variant leads to organization entry", () => {
  assert.equal(entryHeaderLink("returned").label, "Open your workspace");
  assert.equal(entryHeaderLink("expired").label, "Go to organization entry");
  for (const state of ["firstvisit", "offline", "unchecked"]) assert.equal(entryHeaderLink(state).label, "Sign in through your organization");
  for (const state of ["firstvisit", "returned", "expired", "offline", "unchecked"]) {
    const link = entryHeaderLink(state);
    assert.equal(link.href, "/workspace/access");
    // The short desktop text is part of the accessible name (label in name).
    assert.ok(link.label.toLowerCase().includes(link.short.toLowerCase()), `${state}: "${link.short}" in "${link.label}"`);
  }
});

test("four entry cards, each with one action and what it needs and keeps", () => {
  assert.deepEqual(ENTRY_CARDS.map((c) => c.label), ["Available now", "Fictional records", "Needs access", "Contact form"]);
  assert.deepEqual(ENTRY_CARDS.map((c) => c.action.href), ["/explore/models/cash-flow-runway#try", "/home", "/workspace/access", "/contact?topic=access"]);
  for (const card of ENTRY_CARDS) {
    assert.ok(card.needs.length > 5 && card.keeps.length > 5, card.id);
    assert.equal(typeof card.action.label, "string");
  }
});

test("state copy is product copy with the spec's actions", () => {
  assert.equal(ENTRY_STATE_COPY.returned.announce, "Session current. Open your workspace is available.");
  assert.equal(ENTRY_STATE_COPY.offline.announce, "You are offline");
  assert.equal(ENTRY_STATE_COPY.expired.action.label, "Go to organization entry");
  const text = JSON.stringify([ENTRY_CARDS, ENTRY_STATE_COPY]);
  assert.doesNotMatch(text, /OBSERVED|PROPOSED|proposed|#\d{2,}|G01-/);
  assert.doesNotMatch(text, /\d+\s*(?:working\s+)?(?:days?|hours?)/i, "no reply time is promised");
  assert.doesNotMatch(text, /@/, "no identity or address");
});
