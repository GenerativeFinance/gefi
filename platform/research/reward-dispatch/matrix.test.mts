// #90 handoff case 8 against a stub rail that cannot move money. Synthetic decision ids, digests, recipients and
// FIXTURE-UNIT amounts only: no payment, rail, key, address or live data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DispatchReference, DispatchRefusal, FIXTURE_UNIT, ProcessCrash, ProcessLost, StubRail, type Gate, type Mutation } from "./reference.mts";

const gate = (change: Partial<Gate> = {}): Gate => ({ decisionId: "decision-1", recordDigest: "a".repeat(64), recipient: "fixture-recipient-1",
  amount: 100, unit: FIXTURE_UNIT, dispatchable: true, ...change });
const refusal = (code: string) => (error: unknown) => error instanceof DispatchRefusal && error.code === code;
const setup = (mutations: Mutation[] = []) => { const rail = new StubRail(); return { rail, ref: new DispatchReference(rail, new Set(mutations)) }; };
const states = (effect: { history: { state: string }[] }) => effect.history.map((h) => h.state);

test("D1: prepared is journaled before the rail call, then confirmed exactly once; an identical retry returns the original", async () => {
  const { rail, ref } = setup();
  const first = await ref.dispatch(gate());
  assert.equal(first.state, "confirmed");
  assert.deepEqual(states(first), ["prepared", "submitting", "confirmed"]);
  assert.deepEqual(await ref.dispatch(gate()), first);
  assert.equal(rail.submissions.length, 1);
  assert.throws(() => { (first as { state: string }).state = "prepared"; }, TypeError);
});

test("D2: a crash before the rail call leaves prepared; the retry submits once under the same effect identity", async () => {
  const { rail, ref } = setup();
  rail.script("crash_before_call");
  await assert.rejects(ref.dispatch(gate()), ProcessCrash);
  const id = DispatchReference.effectId(gate());
  assert.equal(ref.read(id)!.state, "prepared");
  assert.equal(rail.submissions.length, 0);
  const retried = await ref.dispatch(gate());
  assert.equal(retried.state, "confirmed");
  assert.equal(retried.effectId, id);
  assert.deepEqual(rail.submissions.map((s) => s.effectId), [id]);
});

for (const script of ["timeout_after_accept", "timeout_before_accept"] as const) {
  test(`D3 (${script}): an unknown outcome is never dispatched again, whatever the caller retries`, async () => {
    const { rail, ref } = setup();
    rail.script(script);
    const unknown = await ref.dispatch(gate());
    assert.equal(unknown.state, "unknown");
    for (let i = 0; i < 3; i++) assert.equal((await ref.dispatch(gate())).state, "unknown");
    assert.equal((await ref.dispatch(gate({ dispatchable: false, reason: "disputed" }))).state, "unknown"); // a later hold cannot recall it
    assert.equal(rail.submissions.length, 1);
    // Reconcile only from the rail's own record of the same effect.
    const resolved = ref.reconcile(unknown.effectId);
    if (script === "timeout_after_accept") assert.equal(resolved.state, "confirmed");
    else assert.equal(resolved.state, "unknown"); // not found may be a late arrival: still unknown
    assert.equal(rail.submissions.length, 1);
  });
}

test("D4: an unavailable lookup keeps unknown; a later lookup resolves it without a new submission", async () => {
  const { rail, ref } = setup();
  rail.script("timeout_after_accept");
  const { effectId } = await ref.dispatch(gate());
  rail.lookupAnswer = "unavailable";
  assert.equal(ref.reconcile(effectId).state, "unknown");
  rail.lookupAnswer = null;
  assert.equal(ref.reconcile(effectId).state, "confirmed");
  assert.deepEqual(states(ref.read(effectId)!), ["prepared", "submitting", "unknown", "confirmed"]);
  assert.equal(rail.submissions.length, 1);
});

test("D5: a definitive rejection is terminal; a retry returns it and never submits a new transfer", async () => {
  const { rail, ref } = setup();
  rail.script("reject");
  assert.equal((await ref.dispatch(gate())).state, "rejected");
  assert.equal((await ref.dispatch(gate())).state, "rejected");
  assert.equal(rail.submissions.length, 1);
});

test("D6: concurrent dispatches of one decision submit once; the loser is refused", async () => {
  const { rail, ref } = setup();
  const results = await Promise.allSettled([ref.dispatch(gate()), ref.dispatch(gate()), ref.dispatch(gate())]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.filter((r) => r.status === "rejected").every((r) => refusal("dispatch_in_progress")((r as PromiseRejectedResult).reason)));
  assert.equal(rail.submissions.length, 1);
});

test("D7: changed amount or recipient under the same decision conflicts before any submission", async () => {
  const { rail, ref } = setup();
  rail.script("crash_before_call");
  await assert.rejects(ref.dispatch(gate()), ProcessCrash);
  await assert.rejects(ref.dispatch(gate({ amount: 101 })), refusal("dispatch_conflict"));
  await assert.rejects(ref.dispatch(gate({ recipient: "fixture-recipient-2" })), refusal("dispatch_conflict"));
  assert.equal(rail.submissions.length, 0);
  // A different record digest is a different decision release and a different effect identity.
  assert.notEqual(DispatchReference.effectId(gate({ recordDigest: "b".repeat(64) })), DispatchReference.effectId(gate()));
});

test("D8: a hold before submission cancels a prepared effect; a non-dispatchable gate never prepares one", async () => {
  const { rail, ref } = setup();
  await assert.rejects(ref.dispatch(gate({ dispatchable: false, reason: "approval_expired" })), refusal("not_dispatchable:approval_expired"));
  assert.equal(ref.read(DispatchReference.effectId(gate())), undefined);
  rail.script("crash_before_call");
  await assert.rejects(ref.dispatch(gate()), ProcessCrash);
  const cancelled = await ref.dispatch(gate({ dispatchable: false, reason: "disputed" }));
  assert.equal(cancelled.state, "cancelled_before_dispatch");
  assert.equal((await ref.dispatch(gate())).state, "cancelled_before_dispatch");
  assert.equal(rail.submissions.length, 0);
});

test("D9: restart from the journal: an in-flight effect restarts as unknown, and no restored state redispatches", async () => {
  const { rail, ref } = setup();
  rail.script("timeout_after_accept");
  const unknown = await ref.dispatch(gate());
  await ref.dispatch(gate({ decisionId: "decision-2" }));
  const journal = JSON.parse(ref.backup());
  // A crash during the rail call leaves the durable row at `submitting`.
  journal.effects.push({ ...journal.effects[1], decisionId: "decision-3", effectId: DispatchReference.effectId({ ...journal.effects[1], decisionId: "decision-3" }),
    state: "submitting", history: [{ state: "prepared", at: 90 }, { state: "submitting", at: 91 }] });
  const restored = DispatchReference.restore(JSON.stringify(journal), rail);
  const inflight = DispatchReference.effectId(gate({ decisionId: "decision-3" }));
  assert.equal(restored.read(inflight)!.state, "unknown");
  for (const decisionId of ["decision-1", "decision-2", "decision-3"]) await restored.dispatch(gate({ decisionId }));
  assert.equal(rail.submissions.length, 2);
  assert.equal(restored.reconcile(unknown.effectId).state, "confirmed");
  const tampered = structuredClone(journal); tampered.effects[0].amount = 999; tampered.effects[0].effectId = "effect-forged";
  assert.throws(() => DispatchReference.restore(JSON.stringify(tampered), rail), refusal("restore_integrity"));
});

test("D9b: the process dies after the rail accepted: the journal restarts it as unknown and a retry does not pay again", async () => {
  const { rail, ref } = setup();
  rail.script("crash_after_accept");
  await assert.rejects(ref.dispatch(gate()), ProcessLost);
  const id = DispatchReference.effectId(gate());
  assert.equal(ref.read(id)!.state, "submitting");
  const restarted = DispatchReference.restore(ref.backup(), rail);
  assert.equal(restarted.read(id)!.state, "unknown");
  assert.equal((await restarted.dispatch(gate())).state, "unknown");
  assert.equal(restarted.reconcile(id).state, "confirmed");
  assert.equal(rail.submissions.length, 1);
});

test("D10: the stub cannot move money: no I/O imports, synthetic unit only, invalid instructions refused", async () => {
  const source = readFileSync(new URL("./reference.mts", import.meta.url), "utf8");
  assert.deepEqual([...source.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]), ["node:crypto"]);
  assert.doesNotMatch(source, /\bfetch\(|https?:\/\/|wallet|private_?key/i);
  const { rail, ref } = setup();
  for (const change of [{ unit: "USD" }, { amount: 0 }, { amount: 1.5 }, { amount: -1 }])
    await assert.rejects(ref.dispatch(gate(change)), refusal("invalid_instruction"));
  assert.throws(() => rail.submit({ effectId: "x", recipient: "r", amount: 1, unit: "USD" }), /synthetic fixture unit/);
  assert.equal(rail.submissions.length, 0);
});

test("D11: each guard is load-bearing (negative controls)", async () => {
  const unknownThenRetry = async (mutations: Mutation[]) => {
    const { rail, ref } = setup(mutations); rail.script("timeout_before_accept");
    await ref.dispatch(gate()); await ref.dispatch(gate()); return rail.submissions.length;
  };
  assert.equal(await unknownThenRetry([]), 1);
  assert.equal(await unknownThenRetry(["redispatch_unknown"]), 2);
  const concurrent = async (mutations: Mutation[]) => {
    const { rail, ref } = setup(mutations);
    await Promise.allSettled([ref.dispatch(gate()), ref.dispatch(gate())]); return rail.submissions.length;
  };
  assert.equal(await concurrent([]), 1);
  assert.equal(await concurrent(["no_compare_and_set"]), 2);
  const lostAfterAccept = async (mutations: Mutation[]) => {
    const { rail, ref } = setup(mutations); rail.script("crash_after_accept");
    await ref.dispatch(gate()).catch(() => {});
    const restarted = DispatchReference.restore(ref.backup(), rail, new Set(mutations));
    await restarted.dispatch(gate()); return rail.submissions.length;
  };
  assert.equal(await lostAfterAccept([]), 1);
  assert.equal(await lostAfterAccept(["no_prepare_journal"]), 2);
  const changed = async (mutations: Mutation[]) => {
    const { rail, ref } = setup(mutations); rail.script("crash_before_call");
    await ref.dispatch(gate()).catch(() => {});
    return ref.dispatch(gate({ amount: 101 })).then((e) => e.amount, (e) => (e as DispatchRefusal).code);
  };
  assert.equal(await changed([]), "dispatch_conflict");
  assert.equal(await changed(["ignore_content"]), 100);
  const notFound = async (mutations: Mutation[]) => {
    const { rail, ref } = setup(mutations); rail.script("timeout_before_accept");
    const { effectId } = await ref.dispatch(gate()); ref.reconcile(effectId); await ref.dispatch(gate()); return rail.submissions.length;
  };
  assert.equal(await notFound([]), 1);
  assert.equal(await notFound(["not_found_is_failure"]), 2);
});
