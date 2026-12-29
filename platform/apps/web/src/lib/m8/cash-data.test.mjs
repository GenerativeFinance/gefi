// The browser's half of allowing files for a cash model (#1536): exact amounts, what an approval changes, and how answers are worded.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CashInputV1 } from "@gefi/schemas/financial-cash-v1";
import { cashInput, effect, endsReading, explain, fileLabel, startEntries } from "./cash-data.ts";

const today = new Date("2026-12-27T12:00:00Z"), recorded = { monthlyReceiptsMinor: "120000", monthlyPaymentsMinor: "150050", growthPpm: -12_500, collectionDelayDays: 30 };
const entries = (change = {}, from = recorded, digits = 2) => ({ ...startEntries(from, digits, today), opening: "10000", threshold: "2500.5", ...change });

test("recorded assumptions come back as exactly the input the owner expects", () => {
  assert.deepEqual(startEntries(recorded, 2, today), { startMonth: "2027-01", months: "12", opening: "", threshold: "", receipts: "1200.00", payments: "1500.50", growth: "-1.25", delay: "30" });
  const input = cashInput(entries(), "USD", 2);
  assert.deepEqual(input, { currency: "USD", minorDigits: 2, startDate: "2027-01-01", horizonMonths: 12, openingCashMinor: "1000000", thresholdMinor: "250050", ...recorded, events: [] });
  assert.ok(CashInputV1.safeParse(input).success);
  for (const growthPpm of [0, 1, -1, 10_000, 999_999, -1_000_000, 123_400]) assert.equal(cashInput(entries({}, { ...recorded, growthPpm }), "USD", 2).growthPpm, growthPpm);
  assert.equal(Object.is(cashInput(entries({ growth: "-0" }), "USD", 2).growthPpm, 0), true);
  assert.equal(cashInput(entries({ opening: "5000", threshold: "1", receipts: "7", payments: "9" }, null, 0), "JPY", 0).openingCashMinor, "5000");
});

test("an entry that cannot be used is named, and nothing is guessed", () => {
  for (const [change, words] of [[{ opening: "10,000" }, /Cash at the start:/], [{ opening: "" }, /Cash at the start:/], [{ threshold: "1.005" }, /Lowest cash you accept: Use at most 2/], [{ months: "0" }, /number of months/], [{ months: "1.5" }, /number of months/],
    [{ growth: "101" }, /Growth/], [{ growth: "1e2" }, /Growth/], [{ growth: "0.00001" }, /Growth/], [{ startMonth: "2027-13" }, /first month/], [{ delay: "-1" }, /Days until customers pay/]]) assert.throws(() => cashInput(entries(change), "USD", 2), words, JSON.stringify(change));
});

const file = (snapshotId) => ({ snapshotId, datasetId: "d", datasetName: "Our ledger", asOf: "2026-11-30T00:00:00Z", sentBy: null, currencies: ["USD"], usable: true, refusal: null });
const policy = (change) => ({ id: "p", currency: "USD", minorDigits: 2, snapshotIds: ["upload-old"], status: "in_force", results: 0, readableResults: 0, ...change });
const view = (now) => ({ files: [file("upload-old"), file("upload-new")], models: [{ id: "m", name: "Plan", version: 1, scenarios: [{ id: "s", name: "Base", assumptions: null, policy: now }] }] });
const asked = { modelId: "m", scenarioIds: ["s"], currency: "USD", snapshotIds: ["upload-new"] };

test("the reviewer reads what an approval changes", () => {
  assert.deepEqual(effect(view(null), asked), ["Base: calculations become possible."]);
  assert.deepEqual(effect(view(policy({ status: "ended", results: 3 })), asked), ["Base: calculations become possible."]);
  assert.match(effect(view(policy({ results: 2 })), asked)[0], /use these files instead\. Earlier results stay readable/);
  assert.match(effect(view(policy({})), asked)[0], /no earlier results/);
  assert.deepEqual(effect(view(policy({ snapshotIds: ["upload-new"] })), asked), ["Base: nothing changes."]);
  assert.equal(fileLabel(view(null).files, "upload-new"), "Our ledger, as of 2026-11-30 (load-new)");
  assert.match(fileLabel([], "upload-12345678"), /may not see \(12345678\)/);
});

test("every refusal of the owner is worded, and a lost right clears the page", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../../../../api/src/cash-data.ts", import.meta.url), "utf8");
  const codes = new Set([...source.matchAll(/"(cash_data_[a-z_]+)"/g)].map((match) => match[1]));
  assert.ok(codes.size > 15);
  for (const code of codes) assert.doesNotMatch(explain(code), /The service answered/, code);
  assert.match(explain("something_new"), /“something_new”/);
  assert.equal(endsReading(403, "cash_data_own_file", false), false);
  assert.equal(endsReading(403, "membership_required", false), true);
  assert.equal(endsReading(404, "not_found", false), true);
  assert.equal(endsReading(409, "cash_data_changed", false), false);
  assert.equal(endsReading(403, "permission_denied", true), true);
  assert.equal(endsReading(401, "unauthorized", false), true);
});
