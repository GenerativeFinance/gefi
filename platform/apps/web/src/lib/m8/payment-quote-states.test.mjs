import assert from "node:assert/strict";
import test from "node:test";
import { describeQuoteState, expiredHops, quoteStateSource, quoteStates, rejectionLabel, selectQuoteState } from "./payment-quote-states.ts";

const state = (id) => quoteStates.find((s) => s.id === id);

test("states are the retained synthetic decision cases pinned to the qualifying source", () => {
  assert.equal(quoteStateSource.revision, "b95e13346ea72ddfff326a00c03911298be273d8");
  assert.equal(quoteStateSource.modelVersion, "payment-quote-decision-1.0.0");
  assert.deepEqual(quoteStates.map((s) => s.caseId),
    ["stale-expired-fx", "quote-expiry-at-request", "all-routes-out", "truncated-no-survivor"]);
  for (const s of quoteStates) assert.equal(s.paymentInitiation, "not_supported_recommendation_only");
});

test("selection refuses unknown and repeated examples instead of mapping them", () => {
  assert.deepEqual(selectQuoteState(undefined), { kind: "none" });
  assert.equal(selectQuoteState("all-unavailable").kind, "state");
  assert.deepEqual(selectQuoteState("live"), { kind: "unknown", requested: "live" });
  assert.deepEqual(selectQuoteState(["expired-at-request", "all-unavailable"]),
    { kind: "unknown", requested: "expired-at-request,all-unavailable" });
});

test("an expired quote is excluded and never priced", () => {
  const fallback = describeQuoteState(state("expired-fallback"));
  assert.equal(fallback.heading, "Expired quote excluded");
  assert.equal(fallback.showsLandedAmount, true);
  assert.match(fallback.summary, /Route H1>H2 is shown\. Route D was excluded because its quote had expired/);
  assert.deepEqual(expiredHops(state("expired-fallback").rejectedRoutes[0]).map((h) => [h.quoteId, h.expiresAt]),
    [["QD", "2026-03-02T08:59:00Z"]]);

  const atRequest = describeQuoteState(state("expired-at-request"));
  assert.equal(atRequest.heading, "Quote expired");
  assert.equal(atRequest.outcome, "unavailable");
  assert.equal(atRequest.showsLandedAmount, false);
  assert.match(atRequest.recovery, /Request a new quote\. An expired quote is never reused or extended/);
  // Expiry equal to the request time is already expired.
  assert.equal(expiredHops(state("expired-at-request").rejectedRoutes[0])[0].expiresAt, state("expired-at-request").requestTime);
});

test("unavailable routes and truncated search are distinct outcomes without a landed amount", () => {
  const out = describeQuoteState(state("all-unavailable"));
  assert.equal(out.heading, "Route unavailable");
  assert.equal(out.showsLandedAmount, false);
  assert.match(out.recovery, /after the declared outage ends/);
  assert.equal(rejectionLabel("declared_outage"), "provider declared unavailable");

  const truncated = describeQuoteState(state("search-truncated"));
  assert.equal(truncated.outcome, "undetermined");
  assert.match(truncated.summary, /not a finding that no route exists/);
  assert.match(truncated.recovery, /wider search limit/);
});

test("an unsupported decision result is refused", () => {
  assert.throws(() => describeQuoteState({ ...state("all-unavailable"), result: "route_executed" }), /Unsupported quote decision result/);
});
