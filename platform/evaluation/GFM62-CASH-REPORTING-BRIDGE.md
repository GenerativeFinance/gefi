# GF-M62 exact cash reporting bridge — Refs #174

## Scope and identities

The existing TypeScript web evaluation journey now links to `/evaluation/fx-reference`. It reads exact synthetic
outputs retained by merged #820, not live quotes or an authorized project run. It displays the original currency,
three signed conversion legs, output-denominated fees, returned and ending cash, and unmarked residual exposure.
There are no scanner, quote-feasibility, order-placement, producer, protocol, scoring, shared-schema or API changes.
No full-model acceptance or issue closure is claimed.

- Fresh main base: `595e38c6f90814659bb129826e2b12fbc858bc72`; verified push destination `https://github.com/GenerativeFinance/gefi.git`.
- #820 source head `ca2ff6851c4a34675ed9725d593ea6338080dbf5`, merged `1c0ac1292eab4b7ab04847c2b6d019cd3fe8abba`.
- Original preregistration `518dd945379890f936de678902eb60cf6bad36b1`; study `GF-M62-FX-PAPER-REPLAY-V1`; attempt `quote-stress-001`.
- Accepted producer `fx-triangular-cycle-1.0.0`; declaration #721 SHA-256 `83246512c475a0922cc049a41948670c560abd489844c0f9e8430d4424da8a04`.
- Frozen protocol SHA-256 `dd4b01035a68b1a48fb35ce182d5a72e3adf9314a63572ce42d2671568984c64`.
- Original report SHA-256 `b4a6d7e6fbbcb90802f5c171397a811c52f17cace949839c7b93c1f65ca63d4b`.
- Bounded extract canonical JSON SHA-256 `0cd8a30f35f8e57fcea0666afcc40f6341c93fcff26dd02735db3b149954dbd8`.
- Browser-tested application source `42355d404bd278c9af5bca3c8c017cf32d3a19c2`; observation recorder source `334bafa0e8e1e4b730cfc66dea707f37e8d079ed` (same application code).

The original ten registered cases contain eighteen full cycles, four partial variants and one refusal record: **23
separate reporting views**, of which **22 have complete ledgers**. A partial view is not another admitted experiment
or an increase in the original cycle population. The original conformance result stays `passed`; empirical GF-M62
stays `not_run`. Archived study/producer/reference bytes and prior receipts are unchanged and no replay is run.

## Financial reporting rules

For each leg, signed debit is negative in its input currency; gross receipt, fee and net credit retain their output
currency. Net credit equals gross receipt less output fee. Reporting must not add fees in different currencies.
Each currency reconciles independently:

`closing = allocated opening − debits + gross receipts − fees`.

For original currency S:

`ending cash S = unallocated S + allocated wallet closing S`

`= unallocated S + unspent allocated S + final-leg net credit S`.

The USD residual is the same unspent allocated cash already included in that equation; adding it again is an error.
Foreign residuals remain separate unmarked quantities. The original scanner convention
`cashDifferenceExcludingResidual = returned final-leg cash − allocated start cash` is preserved separately from
`cashChange = ending original-currency cash − originally requested cash`. Neither establishes economic P&L;
funding, settlement, impact and residual market values are unmeasured. `economicPnL` remains null.

Exact numerator/denominator strings survive serialization. The bridge uses BigInt rational addition/subtraction,
not Number conversions, quote prices, fee-rate estimation or a replacement conversion model. Terminating amounts
display as exact decimals; recurring amounts retain exact fractions. Currency units are whole currency units,
unrounded; there is no new minor-digit posting policy. Invalid signs, missing fields, wrong fee currency, path,
wallet, residual, model/version or source bytes refuse; an absent leg is unavailable, not a zero-valued leg.

| Retained observation | Exact expected and observed reading |
| --- | --- |
| Consistent forward and reverse | 1,000 USD ending cash; zero change. Forward intermediary amounts 800 EUR,625 GBP. |
| Ask-size cap, full cycle | 375 USD allocation;625 USD unallocated. Legs return297 EUR,237.006 GBP,378.8303904 USD. Fees3 EUR,0.594 GBP,0.3792096 USD. Ending total1,003.8303904 USD; change+3.8303904 USD. |
| Partial variant1 | Final leg returns113.64911712 USD; unspent allocation75 USD; allocated-wallet close188.64911712 USD; unallocated625 USD; ending total813.64911712 USD. Foreign residuals118.8 EUR,23.7006 GBP. Cash change−186.35088288 USD; original cash-only convention−261.35088288 USD. No economic loss measurement. |
| Zero final fill | Known zero return; ending original cash625 USD;237.006 GBP retained and unmarked. |
| Missing inverse leg | `NO_SUPPORTED_CYCLE; UNSUPPORTED_CONVERSION: GBP->EUR`; no ending-cash or residual amount is fabricated. |
| Stale leg | Original `rejected_stale_quote` and1,024 USD arithmetic retained as **counterfactual diagnostic**; no new feasibility assessment. |
| Zero displayed capacity | Original no-opportunity label, zero allocation,1,000 USD ending cash. Its retained240bps diagnostic margin is not reported as realized cash profit. |

## Independent positive-gross / negative-net control

#820's retained fee-control result remains positive after its declared fees. It does **not** establish a case where
fees erase a positive gross margin. A separate hand-calculated bookkeeping fixture was committed first at
`80dc382a` before consumer execution: `fixtures/gfm62-cash-bridge-fee-erasure-v1.json`, SHA-256
`2b0d5474f5114d08b49dfc83e5f482f969cf296642b87ebc76ba6eae997d700c`.

It supplies a no-fee reporting comparator ending1,024 USD on1,000 USD opening (+24), then independently specified
entries:1,000 USD →800 EUR gross−8 EUR fee=792 EUR;792 EUR →633.6 GBP−1.584 GBP=632.016 GBP;
632.016 GBP →1,011.2256 USD−20.224512 USD=991.001088 USD. Observed net cash difference is **−8.998912 USD**,
with zero foreign residuals. The fixture is labeled `reporting_fixture_not_admitted` and is excluded from the shipped
#820 archive selector/population. It tests reporting, not scanner arithmetic, historical performance or feasibility.
No new holdout, protocol, evaluation attempt or outcome score was created. Wide-integer and tiny-amount controls
also show10000000000000001/100 USD and−1/10000000000000000 exactly without silent truncation.

## Executed checks and reproduction

Use Node24.22.3, the hosted CI runtime. From `platform/apps/web`:

```sh
node scripts/build-fx-cash-bridge.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/fx-cash-bridge.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
node --import ./scripts/ts-extension-hook.mjs scripts/record-fx-cash-bridge.mjs
npm run build:pages
GEFI_MODE=demo npm run start -- --hostname 127.0.0.1 --port 4344
```

The normal test entry passes **373/373**, including **16 focused tests**, zero failures/skips. Typecheck and production
build pass; lint has zero errors and one pre-existing unused-`dashes` warning in `state-contrast-browser-check.mjs`.
Pages compilation and the locked Wrangler4.171.0 offline dry-run also pass:223 assets,7,430.21KiB raw /1,629.68KiB
gzip package. No deployment command was issued.
The recorder retains all22 complete projections, the unavailable case and the independent control's complete
expected/observed amounts at `results/gfm62-cash-bridge/reader-observed.json`, with runtime/source/input digests.

Normal connected Chrome production-browser observations are retained beside that file: **89/89 explicit checks**
across18 observations, zero captured page-console errors. Required widths1440×1000,1024×1000,390×844 all have
scrollWidth==innerWidth, including expanded source identity. Each width covers partial success, unavailable-leg
refusal, recovery, Tab to submit and Enter with result/error heading focus. Additional checks cover staged selections,
zero final fill, stale diagnostic labeling, missing-record recovery, reverse-path units and navigation from/to the
existing evaluation evidence route. Three screenshots retain the displayed source revision. Viewport was reset,
the created tab closed and the scoped server stopped. This is local production-browser evidence; hosted Pages
preview behavior and exact-head CI are reported separately after publication, never inferred from these checks.

## Shared contract and remaining acceptance

The existing `checkExperimentReceipt` is actually exercised: it rejects the raw #820 study report, which is not a
RunManifest/ExperimentPlan/ExperimentResult/Attempt/OutputReceipt bundle. This bridge consumes accepted synthetic
reference/study outputs; it does not turn that acceptance into durable authorized project-run admission. The exact
missing integration is an owner-supplied current-authorized model activation/run and rights-bound immutable input/output
artifact path with the existing manifest, attempt, receipts and shared result envelope, including environment and
current permissions. No parallel registry, permission source or admission ledger is introduced.

This slice contributes the original issue's shared UI/evidence reading, exact financial-unit preservation and
collected regression criteria. The original declaration and #820 study remain with their owners. #174 stays open for
the remaining authorized execution/retention/envelope criteria, reviewed exact JS clock interoperability and source
rights, permitted synchronized market quotes, actual fee/timing/funding/settlement/partial-fill evidence, and the
independent preregistered broader validation. All trading stays simulated; scanner arithmetic, execution feasibility
and order placement are outside this assignment. Keep `Refs #174`.
