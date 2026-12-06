# Legacy runway calculation behavior

The TypeScript demo returns a 24-period deterministic projection. The Python demo v2 returns the terminal cash percentiles of 256 seeded paths over 24 periods. Both calculate `runway_months` independently as opening cash divided by positive flat net burn (monthly burn less base revenue). This metric uses the supplied base revenue even when the projection applies growth. The demos use binary64 numbers and round finite runway to one decimal using their runtime rounding conventions. TypeScript rounds displayed cash and revenue series entries to whole input units after posting each period. Python retains binary64 terminal cash values.

Both demos require finite numeric opening cash and monthly burn. Opening cash, burn and revenue must be nonnegative, and monthly growth cannot be less than −100%. Rates are decimal fractions. Optional revenue and growth default to zero with named warnings. Python also requires supplied volatility to be nonnegative and warns when it defaults to zero. Invalid inputs and arithmetic outside the finite range produce an error. The Python validation endpoint reports invalid assumptions as warnings.

| Condition | TypeScript legacy record | Python demo v2 |
| --- | --- | --- |
| Positive flat net burn | Finite runway, including `0` for zero opening cash | Finite runway, including `0` for zero opening cash |
| Flat net burn is zero or negative | `runway_months: -1` and an unbounded warning | `runway_months: null` and an unbounded warning |
| No legacy break-even period | `break_even_month: -1` | The metric is absent |

The local lookup labels the TypeScript codes as unavailable instead of presenting `−1` as duration. These endpoints carry no ISO currency code, precision scale or exchange-rate source. Their money outputs use the supplied number scale, and the lookup displays the returned values without relabeling them as a currency. For exact currency-bearing runs, use the [exact cash API](cash-api.md). It carries a currency code, minor digit count and exact minor-unit strings, and the browser formats the stored amount using that context.

For a shared hand check with opening cash `100`, monthly burn `20`, base revenue `10`, growth `−1` and Python volatility `0`, flat runway is `10` months in both engines. TypeScript posts base revenue in period one before applying growth, so its closing cash is `100 − 24 × 20 + 10 = −370`. Python applies growth before the first receipt, so all 256 paths have closing cash `100 − 24 × 20 = −380`. This difference is expected for the two demo methods. The exact cash path has its own dated period and rounding contract. The [cash API](cash-api.md) documents the accepted result and artifact identities.

## Current entry points

| Entry point | Contract and presentation |
| --- | --- |
| TypeScript demo `POST /v1/models/:modelId/calculations` and the demo calculation tools | Validate required inputs. New calculation results include a tagged flat estimate and the first nonpositive closing cash period over 24 modeled months. Unbounded flat estimates have a null duration. Period 0 is opening cash. No crossing has a null period. The lookup at `/workspace?calculation=…` reads the same saved values and preserves the original metrics and download. |
| Legacy result lookup | The legacy numeric fields and historical records keep their original interpretation. Records created without a tagged summary display the original metrics. They have no newly inferred crossing date. |
| Python demo `POST /v1/models/:modelId/calculations` | Returns the same deterministic summary with the base receipt posted in the first period. Its separate, seeded Monte Carlo terminal percentiles retain growth and shock before the first receipt. The endpoint requires demo mode. |
| Authenticated cash runs and `project_cash` | Use the exact calendar-cash contract. The project reports and receipt inspector show the flat estimate, dated projected threshold breach, zero-cash crossing, and no crossing within the horizon. The receipt inspector toggles between raw minor units and the recorded currency representation. It reads the same integer and exponent for both, and the download returns the original bytes. |
| Workspace scenario samples | Local illustrative fixtures in `apps/web/src/lib/m8/fixtures.ts` use their own projected periods. They are labelled samples and have no durable run or approval. |

## Hand reconciliation

`ci/fixtures/legacy-runway-states.json` records common expected states. Both engines observed the tagged results below. Demo units are supplied units with no ISO currency and periods are undated.

| Case | Expected and observed |
| --- | --- |
| Opening 60, burn 60, receipts 60 | Flat net burn 0. Static estimate unbounded. Closing cash stays 60 and the deterministic projection has no crossing in 24 months. |
| Opening 60, burn 60, receipts 20 growing 50% monthly | Flat estimate 60 / 40 = 1.5 months. The common projection posts receipts 20, 30, 45 and 67.5. Closing cash is 20, −10, −25 and −17.5. The first crossing is month 2. The TypeScript demo displays the fourth closing balance as −17 using its historical whole-unit rounding. |
| Missing opening cash | Both demo endpoints return HTTP 400 with `missing_required_assumption` for `cash_on_hand`. The TypeScript path retains no calculation. |

The [exact cash fixtures](../../packages/calc/fixtures/cash-flow-observed.json) contain both engines' complete observations with zero minor-unit tolerance. Under the dated `cashflow-1.0.0` contract, the USD growing-revenue fixture starts 2026-01-01 at 5,000 minor units and ends with balances 3,000, 2,000, 2,500 and 5,250. Its static estimate is 2.5 months and neither crossing is reached. The USD constant-burn case reports its first breach on 2026-04-30. The half-even case posts 1, 2 and 3 minor units, closing at 1, 3 and 6. The browser receipt check displays the recorded 9,007,199,254,740,993 minor units as 90,071,992,547,409.93 USD, then downloads the identical artifact while that display is selected.

To repeat the browser route from a local demo, build the web app with `NEXT_PUBLIC_API_BASE` pointing at the loopback demo API and serve the web app on `http://localhost:3000` (the API's existing local CORS origin). Create a calculation through the demo POST endpoint with a case from the shared fixture. Pass its ID as `CALCULATION_ID` to `apps/web/scripts/calculation-reader-check.mjs`. The receipt test is `apps/web/scripts/cash-receipt-browser-check.mjs`.
