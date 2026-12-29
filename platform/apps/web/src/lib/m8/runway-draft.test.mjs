import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "../../../scripts/fixtures/gfm38-workspace-runway.mjs";
import { canonicalRequest, datedItems, draftChanges, isDate, requestModel, setItemDate, setWorkspaceModel } from "./runway-draft.ts";

const request = fixture().request;
request.input.cash.events = [{ id: "laptop", date: "2026-02-20", amountMinor: "-9007199254740993", currency: "USD" }];
const text = JSON.stringify(request, null, 2);
const paths = (value, prefix = "") => typeof value === "object" && value !== null
  ? Object.entries(value).flatMap(([key, item]) => paths(item, `${prefix}/${key}`)) : [[prefix, value]];

test("dated items use the person's own ids, dates and signed amounts", () => {
  assert.deepEqual(datedItems(text).map(({ key, label, date }) => [key, label, date]), [
    ["event-0", "Cash event laptop (-90,071,992,547,409.93 USD)", "2026-02-20"],
    ["funding-0", "Funding seed (500.00 USD)", "2026-02-10"],
    ["hire-start-0", "Hire eng, start date (310.00 USD a month)", "2026-01-16"],
    ["hire-start-1", "Hire ops, start date (62.00 USD a month)", "2026-02-01"],
    ["hire-end-1", "Hire ops, end date (62.00 USD a month)", "2026-03-15"],
  ]);
});

test("changing one date leaves every other value, amounts included, exactly as typed", () => {
  for (const item of datedItems(text)) {
    const next = setItemDate(text, item.key, "2026-03-10");
    const before = paths(JSON.parse(text)), after = paths(JSON.parse(next));
    const changed = after.filter(([, value], i) => value !== before[i][1]);
    assert.equal(changed.length, 1, item.key);
    assert.equal(changed[0][1], "2026-03-10");
    assert.match(next, /"amountMinor": "-9007199254740993"/);
  }
  assert.equal(setItemDate(JSON.stringify(request), "funding-0", "2026-03-10").includes("\n"), false);
});

test("malformed text, an unknown item or an impossible date changes nothing", () => {
  assert.deepEqual(datedItems("{"), []);
  assert.deepEqual(datedItems("[]"), []);
  assert.deepEqual(datedItems('{"input":{"cash":null,"funding":[null,{"id":"x"}]}}'), []);
  assert.equal(setItemDate("{", "funding-0", "2026-03-10"), null);
  assert.equal(setItemDate(text, "funding-9", "2026-03-10"), null);
  for (const date of ["", "2026-02-30", "10/03/2026"]) { assert.equal(isDate(date), false); assert.equal(setItemDate(text, "funding-0", date), null); }
});

test("a draft is unchanged when only its layout differs and names what moved otherwise", () => {
  assert.equal(canonicalRequest(text), canonicalRequest(JSON.stringify(request)));
  assert.equal(canonicalRequest("{"), null);
  assert.equal(draftChanges(text, JSON.stringify(request)), "");
  const moved = setItemDate(text, "funding-0", "2026-03-10");
  assert.notEqual(canonicalRequest(moved), canonicalRequest(text));
  assert.equal(draftChanges(text, moved), "Funding seed moves from 2026-02-10 to 2026-03-10. Nothing else changes.");
  const more = JSON.parse(moved);
  more.input.cash.openingCashMinor = "1";
  assert.match(draftChanges(text, JSON.stringify(more)), /to 2026-03-10\. Other inputs also changed\.$/);
  more.input.funding[0].date = "2026-02-10";
  assert.equal(draftChanges(text, JSON.stringify(more)), "The inputs have changed.");
  assert.equal(draftChanges(text, "{"), "The draft cannot be read as a request yet.");
  assert.equal(canonicalRequest(setItemDate(moved, "funding-0", "2026-02-10")), canonicalRequest(text));
});

test("choosing a workspace model writes only its id and revision", () => {
  const model = { id: "e4380000-0000-4000-8000-000000000009", version: 7 };
  const next = JSON.parse(setWorkspaceModel(text, model));
  assert.deepEqual(next, { ...request, modelId: model.id, modelVersion: 7 });
  assert.deepEqual(JSON.parse(setWorkspaceModel(" ", model)), { modelId: model.id, modelVersion: 7, input: {} });
  assert.equal(setWorkspaceModel("{", model), null);
  assert.deepEqual(requestModel(text), { readable: true, id: request.modelId, version: 1 });
  assert.equal(requestModel("{").readable, false);
});
