import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PersonalActivity } from "@gefi/schemas/domain/personal-report";
import { INPUT_IDS, NOTICE_VERSION, personalOwner } from "../../../scripts/fixtures/personal-owner.mjs";
import { activityLine, erasedRuns, readActivity } from "./personal-activity.ts";

const at = "2026-12-25T10:00:00.000Z";
const answers = (status, body) => async () => new Response(JSON.stringify(body), { status });

test("the fake owner's history matches the contract, and an erased run is named once", async () => {
  const fake = personalOwner(), write = () => ({ authorization: "Bearer person-a", idempotencyKey: randomUUID() });
  fake.handle("POST", "/v1/personal/workspace", write(), { noticeVersion: NOTICE_VERSION });
  const inputs = Object.fromEntries(INPUT_IDS.map((id, i) => [id, [250000, 40000, 0.06, 0.7, 90000, 0.01][i]]));
  const [status] = fake.handle("POST", "/v1/personal/runs", write(), { engine: "example-runway-1", inputs, dataClass: "synthetic", noticeVersion: NOTICE_VERSION, consent: { copies: "six_inputs", destination: "my_workspace" } });
  assert.equal(status, 201);
  fake.handle("POST", "/v1/personal/runs/RUN-0001/erasure", write(), { erase: "figures_of_every_version", latestVersion: 1 });
  const [, body] = fake.handle("GET", "/v1/personal/activity", write());
  const outcome = await readActivity(undefined, answers(200, body));
  assert.equal(outcome.kind, "ok");
  assert.deepEqual(outcome.data.events.map((event) => event.kind), ["run_erased", "run_saved", "workspace_created"]);
  assert.deepEqual([...erasedRuns(outcome.data.events)], ["RUN-0001"]);
});

test("every kind of event has its own words, and only a saved run can be opened", () => {
  const run = { at, displayId: "RUN-0002", version: 3 }, report = { at, displayId: "RPT-0001", version: 2 };
  const lines = [{ kind: "workspace_created", at }, { kind: "run_saved", ...run }, { kind: "run_erased", ...run }, { kind: "report_saved", ...report }, { kind: "report_self_checked", ...report }];
  assert.ok(PersonalActivity.safeParse({ total: 5, events: lines }).success);
  assert.deepEqual(lines.map((event) => activityLine(event).text), ["Created My workspace", "Saved run RUN-0002 v3", "Erased the figures of run RUN-0002, up to v3",
    "Kept report draft RPT-0001 v2", "Recorded your own checks of report RPT-0001 v2"]);
  assert.deepEqual(lines.map((event) => activityLine(event).run?.id ?? null), [null, "RUN-0002", null, null, null]);
});

test("an answer that cannot be read, a wrong count, or a figure in the answer is never shown as a history", async () => {
  const event = { kind: "run_saved", at, displayId: "RUN-0001", version: 1 };
  for (const body of [null, { events: [] }, { total: 0, events: [event] }, { total: 2, events: [event] }, { total: 1, events: [{ ...event, closingCash: 1 }] }, { total: 1, events: [{ ...event, displayId: "RPT-0001" }] }])
    assert.equal((await readActivity(undefined, answers(200, body))).kind, "unconfirmed", JSON.stringify(body));
  assert.equal((await readActivity(undefined, async () => { throw new Error("offline"); })).kind, "unconfirmed");
  assert.equal((await readActivity(undefined, answers(401, { error: "session_required" }))).kind, "signed_out");
  assert.equal((await readActivity(undefined, answers(409, { error: "workspace_changed" }))).kind, "changed");
  assert.equal((await readActivity(undefined, answers(404, { error: "not_found" }))).kind, "not_found");
});
