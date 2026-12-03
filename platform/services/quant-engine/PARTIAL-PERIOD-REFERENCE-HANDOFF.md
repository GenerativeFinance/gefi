# Independent partial-period transaction references

This extends the preserved #276 workbook through the existing input-only builder. The original full-month workbook and observations remain unchanged. The new authoring workbook is `tests/outputs/s03-partial-period-oracle/transaction-oracle.xlsx`; all 18 independently recalculated native variants are preserved beside it. Spreadsheet formulas consume raw transaction/period inputs, never model outputs or expected answers. Python comparison occurs after native recalculation.

## Executed scope

18 synthetic variants cover mid-month closing, leap-day closing, full leap February, year-end and report-start boundaries, a quarter containing a leap-date close, explicitly supplied post-close earnings/cash, separate income-tax assumptions and realized cash-tax benefits, one-time fees, lost cash yield, report-start splits, zero/negative earnings, closing funding gaps, first/later-period debt funding failures, and a deliberately short forecast. A close on the exclusive reporting end, missing earnings, invalid prices/shares and out-of-range tax assumptions are rejected in collected tests. Uncomputed future cash/earnings/EPS cells remain unavailable.

The loan scope is one fixed-rate ACT/365F facility with principal paid at reporting ends, no new draws, reserves, sweeps or refinancing. Charges begin at the supplied first full amortization month and post on month-end. Mid-month accounting policy is not inferred. Arbitrary intraperiod splits, net issuance/repurchases and richer debt terms require separately scoped references.

Independent mid-month example: close 16 January 2026 inside [1 January, 1 February) gives 16/31 ownership and 3180/31 weighted shares. Interest accrues for 16 days, not 31. Exact reported income is 125/31 cents; post-close income excluding already booked closing fees is 218/31 cents. Closing cash is 480/471/453 cents, and incremental amortization is 0/13/14 cents. The conditional full-period synergy equality is 225/16 cents. A 29 February 2024 close owns 1/29 of February; exact weighted shares are 2905/29 and first interest posts zero.

## Actual native execution and checks

Executed engine: `LibreOfficeDev 26.8.0.0.alpha0 2c87e51eeaa2b413ff4ae097b2705eea1995d8e5`. Microsoft Excel was not executed. Authoring uses the bundled `@oai/artifact-tool`, with its actual Node/Python/OS identities in the report. This is a bounded reference study, not execution of a registered full GF-M experiment.

The 18 native variants pass 977 comparisons: 891 numeric and 86 explicit state comparisons. Posted money tolerance is zero. Exact earnings, weighted shares and EPS/ratios use absolute tolerance 1e-12; the maximum observed difference is 13/29000000000000 (approximately 4.483e-13). Every actual/expected value, difference, unit and tolerance is recorded. Funding failures preserve computed prefixes and unavailable future rows. All complete numerical outputs and native workbook/formula digests are replayed by collected tests; inputs remain unchanged.

`tests/partial-period-spreadsheet-observed.json` records source revision, input/builder/evaluator/formula/workbook digests, all input configurations, complete Python observations, native artifacts and exact command/output/exit-code receipts. Saved formula and style checks pass. The authoring layout was visually reviewed; native copies retain independent engine evidence. The first two attempts' saved-file font-theme and undefined-rate failures are retained in `tests/partial-period-first-attempt.txt` and `tests/partial-period-second-attempt.txt`; the successful third execution is separately recorded.

Reproduce from repository root, supplying the actual bundled executable paths:

```sh
PYTHONPATH=platform/services/quant-engine PYTHONDONTWRITEBYTECODE=1 "$PYTHON" \
  platform/services/quant-engine/tests/record_partial_period_oracle.py \
  --node "$NODE" --soffice "$SOFFICE" --scratch /private/tmp/s03-partial-period-native-v3 \
  --skill-dir "$SPREADSHEET_SKILL"
PYTHONPATH=platform/services/quant-engine PYTHONDONTWRITEBYTECODE=1 "$PYTHON" \
  platform/services/quant-engine/tests/record_queue_conformance.py \
  --node "$NODE24" --pnpm-js "$PNPM_JS" --report-stem session03-partial-period
```

The exact resolved commands are committed in the JSON evidence. Shared #81/#73/#67, approved accounting/tax/valuation policy and authorized API/UI adoption remain acceptance gates. Full GF-M21/GF-M22/GF-M28 experiments remain `not_run`; complete-workload proof remains unsupported. Synthetic reference agreement is not predictive performance or investment utility.

Fresh suite execution at `25f5305`: 151 Python methods, 43 TypeScript calc tests and typecheck pass; all 154 preserved complete observations across 39 components replay unchanged. Native artifact replay is included in the collected Python tests. The original calc wrapper's five-second timeout expired while its already-bounded 30-second Python subprocess completed successfully; its outer test limit now allows 35 seconds while preserving the 30-second process limit. The failed attempt is retained in `tests/partial-period-calc-first-attempt.txt`, and successful commands/logs/digests are in `tests/session03-partial-period-observed.json` and `tests/session03-partial-period-evidence/`.
