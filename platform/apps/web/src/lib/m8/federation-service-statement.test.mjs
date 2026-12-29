import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PUBLIC_PRIVACY_CLAIM } from "@gefi/schemas";
import { OWNER_MINIMUM_GROUP, SERVICE_STATEMENT } from "./federation-service-statement.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the block prints the exported claim unchanged", () => {
  assert.equal(SERVICE_STATEMENT.claim, PUBLIC_PRIVACY_CLAIM);
  assert.equal(SERVICE_STATEMENT.heading, "What the service states today");
  // The claim is not retyped in the module or the page: both take it from the shared constant.
  assert.doesNotMatch(read("./federation-service-statement.ts"), /Ordinary private aggregation/);
  const page = read("../../app/(workspace)/federations/page.tsx");
  assert.doesNotMatch(page, /Ordinary private aggregation/);
  assert.match(page, /SERVICE_STATEMENT\.claim/);
});

test("the enforced minimum is about approved participants of one organization, never institutions", () => {
  assert.equal(SERVICE_STATEMENT.enforced.length, 2);
  assert.match(SERVICE_STATEMENT.enforced[0], /fewer than three approved participants/);
  assert.doesNotMatch(SERVICE_STATEMENT.enforced[0], /institution/);
  assert.match(SERVICE_STATEMENT.enforced[1], /one organization/);
  assert.match(SERVICE_STATEMENT.enforced[1], /does not accept a round between institutions/);
});

test("the owner's three-institution rule is a separate sentence that is not enforced and not reviewed", () => {
  assert.equal(SERVICE_STATEMENT.ownerDecision, OWNER_MINIMUM_GROUP);
  assert.match(OWNER_MINIMUM_GROUP, /25 Dec 2026/);
  assert.match(OWNER_MINIMUM_GROUP, /Legal counsel has not reviewed this/);
  assert.match(OWNER_MINIMUM_GROUP, /the product does not enforce it/);
  assert.ok(!SERVICE_STATEMENT.enforced.includes(OWNER_MINIMUM_GROUP));
});

test("the page's quorum stays example data, and the block names no method and no start", () => {
  assert.match(SERVICE_STATEMENT.pageLimits[0], /reads no round/);
  assert.match(SERVICE_STATEMENT.pageLimits[0], /quorum of 3 are example data/);
  const own = JSON.stringify({ ...SERVICE_STATEMENT, claim: "" });
  assert.doesNotMatch(own, /zero-knowledge|FZKML|proof|certif|complian/i);
  assert.doesNotMatch(own, /https?:|href/);
});

test("the merged API code still holds the two checks the sentences restate", () => {
  const api = read("../../../../api/src/index.ts");
  assert.match(api, /z\.array\(z\.string\(\)\.uuid\(\)\)\.min\(3\)\.max\(100\)\.safeParse\(body\.approvedParticipantIds\)/);
  assert.match(api, /invalid_approved_roster/);
  const contributions = read("../../../../api/src/contributions.ts");
  assert.match(contributions, /roster\.length<3/);
  assert.match(contributions, /p\.organizationId===organizationId/);
});
