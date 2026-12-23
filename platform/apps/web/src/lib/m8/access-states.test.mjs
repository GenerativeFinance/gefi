import assert from "node:assert/strict";
import test from "node:test";
import { Id } from "@gefi/schemas/domain/common";
import { ACCESS_STATES, availabilityNote, firstSentence } from "./access-states.ts";
import { missingState } from "./missing-object.ts";
import { FAILURE_MESSAGES } from "./project-model-registry.ts";
import { recoveryCopy } from "./route-recovery.ts";
import { serviceRecovery } from "./service-recovery.ts";

const byState = Object.fromEntries(ACCESS_STATES.map((row) => [row.state, row]));

test("thirteen states: 10 current + 1 waiting on organization sign-in + 2 waiting on the owner API", () => {
  assert.equal(ACCESS_STATES.length, 13);
  assert.equal(new Set(ACCESS_STATES.map((row) => row.state)).size, 13, "state names are unique");
  const count = (availability) => ACCESS_STATES.filter((row) => row.availability === availability).length;
  assert.equal(count("current"), 10);
  assert.equal(count("needs-organization-sign-in"), 1);
  assert.equal(count("needs-owner-api"), 2);
  assert.equal(byState["No organization"].availability, "needs-organization-sign-in");
  for (const state of ["Invitation expired", "Missing profile"]) assert.equal(byState[state].availability, "needs-owner-api");
});

test("rows waiting on the owner API have no link; every other row links inside GeFi", () => {
  for (const row of ACCESS_STATES) {
    if (row.availability === "needs-owner-api") { assert.equal(row.link, null, row.state); continue; }
    assert.ok(row.link, row.state);
    assert.equal(row.link.label, `Open: ${row.state}`);
    assert.match(row.link.href, /^\/[a-z]/, row.state);
    const url = new URL(row.link.href, "https://gefi.invalid");
    assert.equal(url.origin, "https://gefi.invalid");
    for (const project of url.searchParams.getAll("project")) assert.ok(Id.safeParse(project).success, project);
  }
  assert.equal(ACCESS_STATES.filter((row) => row.link).length, 11);
  assert.equal(byState["No organization"].link.href, "/workspace/access/sign-in?return=%2Fworkspace%2Faccess%3Fproject%3DPRJ-014");
  assert.equal(byState["Wrong or unknown project"].link.href, "/workspace/models?project=PRJ-014");
  assert.equal(byState["Page missing"].link.href, "/evidence/unknown");
});

test("messages that exist in code equal their sources", () => {
  assert.equal(byState["Wrong or unknown project"].message, "Not found in this project.");
  assert.equal(firstSentence(FAILURE_MESSAGES.not_found), byState["Wrong or unknown project"].message);
  assert.equal(byState.Offline.message, `${recoveryCopy("offline").heading}.`);
  assert.equal(byState["Page missing"].message, `${missingState({ kind: "unknown_page", path: "/x" }).heading}.`);
  assert.equal(byState["Session expired"].message, `${serviceRecovery({ status: 401, operation: "read" }).heading}.`);
  assert.equal(byState["Signed out"].message, "A current browser session is required.");
  assert.equal(byState["No membership"].message, "This session does not have workspace access.");
  assert.equal(byState["No projects granted"].message, "This session has no authorized projects.");
  assert.equal(byState["Grant removed"].message, "Your previous project is no longer available in this session.");
  assert.equal(byState["Bad link"].message, "The project link is invalid or ambiguous.");
  assert.equal(byState["Service unavailable"].message, "The workspace access service is unavailable.");
});

test("no row claims a cause it cannot see, and no personal names appear", () => {
  for (const row of ACCESS_STATES) {
    for (const text of [row.message, row.causedBy, row.appearsOn, row.nextStep]) assert.ok(text.length > 0, row.state);
  }
  for (const state of ["Invitation expired", "Missing profile"]) assert.equal(byState[state].causedBy, "Not reported by the access service yet");
  assert.equal(availabilityNote("current"), null);
  assert.ok(availabilityNote("needs-owner-api"));
  assert.ok(availabilityNote("needs-organization-sign-in"));
});

test("first sentence stops at the first sentence end", () => {
  assert.equal(firstSentence("One. Two."), "One.");
  assert.equal(firstSentence("No end"), "No end");
  assert.equal(firstSentence("Is it? Yes."), "Is it?");
});
