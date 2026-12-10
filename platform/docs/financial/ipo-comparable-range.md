# IPO comparable valuation and proceeds

GF-M30's `gefi_quant.ipo_comparables.ipo_comparables` entry (`ipo-comparables-1.0.0`) makes an indicative range from caller-supplied EV/EBITDA comparables. It applies the existing IPO mechanics to the implied prices and separately retains the caller's original pricing scenarios. [GF-M30 issue](https://github.com/GenerativeFinance/gefi/issues/143)

Peers must have positive enterprise value and last-twelve-month EBITDA, a unique identity, a source reference and a publication date no later than the supplied cutoff. The cutoff is strictly before the offering date. The caller provides peer measurements normalized to the offering currency and minor-unit exponent and to a comparable EBITDA basis. The adapter retains exclusions and the declared synthetic, historical or live source class.

The downside, base and upside use the minimum, conventional median and maximum eligible multiples. Each multiple times target EBITDA yields the target enterprise value. Subtract signed net debt and other senior claims to obtain pre-issue equity. Divide by converted, post-split shares outstanding before the offering. Round the exact per-share price once, half-even, to the offering increment of one minor unit. A nonpositive equity value or a price rounding to zero has no proceeds calculation. A nonpositive target EBITDA or no eligible peer leaves the comparable valuation unavailable.

## Synthetic example

Three eligible multiples are 4×, 6× and 10×. Target EBITDA is 200, net debt is 300 and senior claims are 100 USD minor units. There are 100 converted pre-offering shares. The offer has 23 primary and 12 secondary shares including exercised extra lots. The issuer and sellers pay 7% on their separate gross proceeds, plus fixed charges of 5 and 2 respectively.

| Case | Enterprise value | Pre-issue equity | Price per share | Issuer net proceeds | Seller net proceeds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Downside | 800 | 400 | 4 | 81 | 43 |
| Base | 1,200 | 800 | 8 | 166 | 87 |
| Upside | 2,000 | 1,600 | 16 | 337 | 177 |

Proceeds are in USD minor units. All three share and proceeds reconciliations are zero. Post-offering shares equal 123, with a new public share fraction of 35/123 and a primary dilution fraction of 23/123. Secondary proceeds accrue to sellers. A price may still leave a fee funding deficit, which stays visible in that scenario's output. [Complete input, independent expectations and observed result](../../services/quant-engine/tests/reference_studies/ipo-comparables-2026-12-07-observed.json)

This arithmetic study uses synthetic peers. It has no distribution of actual offering prices, market data permissions assessment, underwriting recommendation, project activation or proof/privacy execution. The original registered `ipo-1.0.0` experiment remains tied to its original inputs and producer.
