// #1538: read one uploaded CSV of dated rows, such as published figures and their corrections, as passive text. The file states when its
// source published each row. It cannot state when the row became available here: the upload service records that itself.
import { z } from "zod";
import { checkDatedRow, DatedInputError, datedInputView, type DatedRow } from "./dated-input-view";
import { UPLOAD_LIMITS, UploadRefusal } from "./ledger-upload";

export const DATED_FORMAT = "dated-csv-v1";
/** The header of the file: these names, each once, in any order. */
export const DATED_FIELDS = ["entity_id", "period", "revision_id", "correction_of", "kind", "value", "unit", "event_at", "published_at", "time_zone", "transformation_version"] as const;
export const DatedProfile = z.strictObject({ delimiter: z.enum([",", ";", "\t"]) });
const DECIMAL = /^-?(0|[1-9][0-9]{0,30})(\.[0-9]{1,18})?$/;
/** The number of rows and the exact sum of the values of each unit, from the institution's own records and never from the file. */
export const DatedControl = z.strictObject({ rows: z.number().int().min(0).max(UPLOAD_LIMITS.rows), units: z.record(z.string().min(1).max(128), z.string().regex(DECIMAL)) });
export type DatedControl = z.infer<typeof DatedControl>;
export type DatedFileRow = Omit<DatedRow, "deliveryId" | "retrievedAt"> & { source: { row: number } };

/** Typed rows in file order. The delivery and its time are left for whoever knows them. */
export async function normalizeDated(table: readonly string[][]): Promise<DatedFileRow[]> {
  const header = table[0];
  if (!header) throw new UploadRefusal("FILE_EMPTY");
  if (JSON.stringify([...header].sort()) !== JSON.stringify([...DATED_FIELDS].sort())) throw new UploadRefusal("MAPPING_AMBIGUOUS", "header");
  // The latest possible time stands in for the delivery, so that only the file's own statements are judged here.
  const deliver = (row: Omit<DatedFileRow, "source">, number: number): DatedRow => ({ ...row, deliveryId: `row-${number}`, retrievedAt: "9999-12-31T23:59:59Z" });
  const rows = table.slice(1).map((cells, index): DatedFileRow => {
    const number = index + 2, where = `row ${number}`;
    if (cells.length !== header.length) throw new UploadRefusal("ROW_WIDTH", where);
    const field = (name: (typeof DATED_FIELDS)[number]) => cells[header.indexOf(name)]!;
    const row = { entityId: field("entity_id"), period: field("period"), revisionId: field("revision_id"), correctionOf: field("correction_of") || null, kind: field("kind") as DatedRow["kind"],
      value: field("value") || null, unit: field("unit"), eventAt: field("event_at"), publishedAt: field("published_at"), timeZone: field("time_zone"), transformationVersion: field("transformation_version") };
    try { checkDatedRow(deliver(row, number)); }
    catch (error) { if (error instanceof DatedInputError) throw new UploadRefusal(error.code, where); throw error; }
    return { ...row, source: { row: number } };
  });
  if (!rows.length) return rows;
  if (new Set(rows.map(row => row.revisionId)).size !== rows.length) throw new UploadRefusal("REVISION_DUPLICATE");
  // An empty universe selects nothing, but the rule still checks that the corrections in the file fit together.
  try {
    await datedInputView({ purpose: "input", cutoff: "9999-12-31T23:59:59Z", maxAgeDays: 0, calendar: { id: "none", closed: [] }, universe: [], periods: [rows[0]!.period], rows: rows.map(({ source, ...row }) => deliver(row, source.row)) });
  } catch (error) { if (error instanceof DatedInputError) throw new UploadRefusal(error.code); throw error; }
  return rows;
}

const SCALE = 18;
function scaled(text: string): bigint {
  const [whole, part = ""] = text.replace("-", "").split(".") as [string, string?], value = BigInt(whole + part.padEnd(SCALE, "0"));
  return text.startsWith("-") ? -value : value;
}
function decimal(value: bigint): string {
  const digits = (value < 0n ? -value : value).toString().padStart(SCALE + 1, "0"), part = digits.slice(-SCALE).replace(/0+$/, "");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -SCALE)}${part && `.${part}`}`;
}
/** Exact sums by unit, and every difference from the control. Retractions carry no value. */
export function reconcileDated(rows: readonly DatedFileRow[], control: DatedControl) {
  const exceptions: string[] = [], sums = new Map<string, bigint>();
  if (rows.length !== control.rows) exceptions.push(`row_count:${rows.length}:${control.rows}`);
  for (const row of rows) if (row.value !== null) sums.set(row.unit, (sums.get(row.unit) ?? 0n) + scaled(row.value));
  for (const unit of [...new Set([...Object.keys(control.units), ...sums.keys()])].sort()) {
    const stated = Object.hasOwn(control.units, unit) ? control.units[unit]! : null;
    if (stated === null) exceptions.push(`unit_without_control:${unit}`);
    else if (scaled(stated) !== (sums.get(unit) ?? 0n)) exceptions.push(`unit_sum_difference:${unit}:${decimal((sums.get(unit) ?? 0n) - scaled(stated))}`);
  }
  return { totals: Object.fromEntries([...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([unit, sum]) => [unit, { sum: decimal(sum) }])), exceptions: exceptions.sort() };
}
