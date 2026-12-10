# Comparable cap-rate scenarios for property acquisitions

GF-M46's `underwrite_acquisition_comparables` entry (`re-underwriting-comparables-1.0.0`) translates supplied dated transactions into exit-rate scenarios. The existing acquisition returns, rent roll, operating costs, debt service and configured exit rates remain available under `acquisitionAtSuppliedRates`. [GF-M46 issue](https://github.com/GenerativeFinance/gefi/issues/158)

The caller declares a cutoff before acquisition, maximum comparable age, asset class, submarket and source class. A usable comparable has a closing date and publication date at or before the cutoff, matches the class and submarket, reports positive forward NOI and sale price in the acquisition's money context, and declares permitted scenario use. The adapter retains exclusion reasons and does not use restricted or unknown-rights monetary inputs.

Cap rate equals forward NOI divided by sale price. The high, median and low eligible rates are downside, base and upside, because a higher cap rate reduces the price for unchanged NOI. The exact rates are retained. They are rounded half-even once to parts per million for the existing underwriting engine, which values the sale, deducts declared selling costs and pays off remaining debt. Rates outside the engine's declared range and a stopped financing path keep unavailable exit scenarios. If the sale cannot pay the debt, the funding shortfall remains visible and investor IRR is unavailable.

## Synthetic worked case

The subject has 100 USD minor units of next-year NOI and 600 of senior debt at exit, with zero selling costs. Three eligible synthetic comparables generate 12.5%, 10%, and 8% exit cap rates.

| Case | Cap rate | Gross sale, USD minor | Equity after payoff, USD minor |
| --- | ---: | ---: | ---: |
| Downside | 12.5% | 800 | 200 |
| Base | 10% | 1,000 | 400 |
| Upside | 8% | 1,250 | 650 |

All three exit residuals are zero. Operating NOI before financing remains 100 and DSCR is 5/3 under the original configured financing. [Complete synthetic input, independent expectations and observed results](../../services/quant-engine/tests/reference_studies/real-estate-comparables-2026-12-07-observed.json)

The entry does not grant data rights or fit predictive valuation. Source-use flags are caller declarations. Real-market project use requires verified rights, an authorized artifact and comparable NOI normalization. Predictive validation requires independently held-out observed transactions. The historical GF-M46 evidence and results retain their identities.
