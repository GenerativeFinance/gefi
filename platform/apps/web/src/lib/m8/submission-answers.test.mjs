import assert from "node:assert/strict";
import test from "node:test";
import { SUBMISSION_ANSWERS, answerFor, answerHref, writeLabel } from "./submission-answers.ts";
import { BILLING_POLICY, READBACK_LINKS, WRITE_ACK, minuteLabel } from "./provider-sharing.ts";

test("exactly the eight repository refusal codes, plus an acknowledgement and three transport answers", () => {
  assert.equal(SUBMISSION_ANSWERS.length, 12);
  const codes = SUBMISSION_ANSWERS.filter((a) => a.code).map((a) => a.code);
  assert.deepEqual(new Set(codes), new Set([
    "dataset_provider_permission_required", "dataset_exists", "policy_version_must_increase", "snapshot_exists",
    "snapshot_binding_mismatch", "dataset_policy_integrity_failed", "dataset_snapshot_integrity_failed", "not_found",
  ]));
  assert.equal(codes.length, 8);
  const transport = SUBMISSION_ANSWERS.filter((a) => a.notServiceAnswer);
  assert.deepEqual(transport.map((a) => a.key), ["timeout", "session", "busy"]);
  for (const a of transport) assert.equal(a.code, null);
  for (const a of transport) assert.equal(writeLabel(a), "None · not judged");
});

test("each answer has one call to action, refusals are alerts and only no-answer leaves the outcome unknown", () => {
  for (const a of SUBMISSION_ANSWERS) {
    assert.ok(a.cta.label && a.cta.href.startsWith("/"), a.key);
    assert.equal(a.tone, a.key === "ack" ? "status" : "alert", a.key);
  }
  assert.deepEqual(SUBMISSION_ANSWERS.filter((a) => a.outcomeUnknown).map((a) => a.key), ["timeout"]);
});

test("the acknowledgement never says access was granted, and is labelled an example", () => {
  const ack = answerFor("ack");
  assert.match(ack.message, /No access has been granted\./);
  assert.doesNotMatch(ack.message, /(?<!No )access (was|has been) granted/i);
  assert.match(ack.message, /^Example answer/);
});

test("an unknown answer key has no fallback", () => {
  assert.equal(answerFor("granted"), null);
  assert.equal(answerFor(["ack"]), null);
  assert.equal(answerFor(undefined), null);
});

test("the readback and submission screens link to each other's matching examples", () => {
  assert.equal(READBACK_LINKS.binding, answerHref("binding"));
  assert.equal(answerFor("binding").cta.href, READBACK_LINKS.example("mismatch"));
  assert.equal(answerFor("timeout").cta.href, READBACK_LINKS.example("notfound"));
});

test("the acknowledgement names the same acknowledgement and terms as the readback", () => {
  const ack = answerFor("ack").message;
  assert.ok(ack.includes(`${WRITE_ACK.id}, recorded for`));
  assert.ok(ack.includes(minuteLabel(WRITE_ACK.at)));
  assert.ok(ack.includes(`${BILLING_POLICY.id} version ${BILLING_POLICY.version}`));
});
