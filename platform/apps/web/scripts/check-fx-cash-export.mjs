// Read/serialize the existing contract only. Never invoke the recorder (which
// writes its historical target), scanner, quote assessment or an order interface.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { readFxCashArchive, fxCashBridge } from "../src/lib/m8/fx-cash-bridge.ts";

const platform = new URL("../../../", import.meta.url);
const files = {
  receipt: ["evaluation/results/gfm62-fx-paper-replay-v1.json", "b4a6d7e6fbbcb90802f5c171397a811c52f17cace949839c7b93c1f65ca63d4b"],
  extract: ["apps/web/src/lib/m8/fx-cash-bridge-evidence.json", "a1caf337f54714ea5ec01d89b9d76eb07a8c51ce60fc19044089bd2a98ccf57d"],
  priorExport: ["evaluation/results/gfm62-cash-bridge/reader-observed.json", "81508c189370ab846a7315e1249e850024dd81f83bc949e82aeb176b3df058bb"],
};
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const negative = value => ({ numerator: (-BigInt(value.numerator)).toString(), denominator: value.denominator });

export async function checkFxCashExport() {
  const inputs = {}, sources = {}, checks = [];
  function check(label, expected, observed) {
    assert.deepEqual(observed, expected, label);
    checks.push({ label, expected, observed, passed: true });
  }
  for (const [key, [path, wanted]] of Object.entries(files)) {
    const bytes = readFileSync(new URL(path, platform));
    check(`${key}/sha256`, wanted, hash(bytes));
    sources[key] = { path, sha256: hash(bytes), bytes: bytes.length };
    inputs[key] = JSON.parse(bytes);
  }
  const loaded = await readFxCashArchive(inputs.extract);
  check("contract-reader-state", "available", loaded.state);
  const id = "partial-residuals:0:partial:0";
  const record = loaded.archive.records.find(row => row.id === id);
  const view = fxCashBridge(record);
  check("selected-record-state", "available", view.state);
  const cycle = inputs.receipt.cases["partial-residuals"].cycles[0];
  const native = cycle.partialLedgers[0];
  // Match the existing recorder's projection, then perform the same JSON export.
  const { record: retainedRecord, ...projection } = view;
  const exported = JSON.parse(JSON.stringify({ id: retainedRecord.id, sourcePointer: retainedRecord.sourcePointer, ...projection }));
  const prior = inputs.priorExport.observations.find(row => row.id === id);
  check("complete-prior-export-parity", prior, exported);
  check("three-conversion-rows", 3, exported.rows.length);
  check("mixed-output-fee-currencies", ["EUR", "GBP", "USD"], exported.rows.map(row => row.feeCurrency));
  for (const [index, leg] of native.legs.entries()) {
    const row = exported.rows[index];
    for (const key of ["from", "to", "quoteId", "feeCurrency"]) check(`leg${index + 1}/${key}`, leg[key], row[key]);
    check(`leg${index + 1}/index`, index + 1, row.index);
    check(`leg${index + 1}/signed-conversion-debit`, negative(leg.debit.exact), row.debit);
    check(`leg${index + 1}/gross-conversion-credit`, leg.grossOutput.exact, row.grossOutput);
    check(`leg${index + 1}/separate-signed-fee`, negative(leg.feeInOutputCurrency.exact), row.fee);
    check(`leg${index + 1}/net-conversion-credit`, leg.netCredit.exact, row.netCredit);
    check(`leg${index + 1}/columns`, ["index", "from", "to", "quoteId", "debit", "grossOutput", "fee", "feeCurrency", "netCredit"].sort(), Object.keys(row).sort());
  }
  check("returned-start-currency", native.returnedStartCurrency.exact, exported.returnedCash);
  check("unspent-allocated-cash", native.residualInventory.USD.exact, exported.unspentAllocated);
  check("allocated-wallet-cash", native.walletByCurrency.USD.closingBalance.exact, exported.allocatedWalletCash);
  check("requested-unallocated-cash", cycle.quoteFeasibility.requestedButUnallocatedStartCurrency.exact, retainedRecord.unallocated);
  check("unmarked-foreign-residuals", ["EUR", "GBP"].map(currency => ({ currency, amount: native.residualInventory[currency].exact })), exported.foreignExposure);
  check("ending-cash-includes-USD-once", { numerator: "2542653491", denominator: "3125000" }, exported.endingCash);
  check("cash-change-is-not-economic-PnL", { numerator: "-582346509", denominator: "3125000" }, exported.cashChange);
  check("economic-PnL-unavailable", null, exported.economicPnL);
  check("no-gross-comparator-invented", null, exported.grossMargin);
  for (const [key, [path, wanted]] of Object.entries(files)) check(`${key}/unchanged-after-read`, wanted, hash(readFileSync(new URL(path, platform))));
  return { scope: "retained_synthetic_contract_reader_json_export_not_browser_download_or_admission", id,
    sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: platform, encoding: "utf8" }).trim(),
    node: process.version, status: "passed", measuredDifference: "none", checked: checks.length,
    empiricalStatus: "not_run", sources, exported, checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await checkFxCashExport(), null, 2));
}
