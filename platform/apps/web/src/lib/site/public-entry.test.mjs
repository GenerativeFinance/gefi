import { test } from "node:test";
import assert from "node:assert/strict";
import { ENTRY_CARDS, ENTRY_STATE_COPY, SIGN_IN_PLACES, entryHeaderLink, entryState } from "./public-entry.ts";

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

test("the header leads to the sign-in page; a current or ended organization session keeps its own link", () => {
  for (const state of ["firstvisit", "offline", "unchecked"]) {
    assert.deepEqual(entryHeaderLink(state), { href: "/sign-in", label: "Sign in", short: "Sign in" });
  }
  assert.deepEqual(entryHeaderLink("returned"), { href: "/workspace/access", label: "Open your workspace", short: "Workspace" });
  assert.deepEqual(entryHeaderLink("expired"), { href: "/workspace/access", label: "Go to organization entry", short: "Organization entry" });
  for (const state of ["firstvisit", "returned", "expired", "offline", "unchecked"]) {
    const link = entryHeaderLink(state);
    // The short desktop text is part of the accessible name (label in name).
    assert.ok(link.label.toLowerCase().includes(link.short.toLowerCase()), `${state}: "${link.short}" in "${link.label}"`);
  }
});

test("five entry cards, each with one action and what it needs and keeps", () => {
  assert.deepEqual(ENTRY_CARDS.map((c) => c.label), ["Available now", "Fictional records", "My workspace · Only you", "Needs access", "Contact form"]);
  assert.deepEqual(ENTRY_CARDS.map((c) => c.action.href),
    ["/explore/models/cash-flow-runway#try", "/home", "/sign-in?next=/workspace/personal", "/workspace/access", "/contact?topic=access"]);
  for (const card of ENTRY_CARDS) {
    assert.ok(card.needs.length > 5 && card.keeps.length > 5, card.id);
    assert.equal(typeof card.action.label, "string");
  }
});

test("the My workspace card stays true where it is not offered, and asks for no real figures", () => {
  const card = ENTRY_CARDS.find((c) => c.id === "personal");
  assert.match(card.needs, /Google account, where this site offers My workspace\. If it does not yet, you are told so and nothing is saved/);
  assert.match(card.keeps, /^The runs and report drafts you choose to save\. Only you can open them\. Synthetic data only for now: no real company figures$/);
});

test("the two sign-in places keep their limits: private to one person, synthetic data only, access by the organization", () => {
  assert.equal(SIGN_IN_PLACES.personal.heading, "My workspace · Only you");
  assert.match(SIGN_IN_PLACES.personal.text, /^Where this site offers it, /);
  assert.ok(SIGN_IN_PLACES.personal.text.endsWith("Synthetic data only. Do not enter real company figures."));
  assert.match(SIGN_IN_PLACES.organization.text, /Your organization decides who can open each one\./);
});

test("state copy is product copy with the spec's actions", () => {
  // The check reads organization access only: a person signed in to My workspace gets the same answer.
  assert.equal(ENTRY_STATE_COPY.firstvisit.heading, "You are not signed in to an organization");
  assert.equal(ENTRY_STATE_COPY.returned.announce, "Session current. Open your workspace is available.");
  assert.equal(ENTRY_STATE_COPY.offline.announce, "You are offline");
  assert.equal(ENTRY_STATE_COPY.expired.action.label, "Go to organization entry");
  const text = JSON.stringify([ENTRY_CARDS, ENTRY_STATE_COPY]);
  assert.doesNotMatch(text, /OBSERVED|PROPOSED|proposed|#\d{2,}|G01-/);
  assert.doesNotMatch(text, /\d+\s*(?:working\s+)?(?:days?|hours?)/i, "no reply time is promised");
  assert.doesNotMatch(text, /@/, "no identity or address");
});
