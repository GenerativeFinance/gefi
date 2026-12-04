# GF-M69 value/low-vol exposure, lookback sensitivity and price gate (slice 2, #181)

`gefi_quant.value_low_vol_analysis.value_low_vol_analysis`, version `value-low-vol-analysis-1.0.0`. This is the slice-2 layer over the merged `value-low-vol-1.0.0` screen (see VALUE-LOW-VOL-HANDOFF.md). The slice-1 module, its tests and its version are unchanged. This layer calls `value_low_vol_screen` and embeds its complete output under `base`. GF-M69 remains `not_run`. This is synthetic numerical conformance only.

## Input

`{screen, characteristics, lookbackVariants, maxPriceAgeDays, requestedAssurance}`.

- `screen`: an unchanged slice-1 screen configuration. It must request assurance `none` (`SCREEN_ASSURANCE`), and slice 1 validates it.
- `characteristics`: `{sourceId, asOf, securities: {id: {sector, logMarketCap, beta}}}`.
  - Each value is a sector id, a decimal string or `null`.
  - `asOf` after the screen `asOf` raises `LOOK_AHEAD`.
  - An id that is not in the screen raises `UNKNOWN_SECURITY`.
  - A screen security absent from the map has all three characteristics missing.
- `lookbackVariants`: up to 20 `{lookbackReturns, annualisationPeriods, returnFrequency}` entries. Slice 1 validates each one, for example `ANNUALISATION_MISMATCH`.
- `maxPriceAgeDays`: an integer from 0 to 3650.

## Decision rules

- **Price gate:** price age is `asOf` minus the latest close dated on or before `asOf`, in calendar days.
  - An age above `maxPriceAgeDays` gives `stale_price`. The security is removed from the whole analysis population: ranks, selections, universes, exposures and variants.
  - A security with no close on or before `asOf` is reported `no_close_on_or_before_as_of` and is not removed. Slice 1 already excludes it from both screens.
- **Gated ranks (post-filter, slice 1 untouched):** removed names are deleted from the slice-1 rank order and the rest are re-numbered from 1.
  - Deleting names keeps the relative order, so this equals re-sorting with slice 1's key and ascending-id tie-break.
  - The selection is re-taken as the top `ceil(selectionFraction * eligible after the gate)`.
  - `exclusionReasons` counts removed names as `stale_price`, and other ineligible names under their slice-1 reason.
  - Agreement is recomputed. Removed names show `removed_stale_price`.
- **Exposures (value, low-vol, intersection):** each selection is compared with that screen's gated eligible universe. For the intersection, the universe is the names eligible in both screens. Weights are equal.
  - Sector shares are `count / names with a known sector`. Active share is selection minus universe for each sector. `sectorActiveShare` is `sum|diff| / 2`.
  - Size (`logMarketCap`) and beta are exact means over the known values. The difference is the selection mean minus the universe mean.
  - Missing values are counted per characteristic (`missing.selection` and `missing.universe`) and are never imputed.
  - An empty selection gives `unavailable_empty_selection`. No eligible names gives `unavailable_no_eligible_securities`. A selection with no known values for a characteristic gives `unavailable_all_missing_in_selection`. In each case the value is null.
- **Lookback sensitivity:** the slice-1 screen is rerun with the variant fields replaced, and the same price gate is applied.
  - Spearman rho of the gated low-vol ranks is computed against the base on names eligible in both, re-ranked from 1 to m. It is exact, and null with `insufficient_common_names` if m < 2.
  - Overlap is `|A∩B| / |A∪B|` for the low-vol and intersection selections. It is null with `unavailable_empty_selections` if both are empty.
  - Names entering and leaving are reported as sorted ids.
  - The value screen does not depend on these fields.

## Units and failure states

Units are declared in `units`. Shares, means, differences, rho and overlap are exact `{numerator, denominator}` values. Price age is in calendar days.

Invalid input raises `NumericalError`, for example `LOOK_AHEAD`, `UNKNOWN_SECURITY`, `SCREEN_ASSURANCE`, `LOOKBACK_VARIANTS`, `INPUT_FIELDS`, `INVALID_DECIMAL`, `INVALID_ID` or `INVALID_INTEGER`, plus every slice-1 code. `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`. The input is not mutated.

## Not claimed

- Characteristics are caller-declared. Their source is not registry-verified, and they are not checked against slice-1 market caps.
- There are no risk-model exposures, no factor neutralisation and no significance tests on the differences.
- Spearman and overlap describe the sensitivity of the rules only. No predictive, risk-adjusted or investment utility is claimed.
- There is no registered data split, cutoff or acceptance threshold. All fixtures are synthetic.
- Complete-workload proof is `unsupported_complete_workload`.

## Gates

Integrated acceptance still requires:

- #81: versioned model and numerical contracts.
- #73: result schema and evidence ingestion.
- #67: canonical CI and experiment tiers.

No shared schema, API, UI or CI file was changed.

## Tests (observed)

`tests/test_value_low_vol_analysis.py` has 11 test methods, all passing. The hand references are:

- gate: age 11 against limits 5, 10 and 11;
- value exposure: sector active ±1/4, size 2/3, beta 1/10;
- low-vol exposure: size −5/6;
- lookback 2: rho 0, overlap 1/2;
- weekly variant: rho null, overlap 0.

Reference-study inputs are `tests/reference_studies/value-low-vol-2026-12-04-inputs.json` and `value-low-vol-analysis-2026-12-04-inputs.json`, with 6 cases each and executed by the test. No receipts have been recorded yet.

Full quant suite: 409 tests, OK (398 before this change).
