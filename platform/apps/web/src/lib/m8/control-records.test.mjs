// What the control register page says and offers, and that its lists match the service's rules (#1555).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CASE_STATE, CONTROL_STATE, explainControl, gapText, nextStep, registerResponse, REQUEST_STATE, requestOrder, STATUS, STEP, verifyRegisterFile } from "./control-records.ts";

const source = (file) => readFileSync(new URL(`../../../../../${file}`, import.meta.url), "utf8");
const service = source("apps/api/src/control-records.ts") + source("apps/api/src/control-routes.ts"), rules = source("packages/schemas/src/domain/control-register.ts");
const owner = "15550000-0000-4000-8000-000000000001", tester = "15550000-0000-4000-8000-000000000002", fixer = "15550000-0000-4000-8000-000000000003";

test("every refusal, state and gap of the service has a sentence", () => {
  const codes = [...(service + rules).matchAll(/(?:new Error|AccessError)\((?:\d+, )?"([a-z_]+)"\)|error: "([a-z_]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.ok(codes.length > 40, `${codes.length} codes found`);
  for (const code of new Set(codes)) assert.ok(!explainControl(code).includes("The service answered"), code);
  assert.ok(!explainControl("not_allowed_from_open").includes("The service answered"));
  for (const [, status] of rules.slice(rules.indexOf("const status ="), rules.indexOf("return { obligationId")).matchAll(/"([a-z_]+)" as const/g)) assert.ok(STATUS[status], status);
  for (const [, gap] of rules.matchAll(/(?:push\([^)]*|\[)[`"]((?:evidence|test|exception)_[a-z_]+)/g)) assert.notEqual(gapText(gap), gap);
  assert.equal(gapText("evidence_expired:limits"), "Expired: limits");
  for (const state of ["open", "contained", "remediated", "retested", "closed"]) assert.ok(CASE_STATE[state]);
  for (const kind of ["contain", "remediate", "retest", "close", "policy_revised"]) assert.ok(STEP[kind]);
  assert.doesNotMatch([...Object.values(STATUS), ...Object.values(CONTROL_STATE)].join(" "), /complian|certif|%/i, "coverage is never called compliance");
});

test("the owner fixes, and someone who neither owns nor fixed it tests again and closes", () => {
  const both = { write: true, review: true }, at = (state, events = []) => ({ state, ownerId: owner, events });
  const fixed = [{ kind: "remediate", actorId: fixer, on: "2026-01-01" }];
  assert.equal(nextStep(at("open"), { may: both, readerId: owner }), "contain");
  assert.equal(nextStep(at("contained"), { may: both, readerId: owner }), "remediate");
  for (const state of ["open", "contained"]) assert.equal(nextStep(at(state), { may: both, readerId: tester }), null);
  assert.equal(nextStep(at("remediated", fixed), { may: both, readerId: tester }), "retest");
  assert.equal(nextStep(at("retested", fixed), { may: both, readerId: tester }), "close");
  for (const state of ["remediated", "retested"]) for (const readerId of [owner, fixer]) assert.equal(nextStep(at(state, fixed), { may: both, readerId }), null);
  assert.equal(nextStep(at("remediated"), { may: { write: true, review: false }, readerId: tester }), null);
  assert.equal(nextStep(at("closed"), { may: both, readerId: tester }), null);
});

test("an answer that leaves something out is refused, not read as an empty list", () => {
  const empty = { readerId: owner, may: { write: false, review: false }, projectId: "p", asOf: "2026-01-01", obligations: [], controls: [], matrix: [], unknownObligationIds: [], acceptedExceptions: [], cases: [], decisions: [], limitations: [], requests: [], evidence: [] };
  assert.equal(registerResponse.parse(empty).readers, undefined);
  for (const key of ["controls", "cases", "acceptedExceptions", "unknownObligationIds", "may", "requests", "evidence"]) assert.throws(() => registerResponse.parse({ ...empty, [key]: undefined }), key);
});

test("waiting requests come first, your own before the others, and the past stays listed", () => {
  const row = (id, state, assigneeId, dueOn) => ({ id, state, assigneeId, dueOn });
  const { waiting, past } = requestOrder([row("a", "answered", owner, "2026-01-01"), row("b", "open", tester, "2026-01-02"), row("c", "overdue", owner, "2026-01-05"), row("d", "open", owner, "2026-01-04"), row("e", "withdrawn", tester, "2026-01-01")], owner);
  assert.deepEqual([waiting.map((r) => r.id), past.map((r) => r.id)], [["d", "c", "b"], ["e", "a"]]);
  const states = [...rules.slice(rules.indexOf("export const requestState"), rules.indexOf("/** Evidence in the order")).matchAll(/"([a-z_]+)" as const/g)].map((m) => m[1]);
  assert.equal(states.length, 4); for (const state of [...states, "withdrawn", "not_needed", "asked_again"]) assert.ok(REQUEST_STATE[state], state);
});

test("a register file is saved only with the bytes the service recorded", async () => {
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("{}"))), (b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifyRegisterFile("{}", sha), true); assert.equal(await verifyRegisterFile("{ }", sha), false);
});
