import assert from "node:assert/strict";
import test from "node:test";
import {
  availableLicenceActions,
  capitalAllocation,
  ENTITLEMENT_TAXONOMY,
  executionState,
  licenceAct,
  startLicence,
} from "./demo-licence.ts";

const run = (licence, ...actions) => actions.reduce((l, a) => { const r = licenceAct(l, a); assert.ok(r.done, `${a}: ${r.message}`); return r.licence; }, licence);

test("a trial for the runnable cash model opens the research workspace and nothing else", () => {
  const none = startLicence("MDL-0007");
  assert.equal(executionState(none).research.allowed, false);
  const trial = run(none, "start_trial");
  assert.equal(trial.state, "trial");
  assert.equal(trial.end, "2026-12-21");
  const exec = executionState(trial);
  assert.equal(exec.research.allowed, true);
  assert.equal(exec.paper.allowed, false);
  assert.equal(exec.live.allowed, false);
});

test("entitlement and execution are independent: a licensed version with no runtime cannot run", () => {
  // MDL-0012 already used ENT-DEMO-0012, so its trial is refused with the reason and the next step.
  const r = licenceAct(startLicence("MDL-0012"), "start_trial");
  assert.equal(r.done, false);
  assert.match(r.message, /ENT-DEMO-0012, ended Nov 30, 2026/);
  assert.equal(r.licence.state, "none");
  // MDL-0009 has no previous entitlement: the trial starts, and still nothing can run.
  const dcf = run(startLicence("MDL-0009"), "start_trial");
  const exec = executionState(dcf);
  assert.equal(exec.research.allowed, false);
  assert.equal(exec.research.reason, "Licensed, but nothing can run here. DCF template runtime not connected.");
});

test("pause stops use without moving the end date; cancel keeps use until the end", () => {
  const trial = run(startLicence("MDL-0007"), "start_trial");
  const paused = run(trial, "pause");
  assert.equal(paused.end, trial.end);
  assert.equal(executionState(paused).research.allowed, false);
  const cancelled = run(paused, "resume", "cancel");
  assert.equal(cancelled.state, "canceled_at_period_end");
  assert.equal(executionState(cancelled).research.allowed, true);
  assert.equal(run(cancelled, "undo_cancel").state, "trial");
});

test("reaching the end expires the entitlement and a second trial is refused", () => {
  const expired = run(startLicence("MDL-0007"), "start_trial", "cancel", "reach_end");
  assert.equal(expired.state, "expired");
  assert.equal(expired.today, "2026-12-21");
  assert.deepEqual(availableLicenceActions(expired), []);
  assert.match(executionState(expired).research.reason, /ended Dec 21, 2026/);
  const again = licenceAct(expired, "start_trial");
  assert.equal(again.done, false);
  assert.match(again.message, /second demo trial/);
});

test("actions outside the current state are refused with the state named", () => {
  const r = licenceAct(startLicence("MDL-0007"), "pause");
  assert.equal(r.done, false);
  assert.match(r.message, /while the entitlement is no entitlement/);
});

test("no paid state is reachable and capital is never allocated", () => {
  assert.equal(ENTITLEMENT_TAXONOMY.find((t) => t.state === "active").supported, false);
  const states = new Set();
  const walk = (l, depth) => { states.add(l.state); if (depth) for (const a of availableLicenceActions(l)) walk(licenceAct(l, a).licence, depth - 1); };
  walk(startLicence("MDL-0007"), 6);
  assert.ok(!states.has("active"));
  assert.deepEqual([...states].sort(), ["canceled_at_period_end", "expired", "none", "paused", "trial"]);
  assert.equal(capitalAllocation().allocated, 0);
  assert.equal(capitalAllocation().paperCash, 12750);
});
