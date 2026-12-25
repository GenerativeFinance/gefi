// My workspace (#1256): the client's state mapping and request keys, and the fake owner API used by the browser check
// held to the shared contract. The fake's answers are parsed with the shapes in @gefi/schemas/domain/personal-workspace
// and its figures are compared with the vectors the server engine is tested with, so it cannot drift unnoticed.
// Identity is simulated throughout; every figure is synthetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NOTICE_VERSION, PERSONAL_ERRORS, PersonalError, RunList, RunVersionView, SaveRunRequest, WorkspaceView,
} from "@gefi/schemas/domain/personal-workspace";
import { PEOPLE, personalOwner, startPersonalOwner, summarize } from "../../../scripts/fixtures/personal-owner.mjs";
import {
  NOTICE_IN_STEP, NOTICE_TEXT, PERSONAL_API, SCOPE_LINE, UNAVAILABLE_TITLE, addressedRun, createWorkspace, firstNegativeText,
  inputRows, listRuns, notOfferedReason, personalKeys, personalOutcome, readRun, readRunVersion, readWorkspace, runHref,
  runwayText, sameResult, saveRun, saveRunRequest, savedAtText, savedLabel, signInHref, usdAmount, versionDifference,
} from "./personal-workspace.ts";

const ATLAS = { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 };
const at = (growth) => ({ ...ATLAS, "A-03": growth });
function storage() {
  const items = new Map();
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, String(value)) };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("the notice the page prints is the version the contract demands", () => {
  assert.equal(NOTICE_IN_STEP, true);
  assert.equal(NOTICE_TEXT, "Synthetic data only. Do not enter real company figures.");
  assert.equal(SCOPE_LINE, "My workspace · Only you · synthetic data only");
});

test("state mapping: what each answer means for the page", () => {
  const kind = (...args) => personalOutcome(...args).kind;
  assert.equal(kind("workspace", 200, ""), "ok");
  assert.equal(kind("write", 201, ""), "ok");
  for (const code of ["session_required", "session_revoked", "unauthorized", ""]) {
    for (const k of ["workspace", "read", "write"]) assert.equal(kind(k, 401, code), "signed_out", `${k} ${code}`);
  }
  // 404: the contract's own answer means "no record"; a bare 404 means the routes are not there.
  assert.equal(kind("workspace", 404, "not_found"), "first_visit");
  assert.equal(kind("read", 404, "not_found"), "not_found");
  assert.equal(kind("write", 404, "not_found"), "not_found");
  assert.equal(kind("workspace", 404, ""), "not_offered");
  assert.equal(kind("read", 404, ""), "not_offered");
  // 403, 409 and 503 on reading the workspace: not offered on this deployment, each with its reason.
  assert.deepEqual(personalOutcome("workspace", 403, "personal_workspace_not_offered"),
    { kind: "not_offered", status: 403, code: "personal_workspace_not_offered", reason: "Personal workspaces are not switched on for this deployment." });
  assert.deepEqual(personalOutcome("workspace", 409, "authenticated_mode_required"),
    { kind: "not_offered", status: 409, code: "authenticated_mode_required", reason: "This deployment runs in demo mode, where nothing private is stored." });
  assert.deepEqual(personalOutcome("workspace", 503, "personal_workspace_unavailable"),
    { kind: "not_offered", status: 503, code: "personal_workspace_unavailable", reason: "This deployment has no durable store for personal workspaces." });
  assert.equal(personalOutcome("write", 403, "workspace_limit_reached").kind, "not_offered");
  // What a deployment without the routes answers today.
  assert.equal(personalOutcome("workspace", 503, "runtime_not_configured").reason, "This website is not connected to a workspace service.");
  assert.equal(personalOutcome("workspace", 503, "control_api_unavailable").reason, "The workspace service did not answer.");
  assert.equal(kind("workspace", 403, "membership_required"), "not_offered");
  assert.equal(kind("workspace", 403, "permission_denied"), "not_offered");
  assert.equal(kind("workspace", 409, ""), "not_offered");
  // Refusals of one save: nothing was stored, and the reason says so.
  for (const code of ["idempotency_conflict", "version_conflict", "unchanged_inputs", "notice_required", "run_limit_reached"]) {
    const outcome = personalOutcome("write", 409, code);
    assert.equal(outcome.kind, "refused", code);
    assert.match(outcome.reason, /Nothing (new )?was saved/, code);
  }
  assert.equal(kind("write", 400, "invalid_request"), "refused");
  assert.equal(kind("write", 413, "payload_too_large"), "refused");
  // Anything else is not confirmed. For a write the page says a record may or may not be stored.
  assert.equal(kind("read", 500, ""), "unconfirmed");
  assert.equal(kind("write", 502, ""), "unconfirmed");
  assert.match(personalOutcome("write", 500, "").reason, /may or may not be stored/);
  // A save whose answer was lost on the way back (the proxy's 503 after a timeout, or a gateway's) may have been
  // stored, so it is never "not offered, nothing was copied". A website with no service behind it forwarded nothing.
  for (const code of ["control_api_unavailable", "", "something_new"]) {
    assert.equal(kind("write", 503, code), "unconfirmed", code);
    assert.match(personalOutcome("write", 503, code).reason, /may or may not be stored/);
  }
  assert.equal(kind("write", 503, "runtime_not_configured"), "not_offered");
  assert.equal(kind("write", 503, "personal_workspace_unavailable"), "not_offered");
  assert.equal(kind("read", 503, "control_api_unavailable"), "not_offered");
  // No refusal is ever "ok", for any kind of request, with or without a known code.
  for (const [code, status] of [...Object.entries(PERSONAL_ERRORS), ["", 400], ["", 403], ["", 404], ["", 409], ["", 429], ["", 500], ["", 503]]) {
    for (const k of ["workspace", "read", "write"]) assert.notEqual(kind(k, status, code), "ok", `${k} ${status} ${code}`);
  }
  assert.match(UNAVAILABLE_TITLE, /not available on this deployment/);
  assert.match(notOfferedReason(403, "something_new"), /answer 403/);
});

test("a retry reuses the request key; a different request gets its own; the key is stored before anything is sent", async () => {
  const store = storage();
  let made = 0;
  const keys = personalKeys(store, () => `key-${++made}`);
  const sent = [];
  const cut = async (url, init) => {
    assert.ok(store.items.get("gefi.personal.request-keys").includes(init.headers["idempotency-key"]), "stored before sending");
    sent.push([url, init.headers["idempotency-key"], init.body]);
    throw new TypeError("network");
  };
  const first = await saveRun(at(0.04), true, undefined, keys, cut);
  assert.equal(first.kind, "unconfirmed");
  assert.match(first.reason, /may or may not be stored/);
  const again = await saveRun(at(0.04), true, undefined, keys, cut);
  assert.equal(again.kind, "unconfirmed");
  assert.equal(sent[0][1], sent[1][1], "same key on retry");
  assert.equal(sent[0][2], sent[1][2], "same body on retry");
  await saveRun(at(0.05), true, undefined, keys, cut);
  assert.notEqual(sent[2][1], sent[0][1], "another request, another key");
  await saveRun(at(0.04), true, { runId: "RUN-0001", version: 1 }, keys, cut);
  assert.notEqual(sent[3][1], sent[0][1], "a new version is another request");
  assert.equal(sent[0][0], `${PERSONAL_API}/runs`);
  // A reload: a new key holder over the same tab storage still finds the key.
  const reloaded = personalKeys(store, () => `key-${++made}`);
  await saveRun(at(0.04), true, undefined, reloaded, cut);
  assert.equal(sent[4][1], sent[0][1]);
  // Only keys and digests are kept, never an input.
  const kept = store.items.get("gefi.personal.request-keys");
  assert.doesNotMatch(kept, /5400000|180000|0\.04|A-0[1-6]/);
  // The service says the key holds another request: the key is dropped, so the next try uses a new one.
  const conflict = await saveRun(at(0.04), true, undefined, reloaded, async () => json(409, { error: "idempotency_conflict" }));
  assert.equal(conflict.kind, "refused");
  await saveRun(at(0.04), true, undefined, reloaded, cut);
  assert.notEqual(sent[5][1], sent[0][1]);
});

test("the body of a save is the six inputs, the engine, the data class, the notice version and the consent, with no result", () => {
  const request = saveRunRequest(at(0.04));
  assert.ok(request.success);
  assert.deepEqual(request.data, {
    engine: "example-runway-1", inputs: at(0.04), dataClass: "synthetic", noticeVersion: NOTICE_VERSION,
    consent: { copies: "six_inputs", destination: "my_workspace" },
  });
  assert.deepEqual(saveRunRequest(at(0.05), { runId: "RUN-0001", version: 1 }).data.basedOn, { runId: "RUN-0001", version: 1 });
  // Extra fields on the inputs never travel.
  assert.deepEqual(Object.keys(saveRunRequest({ ...at(0.04), note: "x" }).data.inputs), ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"]);
  assert.equal(saveRunRequest(at(4)).success, false, "400% a month is outside the contract");
  assert.equal(saveRunRequest(at(0.05), { runId: "RUN-0000", version: 1 }).success, false);
});

test("without the consent tick, or with inputs outside the limits, nothing is sent", async () => {
  const never = async () => { throw new Error("a request was made"); };
  const keys = personalKeys(storage());
  const unticked = await saveRun(at(0.04), false, undefined, keys, never);
  assert.deepEqual([unticked.kind, unticked.code], ["refused", "consent_required"]);
  const outside = await saveRun(at(4), true, undefined, keys, never);
  assert.deepEqual([outside.kind, outside.code], ["refused", "inputs_out_of_range"]);
});

test("an answer the page cannot read, or a record that is not the one sent, is never called saved", async () => {
  const keys = personalKeys(storage());
  const unreadable = await saveRun(at(0.04), true, undefined, keys, async () => json(201, { displayId: "RUN-0001", version: 1 }));
  assert.equal(unreadable.kind, "unconfirmed");
  assert.match(unreadable.reason, /does not call it saved/);
  const html = await saveRun(at(0.04), true, undefined, keys, async () => new Response("<html>", { status: 200 }));
  assert.equal(html.kind, "unconfirmed");
  // A well-formed record of other inputs.
  const owner = personalOwner();
  owner.handle("POST", "/v1/personal/workspace", { authorization: "Bearer person-a", idempotencyKey: "workspace-1" }, { noticeVersion: NOTICE_VERSION });
  const [, other] = owner.handle("POST", "/v1/personal/runs", { authorization: "Bearer person-a", idempotencyKey: "other-run-1" }, saveRunRequest(at(0.05)).data);
  assert.ok(RunVersionView.safeParse(other).success);
  const wrong = await saveRun(at(0.04), true, undefined, keys, async () => json(201, other));
  assert.equal(wrong.kind, "unconfirmed");
  assert.match(wrong.reason, /does not match what this page sent/);
  const workspace = await readWorkspace(undefined, async () => json(200, { workspaceId: "x", name: "My workspace" }));
  assert.equal(workspace.kind, "unconfirmed");
  // A workspace answer that carried an organization id or an email would fail the strict contract.
  const [, view] = owner.handle("GET", "/v1/personal/workspace", { authorization: "Bearer person-a" });
  assert.equal((await readWorkspace(undefined, async () => json(200, view))).kind, "ok");
  assert.equal((await readWorkspace(undefined, async () => json(200, { ...view, organizationId: "00000000-0000-4000-8000-000000000001" }))).kind, "unconfirmed");
});

test("the fake owner's figures equal the vectors the server engine is tested with", () => {
  const vectors = JSON.parse(readFileSync(new URL("../../../../../packages/calc/src/example-runway.vectors.json", import.meta.url), "utf8"));
  assert.equal(vectors.engine, "example-runway-1");
  assert.ok(vectors.cases.length >= 12);
  for (const c of vectors.cases) {
    const { summary, monthEndCash } = summarize(c.inputs);
    assert.deepEqual(monthEndCash.map((cash) => Math.round(cash * 100) + 0), c.expected.monthEndCashCents, c.id);
    assert.equal(summary.runwayMonths, c.expected.runwayMonths, c.id);
    assert.equal(summary.firstNegativeMonth, c.expected.firstNegativeMonth, c.id);
    assert.equal(summary.firstNegativeLabel, c.expected.firstNegativeLabel, c.id);
    assert.equal(summary.closingLabel, c.expected.closingLabel, c.id);
    assert.equal(Math.round(summary.closingCash) + 0, c.expected.closingCashUsd, c.id);
    assert.equal(summary.reconciles, true, c.id);
  }
});

test("the fake owner over HTTP: every answer fits the shared shapes, through the real client", async (t) => {
  const fake = await startPersonalOwner();
  t.after(() => fake.close());
  const answers = [];
  // The proxy's job in the browser check: /api/control/v1/... → the owner's /v1/..., with the simulated identity.
  const as = (person) => async (url, init = {}) => {
    assert.ok(url.startsWith(`${PERSONAL_API}/`), url);
    const response = await fetch(fake.url + url.slice("/api/control".length), {
      ...init, headers: { ...init.headers, ...(person ? { authorization: `Bearer ${person}` } : {}) },
    });
    const copy = response.clone();
    answers.push({ method: init.method ?? "GET", path: url.slice(PERSONAL_API.length), status: response.status, body: await copy.json().catch(() => null) });
    return response;
  };
  const anonymous = as(null), a = as("person-a"), b = as("person-b");
  const keysA = personalKeys(storage()), keysB = personalKeys(storage());

  // Signed out: every personal path, including an unknown one.
  assert.equal((await readWorkspace(undefined, anonymous)).kind, "signed_out");
  assert.equal((await listRuns(undefined, anonymous)).kind, "signed_out");
  assert.equal((await readRun("RUN-0001", undefined, anonymous)).kind, "signed_out");
  assert.equal((await saveRun(at(0.04), true, undefined, keysA, anonymous)).kind, "signed_out");
  assert.equal((await anonymous(`${PERSONAL_API}/no-such-path`)).status, 401);

  // First visit, then one workspace for each person; a repeat returns the same one.
  assert.equal((await readWorkspace(undefined, a)).kind, "first_visit");
  assert.equal((await listRuns(undefined, a)).kind, "not_found");
  assert.equal((await saveRun(at(0.04), true, undefined, personalKeys(storage()), a)).kind, "not_found", "no workspace, no save");
  const created = await createWorkspace(keysA, a);
  assert.equal(created.kind, "ok");
  assert.deepEqual([created.data.name, created.data.visibility, created.data.dataClass], ["My workspace", "only_you", "synthetic"]);
  const repeat = await createWorkspace(personalKeys(storage()), a);
  assert.equal(repeat.data.workspaceId, created.data.workspaceId);
  assert.equal((await readWorkspace(undefined, a)).data.workspaceId, created.data.workspaceId);
  assert.deepEqual((await listRuns(undefined, a)).data.runs, []);

  // Save 4%: RUN-0001 v1, calculated by the owner.
  const v1 = await saveRun(at(0.04), true, undefined, keysA, a);
  assert.equal(v1.kind, "ok");
  assert.equal(v1.replayed, false);
  assert.equal(savedLabel(v1.data), "Saved to My workspace · RUN-0001 v1");
  assert.deepEqual([v1.data.summary.runwayMonths, v1.data.summary.firstNegativeLabel, Math.round(v1.data.summary.closingCash)], [22, "Nov 2028", -324_280]);
  assert.equal(v1.data.previousVersion, null);
  assert.equal(v1.data.reproduced, true);
  // The same request again (a second click, a retry): the stored record, not a second run.
  const replay = await saveRun(at(0.04), true, undefined, keysA, a);
  assert.deepEqual([replay.kind, replay.replayed, replay.data.recordId], ["ok", true, v1.data.recordId]);
  assert.equal((await listRuns(undefined, a)).data.runs.length, 1);

  // A new version from the latest one; v1 is not rewritten.
  const v2 = await saveRun(at(0.05), true, { runId: "RUN-0001", version: 1 }, keysA, a);
  assert.equal(v2.kind, "ok");
  assert.deepEqual([v2.data.displayId, v2.data.version, v2.data.previousVersion], ["RUN-0001", 2, 1]);
  assert.deepEqual([v2.data.summary.runwayMonths, Math.round(v2.data.summary.closingCash)], [null, 378_073]);
  const stored = await readRunVersion("RUN-0001", 1, undefined, a);
  assert.deepEqual(stored.data, v1.data, "v1 is unchanged after v2");
  const versions = await readRun("RUN-0001", undefined, a);
  assert.deepEqual(versions.data.runs.map((r) => r.version), [1, 2]);
  const list = await listRuns(undefined, a);
  assert.deepEqual(list.data.runs.map((r) => [r.displayId, r.version]), [["RUN-0001", 2]], "the list shows the latest version of each run");
  assert.deepEqual(versionDifference(v1.data, v2.data).inputs, [{ id: "A-03", name: "Revenue growth", earlier: "4% a month", later: "5% a month" }]);

  // Refusals of a save.
  const stale = await saveRun(at(0.06), true, { runId: "RUN-0001", version: 1 }, keysA, a);
  assert.deepEqual([stale.kind, stale.code], ["refused", "version_conflict"]);
  const same = await saveRun(at(0.05), true, { runId: "RUN-0001", version: 2 }, keysA, a);
  assert.deepEqual([same.kind, same.code], ["refused", "unchanged_inputs"]);
  assert.equal((await saveRun(at(0.06), true, { runId: "RUN-0009", version: 1 }, keysA, a)).kind, "not_found");
  assert.equal((await readRunVersion("RUN-0001", 3, undefined, a)).kind, "not_found");
  // A second run gets the next number.
  const second = await saveRun(at(0.02), true, undefined, keysA, a);
  assert.deepEqual([second.data.displayId, second.data.version, second.data.summary.runwayMonths], ["RUN-0002", 1, 19]);
  assert.deepEqual((await listRuns(undefined, a)).data.runs.map((r) => r.displayId), ["RUN-0002", "RUN-0001"], "newest first");

  // Another person: nothing of A's, and the same answer for A's address as for an unknown one.
  assert.equal((await readWorkspace(undefined, b)).kind, "first_visit");
  assert.equal((await createWorkspace(keysB, b)).kind, "ok");
  assert.deepEqual((await listRuns(undefined, b)).data.runs, []);
  const others = await readRun("RUN-0001", undefined, b), unknown = await readRun("RUN-0777", undefined, b);
  assert.deepEqual(others, { kind: "not_found" });
  assert.deepEqual(unknown, others);
  assert.equal((await readRunVersion("RUN-0001", 1, undefined, b)).kind, "not_found");
  assert.equal((await saveRun(at(0.06), true, { runId: "RUN-0001", version: 2 }, keysB, b)).kind, "not_found");

  // Requests the contract refuses are refused by the fake as well: a posted result, another data class, an old notice.
  const post = (body, key) => a(`${PERSONAL_API}/runs`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(body) });
  const good = saveRunRequest(at(0.03)).data;
  for (const [name, body] of Object.entries({
    result: { ...good, result: { closingCash: 1 } }, summary: { ...good, summary: {} }, real: { ...good, dataClass: "real" },
    engine: { ...good, engine: "runway-1.0.0" }, note: { ...good, inputs: { ...good.inputs, note: "x" } }, text: { ...good, inputs: { ...good.inputs, "A-03": "0.03" } },
    range: { ...good, inputs: { ...good.inputs, "A-03": 4 } }, consent: { ...good, consent: { copies: "everything", destination: "my_workspace" } },
    missing: Object.fromEntries(Object.entries(good).filter(([key]) => key !== "consent")),
  })) {
    assert.equal(SaveRunRequest.safeParse(body).success, false, `contract refuses ${name}`);
    assert.equal((await post(body, `refused-${name}-key`)).status, 400, `fake refuses ${name}`);
  }
  assert.equal(SaveRunRequest.safeParse({ ...good, noticeVersion: "pilot-notice-2" }).success, false);
  const oldNotice = await post({ ...good, noticeVersion: "pilot-notice-2" }, "old-notice-key");
  assert.deepEqual([oldNotice.status, (await oldNotice.json()).error], [409, "notice_required"]);
  assert.equal((await post(good, "")).status, 400, "a save needs a request key");
  const conflict = await post(saveRunRequest(at(0.07)).data, (await keysA.keyFor("/runs", JSON.stringify(saveRunRequest(at(0.04)).data))).key);
  assert.deepEqual([conflict.status, (await conflict.json()).error], [409, "idempotency_conflict"]);
  assert.equal((await listRuns(undefined, a)).data.runs.length, 2, "no refused request stored a run");

  // A deployment that does not offer saving: every route says so, signed in or not, and nothing reads as saved.
  for (const [mode, status, code] of [["off", 403, "personal_workspace_not_offered"], ["no_store", 503, "personal_workspace_unavailable"], ["demo", 409, "authenticated_mode_required"]]) {
    fake.owner.setMode(mode);
    for (const who of [a, anonymous]) {
      const read = await readWorkspace(undefined, who);
      assert.deepEqual([read.kind, read.status, read.code], ["not_offered", status, code], mode);
      const save = await saveRun(at(0.08), true, undefined, personalKeys(storage()), who);
      assert.deepEqual([save.kind, save.code], ["not_offered", code], mode);
      assert.equal((await listRuns(undefined, who)).kind, "not_offered");
    }
  }
  fake.owner.setMode("on");
  assert.equal((await listRuns(undefined, a)).data.runs.length, 2, "nothing was stored while saving was not offered");

  // Every answer seen above, against the shared shapes.
  assert.ok(answers.length > 60);
  const seen = new Set();
  for (const { method, path, status, body } of answers) {
    const where = `${method} ${path} → ${status}`;
    if (status === 200 || status === 201) {
      const shape = path === "/workspace" ? WorkspaceView : /\/versions\/\d+$/.test(path) || method === "POST" ? RunVersionView : RunList;
      const parsed = shape.safeParse(body);
      assert.ok(parsed.success, `${where}: ${JSON.stringify(parsed.error?.issues)}`);
      // Nothing that names a person or the hosting organization leaves the fake.
      assert.doesNotMatch(JSON.stringify(body), /subject|organization|email|simulated/i, where);
      continue;
    }
    // 400 is outside the contract's list: it is the answer to a body the contract refuses.
    if (status === 400) { assert.ok(["invalid_request", "idempotency_key_required"].includes(body.error), where); continue; }
    assert.ok(PersonalError.safeParse(body).success, `${where}: ${JSON.stringify(body)}`);
    assert.equal(PERSONAL_ERRORS[body.error], status, where);
    seen.add(body.error);
  }
  for (const code of ["session_required", "not_found", "version_conflict", "unchanged_inputs", "notice_required", "idempotency_conflict",
    "personal_workspace_not_offered", "personal_workspace_unavailable", "authenticated_mode_required"]) assert.ok(seen.has(code), `${code} was exercised`);
  assert.deepEqual(Object.keys(PEOPLE), ["person-a", "person-b"]);
});

test("the fake owner's limits: the workspace cap and the version limit answer as the contract lists them", () => {
  const capped = personalOwner({ workspaceLimit: 1 });
  const create = (person) => capped.handle("POST", "/v1/personal/workspace", { authorization: `Bearer ${person}`, idempotencyKey: `create-${person}` }, { noticeVersion: NOTICE_VERSION });
  assert.equal(create("person-a")[0], 201);
  assert.deepEqual(create("person-b"), [403, { error: "workspace_limit_reached" }]);
  assert.equal(create("person-a")[0], 200, "the person who has one still gets it");
  assert.equal(personalOutcome("write", 403, "workspace_limit_reached").kind, "not_offered");
  let last;
  for (let n = 1; n <= 201; n++) {
    last = capped.handle("POST", "/v1/personal/runs", { authorization: "Bearer person-a", idempotencyKey: `limit-key-${n}` }, saveRunRequest(at(n / 1000)).data);
    if (n <= 200) assert.equal(last[0], 201, `save ${n}`);
  }
  assert.deepEqual(last, [409, { error: "run_limit_reached" }]);
  const [, list] = capped.handle("GET", "/v1/personal/runs", { authorization: "Bearer person-a" });
  assert.ok(RunList.safeParse(list).success, "200 versions fit the list");
  assert.deepEqual(capped.handle("GET", "/v1/elsewhere", { authorization: "Bearer person-a" }), [404, "Not Found"]);
});

test("addresses name a run only in the contract's spelling, and carry no figure", () => {
  assert.deepEqual(addressedRun("RUN-0001", "2"), { runId: "RUN-0001", version: 2 });
  assert.deepEqual(addressedRun("RUN-0001", undefined), { runId: "RUN-0001", version: null });
  for (const [run, v] of [[undefined, "1"], ["RUN-0000", "1"], ["RUN-1", "1"], ["run-0001", "1"], ["RUN-0001", "0"], ["RUN-0001", "1.5"], ["RUN-0001", "v1"], ["RUN-0001/../x", "1"]])
    assert.equal(addressedRun(run, v), null, `${run} ${v}`);
  assert.equal(runHref("RUN-0001", 2), "/workspace/personal?run=RUN-0001&v=2");
  assert.equal(signInHref("save"), "/sign-in?next=%2Fworkspace%2Fpersonal%3Fstep%3Dsave");
  assert.equal(signInHref(null), "/sign-in?next=%2Fworkspace%2Fpersonal");
});

test("figures are rounded only at display, with units", () => {
  assert.equal(usdAmount(378_073.4), "$378,073");
  assert.equal(usdAmount(-324_279.6), "\u2212$324,280");
  assert.equal(usdAmount(-0.2), "$0");
  assert.equal(runwayText(null), "24+ months");
  assert.equal(runwayText(22), "22 months");
  assert.equal(runwayText(1), "1 month");
  assert.equal(firstNegativeText(null), "None in the 24 months");
  assert.deepEqual(inputRows(at(0.04)).map((row) => row.text),
    ["$5,400,000", "$180,000 a month", "4% a month", "72% of revenue", "$400,000 a month", "1% a month"]);
  assert.equal(inputRows(at(0.143))[2].text, "14.3% a month");
  assert.equal(savedAtText("2026-12-25T09:30:00.000Z"), "25 Dec 2026, 09:30 UTC");
  assert.equal(savedAtText("never"), "an unknown time");
  const tab = { runwayMonths: 22, firstNegativeLabel: "Nov 2028", closingCash: -324_279.9 };
  assert.equal(sameResult(tab, { ...tab, closingCash: -324_280.2 }), true);
  assert.equal(sameResult(tab, { ...tab, closingCash: -324_281 }), false);
  assert.equal(sameResult(tab, { ...tab, runwayMonths: null, firstNegativeLabel: null }), false);
});
