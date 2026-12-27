import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import observed from "./venture-sensitivity-observed.json" with { type: "json" };
import { VENTURE_SENSITIVITY, sensitivityRow } from "./venture-sensitivity-view.ts";

const study = readFileSync(new URL(`../../../../../${observed.study.path}`, import.meta.url));
const group = (driver) => VENTURE_SENSITIVITY.groups.find((item) => item.driver === driver);

test("the base input is the frozen annual-rate case", () => {
  assert.equal(createHash("sha256").update(study).digest("hex"), observed.study.sha256);
  const frozen = JSON.parse(study).cases.find((item) => item.id === "annual-rate-target");
  assert.deepEqual(observed.input, frozen.input);
  assert.equal(observed.result.base.impliedPostMoneyMinor, frozen.observed.impliedPostMoneyMinor);
});

test("all four assumptions are shown, each with one base row and no change on it", () => {
  assert.deepEqual(VENTURE_SENSITIVITY.groups.map((item) => item.driver), ["targetPpm", "exitMultiplePpm", "dilutionPpm", "exitDate"]);
  for (const { driver, rows } of VENTURE_SENSITIVITY.groups) {
    assert.equal(rows.length, observed.result.tables[driver].length);
    const base = rows.filter((row) => row.status === "Base case");
    assert.deepEqual(base.map((row) => [row.postMoney, row.change]), [["USD 24.11", "USD 0.00"]], driver);
  }
});

test("the return target rows carry the recorded values", () => {
  assert.deepEqual(group("targetPpm").rows.map((row) => [row.value, row.postMoney, row.change, row.status]), [
    ["10%", "USD 37.26", "USD +13.15", "Calculated"], ["20%", "USD 24.11", "USD 0.00", "Base case"],
    ["30%", "USD 16.16", "USD −7.95", "Calculated"], ["150%", "Not a valuation", "Not available", "Infeasible"],
  ]);
  assert.match(group("targetPpm").rows[3].reason, /more than 100% ownership.*For diagnosis only: post-money USD 0\.61, pre-money USD −0\.39/);
});

test("undefined and refused rows show no figure and give a readable reason", () => {
  const undefinedRow = group("dilutionPpm").rows.at(-1);
  assert.deepEqual([undefinedRow.value, undefinedRow.postMoney, undefinedRow.change, undefinedRow.status], ["20%, then 100%", "Not available", "Not available", "Undefined"]);
  assert.match(undefinedRow.reason, /retains no ownership/);
  const refused = group("exitDate").rows.find((row) => row.value === "2030-06-01");
  assert.deepEqual([refused.postMoney, refused.status], ["Not available", "Refused"]);
  assert.match(refused.reason, /whole 365-day years/);
  for (const row of VENTURE_SENSITIVITY.groups.flatMap((item) => item.rows)) {
    if (row.reason) assert.doesNotMatch(row.reason, /[A-Z]+_[A-Z]+|not known to this page/);
    else assert.ok(["Base case", "Calculated"].includes(row.status));
  }
  assert.match(sensitivityRow("targetPpm", { ...observed.result.tables.targetPpm[3], reason: "NEW_CODE" }).reason, /not known to this page/);
});

test("the shown text never says the case was approved", () => {
  assert.doesNotMatch(JSON.stringify(VENTURE_SENSITIVITY), /approv/i);
  assert.doesNotMatch(readFileSync(new URL("../../components/m8/vc-valuation-results.tsx", import.meta.url), "utf8"), /approv/i);
  assert.equal(VENTURE_SENSITIVITY.unsupported.length, 4);
});
