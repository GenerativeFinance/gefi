import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkExportBinding, exportNotice, verifyExport } from "./grounded-document.ts";

// Committed synthetic captures of the export route. They are test inputs only.
const capture = (name) => JSON.parse(readFileSync(new URL(`../../../../../docs/generative/evidence/memo-export-route-2026-12-08/downloads/export-${name}-200.json`, import.meta.url), "utf8"));
const selected = (e, change = {}) => ({ tenantId: "memo-export-fixture", projectId: "memo-project", modelId: "00000000-0000-4000-8000-000000000077",
  recipientSubject: "github|1403", draftId: e.id, parentDraftId: e.revision.parentDraftId, ...change });
const mismatch = { code: "document_export_mismatch" };
/** The fields of a verified document that the export is compared with. */
const document = (e) => ({ raw: { draft: e.draft, specific: e.specific }, data: { id: e.id, digest: e.digest, capability: "ic-credit-memo-generator",
  parentDraftId: e.revision.parentDraftId, context: { projectId: "memo-project", modelId: e.exportScope.modelId, period: e.period } } });
const request = { tenantId: "memo-export-fixture", recipientSubject: "github|1403" };

test("a package for the submitted recipient passes and names no newer revision", async () => {
  const e = capture("01"), file = await verifyExport(e, document(e), false, request);
  assert.equal(file.recipientSubject, "github|1403");
  assert.deepEqual(file.supersededByDraftIds, []);
  assert.match(exportNotice(e, file), /for github\|1403\. No newer revision was recorded at the time of this download/);
  assert.equal(JSON.parse(file.text).exportScope.recipientSubject, "github|1403", "the saved file holds the binding");
});

test("an approved package that was replaced names its successor and does not call it approved", async () => {
  const e = capture("04"), file = await verifyExport(e, document(e), true, request), notice = exportNotice(e, file);
  assert.deepEqual(file.supersededByDraftIds, ["6c0aa8de-18d7-45fb-99dc-6d4f73a1be90"]);
  assert.match(notice, /A newer revision is recorded: 6c0aa8de-18d7-45fb-99dc-6d4f73a1be90\. The downloaded file says so too\. A newer revision may not be reviewed yet/);
  assert.equal(JSON.parse(file.text).revision.state, "superseded");
  const child = capture("05");
  assert.deepEqual(checkExportBinding(child, selected(child)).supersededByDraftIds, []);
});

test("another recipient, organization, project, model or parent revision fails", async () => {
  const other = capture("19");
  await assert.rejects(verifyExport(other, document(other), false, request), mismatch);
  assert.equal((await verifyExport(other, document(other), false, { ...request, recipientSubject: "github|1402" })).recipientSubject, "github|1402");
  const e = capture("04");
  for (const change of [{ tenantId: "other" }, { projectId: "other" }, { modelId: crypto.randomUUID() }, { recipientSubject: "github|1" }, { parentDraftId: crypto.randomUUID() }])
    assert.throws(() => checkExportBinding(e, selected(e, change)), mismatch);
});

test("a contradictory or incomplete revision state fails", () => {
  const successor = "6c0aa8de-18d7-45fb-99dc-6d4f73a1be90";
  for (const change of [
    (e) => { e.revision.state = "no_recorded_successor"; },
    (e) => { e.revision.supersededByDraftIds = []; },
    (e) => { e.revision.supersededByDraftIds = [e.id]; },
    (e) => { e.revision.supersededByDraftIds = [successor, successor]; },
    (e) => { e.revision.supersededByDraftIds = ["next"]; },
    (e) => { e.revision.state = "current"; },
    (e) => { delete e.revision.parentDraftId; },
    (e) => { delete e.revision; },
    (e) => { delete e.exportScope; },
    (e) => { delete e.exportScope.recipientSubject; },
  ]) {
    const e = capture("04"), expected = selected(e);
    change(e);
    assert.throws(() => checkExportBinding(e, expected), mismatch);
  }
});
