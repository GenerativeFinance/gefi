import assert from "node:assert/strict";
import test from "node:test";
import {
  missingInputs, queueClaims, screening, screeningHref, screeningSelection, stateCounts, STATES,
} from "./claim-screening.ts";

test("every retained claim has exactly one screening state and automated denial is unsupported", () => {
  assert.deepEqual(stateCounts(), { screening_unavailable: 6, referred: 29, no_rule_triggered: 19 });
  assert.equal(screening.dataKind, "synthetic_development");
  assert.equal(screening.rule.automatedDenial, "not_supported");
});

test("a claim that could not be screened never reads as clear and has a manual-review recovery", () => {
  const unavailable = queueClaims("unavailable");
  assert.equal(unavailable.length, 6);
  for (const claim of unavailable) {
    assert.equal(claim.state, "screening_unavailable");
    assert.deepEqual(missingInputs(claim), ["perceptual hash", "capture metadata (EXIF)"]);
    assert.deepEqual(claim.detectedPairs, []);
  }
  const state = STATES.screening_unavailable;
  assert.match(state.heading, /not cleared/);
  assert.match(state.recovery, /manual image review/);
  assert.match(state.recovery, /no adverse inference/i);
  assert.match(STATES.no_rule_triggered.heading, /not a clearance/);
  assert.match(STATES.referred.heading, /not a fraud finding/);
});

test("the all-claims queue lists unavailable claims first and every claim once", () => {
  const all = queueClaims("all");
  assert.equal(all.length, 54);
  assert.equal(new Set(all.map(claim => claim.claimId)).size, 54);
  assert.deepEqual(all.slice(0, 6).map(claim => claim.state), Array(6).fill("screening_unavailable"));
  assert.ok(queueClaims("no_rule").every(claim => missingInputs(claim).length === 0));
});

test("selection resolves claims, queues and demo perspectives, and refuses unknown ones", () => {
  assert.deepEqual(screeningSelection(undefined, undefined, undefined), { kind: "index", perspective: "reviewer", queue: "all" });
  const chosen = screeningSelection("DV2.claim.missing_hash_copy", "unavailable", "viewer");
  assert.equal(chosen.kind, "claim");
  assert.equal(chosen.claim.state, "screening_unavailable");
  assert.equal(chosen.perspective, "viewer");
  const unknownAs = screeningSelection("DV2.claim.missing_hash_copy", undefined, "admin");
  assert.equal(unknownAs.kind, "unavailable");
  assert.equal(unknownAs.perspective, "viewer");
  assert.equal(screeningSelection(undefined, "cleared", undefined).kind, "unavailable");
  assert.equal(screeningSelection("missing", undefined, undefined).kind, "unavailable");
  assert.equal(screeningSelection(["a", "b"], undefined, undefined).kind, "unavailable");
});

test("links keep queue and perspective and omit defaults", () => {
  assert.equal(screeningHref(null, "all", "reviewer"), "/models/claim-fraud-vision/screening");
  assert.equal(screeningHref("DV0.claim.missing_hash_copy", "unavailable", "viewer"),
    "/models/claim-fraud-vision/screening?claim=DV0.claim.missing_hash_copy&queue=unavailable&as=viewer");
});
