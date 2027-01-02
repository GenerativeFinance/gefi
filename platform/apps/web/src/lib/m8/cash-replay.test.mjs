import assert from "node:assert/strict";
import test from "node:test";
import { historicalErrorText, interpretReplay, reasonText, replayCall, replayErrorText, replayView } from "./cash-replay.ts";

const A = "a".repeat(64);
const B = "b".repeat(64);
const view = (replay, completedAt = "2026-12-07T12:00:00.000Z") => replayView.parse({
  replay: { mode: "exact_replay", status: "passed", requestAttemptId: "r1", originalReceiptId: "o1", originalAttemptId: "a0",
    newAttemptId: "a1", manifestId: "m", engineDigest: null, inputMatch: true, outputMatch: true, outputDigest: A,
    reason: "exact_output_digest_match", limitations: ["Replay measures computation and output equality only."], ...replay },
  attempt: { id: "a1", runId: "run", manifestId: "m", parentAttemptId: "a0", createdAt: "x" },
  output: null,
  completedAt,
});

test("reproduced only when the owner passes AND the digest equals the browser-verified receipt", () => {
  assert.equal(interpretReplay(view({}), A).kind, "reproduced");
  const unconfirmed = interpretReplay(view({}), B);
  assert.equal(unconfirmed.kind, "integrity");
  assert.match(unconfirmed.detail, /unconfirmed/);
  assert.equal(interpretReplay(view({ outputMatch: null }), A).kind, "integrity");
  assert.equal(interpretReplay(view({ mode: "approximate_rerun" }), A).kind, "integrity");
});

test("in-progress, blocked, failed, mismatched and re-run receipts never read as reproduced", () => {
  assert.equal(interpretReplay(view({ status: "inconclusive", reason: "execution_in_progress", outputMatch: null, outputDigest: null }, null), A).kind, "in_progress");
  const blocked = interpretReplay(view({ status: "blocked", reason: "exact_engine_environment_or_determinism_unavailable", outputMatch: null, outputDigest: null }), A);
  assert.equal(blocked.kind, "blocked");
  assert.match(blocked.title, /nothing was executed/);
  assert.equal(interpretReplay(view({ status: "failed", reason: "output_digest_mismatch", outputMatch: false, outputDigest: B }), A).kind, "not_reproduced");
  assert.equal(interpretReplay(view({ status: "failed", reason: "runner_or_output_admission_failed", outputMatch: null, outputDigest: null }), A).kind, "failed");
  const rerun = interpretReplay(view({ mode: "approximate_rerun", status: "inconclusive", reason: "new_attempt_no_exact_reproduction_claim", outputMatch: null, outputDigest: B }), A);
  assert.equal(rerun.kind, "rerun_recorded");
  assert.match(rerun.title, /not a reproduction claim/);
});

test("unknown reasons are shown verbatim rather than guessed", () => {
  assert.match(reasonText("accounts_cannot_be_reconciled"), /two documents give it differently/);
  assert.match(reasonText("blocked_entry_funding"), /does not equal the price/);
  assert.match(reasonText("blocked_debt_funding"), /cannot pay its loans/);
  assert.match(reasonText("no_sample_has_a_reliable_book"), /could the order book be trusted/);
  assert.match(reasonText("no_topic_could_be_judged"), /enough evidence and scores/);
  assert.match(reasonText("an_accident_year_has_no_result"), /so there is no total/);
  assert.match(reasonText("every_round_trip_has_an_old_price"), /older than your limit/);
  assert.match(reasonText("no_company_could_be_ranked"), /neither made a ranking/);
  assert.match(reasonText("no_portfolio_was_formed"), /nothing was bought or sold/);
  assert.match(reasonText("abstained_insufficient_data"), /No day of a test period has a signal/);
  assert.match(reasonText("unavailable_no_resolved_bars"), /enough days before and after it/);
  assert.match(reasonText("no_week_with_enough_coverage"), /saw too few ships in every requested week/);
  assert.match(reasonText("no_section_could_be_read"), /reason for each section/);
  assert.match(reasonText("documents_need_review"), /A person must read them first/);
  assert.match(reasonText("route_search_stopped_early"), /a better route may exist/);
  assert.equal(reasonText("something_new"), "The owner reported “something_new”.");
});

test("errors without a receipt: lost answers retry with the same key; refusals do not", () => {
  assert.equal(replayErrorText(0, "control_api_unavailable").retrySameKey, true);
  assert.match(replayErrorText(0, "control_api_unavailable").detail, /cannot start a second replay/);
  assert.equal(replayErrorText(403, "forbidden").retrySameKey, false);
  assert.match(replayErrorText(403, "forbidden").detail, /Nothing was executed/);
  assert.equal(replayErrorText(400, "idempotency_conflict").retrySameKey, false);
  assert.doesNotMatch(historicalErrorText(403, "forbidden").title, /replay/i);
});

test("replayCall keeps receipts on 202/422/503, rejects other statuses and malformed bodies", async () => {
  const original = globalThis.fetch;
  const respond = (status, body) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };
  const body = JSON.parse(JSON.stringify(view({ status: "blocked", reason: "x", outputMatch: null, outputDigest: null })));
  try {
    for (const status of [200, 202, 422, 503]) {
      respond(status, body);
      const r = await replayCall("/x");
      assert.ok(r.ok, `status ${status}`);
      assert.equal(r.status, status);
    }
    respond(403, { error: "forbidden" });
    assert.deepEqual(await replayCall("/x"), { ok: false, status: 403, error: "forbidden" });
    respond(503, { error: "service_unavailable" });
    assert.deepEqual(await replayCall("/x"), { ok: false, status: 502, error: "unexpected_response_shape" });
    globalThis.fetch = async () => { throw new TypeError("network"); };
    assert.deepEqual(await replayCall("/x"), { ok: false, status: 0, error: "control_api_unavailable" });
  } finally {
    globalThis.fetch = original;
  }
});
