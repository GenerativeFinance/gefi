// My workspace (#1256): erasing a saved run, through the real client against the fake owner API. Identity is simulated and
// every figure is synthetic; the real route is tested in apps/api and packages/db.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RunErasure } from "@gefi/schemas/domain/personal-report";
import { PERSONAL_ERRORS } from "@gefi/schemas/domain/personal-workspace";
import { personalOwner } from "../../../scripts/fixtures/personal-owner.mjs";
import { ERASE_FACTS, ERASE_LATER_TEXT, eraseRun, erasureOutcome, erasureProblem, versionsText } from "./personal-erasure.ts";
import { PERSONAL_API, createWorkspace, forWorkspace, listRuns, personalKeys, readRun, readRunVersion, saveRun } from "./personal-workspace.ts";

const ATLAS = { "A-01": 5_400_000, "A-02": 180_000, "A-03": 0.04, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 };
const FIVE = { ...ATLAS, "A-03": 0.05 };
const memoryKeys = () => {
  const items = new Map();
  return personalKeys({ getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, String(value)) });
};
/** A browser session of one simulated person: the client's fetcher goes to the fake owner. */
function session(owner, person) {
  const sent = [];
  const fetcher = async (input, init) => {
    sent.push({ path: input, method: init.method, body: init.body });
    const { pathname, searchParams } = new URL(input.replace(PERSONAL_API, "/v1/personal"), "http://fake");
    const [status, body] = owner.handle(init.method, pathname,
      { authorization: `Bearer ${person}`, idempotencyKey: init.headers["idempotency-key"], workspace: searchParams.get("workspace") ?? undefined }, init.body ? JSON.parse(init.body) : undefined);
    return new Response(JSON.stringify(body), { status });
  };
  return { sent, fetcher, keys: memoryKeys() };
}
/** An answer that is lost on its way: the connection, a gateway, the website's own time limit. */
const LOST = [async () => { throw new TypeError("network"); }, async () => new Response("<html>", { status: 502 }), async () => new Response('{"error":"control_api_unavailable"}', { status: 503 })];
/** Person A's page with RUN-0001 v1 and v2 on it. `onPage` is that page's way to the service for whoever is signed in by then. */
async function twoVersions() {
  const owner = personalOwner(), a = session(owner, "person-a");
  const { workspaceId } = (await createWorkspace(a.keys, a.fetcher)).data;
  assert.equal((await saveRun(ATLAS, true, undefined, a.keys, a.fetcher)).kind, "ok");
  assert.equal((await saveRun(FIVE, true, { runId: "RUN-0001", version: 1 }, a.keys, a.fetcher)).kind, "ok");
  const versions = (await readRun("RUN-0001", undefined, a.fetcher)).data.runs;
  a.sent.length = 0;
  return { owner, a, versions, workspaceId, onPage: (who) => forWorkspace(workspaceId, who.fetcher) };
}

test("without the tick nothing is sent", async () => {
  const { a, versions } = await twoVersions();
  const outcome = await eraseRun(versions, false, a.keys, a.fetcher);
  assert.deepEqual([outcome.kind, a.sent.length], ["refused", 0]);
  assert.match(outcome.reason, /^Tick the box to confirm\. Nothing was sent and nothing was erased\.$/);
  assert.equal((await eraseRun([], true, a.keys, a.fetcher)).kind, "refused");
});

test("erasing removes the figures of every version, sends none, and leaves other people's runs alone", async () => {
  const { owner, a, versions, workspaceId, onPage } = await twoVersions(), b = session(owner, "person-b");
  await createWorkspace(b.keys, b.fetcher);
  await saveRun(ATLAS, true, undefined, b.keys, b.fetcher);
  assert.equal((await eraseRun([{ ...versions[0], displayId: "RUN-0002" }], true, a.keys, onPage(a))).kind, "not_found", "a run that is not this person's");
  a.sent.length = 0;

  const outcome = await eraseRun(versions, true, a.keys, onPage(a));
  assert.equal(outcome.kind, "ok");
  assert.deepEqual(RunErasure.parse(outcome.data), outcome.data);
  assert.deepEqual(outcome.data.versions.map(({ version, recordId, inputDigest, resultDigest }) => ({ version, recordId, inputDigest, resultDigest })),
    versions.map(({ version, recordId, inputDigest, resultDigest }) => ({ version, recordId, inputDigest, resultDigest })));
  assert.deepEqual(a.sent, [{ path: `${PERSONAL_API}/runs/RUN-0001/erasure?workspace=${workspaceId}`, method: "POST", body: '{"erase":"figures_of_every_version","latestVersion":2}' }]);

  assert.deepEqual((await listRuns(undefined, a.fetcher)).data.runs, []);
  assert.equal((await readRun("RUN-0001", undefined, a.fetcher)).kind, "not_found");
  for (const version of [1, 2]) assert.equal((await readRunVersion("RUN-0001", version, undefined, a.fetcher)).kind, "not_found");
  const again = await eraseRun(versions, true, a.keys, onPage(a));
  assert.deepEqual(again, outcome, "a repeat changes nothing");
  assert.equal((await listRuns(undefined, b.fetcher)).data.runs.length, 1);
});

test("only what the page showed is erased: not another person's run with that number, and not a version saved since", async () => {
  const { owner, a, versions, onPage } = await twoVersions(), b = session(owner, "person-b");
  await createWorkspace(b.keys, b.fetcher);
  await saveRun(ATLAS, true, undefined, b.keys, b.fetcher);
  // Person B signed in from another tab and has a RUN-0001 too; person A saved v3 from another tab.
  assert.deepEqual(await eraseRun(versions, true, a.keys, onPage(b)), { kind: "changed" });
  await saveRun({ ...ATLAS, "A-03": 0.06 }, true, { runId: "RUN-0001", version: 2 }, a.keys, a.fetcher);
  const newer = await eraseRun(versions, true, a.keys, onPage(a));
  assert.deepEqual([newer.kind, newer.code], ["refused", "version_conflict"]);
  assert.match(newer.reason, /^A newer version of this run exists\. Nothing was erased\. Load the page again/);
  assert.deepEqual([(await readRun("RUN-0001", undefined, b.fetcher)).data.runs.length, (await readRun("RUN-0001", undefined, a.fetcher)).data.runs.length], [1, 3]);
});

test("a run that was not erased keeps its versions, whatever the service answered", async () => {
  const { owner, a, versions, onPage } = await twoVersions();
  assert.deepEqual(await eraseRun(versions, true, a.keys, onPage(session(owner, "nobody"))), { kind: "signed_out" });
  for (const [mode, kind] of [["off", "not_offered"], ["demo", "not_offered"], ["no_store", "not_offered"], ["store_failed", "refused"]]) {
    owner.setMode(mode);
    const outcome = await eraseRun(versions, true, a.keys, onPage(a));
    assert.equal(outcome.kind, kind, mode);
    if (kind === "refused") assert.equal(outcome.reason, "The workspace service could not do this just now. Nothing was erased. You can try again.");
  }
  owner.setMode("on");
  assert.equal((await readRun("RUN-0001", undefined, a.fetcher)).data.runs.length, 2);
});

test("the same six inputs can be saved again as a new run right after erasing", async () => {
  const { a, versions } = await twoVersions();
  await eraseRun(versions, true, a.keys, a.fetcher);
  const saved = await saveRun(ATLAS, true, undefined, a.keys, a.fetcher);
  assert.deepEqual([saved.kind, saved.data?.displayId, saved.data?.version], ["ok", "RUN-0002", 1]);

  // A tab that could not forget the old key: the service refuses that key by name, and the next try is a new save.
  const other = await twoVersions(), stuck = { ...other.a.keys, forgetRequest: async () => { throw new Error("no digest"); } };
  assert.equal((await eraseRun(other.versions, true, stuck, other.a.fetcher)).kind, "ok");
  const refused = await saveRun(ATLAS, true, undefined, other.a.keys, other.a.fetcher);
  assert.deepEqual([refused.kind, refused.code], ["refused", "idempotency_conflict"]);
  assert.equal((await saveRun(ATLAS, true, undefined, other.a.keys, other.a.fetcher)).data?.displayId, "RUN-0002");
});

test("a run is called erased only from a readable record that covers every version on the page", async () => {
  const { a, versions } = await twoVersions(), good = (await eraseRun(versions, true, a.keys, a.fetcher)).data;
  const [first, second] = good.versions;
  const answers = [
    null, {}, "erased", { ...good, versions: [first] }, { ...good, displayId: "RUN-0002" }, { ...good, erased: false },
    { ...good, versions: [first, { ...second, resultDigest: "0".repeat(64) }] }, { ...good, versions: [first, { ...second, recordId: first.recordId }] },
    { ...good, versions: [first, { ...second, inputs: FIVE }] },
  ];
  for (const body of answers) {
    const outcome = await eraseRun(versions, true, a.keys, async () => new Response(JSON.stringify(body), { status: 200 }));
    assert.equal(outcome.kind, "unconfirmed", JSON.stringify(body)?.slice(0, 80));
    assert.match(outcome.reason, /does not call it erased/);
  }
  for (const lost of LOST) {
    const outcome = await eraseRun(versions, true, a.keys, lost);
    assert.equal(outcome.kind, "unconfirmed");
    assert.match(outcome.reason, /may or may not be removed\. Trying again is safe/);
  }
});

test("no refusal reads as erased or speaks of saving", () => {
  for (const [code, status] of [...Object.entries(PERSONAL_ERRORS), ["invalid_request", 400], ["", 400], ["", 403], ["", 404], ["", 409], ["", 413], ["", 429], ["", 500], ["", 503]]) {
    const outcome = erasureOutcome(status, code);
    assert.notEqual(outcome.kind, "ok", `${status} ${code}`);
    if (outcome.kind === "refused") assert.match(outcome.reason, /Nothing was erased/, code);
    if (outcome.kind === "refused" || outcome.kind === "unconfirmed") assert.doesNotMatch(outcome.reason, /\bsaved?\b/, `${status} ${code}`);
  }
  assert.equal(erasureOutcome(401, "session_required").kind, "signed_out");
  assert.equal(erasureOutcome(404, "not_found").kind, "not_found");
  assert.equal(erasureOutcome(200, "").kind, "ok");
});

test("after a lost answer no later refusal says that nothing was erased", async () => {
  const { a, versions } = await twoVersions(), tick = await eraseRun(versions, false, a.keys, a.fetcher), newer = await eraseRun([versions[0]], true, a.keys, a.fetcher);
  assert.equal(newer.code, "version_conflict");
  for (const refusal of [tick, newer, ...Object.entries(PERSONAL_ERRORS).map(([code, status]) => erasureOutcome(status, code)), erasureOutcome(400, ""), erasureOutcome(503, "")])
    assert.doesNotMatch(erasureProblem(refusal, "RUN-0001", true), /nothing was|not erased/i, JSON.stringify(refusal));
  const earlier = "An earlier try to erase RUN-0001 was not confirmed, so its figures may already be removed.";
  assert.deepEqual([false, true].map((unsure) => erasureProblem(tick, "RUN-0001", unsure)), [tick.reason, `Tick the box to confirm. ${earlier}`]);
  // Signed out, another account or not offered: the whole page changes, and still says what became of the run.
  for (const kind of ["signed_out", "changed"]) assert.deepEqual([false, true].map((unsure) => erasureProblem({ kind }, "RUN-0001", unsure)), ["RUN-0001 was not erased.", earlier], kind);
});

test("the page says what stays, and what is not reached, before anything is saved or erased", () => {
  assert.deepEqual(ERASE_FACTS.map((fact) => fact.label), ["Removed", "Kept", "Report drafts", "Not reached"]);
  assert.match(ERASE_FACTS[1].text, /record IDs, digests and times, in My workspace and in this deployment\u2019s audit log/);
  assert.match(ERASE_FACTS[3].text, /downloaded or printed.*kept in this browser.*another tab that still shows the run.*database backups made earlier/);
  assert.match(ERASE_LATER_TEXT, /its number, record IDs, digests \(fingerprints of the figures\) and times stay/);
  // The digests carry no secret, so the page does not call them anonymous.
  assert.match(ERASE_FACTS[1].text, /A digest is a fingerprint.*a guess of all six inputs can be checked against it/);
  assert.deepEqual([[1], [2], [1, 2], [1, 2, 3], [2, 5]].map((list) => versionsText(list.map((version) => ({ version })))), ["v1", "v2", "v1 and v2", "v1 to v3", "v2 and v5"]);
});
