// What the award page says, and that its words cover every reason of the shared rules (#1573).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accountsResponse, keptApart, HIDDEN, HIDE, NOT_COUNTED, verifyCopy } from "./award-accounts.ts";
import { explainFunding } from "./funding-records.ts";

const source = (file) => readFileSync(new URL(`../../../../../${file}`, import.meta.url), "utf8");
const rules = source("packages/schemas/src/domain/award-accounts.ts");

test("every reason why a charge does not count, and every refusal a person can cause, has a sentence", () => {
  const reasons = [...rules.match(/NotCounted = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.equal(reasons.length, 8);
  for (const reason of reasons) { assert.ok(NOT_COUNTED[reason], reason); assert.ok(!explainFunding(reason.startsWith("award_") ? reason : `award_${reason}`).includes("The service answered"), reason); }
  for (const code of ["expense_overallocated", "receipts_exceed_award", "charges_exceed_terms", "duplicate_settlement", "currency_mismatch", "amount_range"]) { assert.ok(rules.includes(`"${code}"`), code); assert.ok(!explainFunding(`award_${code}`).includes("The service answered"), code); }
  for (const item of HIDE) assert.ok(HIDDEN[item], item);
});

test("a file is saved only with the bytes the service recorded", async () => {
  const bytes = '{"a":"é"}', sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bytes))), (b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifyCopy(bytes, sha), true); assert.equal(await verifyCopy(`${bytes} `, sha), false);
});

test("an answer that adds the award to cash, or leaves a list out, is refused", () => {
  const answer = { readerId: crypto.randomUUID(), projectId: "p", on: "2027-01-01", awards: [], reconciliationSha256: null, receipts: [], expenses: [], charges: [], reports: [], may: { write: false }, people: null, cashAvailableChangeMinor: "0" };
  assert.equal(accountsResponse.safeParse(answer).success, true);
  assert.equal(accountsResponse.safeParse({ ...answer, cashAvailableChangeMinor: "5" }).success, false);
  for (const key of Object.keys(answer)) { const { [key]: _gone, ...rest } = answer; assert.equal(accountsResponse.safeParse(rest).success, false, key); }
});

test("a funding need keeps apart what is left of the awards in its currency, and never takes an unknown amount as zero", () => {
  const award = (applicationId, unspentMinor, more = {}) => ({ applicationId, currency: "USD", minorDigits: 2, problem: null, unspentMinor, ...more }), read = awards => ({ before: "2026-01-01", through: "2025-12-31", reconciliationSha256: "a".repeat(64), awards });
  const apart = keptApart(read([award("a", "2500000"), award("b", "50"), award("spent", "0"), award("euro", "70", { currency: "EUR" }), award("disputed", null, { problem: "award_disputed" }), award("other-decimals", "9", { minorDigits: 3 })]), "USD", 2);
  assert.deepEqual([apart.minor, apart.source, apart.counted.map(row => row.applicationId), apart.unknown.map(row => row.applicationId)], ["2500050", `award-accounts:${"a".repeat(64)}`, ["a", "b"], ["disputed", "other-decimals"]]);
  assert.deepEqual(keptApart(read([]), "USD", 2), { minor: "0", source: "", counted: [], unknown: [] });
});
