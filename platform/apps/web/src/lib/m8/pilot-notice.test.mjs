import assert from "node:assert/strict";
import test from "node:test";
import { NOTICE_TEXT, acceptsPerSave, entryVisible, noticeState, PILOT_ENTRY_KEYS, PILOT_NOTICE, PROTOTYPE_LABEL, prototypeLabel, showsNotice } from "../pilot-notice.ts";
import { DESTINATIONS, NAV, SEARCH_PAGES, navigationFor, pilotKeyFor, searchDestinations } from "./navigation.ts";

test("the notice text is the one #1293 specifies, with a version", () => {
  assert.equal(PILOT_NOTICE.text, "Synthetic data only. Do not enter real company figures.");
  assert.match(PILOT_NOTICE.version, /^pilot-notice-[1-9][0-9]*$/);
  assert.equal(PROTOTYPE_LABEL, "Prototype");
});

test("every pilot key is a real navigation entry, and staging keeps Projects, the round pack, run records, and review and export", () => {
  const keys = new Set(SEARCH_PAGES.map((item) => item.key));
  for (const key of PILOT_ENTRY_KEYS) assert.ok(keys.has(key), `${key} is not a navigation entry`);
  assert.deepEqual([...PILOT_ENTRY_KEYS].sort(), ["evidence-review", "projects", "round-pack", "run-record"]);
});

test("demo and production keep every entry; staging keeps only the pilot entries", () => {
  for (const item of SEARCH_PAGES) {
    assert.equal(entryVisible("demo", item.key), true, item.key);
    assert.equal(entryVisible("production", item.key), true, item.key);
    assert.equal(entryVisible("staging", item.key), PILOT_ENTRY_KEYS.includes(item.key), item.key);
  }
  assert.equal(SEARCH_PAGES.filter((item) => entryVisible("staging", item.key)).length, PILOT_ENTRY_KEYS.length);
});

test("only staging labels non-pilot pages as prototypes and prints the notice", () => {
  assert.equal(prototypeLabel("staging", "market"), PROTOTYPE_LABEL);
  assert.equal(prototypeLabel("staging", null), PROTOTYPE_LABEL);
  assert.equal(prototypeLabel("staging", "projects"), null);
  assert.equal(prototypeLabel("demo", "market"), null);
  assert.equal(prototypeLabel("production", null), null);
  assert.deepEqual(["demo", "staging", "production"].map(showsNotice), [false, true, false]);
});

test("the visibility of every navigation entry in each mode", () => {
  assert.equal(navigationFor("demo").groups, NAV);
  assert.equal(navigationFor("production").pages, SEARCH_PAGES);
  const { groups, pages } = navigationFor("staging");
  assert.deepEqual(groups.map((group) => [group.group, group.items.map((item) => [item.label, item.href])]), [["Pilot", [
    ["Projects", "/workspace/access"], ["Venture round pack", "/venture-round-pack"], ["Run record", "/workspace/runs"], ["Evidence review", "/reviews/bundle"]]]]);
  const hidden = SEARCH_PAGES.filter((item) => !pages.some((page) => page.key === item.key)).map((item) => item.key);
  assert.deepEqual(hidden, ["home", "authorized-models", "model-uses", "dataset-uploads", "dataset-runs", "project-backtests", "authorized-cash", "project-jobs", "institutional-reports",
    "funding-applications", "controls", "organisation-people", "access-changes", "activity", "audit-exports", "ai-tokens", "data", "conn", "provider-proposals", "rights", "connector-recovery",
    "registry", "builder", "scenario", "eval", "market", "review", "cases", "evidence", "portfolio", "reports", "collab", "funding", "learn", "admin", "fed", "deploy", "jobs", "monitor"]);
  // Search cannot find what the sidebar hides.
  for (const word of ["marketplace", "federations", "admin", "models"]) assert.deepEqual(searchDestinations(word, pages), [], word);
  assert.deepEqual(searchDestinations("review", pages).map((item) => item.href), ["/reviews/bundle"]);
  assert.ok(DESTINATIONS.length > groups[0].items.length);
});

test("an address is a pilot page or a prototype, and never a pilot page by its beginning", () => {
  assert.equal(pilotKeyFor("/venture-round-pack"), "round-pack");
  assert.equal(pilotKeyFor("/workspace/access/sign-in"), "projects");
  for (const path of ["/", "/reviews", "/workspace", "/workspace/runs/x", "/venture-round-pack-2", "/admin"]) assert.equal(pilotKeyFor(path), null, path);
});

test("My workspace is told that each save asks again, and no other page is", () => {
  assert.equal(acceptsPerSave("/workspace/personal"), true);
  for (const path of ["/workspace/personal-2", "/workspace/access", "/venture-round-pack", "/"]) assert.equal(acceptsPerSave(path), false, path);
  assert.doesNotMatch(NOTICE_TEXT["per-save"], /sign in/i);
});

test("only the API's own record of this exact text counts as accepted", () => {
  const answer = (acknowledgedVersion, version = PILOT_NOTICE.version) => ({ notice: { version, acknowledgedVersion } });
  assert.equal(noticeState(200, answer(PILOT_NOTICE.version)), "accepted");
  assert.equal(noticeState(201, answer(PILOT_NOTICE.version)), "accepted");
  assert.equal(noticeState(200, answer(null)), "needed");
  assert.equal(noticeState(200, answer("pilot-notice-0")), "sign-in-again");
  assert.equal(noticeState(200, answer("pilot-notice-2", "pilot-notice-2")), "reload");
  assert.equal(noticeState(409, { error: "pilot_notice_version_changed" }), "reload");
  assert.equal(noticeState(409, { error: "pilot_notice_sign_in_again" }), "sign-in-again");
  assert.equal(noticeState(401, { error: "session_revoked" }), "signed-out");
  for (const [status, body] of [[200, null], [200, {}], [503, null], [500, answer(PILOT_NOTICE.version)], [409, {}]]) assert.equal(noticeState(status, body), "unavailable");
});
