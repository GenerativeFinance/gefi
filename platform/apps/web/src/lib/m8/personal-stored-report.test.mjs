// My workspace (#1256): drafts of a private report kept in My workspace. A draft is a record of choices; the client
// sends the cited run version, the fixed parts and the one audience, and calls a draft saved only from a record the
// service returned and that holds what was sent. The draft routes are answered here by a small stand-in held to the
// shared contract (identity simulated, no figure anywhere); the real routes are tested in apps/api and packages/db.
// Owner's answers of 25 Dec 2026, which counsel has not reviewed: reports are stored for "Only you" only (answer 4),
// and a report for a project audience stays unavailable (answer 7).
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { CreateReportRequest, NewReportVersionRequest, REPORT_ERRORS, ReportList, ReportVersionView } from "@gefi/schemas/domain/personal-report";
import { PERSONAL_ERRORS } from "@gefi/schemas/domain/personal-workspace";
import { personalOwner } from "../../../scripts/fixtures/personal-owner.mjs";
import { createWorkspace, personalKeys, saveProblem } from "./personal-workspace.ts";
import { CONTENT_CHOICES, DRAFTS_KEPT_TEXT, NOT_STORED_TEXT, downloadNote, partNames, reopenChoices, sameChoices } from "./personal-report.ts";
import {
  DRAFTS_UNREAD_TEXT, DRAFT_NOT_SAVED_STATE, STORED_DRAFT_TEXT, draftOutcome, draftProblem, draftRequest, draftState, draftsUnread, heldDraft, listDrafts, readDraft, reopenDraft, saveDraft,
  savedDraftLabel, savedMessage, withDraft,
} from "./personal-stored-report.ts";

const SAVED = /Saved to My workspace/;
const RUNS = [{ displayId: "RUN-0001" }, { displayId: "RUN-0002" }];
const memoryKeys = () => {
  const items = new Map();
  return personalKeys({ getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, String(value)) });
};

/**
 * A stand-in for the draft routes. It keeps choices only, answers in the contract's shapes (checked with the
 * contract's own schema as each answer is made) and follows the rules a client can meet: one record for a request
 * key, a new version only on the latest one, no audience but "Only you".
 */
function draftService({ versions = ["RUN-0001/1", "RUN-0001/2", "RUN-0002/1"] } = {}) {
  const state = { requests: [], drafts: [], keys: new Map(), next: [], signedIn: true, workspace: true, erased: new Set(), clock: 0 };
  const view = (row) => ReportVersionView.parse({
    displayId: row.displayId, version: row.version, recordId: row.recordId, state: "private_draft", audience: "only_you", dataClass: "synthetic", review: "not_independently_reviewed",
    source: { runId: row.runId, version: row.runVersion, recordId: row.runRecordId, resultDigest: "c".repeat(64), erased: state.erased.has(row.runId) },
    contents: row.contents, savedAt: row.savedAt, previousVersion: row.version === 1 ? null : row.version - 1, selfCheck: null,
    export: { available: false, reason: state.erased.has(row.runId) ? "run_erased" : "self_check_required" },
  });
  const refuse = (status, error) => [status, { error }];
  function handle(method, path, { idempotencyKey } = {}, body) {
    state.requests.push({ method, path, idempotencyKey: idempotencyKey ?? null, body });
    if (state.next.length) return state.next.shift();
    if (!state.signedIn) return refuse(401, "session_required");
    if (!state.workspace) return refuse(404, "not_found");
    const named = /^\/v1\/personal\/reports(?:\/(RPT-[0-9]{4,9})(\/versions)?)?$/.exec(path);
    if (!named) return refuse(404, "not_found");
    const [, reportId, versionsPath] = named;
    const mine = reportId ? state.drafts.filter((row) => row.displayId === reportId) : [];
    if (method === "GET" && !versionsPath) {
      if (reportId) return mine.length ? [200, ReportList.parse({ reports: mine.map(view) })] : refuse(404, "not_found");
      const latest = new Map(state.drafts.map((row) => [row.displayId, row]));
      return [200, ReportList.parse({ reports: [...latest.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt)).map(view) })];
    }
    if (method !== "POST" || (reportId && !versionsPath)) return refuse(404, "not_found");
    if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9-]{8,128}$/.test(idempotencyKey)) return refuse(400, "idempotency_key_required");
    const text = JSON.stringify([path, body]);
    const earlier = state.keys.get(idempotencyKey);
    if (earlier) return earlier.text === text ? [200, view(earlier.row)] : refuse(409, "idempotency_conflict");
    if (reportId && !mine.length) return refuse(404, "not_found");
    if (typeof body?.audience === "string" && body.audience !== "only_you") return refuse(409, "audience_unavailable");
    const parsed = (reportId ? NewReportVersionRequest : CreateReportRequest).safeParse(body);
    if (!parsed.success) return refuse(400, "invalid_request");
    const latest = mine.at(-1);
    if (latest && parsed.data.basedOn !== latest.version) return mine.some((row) => row.version === parsed.data.basedOn) ? refuse(409, "version_conflict") : refuse(404, "not_found");
    const { runId, version } = parsed.data.source;
    if (!versions.includes(`${runId}/${version}`)) return refuse(404, "not_found");
    if (state.erased.has(runId)) return refuse(409, "run_erased");
    if (latest && latest.runId === runId && latest.runVersion === version && latest.contents.join() === parsed.data.contents.join()) return refuse(409, "unchanged_report");
    const row = { displayId: reportId ?? `RPT-${String(new Set(state.drafts.map((draft) => draft.displayId)).size + 1).padStart(4, "0")}`, version: (latest?.version ?? 0) + 1,
      recordId: randomUUID(), runId, runVersion: version, runRecordId: randomUUID(), contents: parsed.data.contents,
      savedAt: new Date(Date.UTC(2026, 11, 25, 10, 0, state.clock++)).toISOString() };
    state.drafts.push(row);
    state.keys.set(idempotencyKey, { text, row });
    return [201, view(row)];
  }
  const fetcher = async (input, init = {}) => {
    const [status, body] = handle(init.method ?? "GET", input.replace("/api/control", ""), { idempotencyKey: init.headers?.["idempotency-key"] }, init.body ? JSON.parse(init.body) : undefined);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json" } });
  };
  return { state, fetcher, writes: () => state.requests.filter((request) => request.method !== "GET") };
}

test("a save sends the cited run version, the fixed parts and the one audience, and nothing else", async () => {
  const service = draftService();
  const sent = [];
  const spy = (input, init) => { sent.push({ input, init }); return service.fetcher(input, init); };
  // Parts in another order, one twice and one that is no fixed choice: the body holds the fixed parts in their order.
  const outcome = await saveDraft({ runId: "RUN-0001", version: 2, contents: ["limits", "inputs", "inputs", "a note typed by a person", "difference"] }, null, memoryKeys(), spy);
  assert.equal(outcome.kind, "ok");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].input, "/api/control/v1/personal/reports");
  assert.equal(sent[0].init.method, "POST");
  assert.equal(sent[0].init.body, '{"source":{"runId":"RUN-0001","version":2},"contents":["answer","inputs","difference","limits"],"audience":"only_you"}');
  assert.deepEqual(Object.keys(sent[0].init.headers).sort(), ["accept", "content-type", "idempotency-key"]);
  assert.match(sent[0].init.headers["idempotency-key"], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // The next version names the draft in the path and the version it continues in the body.
  const next = await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, { reportId: "RPT-0001", basedOn: 1 }, memoryKeys(), spy);
  assert.equal(next.kind, "ok");
  assert.equal(sent[1].input, "/api/control/v1/personal/reports/RPT-0001/versions");
  assert.equal(sent[1].init.body, '{"basedOn":1,"source":{"runId":"RUN-0001","version":1},"contents":["answer","inputs","limits"],"audience":"only_you"}');
  // No address carries a query or a figure, and the request is one the contract accepts.
  for (const { input, init } of sent) {
    assert.doesNotMatch(input, /[?&=]|\d{5,}/);
    assert.doesNotMatch(init.body, /closingCash|runwayMonths|A-0[1-6]|inputs"\s*:\s*\{|title|note"/);
  }
  assert.equal(CreateReportRequest.safeParse(JSON.parse(sent[0].init.body)).success, true);
  assert.equal(NewReportVersionRequest.safeParse(JSON.parse(sent[1].init.body)).success, true);

  // What a draft cannot hold is refused before anything is sent: version 1 has no version before it, and ids come from the lists.
  for (const choice of [{ runId: "RUN-0001", version: 1, contents: ["difference"] }, { runId: "run one", version: 1, contents: [] }, { runId: "RUN-0001", version: 0, contents: [] },
    { runId: "RUN-0001", version: 1.5, contents: [] }, { runId: "0f8fad5b-d9cb-469f-a165-70867728950e", version: 1, contents: [] }]) {
    const refused = await saveDraft(choice, null, memoryKeys(), spy);
    assert.deepEqual([refused.kind, refused.code, refused.status], ["refused", "choices_out_of_range", 0], JSON.stringify(choice));
    assert.match(refused.reason, /Nothing was sent and nothing was saved\.$/);
  }
  assert.equal(draftRequest({ runId: "RUN-0001", version: 1, contents: [] }, 0).success, false);
  assert.equal(sent.length, 2);
});

test("a draft is called saved only from a record the service returned that holds exactly what was sent", async () => {
  const service = draftService();
  const keys = memoryKeys();
  const choice = { runId: "RUN-0001", version: 2, contents: ["answer", "inputs", "limits"] };
  const saved = await saveDraft(choice, null, keys, service.fetcher);
  assert.equal(saved.kind, "ok");
  assert.equal(saved.replayed, false);
  assert.equal(savedDraftLabel(saved.data), "Saved to My workspace · RPT-0001 v1");
  assert.equal(savedMessage(saved), "Saved to My workspace · RPT-0001 v1.");
  assert.deepEqual([saved.data.source.runId, saved.data.source.version, saved.data.contents, saved.data.audience, saved.data.state, saved.data.review],
    ["RUN-0001", 2, ["answer", "inputs", "limits"], "only_you", "private_draft", "not_independently_reviewed"]);
  // The same request again sends the same key: the service returns the same record and the page says no second one was made.
  const again = await saveDraft(choice, null, keys, service.fetcher);
  assert.deepEqual([again.kind, again.replayed, again.data.recordId], ["ok", true, saved.data.recordId]);
  assert.equal(service.state.requests[1].idempotencyKey, service.state.requests[0].idempotencyKey);
  assert.equal(savedMessage(again), "Saved to My workspace · RPT-0001 v1. The service already held this draft; no second record was made.");
  assert.equal(service.state.drafts.length, 1);

  // Answers that are not the record of what was sent. None of them is "ok".
  const record = saved.data;
  const answers = [
    [201, "not json"], [201, {}], [201, { ...record, closingCash: 378073 }], [201, { ...record, title: "Board pack" }], [201, { ...record, audience: "project" }],
    [201, { ...record, state: "saved" }], [201, { ...record, review: "independently_reviewed" }], [201, { reports: [record] }], [200, null],
    // A readable record of something else.
    [201, { ...record, source: { ...record.source, runId: "RUN-0002" } }], [201, { ...record, source: { ...record.source, version: 1 } }],
    [201, { ...record, contents: ["answer", "limits"] }], [201, { ...record, contents: ["answer", "inputs", "monthly", "limits"] }],
    [201, { ...record, version: 2, previousVersion: 1 }],
  ];
  for (const scripted of answers) {
    service.state.next.push(scripted);
    const outcome = await saveDraft({ ...choice, contents: [...choice.contents] }, null, memoryKeys(), service.fetcher);
    assert.equal(outcome.kind, "unconfirmed", JSON.stringify(scripted[1]).slice(0, 80));
    assert.match(outcome.reason, /does not call the draft saved|could not be read/);
    assert.doesNotMatch(draftProblem("save", outcome), SAVED);
  }
  // A new version must be the next version of the draft that was continued.
  for (const scripted of [[201, record], [201, { ...record, version: 3, previousVersion: 2 }], [201, { ...record, displayId: "RPT-0002", version: 2, previousVersion: 1 }]]) {
    service.state.next.push(scripted);
    assert.equal((await saveDraft(choice, { reportId: "RPT-0001", basedOn: 1 }, memoryKeys(), service.fetcher)).kind, "unconfirmed");
  }
  service.state.next.push([201, { ...record, version: 2, previousVersion: 1 }]);
  assert.equal((await saveDraft(choice, { reportId: "RPT-0001", basedOn: 1 }, memoryKeys(), service.fetcher)).kind, "ok");
  assert.equal(service.state.drafts.length, 1);
});

test("every refusal is a plain state with its reason, and none of them reads as saved", async () => {
  const choice = { runId: "RUN-0001", version: 2, contents: ["answer", "limits"] };
  const expected = [
    [[401, { error: "session_required" }], "signed_out"], [[401, { error: "unauthorized" }], "signed_out"], [[409, { error: "workspace_changed" }], "changed"],
    [[404, { error: "not_found" }], "not_found"],
    [[403, { error: "personal_workspace_not_offered" }], "not_offered"], [[503, { error: "personal_workspace_unavailable" }], "not_offered"],
    [[409, { error: "authenticated_mode_required" }], "not_offered"], [[403, { error: "verified_email_required" }], "not_offered"], [[404, "Not Found"], "not_offered"],
    [[409, { error: "run_erased" }], "refused"], [[409, { error: "run_not_reproduced" }], "refused"], [[409, { error: "audience_unavailable" }], "refused"],
    [[409, { error: "unchanged_report" }], "refused"], [[409, { error: "report_limit_reached" }], "refused"], [[409, { error: "version_conflict" }], "refused"],
    [[409, { error: "idempotency_conflict" }], "refused"], [[400, { error: "invalid_request" }], "refused"], [[413, { error: "payload_too_large" }], "refused"],
    [[500, { error: "internal" }], "unconfirmed"], [[502, "Bad Gateway"], "unconfirmed"], [[503, "upstream timed out"], "unconfirmed"],
  ];
  // After a lost answer the page passes these words through saveProblem: none of them then says that nothing was saved.
  const afterLostAnswer = (words) => assert.doesNotMatch(saveProblem(words, true), /nothing (new )?was/i, words);
  for (const [scripted, kind] of expected) {
    const service = draftService();
    service.state.next.push(scripted);
    const outcome = await saveDraft(choice, null, memoryKeys(), service.fetcher);
    assert.equal(outcome.kind, kind, JSON.stringify(scripted));
    const words = draftProblem("save", outcome);
    assert.doesNotMatch(words, SAVED, words);
    assert.match(words, /Nothing (new )?was saved|may or may not be stored|signed out/, words);
    afterLostAnswer(words);
    assert.equal(service.state.drafts.length, 0);
  }
  // Each named refusal of the draft routes has its own words, and the contract lists it as a 409.
  for (const [code, words] of [["run_erased", /figures of this run were erased/], ["run_not_reproduced", /did not get the stored result/], ["audience_unavailable", /\u201cOnly you\u201d and for no other/],
    ["unchanged_report", /already holds exactly these choices/], ["report_limit_reached", /at most 200 report versions/]]) {
    assert.equal({ ...PERSONAL_ERRORS, ...REPORT_ERRORS }[code], 409);
    const outcome = draftOutcome("write", 409, code);
    assert.equal(outcome.kind, "refused");
    assert.match(outcome.reason, words);
    assert.match(outcome.reason, /Nothing was saved\.$/);
    // On a read the same code is no named refusal of a save.
    assert.notEqual(draftOutcome("read", 409, code).kind, "refused");
  }
  assert.match(draftOutcome("write", 409, "version_conflict").reason, /A newer version of this draft exists\. Reopen the draft/);
  // A code this client does not know is never read as stored.
  for (const [status, code] of [[409, "self_check_required"], [409, "something_new"], [403, "something_new"], [503, "something_new"], [418, ""]])
    assert.notEqual(draftOutcome("write", status, code).kind, "ok", `${status} ${code}`);
  // The request is cut off, or this browser cannot make a request key.
  const cut = await saveDraft(choice, null, memoryKeys(), async () => { throw new TypeError("network"); });
  assert.deepEqual([cut.kind, cut.status], ["unconfirmed", null]);
  assert.match(cut.reason, /A draft may or may not be stored\. Trying again is safe: it cannot be saved twice\./);
  const noKey = await saveDraft(choice, null, { keyFor: async () => { throw new Error("no crypto"); }, forget() {} }, async () => { throw new Error("must not be called"); });
  assert.deepEqual([noKey.kind, noKey.code], ["refused", "request_key_unavailable"]);
  afterLostAnswer(noKey.reason);
  // After the service said the key holds another request, the key is forgotten so the next try uses a new one.
  const service = draftService();
  const keys = memoryKeys();
  service.state.next.push([409, { error: "idempotency_conflict" }]);
  assert.equal((await saveDraft(choice, null, keys, service.fetcher)).kind, "refused");
  assert.equal((await saveDraft(choice, null, keys, service.fetcher)).kind, "ok");
  assert.notEqual(service.state.requests[0].idempotencyKey, service.state.requests[1].idempotencyKey);
});

test("the service's own rules reach the page as refusals: another audience, an erased run, an old version, unchanged choices", async () => {
  const service = draftService();
  const keys = memoryKeys();
  const first = await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, null, keys, service.fetcher);
  assert.equal(first.kind, "ok");
  const target = { reportId: first.data.displayId, basedOn: first.data.version };
  // The same choices again as the next version: nothing new to save.
  const unchanged = await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, target, keys, service.fetcher);
  assert.deepEqual([unchanged.kind, unchanged.code], ["refused", "unchanged_report"]);
  const second = await saveDraft({ runId: "RUN-0001", version: 2, contents: ["inputs", "difference"] }, target, keys, service.fetcher);
  assert.deepEqual([second.kind, second.data.displayId, second.data.version, second.data.previousVersion], ["ok", "RPT-0001", 2, 1]);
  // Continuing the version the page read before is a conflict; the page says to reopen.
  const stale = await saveDraft({ runId: "RUN-0002", version: 1, contents: [] }, target, keys, service.fetcher);
  assert.deepEqual([stale.kind, stale.code], ["refused", "version_conflict"]);
  // A run version, or a draft, that the workspace does not hold.
  for (const [choice, to] of [[{ runId: "RUN-0009", version: 1, contents: [] }, null], [{ runId: "RUN-0001", version: 7, contents: [] }, null],
    [{ runId: "RUN-0001", version: 1, contents: [] }, { reportId: "RPT-0007", basedOn: 1 }]]) {
    const missing = await saveDraft(choice, to, keys, service.fetcher);
    assert.equal(missing.kind, "not_found");
    assert.equal(draftProblem("save", missing), "The service did not find this run version, or this draft, in your workspace. Nothing was saved.");
  }
  // The figures of the run were erased.
  service.state.erased.add("RUN-0002");
  const erased = await saveDraft({ runId: "RUN-0002", version: 1, contents: [] }, null, keys, service.fetcher);
  assert.deepEqual([erased.kind, erased.code], ["refused", "run_erased"]);
  // This client can send one audience only. A service asked for another answers 409, which is a refusal here too.
  const [status, body] = [409, { error: "audience_unavailable" }];
  assert.equal(draftOutcome("write", status, body.error).kind, "refused");
  assert.equal(draftRequest({ runId: "RUN-0001", version: 1, contents: [] }).data.audience, "only_you");
  assert.equal(service.state.drafts.length, 2);
  assert.ok(service.writes().every((request) => request.method === "POST" && /^\/v1\/personal\/reports(\/RPT-[0-9]{4}\/versions)?$/.test(request.path)));
});

test("drafts are offered only after the service returned a list this page could read", async () => {
  const service = draftService();
  const empty = await listDrafts(undefined, service.fetcher);
  assert.deepEqual([empty.kind, empty.data], ["ok", { reports: [] }]);
  await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, null, memoryKeys(), service.fetcher);
  await saveDraft({ runId: "RUN-0002", version: 1, contents: [] }, null, memoryKeys(), service.fetcher);
  const listed = await listDrafts(undefined, service.fetcher);
  assert.deepEqual(listed.data.reports.map((draft) => [draft.displayId, draft.version, draft.source.runId]), [["RPT-0002", 1, "RUN-0002"], ["RPT-0001", 1, "RUN-0001"]]);
  assert.equal(service.state.requests.at(-1).method, "GET");
  assert.equal(service.state.requests.at(-1).path, "/v1/personal/reports");

  // Everything else leaves the report step without drafts.
  for (const [scripted, kind] of [[[401, { error: "session_required" }], "signed_out"], [[409, { error: "workspace_changed" }], "changed"], [[404, { error: "not_found" }], "not_found"], [[404, "Not Found"], "not_offered"],
    [[403, { error: "personal_workspace_not_offered" }], "not_offered"], [[503, { error: "personal_workspace_unavailable" }], "not_offered"],
    [[409, { error: "authenticated_mode_required" }], "not_offered"], [[500, "oops"], "unconfirmed"],
    // A 200 this page cannot read as a list of drafts: a figure, another audience, a run list, no list.
    [[200, { reports: [{ ...listed.data.reports[0], closingCash: 1 }] }], "unconfirmed"], [[200, { reports: [{ ...listed.data.reports[0], audience: "project" }] }], "unconfirmed"],
    [[200, { runs: [] }], "unconfirmed"], [[200, []], "unconfirmed"], [[200, "ok"], "unconfirmed"]]) {
    service.state.next.push(scripted);
    assert.equal((await listDrafts(undefined, service.fetcher)).kind, kind, JSON.stringify(scripted).slice(0, 90));
  }
  const cut = await listDrafts(undefined, async () => { throw new TypeError("network"); });
  assert.deepEqual([cut.kind, cut.reason], ["unconfirmed", "The drafts in My workspace could not be read just now. Nothing is shown rather than something out of date."]);

  // The fake owner of the browser check has no draft routes: with or without a workspace, and in each of its modes,
  // the list is refused, so the page there keeps its not-stored words. Reading the list is a GET and nothing else.
  const owner = personalOwner();
  const fetcher = async (input, init = {}) => {
    const [status, body] = owner.handle(init.method ?? "GET", input.replace("/api/control", ""), { authorization: "Bearer person-a", idempotencyKey: init.headers?.["idempotency-key"] },
      init.body ? JSON.parse(init.body) : undefined);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  assert.equal((await listDrafts(undefined, fetcher)).kind, "not_found");
  assert.equal((await createWorkspace(memoryKeys(), fetcher)).kind, "ok");
  assert.equal((await listDrafts(undefined, fetcher)).kind, "not_found");
  for (const mode of ["off", "no_store", "demo"]) {
    owner.setMode(mode);
    assert.equal((await listDrafts(undefined, fetcher)).kind, "not_offered", mode);
  }
  const reads = owner.state.requests.filter((request) => request.path === "/v1/personal/reports");
  assert.equal(reads.length, 5);
  assert.ok(reads.every((request) => request.method === "GET" && request.idempotencyKey === null));
});

test("reopening reads the draft again and selects its latest version, or selects nothing and says why", async () => {
  const service = draftService();
  const keys = memoryKeys();
  const first = (await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, null, keys, service.fetcher)).data;
  await saveDraft({ runId: "RUN-0001", version: 2, contents: ["monthly", "difference"] }, { reportId: "RPT-0001", basedOn: 1 }, keys, service.fetcher);
  const versions = await readDraft("RPT-0001", undefined, service.fetcher);
  assert.deepEqual([versions.kind, versions.data.map((draft) => draft.version)], ["ok", [1, 2]]);
  assert.equal(service.state.requests.at(-1).path, "/v1/personal/reports/RPT-0001");

  // The page held version 1 in its list; the service holds version 2 now, and that is what is selected.
  const reopened = await reopenDraft(first.displayId, RUNS, undefined, service.fetcher);
  assert.equal(reopened.kind, "ok");
  assert.deepEqual(reopened.choices, { ok: true, runId: "RUN-0001", version: 2, contents: ["answer", "monthly", "difference", "limits"] });
  assert.deepEqual([reopened.latest.displayId, reopened.latest.version], ["RPT-0001", 2]);
  assert.equal(reopened.text, "Reopened RPT-0001 v2. RUN-0001 v2 and its parts are chosen above. Preview to rebuild the report from the saved run.");
  assert.doesNotMatch(reopened.text, SAVED);
  // Reopening holds no figure: the report is rebuilt from the run at the preview.
  assert.doesNotMatch(JSON.stringify(reopened), /closingCash|runwayMonths|A-0[1-6]/);

  // The run is not in the service's list of saved runs.
  const unlisted = await reopenDraft("RPT-0001", [{ displayId: "RUN-0002" }], undefined, service.fetcher);
  assert.deepEqual([unlisted.kind, unlisted.latest.version, unlisted.text], ["problem", 2, "RUN-0001 is not in your saved runs, so this draft cannot be reopened. Nothing was reopened."]);
  // The figures of the run were erased since the page read its list.
  service.state.erased.add("RUN-0001");
  const erased = await reopenDraft("RPT-0001", RUNS, undefined, service.fetcher);
  assert.deepEqual([erased.kind, erased.latest.source.erased, erased.text],
    ["problem", true, "The figures of RUN-0001 were erased, so there is nothing to rebuild this draft from. Nothing was reopened."]);
  // Another person's draft, or one that does not exist, is the same answer.
  const missing = await reopenDraft("RPT-0009", RUNS, undefined, service.fetcher);
  assert.deepEqual(missing, { kind: "problem", latest: null, text: "The service did not find this draft in your workspace. Nothing was reopened." });
  service.state.signedIn = false;
  assert.deepEqual(await reopenDraft("RPT-0001", RUNS, undefined, service.fetcher), { kind: "signed_out" });
  service.state.signedIn = true;
  // Another account signed in since: the draft of that number would be another person's, so nothing is reopened.
  service.state.next.push([409, { error: "workspace_changed" }]);
  assert.deepEqual(await reopenDraft("RPT-0001", RUNS, undefined, service.fetcher), { kind: "changed" });
  // Records of another draft, versions out of order, or no version: nothing is reopened.
  const [v1, v2] = versions.data;
  for (const reports of [[], [v2, v1], [v1, v1], [v2], [v1, { ...v2, displayId: "RPT-0002" }]]) {
    service.state.next.push([200, { reports }]);
    const outcome = await readDraft("RPT-0001", undefined, service.fetcher);
    assert.deepEqual([outcome.kind, outcome.reason], ["unconfirmed", "The service returned no version, records of another draft, or versions out of order. Nothing was reopened."]);
  }
  service.state.next.push([503, { error: "personal_workspace_unavailable" }]);
  const refused = await reopenDraft("RPT-0001", RUNS, undefined, service.fetcher);
  assert.deepEqual([refused.kind, refused.text], ["problem", "This deployment has no durable store for personal workspaces. Nothing was reopened."]);
  assert.equal(service.writes().length, 2, "reading and reopening send no write");
});

test("the state beside the heading says saved only while a stored draft holds exactly what is chosen", async () => {
  const service = draftService();
  const keys = memoryKeys();
  const one = (await saveDraft({ runId: "RUN-0001", version: 2, contents: ["inputs"] }, null, keys, service.fetcher)).data;
  const two = (await saveDraft({ runId: "RUN-0002", version: 1, contents: [] }, null, keys, service.fetcher)).data;
  const drafts = [two, one];
  assert.equal(DRAFT_NOT_SAVED_STATE, "private draft · not saved");
  assert.deepEqual(draftState(drafts, { runId: "RUN-0001", version: 2, contents: ["limits", "inputs", "answer"] }), { saved: true, text: "Saved to My workspace · RPT-0001 v1" });
  assert.equal(heldDraft(drafts, { runId: "RUN-0002", version: 1, contents: [] }), two);
  for (const selection of [null, { runId: "RUN-0001", version: 1, contents: ["inputs"] }, { runId: "RUN-0001", version: 2, contents: [] },
    { runId: "RUN-0001", version: 2, contents: ["inputs", "monthly"] }, { runId: "RUN-0002", version: 2, contents: ["inputs"] }]) {
    assert.deepEqual(draftState(drafts, selection), { saved: false, text: "private draft · not saved" }, JSON.stringify(selection));
    assert.equal(heldDraft(drafts, selection), null);
  }
  assert.deepEqual(draftState([], { runId: "RUN-0001", version: 2, contents: ["inputs"] }), { saved: false, text: "private draft · not saved" });
  // After a lost answer that draft may have been stored, so the state does not deny it.
  assert.deepEqual(draftState([], { runId: "RUN-0001", version: 2, contents: ["inputs"] }, true), { saved: false, text: "private draft · save not confirmed" });
  assert.equal(draftState(drafts, { runId: "RUN-0001", version: 2, contents: ["inputs"] }, true).text, "Saved to My workspace · RPT-0001 v1");
  // After a save the draft's latest version is first; after a reopen it keeps its place. A draft is listed once.
  const next = (await saveDraft({ runId: "RUN-0001", version: 1, contents: [] }, { reportId: "RPT-0001", basedOn: 1 }, keys, service.fetcher)).data;
  assert.deepEqual(withDraft(drafts, next, "first").map((draft) => `${draft.displayId} v${draft.version}`), ["RPT-0001 v2", "RPT-0002 v1"]);
  assert.deepEqual(withDraft(drafts, next, "same").map((draft) => `${draft.displayId} v${draft.version}`), ["RPT-0002 v1", "RPT-0001 v2"]);
  assert.deepEqual(withDraft([two], next, "same").map((draft) => draft.displayId), ["RPT-0001", "RPT-0002"]);
  // The earlier version's choices are no longer what the draft holds.
  assert.equal(draftState(withDraft(drafts, next, "first"), { runId: "RUN-0001", version: 2, contents: ["inputs"] }).saved, false);
});

test("a repeated save that returns an earlier version never puts it over the draft's latest version", async () => {
  const service = draftService();
  const keys = memoryKeys();
  const first = { runId: "RUN-0001", version: 2, contents: ["inputs"] };
  const one = await saveDraft(first, null, keys, service.fetcher);
  const two = await saveDraft({ runId: "RUN-0001", version: 1, contents: [] }, { reportId: "RPT-0001", basedOn: 1 }, keys, service.fetcher);
  const other = await saveDraft({ runId: "RUN-0002", version: 1, contents: [] }, null, keys, service.fetcher);
  const drafts = withDraft(withDraft(withDraft([], one.data, "first"), two.data, "first"), other.data, "first");
  assert.deepEqual(drafts.map((draft) => `${draft.displayId} v${draft.version}`), ["RPT-0002 v1", "RPT-0001 v2"]);

  // The first choices again as a new draft: the same request, so the same key, and the service returns the record it made for it.
  const again = await saveDraft(first, null, keys, service.fetcher);
  assert.deepEqual([again.kind, again.replayed, again.data.displayId, again.data.version], ["ok", true, "RPT-0001", 1]);
  assert.equal(service.state.drafts.length, 3);
  // The draft has moved on to v2. The page must not call v1 the latest version, nor offer a v2 the service would refuse.
  for (const place of ["first", "same"]) {
    const after = withDraft(drafts, again.data, place);
    assert.deepEqual(after.map((draft) => `${draft.displayId} v${draft.version}`), ["RPT-0002 v1", "RPT-0001 v2"], place);
    assert.equal(heldDraft(after, first), null, place);
    assert.deepEqual(draftState(after, first), { saved: false, text: DRAFT_NOT_SAVED_STATE }, place);
    const open = after.find((draft) => draft.displayId === again.data.displayId);
    assert.equal((await saveDraft(first, { reportId: open.displayId, basedOn: open.version }, memoryKeys(), service.fetcher)).kind, "ok", place);
    service.state.drafts.pop();
  }
});

test("the report module's draft helpers compare and select choices, and the download words stay true in both states", () => {
  const draft = { source: { runId: "RUN-0001", version: 2, erased: false }, contents: ["answer", "inputs", "limits"] };
  assert.equal(sameChoices(draft, { runId: "RUN-0001", version: 2, contents: ["inputs"] }), true);
  assert.equal(sameChoices(draft, { runId: "RUN-0001", version: 2, contents: ["limits", "answer", "inputs", "something else"] }), true);
  for (const selection of [null, { runId: "RUN-0001", version: 1, contents: ["inputs"] }, { runId: "RUN-0002", version: 2, contents: ["inputs"] }, { runId: "RUN-0001", version: 2, contents: [] },
    { runId: "RUN-0001", version: 2, contents: ["inputs", "difference"] }])
    assert.equal(sameChoices(draft, selection), false, JSON.stringify(selection));
  assert.deepEqual(reopenChoices(draft, RUNS), { ok: true, runId: "RUN-0001", version: 2, contents: ["answer", "inputs", "limits"] });
  assert.deepEqual(reopenChoices({ ...draft, contents: ["limits", "monthly", "typed"] }, RUNS).contents, ["answer", "monthly", "limits"]);
  assert.deepEqual(reopenChoices(draft, []), { ok: false, reason: "RUN-0001 is not in your saved runs, so this draft cannot be reopened." });
  assert.deepEqual(reopenChoices({ ...draft, source: { ...draft.source, erased: true } }, RUNS),
    { ok: false, reason: "The figures of RUN-0001 were erased, so there is nothing to rebuild this draft from." });
  assert.deepEqual(partNames(["limits", "difference", "answer"]), ["The answer", "What changed from the version before", "Method and limits"]);
  assert.deepEqual(partNames(CONTENT_CHOICES.map((choice) => choice.id)).length, 5);

  // Without drafts the words are the ones the report step always had. With drafts it no longer says that none is stored.
  assert.equal(downloadNote("gefi-private-report-RUN-0001-v1.json", false),
    "Download started: gefi-private-report-RUN-0001-v1.json. The file was made in this browser. Nothing was sent to the service and no report is stored there.");
  assert.equal(downloadNote("gefi-private-report-RUN-0001-v1.json", true),
    "Download started: gefi-private-report-RUN-0001-v1.json. The file was made in this browser. The download sent nothing to the service.");
  for (const words of [DRAFTS_KEPT_TEXT, STORED_DRAFT_TEXT, DRAFT_NOT_SAVED_STATE, downloadNote("x.json", true)]) {
    assert.doesNotMatch(words, SAVED);
    assert.doesNotMatch(words, /approved|reviewed by|verified by|signed off|certified|shared/i);
  }
  assert.match(DRAFTS_KEPT_TEXT, /as a record of your choices\. The report with its figures is rebuilt in this browser from the saved run each time/);
  assert.match(STORED_DRAFT_TEXT, /holds your choices only[\s\S]*It holds no figure and no text of yours/);
  assert.notEqual(DRAFTS_KEPT_TEXT, NOT_STORED_TEXT);
});

test("a list of drafts that could not be read is said on the page, which then does not know that nothing is stored", async () => {
  const service = draftService();
  await saveDraft({ runId: "RUN-0001", version: 1, contents: ["inputs"] }, null, memoryKeys(), service.fetcher);
  // A draft is stored and the list cannot be read: cut off, no answer from the service behind the website, a gateway
  // error, a store that failed, or an answer that is no list of drafts.
  assert.equal(draftsUnread(await listDrafts(undefined, async () => { throw new TypeError("network"); })), true);
  for (const scripted of [[503, { error: "control_api_unavailable" }], [503, "upstream timed out"], [502, "Bad Gateway"], [500, "oops"],
    [503, { error: "personal_workspace_unavailable" }], [200, { reports: "none" }]]) {
    service.state.next.push(scripted);
    assert.equal(draftsUnread(await listDrafts(undefined, service.fetcher)), true, JSON.stringify(scripted));
  }
  assert.equal(service.state.drafts.length, 1);
  // A service that answered that it keeps no drafts here, or none for this person, is taken at its word.
  for (const scripted of [[404, { error: "not_found" }], [404, "Not Found"], [403, { error: "personal_workspace_not_offered" }], [409, { error: "authenticated_mode_required" }]]) {
    service.state.next.push(scripted);
    assert.equal(draftsUnread(await listDrafts(undefined, service.fetcher)), false, JSON.stringify(scripted));
  }
  assert.match(DRAFTS_UNREAD_TEXT, /could not be read just now[\s\S]*cannot say whether a draft of this report is stored/);
  assert.doesNotMatch(DRAFTS_UNREAD_TEXT, SAVED);
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../../components/m8/personal/stored-drafts.tsx"), /else setUnread\(draftsUnread\(outcome\)\);/);
  assert.match(read("../../components/m8/personal/personal-report.tsx"), /\{drafts\.unread && <p [^>]*data-testid="personal-report-drafts-unread">\{DRAFTS_UNREAD_TEXT\}<\/p>\}/);
});

test("the page keeps its not-stored words by default, offers no text field for a draft and uses only the draft routes it names", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const client = read("./personal-stored-report.ts");
  const panel = read("../../components/m8/personal/stored-drafts.tsx");
  const page = read("../../components/m8/personal/personal-report.tsx");
  const routes = read("../../../../api/src/personal/routes.ts");

  // The report step shows the stored words only under `drafts.on`, which is true only after the list was read.
  assert.match(page, /\{drafts\.on\s*\?\s*<span[^>]*data-testid="personal-report-state">\{draftState\.text\}<\/span>\s*:\s*<span[^>]*data-testid="personal-report-state">\{REPORT_STATE\} · not stored<\/span>\}/);
  assert.match(page, /\{drafts\.on \? <p data-testid="personal-report-drafts-kept">\{DRAFTS_KEPT_TEXT\}<\/p> : <p data-testid="personal-report-not-stored">\{NOT_STORED_TEXT\}<\/p>\}/);
  assert.match(page, /downloadNote\(file\.name, drafts\.on\)/);
  assert.match(panel, /if \(!drafts\.on\) return null;/);
  assert.match(panel, /on: list !== null,/);
  assert.match(panel, /if \(outcome\.kind === "ok"\) setList\(outcome\.data\.reports\);/);
  assert.equal((panel.match(/setList\(/g) ?? []).length, 3, "the list is set from the service's list, a confirmed save and a reopened draft only");

  // The saved words are made in one place and used only with a record the service returned.
  assert.equal((client.match(/Saved to My workspace/g) ?? []).length, 1);
  assert.deepEqual([...client.matchAll(/savedDraftLabel\(([a-z.]+)\)/g)].map((match) => match[1]), ["held", "outcome.data"]);
  assert.deepEqual([...panel.matchAll(/savedDraftLabel\(([a-z.]+)\)/g)].map((match) => match[1]), ["held"]);
  assert.doesNotMatch(panel, SAVED);
  assert.doesNotMatch(page, /Saved to My workspace|savedDraftLabel|savedMessage/);

  // No text can be typed for a draft: the panel has buttons only, and the page's inputs are still radios and tick boxes.
  assert.doesNotMatch(panel, /<input|<textarea|<select|contentEditable/);
  assert.equal((page.match(/<input\b/g) ?? []).length, (page.match(/<input type="(radio|checkbox)"/g) ?? []).length);
  for (const [name, text] of [["client", client], ["panel", panel]]) {
    assert.doesNotMatch(text, /approved|reviewed by|verified by|signed off|certified/i, name);
    assert.doesNotMatch(text, /localStorage|indexedDB|document\.cookie|XMLHttpRequest|sendBeacon/, name);
  }
  // Each Reopen button names its draft by its label. Hidden text in the last column of the scrolling table is not
  // clipped by it and made the whole page scroll sideways at 320 px.
  assert.match(panel, /<button [^>]*aria-label=\{`Reopen \$\{draft\.displayId\}`\}/);
  assert.doesNotMatch(panel, /sr-only/);
  // Neither the panel nor the client can reach the service by itself: both use the requests of the open workspace they are given.
  assert.doesNotMatch(panel + client, /\bfetch\(|browserFetch|forWorkspace/);

  // The client names three addresses, each of them a route the API registers, and none of the routes this page does not use.
  assert.deepEqual([...client.matchAll(/[`"](\/reports[^`"]*)[`"]/g)].map((match) => match[1]).sort(),
    ["/reports", "/reports", "/reports/${encodeURIComponent(reportId)}", "/reports/${encodeURIComponent(target.reportId)}/versions"]);
  assert.match(routes, /PERSONAL_PREFIX = "\/v1\/personal"/);
  for (const route of ["app.post(`${PERSONAL_PREFIX}/reports`,", "app.get(`${PERSONAL_PREFIX}/reports`,", "app.get(`${PERSONAL_PREFIX}/reports/:reportId`,",
    "app.post(`${PERSONAL_PREFIX}/reports/:reportId/versions`,"]) assert.ok(routes.includes(route), route);
  assert.doesNotMatch(client + panel, /\/self-check|\/export|\/erasure/);
  assert.doesNotMatch(client, /method: "(PUT|PATCH|DELETE)"/);
});
