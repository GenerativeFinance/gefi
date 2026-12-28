// What the award page says, and that its words cover every reason of the shared rules (#1573).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { accountsResponse, HIDDEN, HIDE, NOT_COUNTED, verifyCopy } from "./award-accounts.ts";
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
