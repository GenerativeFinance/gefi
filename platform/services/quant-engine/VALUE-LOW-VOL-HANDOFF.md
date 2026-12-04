# GF-M69 value and low-volatility screen (bounded slice, #181)

`gefi_quant.value_low_vol.value_low_vol_screen` and `compare_screen_history`, version `value-low-vol-1.0.0`. Model-local numerical slice in `platform/services/quant-engine`. GF-M69 remains `not_run`. This is synthetic numerical conformance only.

## Scope and decision rules (screen at a declared `asOf`)

- **Filing selection:** the latest filing with `publishedOn <= asOf`. The choice is never based on `periodEnd`. Filings published after `asOf` are ignored and counted in `filingsIgnoredPublishedAfterAsOf`. If no filing qualifies, the reason is `no_published_filing`. Filing age is `asOf - periodEnd` in days; above `maxFilingAgeDays` the reason is `stale_filing`. A filing currency that differs from the trading currency gives `fx_required`, because no FX is applied.
- **Shares:** filing shares as of `sharesAsOf` are multiplied by each `splitRatio` with effectiveDate in `(sharesAsOf, asOf]`. For example, `'2'` is a 2-for-1 split and `'0.1'` is a 1-for-10 consolidation. Actions effective after `asOf` are not applied.
- **Prices:** the caller must declare `priceBasis: 'as_traded'`, and no other value is accepted. Each close dated `d <= asOf` is divided by the split ratios with effectiveDate in `(d, asOf]`. The result is one restated series on the asOf share basis, used for both market cap and returns. Closes after `asOf` are ignored.
- **Book-to-price:** `bookEquityMinor / (adjustedShares * latestAdjustedCloseMinor)`, as an exact `Fraction`. Book equity `<= 0` gives `nonpositive_book_equity`: B/P is null and the security has no rank. It is never treated as an extreme value.
- **Realised volatility:** close-to-close log returns over the last `lookbackReturns` (2–2000) intervals ending at or before `asOf`. Sample standard deviation (n-1), multiplied by `sqrt(annualisationPeriods)`, reported as a decimal and a percent.
  - Horizon/annualisation consistency is enforced. `daily` accepts {252, 260, 365}, `weekly` {52} and `monthly` {12}; anything else raises `ANNUALISATION_MISMATCH` or `INVALID_FREQUENCY`.
  - Calendar gaps in the window must fit the frequency (daily 1–5, weekly 5–10, monthly 26–35 days). Otherwise the reason is `price_spacing_inconsistent_with_frequency`. Too few closes gives `insufficient_price_history`.
- **Implied volatility:** optional per-security quote. It is used only when `observedOn <= asOf`, `asOf - observedOn <= maxQuoteAgeDays` and `|tenorDays - targetTenorDays| <= tenorToleranceDays`. Otherwise the reason is `missing_implied_volatility`, `implied_quote_after_as_of`, `stale_implied_volatility` or `implied_tenor_mismatch`.
  - `volatilitySource` is `realised` or `implied_if_available_else_unavailable`. Under the implied source a missing quote excludes the security from the low-vol screen. Realised volatility is still reported but never substituted.
- **Ranks:** rank 1 is the highest B/P or the lowest volatility. Ties (exact equality) are broken by ascending id. The top `ceil(selectionFraction * eligible)` are selected per screen.
  - Agreement is `both`, `value_only`, `low_vol_only` or `neither`. A security excluded from either screen is `not_comparable`.
  - Coverage reports, per screen: eligible, selected and excluded counts, plus counts per exclusion reason.

## Time-ordered comparison (`compare_screen_history`)

- **Inputs:** screen outputs of this version, plus aligned forward simple returns `{screenAsOf, startDate, endDate, returns}`.
- **Look-ahead and ordering:** screen dates must strictly increase (`SCREEN_DATES_ORDER`). Forward periods need `startDate >= asOf` and `endDate > asOf`, otherwise `LOOK_AHEAD`. They must also end by the next screen date (`OVERLAPPING_PERIODS`).
- **Rules:** value-only, low-vol-only and intersection, all equal-weighted. Results are reported per date and in aggregate.
- **Measures:** coverage, selected count, traded fraction `sum|w_t - w_prev|`, and one-way turnover (half of that).
  - Turnover is null on the first date or when either selection is empty.
  - Spearman rank stability is computed on common names, re-ranked; it is null with fewer than 2 common names or for the intersection rule.
- **Returns:** gross and cost-adjusted returns, where cost is `costRate * tradedFraction`. The portfolio starts in cash, so the initial build is charged.
  - An empty selection or a missing forward return gives a null return with a status, never zero.
  - Cumulative returns are compounded and are null (`unavailable_incomplete_periods`) if any period is unavailable.

## Units and failure states

Units are declared in `units`. Money, B/P, returns, turnover and rank stability are exact `{numerator, denominator}` values. Volatility is a float in decimal and percent. Invalid input raises `NumericalError`, for example `PRICE_BASIS`, `FILING_DATES`, `PRICE_DATES_ORDER`, `INVALID_SPLIT_RATIO`, `CURRENCY_MISMATCH`, `DUPLICATE_FILING_PUBLICATION`, `SELECTION_FRACTION`, `SCREEN_RESULT` or `LOOK_AHEAD`. `requestedAssurance: 'proof_required'` returns `blocked` / `UNSUPPORTED_CAPABILITY`. The input is not mutated.

## Not claimed

- No predictive, risk-adjusted or investment utility. The intersection is not claimed superior to either screen.
- No registered data split, cutoff, baseline or acceptance thresholds, and no statistical execution. All fixtures are synthetic.
- Price staleness is reported (`priceDate`) but not gated.
- Dividends and other non-split actions are not modelled.
- Implied-volatility quality is limited to the date and tenor gates; there is no surface construction.
- Complete-workload proof is `unsupported_complete_workload`.

## Gates

Integrated acceptance still requires:

- #81: versioned model and numerical contracts.
- #73: result schema and evidence ingestion. The shared result envelope and artifact digests are not emitted here.
- #67: canonical CI and experiment tiers.

No shared schema, API, UI or CI file was changed.

## Tests (observed)

`tests/test_value_low_vol.py` has 13 test methods, all passing. The fixtures cover:

- negative and zero book equity;
- thin and missing option markets (91-day-only, absent and stale quotes);
- a 2-for-1 split and a 1-for-10 consolidation inside the vol lookback;
- a stale filing;
- a filing published after asOf;
- a close after asOf;
- hand-computed history turnover, Spearman and compounded cost-adjusted returns.

Full quant suite: 256 tests, OK (243 before this change).

Run: `cd platform/services/quant-engine && python3 -m unittest discover -s tests -p 'test_value_low_vol.py' -v`.
