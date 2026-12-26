// #1536: read one uploaded ledger CSV as passive text, normalize it under a declared profile, and reconcile it exactly to totals the
// institution supplies. evaluation/upload_quarantine_reference.py applies the same rules, and both are held to its predeclared cases.
// Nothing is evaluated, guessed or dropped: a formula, an ambiguous number or an unknown currency refuses the file.
import { z } from "zod";

export const LEDGER_FORMAT = "ledger-csv-v1";
export const LEDGER_FIELDS = ["entry_id", "type", "date", "party", "invoice", "currency", "amount", "reverses"] as const;
export const UPLOAD_LIMITS = { bytes: 2_000_000, part: 256_000, parts: 64, rows: 5_000, cell: 1_000 } as const;
const MINOR_DIGITS: Record<string, number> = { USD: 2, CAD: 2, EUR: 2, JPY: 0 };
const TYPES = ["invoice", "receipt", "disbursement", "reversal"] as const;

/** The code is safe to show. `where` is a row number, never a cell value. */
export class UploadRefusal extends Error {
  constructor(readonly code: string, readonly where = "") { super(where ? `${code}: ${where}` : code); }
}
const refuse = (code: string, where = ""): never => { throw new UploadRefusal(code, where); };

const zone = (value: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return true; } catch { return false; } };
/** How the file is declared to be written. */
export const LedgerProfile = z.strictObject({
  columns: z.record(z.string().min(1).max(200), z.enum(LEDGER_FIELDS)),
  decimalMark: z.enum([".", ","]), groupMark: z.enum([".", ",", " ", "'", ""]),
  dateFormat: z.enum(["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]), delimiter: z.enum([",", ";", "\t"]),
  timeZone: z.string().min(1).max(64).refine(zone, "unknown time zone"),
}).refine(p => p.decimalMark !== p.groupMark, "one mark cannot separate both decimals and groups")
  .refine(p => Object.keys(p.columns).length === LEDGER_FIELDS.length && new Set(Object.values(p.columns)).size === LEDGER_FIELDS.length, "each field has exactly one column");
export type LedgerProfile = z.infer<typeof LedgerProfile>;

const Minor = z.string().regex(/^(0|-?[1-9][0-9]{0,17})$/);
/** Totals from the institution's own books, in minor units. They never come from the file. */
export const LedgerControl = z.strictObject({
  rows: z.number().int().min(0).max(UPLOAD_LIMITS.rows),
  currencies: z.partialRecord(z.enum(["USD", "CAD", "EUR", "JPY"]), z.strictObject({ openingCash: Minor, openingReceivable: Minor, closingCash: Minor, closingReceivable: Minor })),
});
export type LedgerControl = z.infer<typeof LedgerControl>;

export type LedgerRow = {
  entryId: string; type: (typeof TYPES)[number]; date: string; party: string; invoice: string; currency: string; minor: string; reverses: string;
  /** Where the amount and date came from, and exactly what was written there. */
  source: { cell: string; row: number; amountText: string; dateText: string };
};
export type LedgerReport = { totals: Record<string, { closingCash: string; closingReceivable: string }>; exceptions: string[] };

function checked(text: string, where: string) {
  // eslint-disable-next-line no-control-regex -- control characters are what this refuses
  if ([...text].length > UPLOAD_LIMITS.cell || /[\u0000-\u001f\u007f]/.test(text)) refuse("CELL_INVALID", where);
  if (/^(?:[=@]|[+-](?![0-9]))/.test(text)) refuse("FORMULA_REFUSED", where);
  return text;
}

/** Strict RFC 4180 reading: a quote that does not close, or text after a closing quote, refuses the file. */
export function readCsv(bytes: Uint8Array, delimiter: string): string[][] {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return refuse("ENCODING_INVALID"); }
  if (text.includes("\0")) refuse("CELL_INVALID", "NUL");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", started = false, state: "start" | "plain" | "quoted" | "closed" = "start";
  const here = () => `row ${rows.length + 1}`;
  const endCell = () => { row.push(cell); cell = ""; state = "start"; };
  /** A blank line becomes a row with no cells, so the width check refuses it instead of skipping it. */
  const endRow = () => {
    if (started) endCell();
    if (rows.length > UPLOAD_LIMITS.rows) refuse("TOO_MANY_ROWS");
    rows.push(row.map(value => checked(value, here())));
    row = []; started = false;
  };
  for (let at = 0; at < text.length; at++) {
    const c = text[at]!;
    if (state === "quoted") {
      if (c !== '"') cell += c;
      else if (text[at + 1] === '"') { cell += c; at++; } else state = "closed";
      continue;
    }
    if (c === "\r" || c === "\n") { if (c === "\r" && text[at + 1] === "\n") at++; endRow(); continue; }
    started = true;
    if (c === delimiter) endCell();
    else if (state === "closed") refuse("CSV_MALFORMED", here());
    else if (c === '"' && state === "start") state = "quoted";
    else { cell += c; state = "plain"; }
  }
  if (state === "quoted") refuse("CSV_MALFORMED", here());
  if (started) endRow();
  return rows;
}

const escaped = (mark: string) => mark.replace(/[.]/g, "\\.");
function amount(text: string, currency: string, profile: LedgerProfile, where: string): bigint {
  const { groupMark: group, decimalMark: mark } = profile, grouped = group ? `|[0-9]{1,3}(?:${escaped(group)}[0-9]{3})+` : "";
  const match = new RegExp(`^([0-9]{1,15}${grouped})(?:${escaped(mark)}([0-9]+))?$`).exec(text);
  if (!match) return refuse("AMOUNT_INVALID", where);
  const part = match[2] ?? "", digits = MINOR_DIGITS[currency]!;
  // 1.250 in a two-decimal currency may mean 1.25 or 1250, so extra digits are refused even when they are zeros.
  if (part.length > digits) refuse("AMOUNT_PRECISION", where);
  return BigInt((group ? match[1]!.replaceAll(group, "") : match[1]!) + part.padEnd(digits, "0"));
}

function calendarDate(text: string, profile: LedgerProfile, where: string): string {
  const iso = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text), slashed = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(text);
  const [y, m, d] = profile.dateFormat === "YYYY-MM-DD" ? [iso?.[1], iso?.[2], iso?.[3]]
    : profile.dateFormat === "DD/MM/YYYY" ? [slashed?.[3], slashed?.[2], slashed?.[1]] : [slashed?.[3], slashed?.[1], slashed?.[2]];
  const value = `${y}-${m}-${d}`, at = new Date(`${value}T00:00:00Z`);
  if (!y || y === "0000" || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value) refuse("DATE_INVALID", where);
  return value;
}

/** Typed ledger rows, in file order. */
export function normalizeLedger(table: readonly string[][], profile: LedgerProfile): LedgerRow[] {
  const header = table[0];
  if (!header) return refuse("FILE_EMPTY");
  if (new Set(header).size !== header.length || header.length !== LEDGER_FIELDS.length || header.some(name => !Object.hasOwn(profile.columns, name))) refuse("MAPPING_AMBIGUOUS", "header");
  const at = Object.fromEntries(header.map((name, index) => [profile.columns[name]!, index])) as Record<(typeof LEDGER_FIELDS)[number], number>;
  const rows = table.slice(1).map((cells, index): LedgerRow => {
    const number = index + 2, where = `row ${number}`;
    if (cells.length !== header.length) refuse("ROW_WIDTH", where);
    const field = (name: (typeof LEDGER_FIELDS)[number]) => cells[at[name]]!;
    const currency = field("currency"), type = field("type") as LedgerRow["type"];
    if (!Object.hasOwn(MINOR_DIGITS, currency)) refuse("CURRENCY_UNKNOWN", where);
    if (!TYPES.includes(type) || !field("entry_id") || !field("party")) refuse("FIELD_INVALID", where);
    if ((type === "invoice" || type === "receipt") !== Boolean(field("invoice")) || (type === "reversal") !== Boolean(field("reverses"))) refuse("FIELD_INVALID", where);
    return { entryId: field("entry_id"), type, date: calendarDate(field("date"), profile, where), party: field("party"), invoice: field("invoice"), currency,
      minor: amount(field("amount"), currency, profile, where).toString(), reverses: field("reverses"),
      source: { cell: `R${number}C${at.amount + 1}`, row: number, amountText: field("amount"), dateText: field("date") } };
  });
  if (new Set(rows.map(row => row.entryId)).size !== rows.length) refuse("ENTRY_DUPLICATE");
  return rows;
}

/** Exact totals by currency, and every exception. No difference is waived. */
export function reconcileLedger(rows: readonly LedgerRow[], control: LedgerControl): LedgerReport {
  const exceptions: string[] = [], entries = new Map(rows.map(row => [row.entryId, row]));
  if (rows.length !== control.rows) exceptions.push(`row_count:${rows.length}:${control.rows}`);
  const cash = new Map<string, bigint>(), receivable = new Map<string, bigint>(), paid = new Map<string, bigint>(), reversed = new Set<string>();
  const add = (map: Map<string, bigint>, key: string, value: bigint) => map.set(key, (map.get(key) ?? 0n) + value);
  const invoiceKey = (row: LedgerRow) => JSON.stringify([row.party, row.invoice]);
  const post = (row: LedgerRow, sign: bigint) => {
    const value = sign * BigInt(row.minor);
    if (row.type === "invoice") add(receivable, row.currency, value);
    else if (row.type === "receipt") { add(cash, row.currency, value); add(receivable, row.currency, -value); add(paid, JSON.stringify([invoiceKey(row), row.currency]), value); }
    else add(cash, row.currency, -value);
  };
  for (const row of rows) {
    if (row.type !== "reversal") { post(row, 1n); continue; }
    const original = entries.get(row.reverses);
    if (!original || original.type === "reversal" || reversed.has(original.entryId) || original.currency !== row.currency || original.minor !== row.minor
      || original.party !== row.party || row.date < original.date) { exceptions.push(`reversal_unmatched:${row.entryId}`); continue; }
    reversed.add(original.entryId);
    post(original, -1n);
  }
  const live = rows.filter(row => row.type !== "reversal" && !reversed.has(row.entryId)), invoices = new Map<string, LedgerRow>();
  for (const row of live) if (row.type === "invoice") {
    if (invoices.has(invoiceKey(row))) exceptions.push(`invoice_duplicate:${row.entryId}`);
    else invoices.set(invoiceKey(row), row);
  }
  for (const row of live) if (row.type === "receipt") {
    const invoice = invoices.get(invoiceKey(row));
    if (!invoice) exceptions.push(`receipt_unmatched:${row.entryId}`);
    else if (invoice.currency !== row.currency) exceptions.push(`receipt_currency:${row.entryId}`);
  }
  for (const [key, invoice] of invoices) if ((paid.get(JSON.stringify([key, invoice.currency])) ?? 0n) > BigInt(invoice.minor)) exceptions.push(`invoice_overpaid:${invoice.entryId}`);
  const totals: LedgerReport["totals"] = {}, stated = control.currencies as Record<string, LedgerControl["currencies"]["USD"]>;
  for (const currency of [...new Set([...Object.keys(stated), ...cash.keys(), ...receivable.keys()])].sort()) {
    const c = stated[currency];
    if (!c) { exceptions.push(`currency_without_control:${currency}`); continue; }
    const closingCash = BigInt(c.openingCash) + (cash.get(currency) ?? 0n), closingReceivable = BigInt(c.openingReceivable) + (receivable.get(currency) ?? 0n);
    totals[currency] = { closingCash: closingCash.toString(), closingReceivable: closingReceivable.toString() };
    if (closingCash !== BigInt(c.closingCash)) exceptions.push(`closing_cash_difference:${currency}:${closingCash - BigInt(c.closingCash)}`);
    if (closingReceivable !== BigInt(c.closingReceivable)) exceptions.push(`closing_receivable_difference:${currency}:${closingReceivable - BigInt(c.closingReceivable)}`);
  }
  return { totals, exceptions: exceptions.sort() };
}

/** The instant a calendar date begins in the declared time zone. */
export function startOfDay(date: string, timeZone: string): string {
  const format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const utc = Date.parse(`${date}T00:00:00Z`);
  const offset = (at: number) => {
    const p = Object.fromEntries(format.formatToParts(new Date(at)).map(x => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - at;
  };
  // The offset is read again at the first estimate, because the clocks may change between that and UTC midnight.
  return new Date(utc - offset(utc - offset(utc))).toISOString();
}
