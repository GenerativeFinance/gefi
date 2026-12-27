import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEDGER_FIELDS, LedgerControl, LedgerProfile, normalizeLedger, readCsv, reconcileLedger, startOfDay, UPLOAD_LIMITS, UploadRefusal } from "./ledger-upload";

type Case = { name: string; format: string; profile: { decimal: string; group: string; date: string; delimiter: string }; header: string[]; rows: string[][];
  control: { rows: number; currencies: Record<string, Record<string, number>> }; expected: { refused?: string; totals?: Record<string, Record<string, number>>; exceptions?: string[] } };
// The outcomes the Python reference declares before parsing. This reader takes no workbooks, so those cases stay with the reference.
const cases = (JSON.parse(readFileSync(new URL("../../../../evaluation/fixtures/upload-quarantine/cases.v1.json", import.meta.url), "utf8")) as { cases: Case[] }).cases;
const text = cases.filter(c => c.format !== "xlsx"), bytes = (value: string) => new TextEncoder().encode(value), base = cases[0]!;
const camel = (key: string) => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const amounts = (value: Record<string, Record<string, number>>) => Object.fromEntries(Object.entries(value).map(([currency, row]) => [currency, Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), String(v)]))]));
const profileOf = (c: Case) => LedgerProfile.parse({ columns: Object.fromEntries((new Set(c.header).size === LEDGER_FIELDS.length ? c.header : base.header).map((name, i) => [name, LEDGER_FIELDS[i]])),
  decimalMark: c.profile.decimal, groupMark: c.profile.group, dateFormat: c.profile.date, delimiter: c.profile.delimiter, timeZone: "America/Toronto" });
const quote = (value: string, delimiter: string) => value.includes(delimiter) || /["\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
const file = (c: Case) => bytes([c.header, ...c.rows].map(row => row.map(value => quote(value, c.profile.delimiter)).join(c.profile.delimiter) + "\r\n").join(""));
const run = (c: Case) => {
  try { return reconcileLedger(normalizeLedger(readCsv(file(c), c.profile.delimiter), profileOf(c)), LedgerControl.parse({ rows: c.control.rows, currencies: amounts(c.control.currencies) })); }
  catch (error) { if (error instanceof UploadRefusal) return { refused: error.code }; throw error; }
};
const code = (work: () => unknown) => { try { work(); } catch (error) { return (error as UploadRefusal).code; } return null; };

describe("ledger upload", () => {
  it("reaches the outcome the reference declares for every text file", () => {
    expect(text.length).toBe(18);
    for (const c of text) expect(run(c), c.name).toEqual(c.expected.refused ? { refused: c.expected.refused } : { totals: amounts(c.expected.totals!), exceptions: c.expected.exceptions });
  });

  it("keeps the source cell, row and original text of each amount", () => {
    expect(normalizeLedger(readCsv(file(base), ","), profileOf(base))[0]).toMatchObject({ minor: "125000", source: { cell: "R2C7", row: 2, amountText: "1,250.00", dateText: "2027-01-05" } });
  });

  it("reads quotes strictly and refuses hostile or malformed text", () => {
    expect(readCsv(bytes('\ufeffa,"b,""c"""\r\n,\n"",x"y'), ",")).toEqual([["a", 'b,"c"'], ["", ""], ["", 'x"y']]);
    expect(readCsv(bytes("a\n\nb"), ",")).toEqual([["a"], [], ["b"]]);
    expect(readCsv(bytes("a,"), ",")).toEqual([["a", ""]]);
    expect(code(() => readCsv(new Uint8Array([0xff, 0xfe, 0x61]), ","))).toBe("ENCODING_INVALID");
    for (const bad of ['a,"b', '"a"b']) expect(code(() => readCsv(bytes(bad), ","))).toBe("CSV_MALFORMED");
    for (const bad of ["a\0b", "x".repeat(UPLOAD_LIMITS.cell + 1), '"a\nb"', "a\x7f"]) expect(code(() => readCsv(bytes(bad), ","))).toBe("CELL_INVALID");
    for (const bad of ["=1", "@SUM(A1)", "+A1", "-A1"]) expect(code(() => readCsv(bytes(bad), ","))).toBe("FORMULA_REFUSED");
    expect(readCsv(bytes("a\n".repeat(UPLOAD_LIMITS.rows + 1)), ",")).toHaveLength(UPLOAD_LIMITS.rows + 1);
    expect(code(() => readCsv(bytes("a\n".repeat(UPLOAD_LIMITS.rows + 2)), ","))).toBe("TOO_MANY_ROWS");
  });

  it("refuses an empty file, a short row, a repeated entry and a second reversal", () => {
    const profile = profileOf(base), table = readCsv(file(base), ",");
    expect(code(() => normalizeLedger([], profile))).toBe("FILE_EMPTY");
    expect(code(() => normalizeLedger([...table, []], profile))).toBe("ROW_WIDTH");
    expect(code(() => normalizeLedger([...table, table[1]!], profile))).toBe("ENTRY_DUPLICATE");
    const rows = normalizeLedger(table, profile), undo = { ...rows[3]!, type: "reversal" as const, reverses: "E4" };
    const control = LedgerControl.parse({ rows: 6, currencies: amounts(base.control.currencies) });
    expect(reconcileLedger([...rows, { ...undo, entryId: "E5" }, { ...undo, entryId: "E6" }], control).exceptions).toEqual(["closing_cash_difference:USD:30010", "reversal_unmatched:E6"]);
  });

  it("starts a day in the declared zone, also when the clocks change", () => {
    expect(startOfDay("2027-01-05", "America/Toronto")).toBe("2027-01-05T05:00:00.000Z");
    expect(startOfDay("2027-03-14", "America/Toronto")).toBe("2027-03-14T05:00:00.000Z");
    expect(startOfDay("2027-03-15", "America/Toronto")).toBe("2027-03-15T04:00:00.000Z");
    expect(startOfDay("2027-01-05", "Asia/Tokyo")).toBe("2027-01-04T15:00:00.000Z");
  });

  it("refuses a profile that is not one column per field", () => {
    const profile = profileOf(base), [first, ...rest] = Object.entries(profile.columns);
    expect(LedgerProfile.safeParse({ ...profile, columns: Object.fromEntries(rest) }).success).toBe(false);
    expect(LedgerProfile.safeParse({ ...profile, columns: { ...Object.fromEntries(rest), [first![0]]: "amount" } }).success).toBe(false);
    expect(LedgerProfile.safeParse({ ...profile, groupMark: "." }).success).toBe(false);
    expect(LedgerProfile.safeParse({ ...profile, timeZone: "Nowhere/None" }).success).toBe(false);
  });
});
