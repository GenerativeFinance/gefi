import { describe, expect, it } from "vitest";
import { DATED_FIELDS, normalizeDated, reconcileDated } from "./dated-upload";
import { readCsv } from "./ledger-upload";

const good = ["acme", "2026-03-27", "r1", "", "value", "10.5", "EUR", "2026-03-27T16:00:00+01:00", "2026-03-27T18:00:00+01:00", "Europe/Paris", "t1"];
const read = async (...rows: string[][]) => normalizeDated(readCsv(new TextEncoder().encode([[...DATED_FIELDS], ...rows].map(row => row.join(",")).join("\n")), ","));
const change = (edits: Partial<Record<(typeof DATED_FIELDS)[number], string>>) => DATED_FIELDS.map((name, i) => edits[name] ?? good[i]!);

describe("dated rows from an uploaded CSV", () => {
  it("keeps what the file states and adds nothing about its delivery", async () => {
    const rows = await read(good, change({ revision_id: "r2", correction_of: "r1", value: "-0.25", published_at: "2026-03-28T09:00:00+01:00" }), change({ revision_id: "r3", correction_of: "r2", kind: "retraction", value: "", published_at: "2026-03-30T09:00:00+02:00" }));
    expect(rows[0]).toEqual({ entityId: "acme", period: "2026-03-27", revisionId: "r1", correctionOf: null, kind: "value", value: "10.5", unit: "EUR", eventAt: good[7], publishedAt: good[8], timeZone: "Europe/Paris", transformationVersion: "t1", source: { row: 2 } });
    expect(reconcileDated(rows, { rows: 3, units: { EUR: "10.25" } })).toEqual({ totals: { EUR: { sum: "10.25" } }, exceptions: [] });
    expect(reconcileDated(rows, { rows: 2, units: { EUR: "10.250000000000000001", USD: "0" } }).exceptions).toEqual(["row_count:3:2", "unit_sum_difference:EUR:-0.000000000000000001"]);
    expect(reconcileDated(rows, { rows: 3, units: {} }).exceptions).toEqual(["unit_without_control:EUR"]);
  });
  it.each([
    ["a clock time that daylight saving skipped", [change({ published_at: "2026-03-29T02:30:00+01:00" })], "OFFSET_ZONE_MISMATCH: row 2"],
    ["a time without an offset", [change({ published_at: "2026-03-27T18:00:00" })], "INVALID_INSTANT: row 2"],
    ["a number with a comma or exponent", [good, change({ revision_id: "r2", value: "1e3" })], "INVALID_VALUE: row 3"],
    ["a formula", [change({ entity_id: "=1+1" })], "FORMULA_REFUSED: row 2"],
    ["the same revision twice", [good, good], "REVISION_DUPLICATE"],
    ["a correction for another period", [good, change({ revision_id: "r2", correction_of: "r1", period: "2026-03-26", published_at: "2026-03-28T09:00:00+01:00" })], "CORRECTION_KEY_MISMATCH"],
    ["a short row", [good.slice(1)], "ROW_WIDTH: row 2"],
  ])("refuses %s", async (_name, rows, message) => { await expect(read(...rows)).rejects.toThrow(message); });
  it("refuses a file that claims when it was received here", async () => {
    await expect(normalizeDated([[...DATED_FIELDS, "retrieved_at"], [...good, "2026-03-27T18:00:00Z"]])).rejects.toThrow("MAPPING_AMBIGUOUS: header");
  });
});
