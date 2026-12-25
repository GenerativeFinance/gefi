// #1538: the TypeScript selection rule against hand-written decisions. evaluation/tests/test_dated_input_view.py holds
// the Python rule to the same file, so equal digests here and there mean identical ordered rows.
import { expect, it } from "vitest";
import file from "./dated-input-view-vectors.v1.json";
import { DatedInputError, datedInputView, type DatedInputRequest } from "./dated-input-view";

const request = (value: unknown) => structuredClone(value) as DatedInputRequest;

it.each(file.vectors.map(v => [v.id, v] as const))("selects as written: %s", async (_, v) => {
  const view = await datedInputView(request(v.request));
  expect({
    selected: view.selected.map(x => x.revisionId), excluded: Object.fromEntries(view.excluded.map(x => [x.deliveryId, x.reason])),
    missing: Object.fromEntries(view.missing.map(x => [`${x.entityId} ${x.period}`, x.reason])), stale: view.stale.map(x => x.entityId),
    rowSha256: view.selected.map(x => x.rowSha256), viewSha256: view.viewSha256,
  }).toEqual(v.expected);
  // Every delivered row is either selected or excluded with a reason, never dropped.
  expect(view.selected.length + view.excluded.length).toBe(v.request.rows.length);
  const reversed = request(v.request);
  reversed.rows.reverse();
  expect((await datedInputView(reversed)).viewSha256).toBe(view.viewSha256);
});

it.each(file.refusals.map(v => [v.id, v] as const))("refuses: %s", async (_, v) => {
  const error = await datedInputView(request(v.request)).then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(DatedInputError);
  expect((error as DatedInputError).code).toBe(v.code);
});

it.each(["calendar.closed", "periods", "universe", "rows"] as const)("requires a JSON array for %s", async field => {
  const base = request(file.vectors[0]!.request);
  for (const invalid of [{}, "", null, 42, true, { "2026-03-31": true }]) {
    const malformed = field === "calendar.closed"
      ? { ...base, calendar: { ...base.calendar, closed: invalid } }
      : { ...base, [field]: invalid };
    await expect(datedInputView(request(malformed))).rejects.toMatchObject({ code: "INVALID_ARRAY", field });
  }
});

it("distinguishes empty arrays from malformed collections", async () => {
  const base = request(file.vectors[0]!.request);
  const empty = { ...base, calendar: { ...base.calendar, closed: [] }, rows: [], universe: [] };
  expect((await datedInputView(empty)).selected).toEqual([]);
  await expect(datedInputView({ ...empty, periods: [] })).rejects.toMatchObject({ code: "DUPLICATE_OR_EMPTY", field: "periods" });
});
