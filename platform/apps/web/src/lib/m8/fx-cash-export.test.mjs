import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFxCashExport } from "../../../scripts/check-fx-cash-export.mjs";
import { fxAmountText } from "./fx-cash-bridge.ts";

test("existing JSON export matches retained three-leg receipt with mixed fees and unmarked residual inventory", async () => {
  const report = await checkFxCashExport();
  assert.equal(report.status, "passed");
  assert.equal(report.measuredDifference, "none");
  assert.ok(report.checks.every(row => row.passed));
  const view = report.exported;
  const text = amount => fxAmountText(amount).replace("−", "-");
  assert.deepEqual(view.rows.map(row => [row.from, row.to, text(row.debit), text(row.grossOutput), text(row.fee), row.feeCurrency, text(row.netCredit)]), [
    ["USD", "EUR", "-300", "240", "-2.4", "EUR", "237.6"],
    ["EUR", "GBP", "-118.8", "95.04", "-0.2376", "GBP", "94.8024"],
    ["GBP", "USD", "-71.1018", "113.76288", "-0.11376288", "USD", "113.64911712"],
  ]);
  assert.deepEqual(view.foreignExposure.map(row => [row.currency, text(row.amount)]), [["EUR", "118.8"], ["GBP", "23.7006"]]);
  assert.equal(text(view.endingCash), "813.64911712");
  assert.equal(text(view.unspentAllocated), "75");
  assert.equal(view.economicPnL, null);
});
