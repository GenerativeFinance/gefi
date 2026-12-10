# GF-M62 retained cash export parity — Refs #174

This follow-up continues existing #922 after merging main `209dbde2054a62e0e4e741f6fc237f3af53fa164`.
The existing contract reader and JSON projection already agree with #820's retained receipt. **No runtime fix is
needed or made.** The scanner, producer, paper simulation, quote assessment and order interfaces are not invoked.
This is synthetic numerical readback, not a new scored experiment, browser download, authorized admission or
empirical performance measurement. The original study and receipt history are preserved.

## Selected receipt and exact reconciliation

The existing reader loads `partial-residuals:0:partial:0`, producer `fx-triangular-cycle-1.0.0`, from the pinned
#820 extract. `check-fx-cash-export.mjs` projects the same fields as the existing recorder and round-trips them
through JSON. It compares the entire projection with the archived export, and each row directly with the
original receipt's `cases.partial-residuals.cycles[0].partialLedgers[0]`. Fees have their own signed column;
they do not become conversions or get added across currencies. Supported fees are denominated in each leg's
output currency; arbitrary third-currency fee semantics are not introduced.

| Conversion | Signed debit | Gross output | Separate signed fee | Net credit |
| --- | --- | --- | --- | --- |
| USD → EUR | −300 USD | 240 EUR | −2.4 EUR | 237.6 EUR |
| EUR → GBP | −118.8 EUR | 95.04 GBP | −0.2376 GBP | 94.8024 GBP |
| GBP → USD | −71.1018 GBP | 113.76288 USD | −0.11376288 USD | 113.64911712 USD |

Starting cash is 1,000 USD. Unallocated 625 USD + unspent allocated 75 USD + returned 113.64911712 USD
= **813.64911712 USD ending cash**. Residual **118.8 EUR** and **23.7006 GBP** remain separate unmarked
inventory. Cash change is −186.35088288 USD; economic P&L remains unavailable (`null`). No residual marks,
funding or settlement values are invented. Exact numerator/denominator strings survive serialization.

The new collected regression also asserts these independently specified decimal values, separately from the
receipt comparison. Fifty retained expected/observed checks cover source digests, all three rows and their
columns, cash and residual reconciliation, complete earlier-export parity, and unchanged inputs after reading.
Observed difference: **none**.

## Reproduction and actual checks

From `platform/apps/web`, Node **24.22.3**:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/fx-cash-export.test.mjs src/lib/m8/fx-cash-bridge.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-fx-cash-export.mjs > /tmp/gfm62-export-check.json
npm test
npm run lint
```

Executed: **17/17 focused tests**, **467/467 normal-entry web tests**, zero failures/skips. Lint passes with
zero errors and the existing unused-`dashes` warning in `scripts/state-contrast-browser-check.mjs`.
The checker writes only stdout; it does not overwrite an archived result. Fresh output, source revision,
input SHA-256/byte lengths, complete expected/observed values and checksums are retained under
`results/gfm62-cash-export/`. The extracted exported rows are retained separately as `exported.json`.

Do not rerun `record-fx-cash-bridge.mjs` to reproduce this follow-up: that older recorder writes its historical
target. The original `results/gfm62-cash-bridge/reader-observed.json` is preserved byte-for-byte, as are #820's
report, extract and prior browser evidence. The earlier browser/build results in `GFM62-CASH-REPORTING-BRIDGE.md`
belong to their recorded revisions; they are not new browser or hosted-preview acceptance for this update.

## Remaining issue gates

#174 stays open. Remaining gates include permitted synchronized market data and reviewed clock/fee/funding/
settlement/fill semantics, independent preregistered market validation, current authorized activation/execution,
and durable manifest/attempt/result/artifact/rights binding. This public synthetic reference is not an admitted
project run. Empirical status stays `not_run`; no execution or order submission is added.
