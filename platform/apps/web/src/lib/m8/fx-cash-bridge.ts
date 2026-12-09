import { z } from "zod";
import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";

const fraction = z.object({ numerator: z.string().max(200).regex(/^-?\d+$/), denominator: z.string().max(200).regex(/^[1-9]\d*$/) }).strict();
export type FxAmount = z.infer<typeof fraction>;
const currency = z.string().regex(/^[A-Z]{3}$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const leg = z.object({ from: currency, to: currency, quoteId: z.string(), feeCurrency: currency,
  debit: fraction, grossOutput: fraction, feeInOutputCurrency: fraction, netCredit: fraction }).strict();
const wallet = z.object({ allocatedOpening: fraction, debited: fraction, grossReceived: fraction, feesPaid: fraction, closingBalance: fraction }).strict();
const ledger = z.object({ legs: z.array(leg).length(3), walletByCurrency: z.record(currency, wallet),
  returnedStartCurrency: fraction, residualInventory: z.record(currency, fraction), cashDifferenceExcludingResidual: fraction }).strict();
export const FxReportingRecord = z.object({
  id: z.string(), caseId: z.string(), sourcePointer: z.string(), producerVersion: z.literal("fx-triangular-cycle-1.0.0"),
  origin: z.enum(["retained_archive_synthetic", "reporting_fixture_not_admitted"]), startCurrency: currency,
  path: z.array(currency).length(4).nullable(), requested: fraction, allocated: fraction.nullable(), unallocated: fraction.nullable(),
  quoteState: z.string(), diagnosticOnly: z.boolean(), nativeNetBps: fraction.nullable(), grossBeforeFeesEnd: fraction.nullable(),
  ledger: ledger.nullable(), unavailableReason: z.string().nullable(),
}).strict();
export type FxRecord = z.infer<typeof FxReportingRecord>;
const source = z.object({ path: z.string(), sha256: sha }).strict();
const payload = z.object({
  schema: z.literal("gefi.web.fx-cash-bridge.v1"), sourceRevision: z.literal("ca2ff6851c4a34675ed9725d593ea6338080dbf5"),
  studyId: z.literal("GF-M62-FX-PAPER-REPLAY-V1"), attemptId: z.literal("quote-stress-001"),
  registrationCommit: z.literal("518dd945379890f936de678902eb60cf6bad36b1"), sources: z.object({ protocol: source, report: source }).strict(),
  declarationSha256: sha, producer: z.object({ version: z.literal("fx-triangular-cycle-1.0.0") }).loose(),
  dataClass: z.literal("public_synthetic_hand_constructed"), empiricalStatus: z.literal("not_run"), status: z.literal("passed"),
  measured: z.record(z.string(), z.number().int()), unmeasured: z.array(z.string()), records: z.array(FxReportingRecord).length(23),
}).strict();
export type FxArchive = z.infer<typeof payload>;
export type FxArchiveRead = { state: "available"; archive: FxArchive } | { state: "unavailable"; reason: string };
export const FX_EXTRACT_SHA256 = "0cd8a30f35f8e57fcea0666afcc40f6341c93fcff26dd02735db3b149954dbd8";
export async function readFxCashArchive(value: unknown): Promise<FxArchiveRead> {
  try {
    const record = z.object({ payload, payloadSha256: sha }).strict().parse(value);
    if (record.payloadSha256 !== FX_EXTRACT_SHA256 || await bytesDigest(new TextEncoder().encode(canonical(record.payload))) !== FX_EXTRACT_SHA256)
      return { state: "unavailable", reason: "The FX archive does not match the pinned #820 bytes." };
    return { state: "available", archive: immutable(record.payload) };
  } catch {
    return { state: "unavailable", reason: "The FX archive is missing or has an unsupported identity or shape." };
  }
}

// Reporting reconciliation only: exact rational sums/differences of supplied entries. No quote conversion or fee-rate model.
const gcd = (a: bigint, b: bigint): bigint => b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b);
const amount = (n: bigint, d = 1n): FxAmount => { const g = gcd(n, d); return { numerator: String(n / g), denominator: String(d / g) }; };
const zero = amount(0n);
const add = (a: FxAmount, b: FxAmount) => amount(BigInt(a.numerator) * BigInt(b.denominator) + BigInt(b.numerator) * BigInt(a.denominator), BigInt(a.denominator) * BigInt(b.denominator));
const negate = (a: FxAmount) => amount(-BigInt(a.numerator), BigInt(a.denominator));
const sub = (a: FxAmount, b: FxAmount) => add(a, negate(b));
const equal = (a: FxAmount, b: FxAmount) => BigInt(a.numerator) * BigInt(b.denominator) === BigInt(b.numerator) * BigInt(a.denominator);
const positive = (a: FxAmount) => BigInt(a.numerator) > 0n;
const nonnegative = (a: FxAmount) => BigInt(a.numerator) >= 0n;
const need = (test: boolean, reason: string) => { if (!test) throw new Error(reason); };

/** Exact decimal when terminating, exact fraction otherwise. No conversion to Number or minor-unit rounding. */
export function fxAmountText(value: FxAmount): string {
  const v = fraction.parse(value); const n = BigInt(v.numerator); const d = BigInt(v.denominator);
  let rest = d / gcd(n, d); let twos = 0; let fives = 0;
  while (rest % 2n === 0n) { rest /= 2n; twos++; }
  while (rest % 5n === 0n) { rest /= 5n; fives++; }
  if (rest !== 1n) return `${v.numerator}/${v.denominator}`;
  const digits = Math.max(twos, fives); const scaled = (n < 0n ? -n : n) * 10n ** BigInt(digits) / d;
  const raw = scaled.toString().padStart(digits + 1, "0");
  return (n < 0n ? "−" : "") + (digits ? `${raw.slice(0, -digits)}.${raw.slice(-digits)}` : raw);
}

export function fxCashBridge(raw: unknown) {
  try {
    const r = FxReportingRecord.parse(raw);
    if (!r.ledger || !r.path || !r.allocated || !r.unallocated)
      return { state: "unavailable" as const, reason: r.unavailableReason ?? "A required currency leg or allocated ledger is unavailable." };
    const l = r.ledger; const path = r.path; const start = r.startCurrency;
    const currencies = [...new Set(path)];
    need(path[0] === start && path[3] === start && currencies.length === 3, "The recorded currency path does not close in its original currency.");
    need(nonnegative(r.requested) && nonnegative(r.allocated) && nonnegative(r.unallocated) && equal(add(r.allocated, r.unallocated), r.requested), "Requested, allocated and unallocated cash do not reconcile.");
    need(Object.keys(l.walletByCurrency).length === currencies.length && currencies.every((c) => !!l.walletByCurrency[c]), "A currency wallet or its units are missing.");
    const totals = Object.fromEntries(currencies.map((c) => [c, { debited: zero, grossReceived: zero, feesPaid: zero, balance: c === start ? r.allocated! : zero }]));
    for (const [i, row] of l.legs.entries()) {
      need(row.from === path[i] && row.to === path[i + 1] && row.feeCurrency === row.to, "Leg direction or output fee currency does not match the retained path.");
      need([row.debit, row.grossOutput, row.feeInOutputCurrency, row.netCredit].every(nonnegative), "Unsigned debit, fee and credit magnitudes must be nonnegative.");
      need(equal(sub(row.grossOutput, row.feeInOutputCurrency), row.netCredit), "Gross output less its output-currency fee does not equal the net credit.");
      totals[row.from].balance = sub(totals[row.from].balance, row.debit);
      need(nonnegative(totals[row.from].balance), "The supplied cash ledger spends more than its recorded balance; no borrowing entry is declared.");
      totals[row.to].balance = add(totals[row.to].balance, row.netCredit);
      totals[row.from].debited = add(totals[row.from].debited, row.debit);
      totals[row.to].grossReceived = add(totals[row.to].grossReceived, row.grossOutput);
      totals[row.to].feesPaid = add(totals[row.to].feesPaid, row.feeInOutputCurrency);
    }
    for (const c of currencies) {
      const w = l.walletByCurrency[c]; const t = totals[c];
      need(Object.values(w).every(nonnegative) && equal(w.allocatedOpening, c === start ? r.allocated : zero)
        && equal(w.debited, t.debited) && equal(w.grossReceived, t.grossReceived) && equal(w.feesPaid, t.feesPaid)
        && equal(w.closingBalance, t.balance), `The ${c} opening, signed movements and closing balance do not reconcile.`);
    }
    const unspentAllocated = sub(r.allocated, l.legs[0].debit);
    need(equal(l.returnedStartCurrency, l.legs[2].netCredit)
      && equal(add(l.returnedStartCurrency, unspentAllocated), l.walletByCurrency[start].closingBalance)
      && equal(sub(l.returnedStartCurrency, r.allocated), l.cashDifferenceExcludingResidual), "Returned cash, unspent cash or the original cash-only difference does not reconcile.");
    need(Object.keys(l.residualInventory).every((c) => currencies.includes(c)), "Residual inventory names an unsupported currency.");
    for (const c of currencies) need(equal(l.residualInventory[c] ?? zero, c === start ? unspentAllocated : totals[c].balance), `The ${c} residual is missing or inconsistent with its wallet.`);
    const endingCash = add(r.unallocated, l.walletByCurrency[start].closingBalance);
    const cashChange = sub(endingCash, r.requested);
    const foreignExposure = currencies.filter((c) => c !== start && positive(totals[c].balance)).map((c) => ({ currency: c, amount: totals[c].balance }));
    const grossMargin = r.grossBeforeFeesEnd ? sub(r.grossBeforeFeesEnd, r.requested) : null;
    return { state: "available" as const, record: immutable(r), currency: start,
      rows: l.legs.map((row, index) => ({ index: index + 1, from: row.from, to: row.to, quoteId: row.quoteId,
        debit: negate(row.debit), grossOutput: row.grossOutput, fee: negate(row.feeInOutputCurrency), feeCurrency: row.feeCurrency, netCredit: row.netCredit })),
      endingCash, cashChange, allocatedWalletCash: l.walletByCurrency[start].closingBalance, unspentAllocated,
      returnedCash: l.returnedStartCurrency, foreignExposure, economicPnL: null,
      grossMargin, feeErasesMargin: grossMargin ? positive(grossMargin) && !positive(cashChange) && foreignExposure.length === 0 : null };
  } catch (error) {
    return { state: "unavailable" as const, reason: error instanceof z.ZodError ? "A required amount, unit, model version or leg is missing or invalid." : error instanceof Error ? error.message : "The reporting ledger is unavailable." };
  }
}

export function fxArchiveSource(archive: FxArchive, kind: "protocol" | "report") {
  return `https://github.com/GenerativeFinance/gefi/blob/${archive.sourceRevision}/${archive.sources[kind].path}`;
}
