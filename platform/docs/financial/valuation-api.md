# Project valuation execution

The canonical API executes the reviewed liquidation, real-options, VC method valuation, spin-off and carve-out producers for one project. A project registry activation provides model approval and the execution status also checks the configured engine and declaration.

| Model | Registry version | Configuration declaration |
| --- | --- | --- |
| GF-M19 Liquidation valuation | `liquidation-1_0_0` | `liquidation-1.0.0.json` |
| GF-M20 Real options valuation | `real-options-1_0_0` | `real-options-1.0.0.json` |
| GF-M32 VC method valuation | `vc-valuation-1_0_0` | `vc-valuation-1.0.0.json` |
| GF-M25 Spin-off | `spin-off-1_0_0` | `spin-off-1.0.0.json` |
| GF-M26 Carve-out | `carve-out-1_0_0` | `carve-out-1.0.0.json` |
| GF-M29 Growth equity | `growth-equity-1_0_0` | `growth-equity-1.0.0.json` |
| GF-M30 IPO | `ipo-1_0_0` | `ipo-1.0.0.json` |
| GF-M35 Waterfall distribution | `waterfall-1_0_0` | `waterfall-1.0.0.json` |
| GF-M33 Venture portfolio | `vc-portfolio-1_0_0` | `vc-portfolio-1.0.0.json` |
| GF-M40 Fund performance | `fund-performance-1_0_1` | `fund-performance-1.0.1.json` |
| GF-M02 Portfolio weights | `portfolio-optimiser-1_0_0` | `portfolio-optimiser-1.0.0.json` |
| GF-M07 Liquidity stress | `liquidity-stress-1_0_0` | `liquidity-stress-1.0.0.json` |
| GF-M70 Risk shares | `risk-parity-1_0_1` | `risk-parity-1.0.1.json` |
| GF-M34 Cap table | `cap-table-1_0_0` | `cap-table-1.0.0.json` |
| GF-M37 Follow-on comparison | `follow-on-1_0_0` | `follow-on-1.0.0.json` |
| GF-M41 Capital budgeting | `capital-budgeting-1_0_1` | `capital-budgeting-1.0.1.json` |
| GF-M36 SAFE and note conversion | `conversion-1_0_0` | `conversion-1.0.0.json` |
| GF-M42 Project finance | `project-finance-1_0_0` | `project-finance-1.0.0.json` |
| GF-M44 Renewable project | `renewable-1_1_0` | `renewable-1.1.0.json` |
| GF-M43 Infrastructure | `infrastructure-1_0_0` | `infrastructure-1.0.0.json` |
| GF-M45 Property development | `re-development-1_0_0` | `re-development-1.0.0.json` |
| GF-M46 Property acquisition | `re-underwriting-1_0_0` | `re-underwriting-1.0.0.json` |
| GF-M47 Lease or buy | `lease-buy-1_0_0` | `lease-buy-1.0.0.json` |
| GF-M21 Merger | `merger-1_0_0` | `merger-1.0.0.json` |
| GF-M24 MBO | `mbo-1_1_0` | `mbo-1.1.0.json` |
| GF-M22 Accretion / dilution | `accretion-dilution-1_0_0` | `accretion-dilution-1.0.0.json` |
| GF-M23 LBO | `lbo-1_0_0` | `lbo-1.0.0.json` |
| GF-M28 Purchase price allocation | `purchase-allocation-1_0_0` | `purchase-allocation-1.0.0.json` |
| GF-M49 Working capital | `working-capital-1_0_0` | `working-capital-accounting-1.0.0.json` |
| GF-M04 Yield curve forecast | `yield-curve-forecast-1_0_0` | `yield-curve-forecast-1.0.0.json` |
| GF-M08 Mortgage default and prepayment | `mortgage-hazard-1_1_0` | `mortgage-hazard-1.1.0.json` |
| GF-M50 Securitization | `securitization-1_2_0` | `securitization-1.2.0.json` |
| GF-M53 Breakout replay | `breakout-1_1_0` | `breakout-1.1.0.json` |
| GF-M69 Company screens by value and by movement | `value-low-vol-1_2_0` | `value-low-vol-1.2.0.json` |
| GF-M67 Company ranking by several factors | `multifactor-ranking-1_2_0` | `multifactor-ranking-1.2.0.json` |
| GF-M52 Names behind and ahead of their group | `cross-sectional-reversion-1_2_0` | `cross-sectional-reversion-1.2.0.json` |
| GF-M54 Reversal signals | `reversal-detector-1_2_0` | `reversal-detector-1.2.0.json` |
| GF-M05 Commodity flows | `commodity-flow-interface-1_1_0` | `commodity-flow-interface-1.1.0.json` |
| GF-M03 Words in filings | `filing-sentiment-1_1_0` | `filing-sentiment-1.1.0.json` |
| GF-M13 Trade documents | `trade-doc-recon-1_2_0` | `trade-doc-recon-1.2.0.json` |
| GF-M09 Vendor risk | `vendor-risk-1_2_0` | `vendor-risk-1.2.0.json` |
| GF-M14 Payment routes | `payment-router-1_0_0` | `payment-router-1.0.0.json` |
| GF-M55 Macro signal | `macro-signal-1_2_0` | `macro-signal-1.2.0.json` |
| GF-M57 Statistical arbitrage | `stat-arb-causal-1_0_0` | `stat-arb-causal-1.0.0.json` |
| GF-M58 Pairs trading | `pairs-financing-ledger-1_1_0` | `pairs-financing-ledger-1.1.0.json` |
| GF-M60 Fixed-income pair | `fixed-income-arb-1_0_1` | `fixed-income-arb-1.0.1.json` |
| GF-M73 Order execution | `paper-book-execution-1_0_0` | `paper-book-execution-1.0.0.json` |
| GF-M75 Strategy construction | `strategy-joint-lots-1_0_0` | `strategy-joint-lots-1.0.0.json` |
| GF-M77 Facts for a credit memo | `credit-memo-facts-1_1_0` | `credit-memo-facts-1.1.0.json` |
| GF-M66 Order book signals with exact clocks | `l2-replay-exact-clock-1_0_0` | `l2-replay-exact-clock-1.0.0.json` |
| GF-M18 Sustainability topics | `esg-materiality-1_2_0` | `esg-materiality-1.2.0.json` |
| GF-M17 Changes of rules | `regulatory-change-1_2_0` | `regulatory-change-1.2.0.json` |
| GF-M88 Random paths | `monte-carlo-1_1_0` | `monte-carlo-1.1.0.json` |
| GF-M92 Claims reserves | `reserving-1_1_0` | `reserving-1.1.0.json` |
| GF-M63 Calendar spreads | `calendar-spread-1_3_0` | `calendar-spread-1.3.0.json` |
| GF-M62 Currency round trips | `fx-triangular-cycle-1_1_0` | `fx-triangular-cycle-1.1.0.json` |
| GF-M61 Merger arbitrage | `merger-arbitrage-spread-1_0_0` | `merger-arbitrage-spread-1.0.0.json` |
| GF-M65 Market making | `avellaneda-stoikov-replay-1_0_0` | `avellaneda-stoikov-replay-1.0.0.json` |
| GF-M83 Deposit behaviour | `deposit-behavior-1_0_0` | `deposit-behavior-1.0.0.json` |
| GF-M86 Stablecoin peg monitor | `depeg-monitor-1_0_0` | `depeg-monitor-1.0.0.json` |
| GF-M89 Implied volatility | `quote-iv-black76-1_0_0` | `quote-iv-black76-1.0.0.json` |
| GF-M90 LP treasury | `lp-treasury-1_0_0` | `lp-treasury-1.0.0.json` |
| GF-M48 Debt schedule | `debt-1_0_0` | `debt-1.0.0.json` |

## Operator setup

Start the authenticated PostgreSQL API with an absolute `GEFI_VALUATION_PYTHON` path to a reviewed Python 3.11 or later runtime and the quant-engine source and declaration files from the checkout. The loader verifies the declared module hashes and pins the interpreter identity. The default Node-only image leaves the feature unconfigured. `GEFI_SOURCE_ROOT` enables admission of the verified synthetic financial-tier bundle under the existing evidence-adoption configuration.

For each version, adopt the tier bundle into the project, admit the registry version, and record its deterministic activation. The registry entry uses the bundle's engine and evidence environment and the declaration's exact SHA-256 and byte length. Its configuration ID is `<registry-version>-declaration` and its media type is `application/json`. A run manifest records the newly measured interpreter environment separately from the environment of the accepted financial-tier result.

## Client interface

Read `GET /v1/projects/:projectId/model-registry/:versionId`. For the versions listed above, the `execution` object reports `available` with its activation ID and configuration, or `blocked` with a reason. The optional deterministic capability query returns the same execution status. Only submit when the current version and workspace model are authorized.

Send the tested request body to `POST /v1/projects/:projectId/model-registry/:versionId/runs` with a verified user bearer, `Content-Type: application/json` and a unique `Idempotency-Key`. Use the existing browser-auth transport. The request takes the project-owned workspace `modelId`, its current integer revision `modelVersion`, the producer's declared `input` and explicit `proofRequired`. The request may also include the `datasetSnapshotId` described below.

- GF-M19 [request](examples/valuation-api/GF-M19-request.json) and [tested response](examples/valuation-api/GF-M19-response.json)
- GF-M20 [request](examples/valuation-api/GF-M20-request.json) and [tested response](examples/valuation-api/GF-M20-response.json)
- GF-M32 worked dilution [request](examples/valuation-api/GF-M32-request.json) and [tested response](examples/valuation-api/GF-M32-response.json)
- GF-M25 [request](examples/valuation-api/GF-M25-request.json), [tested response](examples/valuation-api/GF-M25-response.json) and [hand-reconciled output](examples/spin-off-worked-example.json)
- GF-M26 [resolved-diligence request](examples/valuation-api/GF-M26-request.json), [tested response](examples/valuation-api/GF-M26-response.json) and [hand-reconciled unresolved-diligence example](examples/carve-out-worked-example.json)

A new recorded attempt returns 201. An identical authorized idempotent request returns the original records with 200. Changed input under the same key returns 409. Read `result.wire.status` to distinguish a computed result, a producer failure and a blocked attempt. Proof-required attempts return `blocked` and `UNSUPPORTED_CAPABILITY`, with no artifact. An unresolved liquidation priority returns `blocked_unresolved_priorities` and a diagnostic receipt. A spin-off funding deficit returns `blocked_funding` with a diagnostic receipt that preserves the deficit. Missing activation or changed configuration/revision returns 409. An unavailable runtime returns 503.

GF-M26 currency and exponent come from `input.separation`. Preserve its reported history, allocated history and standalone forecast as three views. Unresolved diligence returns `blocked` / `computed_with_diligence_gaps` and a diagnostic with the computed columns and unresolved dependency IDs. Unmapped ledger lines return `blocked` / `blocked_unmapped_ledger` with the offending IDs and null columns. A complete priced transaction or full accrual statement requires additional inputs and evaluation.

For GF-M48, `passed` means that every period was calculated. It does not mean that the debt is funded: read `fundingStatus`,
which is `shortfall` when a mandatory payment or the cash reserve is not covered. When a mandatory payment is missed before
the last period, the run is `blocked` with `DEFAULT_OR_ARREARS_TERMS_REQUIRED`: the result holds the periods up to the miss
and `blockedPeriodIndex`, and later periods are not calculated. Covenants are never evaluated. Terms that the model does not
support fail with its own code, such as `MATURITY_PERIOD_BOUNDARY_REQUIRED`, and leave no result.

For GF-M29, a round whose fees leave the company short of cash is `blocked` with `blocked_issuer_funding`.

For GF-M42, `passed` means that every period was calculated. A covenant breach does not change that: read `breachDates` and
each period's `covenantStatus`. A missed payment without default terms is `blocked` with `blocked_default_terms_required`.

For GF-M30, each price in `priceSensitivity` has its own status. A run is `blocked` with `blocked_fee_funding` only when the
fees cannot be paid at any price. Otherwise it is `passed`, and prices marked `blocked_fee_funding` are not usable.

| Model | `blocked` when | What `passed` does not say |
| --- | --- | --- |
| GF-M35 | Never. Rights that it does not support are refused, for example `UNRESOLVED_PREFERENCE_CLAUSE` or `COMMON_RESIDUAL_CLASS_REQUIRED` | Nobody has compared the rights with a signed charter. Debt, tax and costs must already be taken off, and nobody is paid |
| GF-M33 | The records spend money that the fund does not have on some day (`unfunded`). The result then shows every balance | It is before fund fees, and nobody has checked the marks. Read `stale` for old marks. A return can have several values or none: read `irr.status` |
| GF-M40 | Never. Records that do not fit are refused, for example `STALE_MARK` or `FX_REQUIRED` | A yearly return may be missing: read `irr.status`. Nobody has checked that the net payments are really after all fees, and nothing is compared with a benchmark |
| GF-M02 | No weights meet all limits (`infeasible`) | The weights are only as good as the returns and the covariance that were supplied. Several mixes can be equally good: the result gives the first by a fixed rule |
| GF-M07 | A payment cannot be met in full (`truncated_first_unmet_obligation`). The result holds the days up to it, the amount missing and the events that were not played | The payments, dates and stress factors are supplied, so it is no forecast. It gives no regulatory ratio (LCR, NSFR). The separate GF-M07 early warning study was inconclusive |
| GF-M70 | The weights that match the risk shares break a limit or need too much borrowing, or the covariance allows no answer (`infeasible_…`, `unavailable_…`). A search that ends too early is `inconclusive` (`solver_failed`) | Final weights can add up to more than 1, which means borrowing. Its cost is not included |
| GF-M34 | Never. An event that cannot happen is refused, for example `INSUFFICIENT_SHARES`, `POOL_EXHAUSTED` or `FRACTIONAL_SHARE_OR_STRIKE_UNSUPPORTED`. With an open contract the result says that its fully diluted total is not complete | It is no share register. Nobody has checked the events against an approval, and holder ids are stored with the run, so use codes instead of names |
| GF-M37 | Never. Terms that it does not support are refused, for example `UNSUPPORTED_PREFERENCE_OR_OBJECTIVE` or `OBJECTIVE_WEIGHTS_SUM` | The weights are the user's and are no probabilities. Nobody has checked the exit values, and the result is no investment decision |
| GF-M41 | Never. Projects that it cannot appraise are refused, for example `REGULAR_DATE_GRID_REQUIRED` or `PROJECT_DEPENDENCY` | Nobody has checked the cash flows or the discount rate. The rate is per period, not per year |
| GF-M36 | Never. Terms that it cannot convert are refused, for example `QUALIFIED_FINANCING_NOT_MET` or `CIRCULAR_CONVERSION_NO_UNIQUE_FINITE_SOLUTION` | Nobody has compared the terms with a signed contract. Shares are fractions, and no share is issued |
| GF-M44 | Debt is left after the last period (`blocked_terminal_debt`), or a payment is missed without default terms (`blocked_default_terms_required`) | Supplied capacity factors and prices. It gives no probability of a yield, and does not say whether a project may claim a credit |
| GF-M43 | Debt is left at handback (`blocked_terminal_debt`), or a payment is missed without default terms (`blocked_default_terms_required`) | Its scenarios are not calibrated |
| GF-M45 | The debt or the cash reserve is not covered (`blocked_funding`) | Homes may be unsold or money uncollected: read `realizationStatus`. Profit is then null |
| GF-M46 | The sources do not cover the acquisition or exit (`unfunded_scenario`), or a payment is missed without default terms (`blocked_default_terms_required`) | No comparable sales were checked |
| GF-M47 | Never | It compares present costs under the supplied terms only |
| GF-M24 | Sources and uses differ at entry (`blocked_entry_funding`), or the debt cannot be paid before the exit (`blocked_debt_funding`) | The exit value is supplied. An award is earned by its date only: conditions on work, results or an early sale are not covered |
| GF-M21, GF-M22 | Sources do not cover the price and fees (`blocked_insufficient_funding`), or the price allocation needs a person (`blocked_purchase_accounting_review`) | Synergies, financing rates and fair values are supplied. Higher earnings per share are not value creation |
| GF-M23 | Sources and uses differ at entry (`blocked_entry_funding`), or the debt cannot be paid before the exit (`blocked_debt_funding`) | The exit value is supplied, and lenders may still lose money: read `solvencyStatus` before the return |
| GF-M28 | A supplied value is unresolved (`blocked_unresolved_valuations`), or the price is below the net assets (`bargain_review_required`) | The allocation is provisional. Nobody has checked the fair values, useful lives or deferred tax |
| GF-M49 | Never | Every flow is supplied, so it is not a forecast. The separate GF-M49 forecast study failed |
| GF-M04 | A proof is requested (`UNSUPPORTED_CAPABILITY`) | Nothing shows that the forecast beats an unchanged curve. The band has no tested probability. 240 curves with 11 terms took about half of the time limit of a run, so a long history with many more terms can be stopped by it |
| GF-M08 | A proof is requested (`UNSUPPORTED_CAPABILITY`) | The caller supplies the coefficients and the path of market rates and house prices. Nothing is estimated or forecast. The final study of version 1.0.0, which has the same form of chances, failed on future months and new servicers. A default and its recovery fall in the same month |
| GF-M50 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A loss, a failed test or a note without a yield is a result, and its row gives the amount or the reason | Supplied cash of a pool, or constant rates. Nothing is fitted to real loans. The collateral test counts the principal cash of the date. A deal at every limit at once (480 periods, 12 notes, 24 tests) is larger than the 4 MiB that a run may store, and is refused |
| GF-M53 | A proof is requested (`UNSUPPORTED_CAPABILITY`). An old last price is a result: it is marked `stale` and has a warning | Supplied prices and a supplied decision day. The caller chooses the age limit. The replay shows what happened after a breakout and gives no order and no forecast |
| GF-M69 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No company has what either screen needs (`inconclusive`, `no_company_could_be_ranked`) | Supplied accounts, prices, splits and option quotes, for one date. Equal companies are selected together, so more than the wanted number can be selected. Neither screen says what a company will earn |
| GF-M67 | A proof is requested (`UNSUPPORTED_CAPABILITY`) | Supplied figures and publication dates, for one date. A place is no probability and no expected return. The comparison with later returns is withheld if equal scores stand on both sides of a bucket |
| GF-M52 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No portfolio could be formed (`inconclusive`, `no_portfolio_was_formed`) | A paper portfolio on supplied returns, groups and borrowing marks. It sends no order and says nothing about a real market. While a wanted short cannot be borrowed, the two sides are not equal |
| GF-M54 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No test day has a signal (`inconclusive`, `abstained_insufficient_data`), or no training or test day has a full window (`inconclusive`, `unavailable_no_resolved_bars`) | Supplied prices and signals. It predicts no turn. Trades may overlap, so their sum is not the return of an account |
| GF-M05 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No week has a share of ships seen that is high enough (`inconclusive`, `no_week_with_enough_coverage`) | Supplied ship, customs and satellite records. Nothing is added for ships that were not seen, no price is given, and the limits only add up the supplied errors |
| GF-M03 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No section could be read (`inconclusive`, `no_section_could_be_read`) | Supplied texts and a supplied word list. The model counts words and does not understand the text. A long text with a listed word in almost every sentence can give a result above the size limit, and the run then ends without a result |
| GF-M13 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No difference was found, but a person must read some text first (`inconclusive`, `documents_need_review`). A difference that was found is a result | Supplied texts, their confidence, and the rules between documents. No page is read. The result is a draft for a person. It approves nothing and is no statement about compliance |
| GF-M09 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A vendor without enough current reports has no score, only bounds and a task, and that is a result | Supplied reports, incidents, feeds and rules. A score orders vendors for a person. It is no probability and no approval, and no link with later incidents has been shown |
| GF-M14 | A proof is requested (`UNSUPPORTED_CAPABILITY`). The search stopped at `maxPaths`, so a better route may exist (`inconclusive`, `route_search_stopped_early`). No possible route is a result, and every route gives its reasons | Supplied fees, quotes, limits and closing times. Whether a step is allowed is typed in and not checked. The result is a recommendation for a person and never starts a payment |
| GF-M55 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A series without a recent number, or without an expected one, is left out and lowers `coverage` | Supplied releases, expectations and returns. The latest period counts, and a late release of an older period is ignored. The replay gives no order and no forecast |
| GF-M57 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A bar without a basket is a result, and its row gives the reason | Supplied prices, loan flags and rates. One market factor. Every basket is filled in full at the closing price, and results are added up, not compounded. A market that grows at an almost constant rate gives very large betas, and the exposure limit then leaves every basket out |
| GF-M58 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A trade without a loan or above the size limit is a result, and its row says so | Supplied prices, loan terms and rates, at most 2,000 replayed bars. Every trade is filled in full at the closing price. Versions `pairs-trading-1.0.0` and `pairs-financing-ledger-1.0.0` can trade on rounding errors and cannot be run here |
| GF-M60 | The input asks for a proof. A path on which the spread does not close still passes, and `convergence` says so | Yields, loan rates and costs are supplied, so it is no forecast. The loans never end early. The interest cost of a higher margin is not in the result. `fixed-income-arb-1.0.0` can label a path wrongly and cannot be run here |
| GF-M73 | A proof is requested (`UNSUPPORTED_CAPABILITY`). An order that stays unfinished is a result with its missing shares | Fixed plans on supplied quotes, at most 100 buckets and eight delays. Quotes do not react to the order. Nothing is learned and no order is sent. The version with a learned plan is not offered: its test failed |
| GF-M75 | No set of positions meets every limit (`NO_FEASIBLE_DECLARED_GRID_POINT`), there are more sets than asked for (`JOINT_CANDIDATE_LIMIT`), or no signal can be used (`NO_ELIGIBLE_SIGNAL`) | One to three assets and at most 20,000 sets of whole-lot positions. An asset whose signal cannot be used keeps its position. Volatility only decides whether an asset may trade; the covariance table gives the risk. No order is sent |
| GF-M77 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A figure of the sum is missing, or two documents give it differently (`inconclusive`, `accounts_cannot_be_reconciled`). Accounts that do not add up, and a broken covenant, are results | Supplied lines of accounts and supplied covenants. It writes no memo and judges no credit. A covenant limit is a supplied text that nobody has checked |
| GF-M66 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No sample has a book that can be trusted, so there is no signal (`inconclusive`, `no_sample_has_a_reliable_book`). More work than 2,000,000 units is refused (`REPLAY_WORK_LIMIT`) | Supplied messages of one order book. The caller declares until when they are complete, and nobody checks it. No order is sent, and nothing is said on speed or fills |
| GF-M18 | A proof is requested (`UNSUPPORTED_CAPABILITY`). No topic has enough evidence and scores to be judged (`inconclusive`, `no_topic_could_be_judged`). A single topic without evidence is `undetermined` and never unimportant | Supplied evidence and the scores of supplied reviewers, under a supplied framework. It reads no document and judges no topic itself. It is no sustainability report, no assurance and no finding of greenwashing |
| GF-M17 | A proof is requested (`UNSUPPORTED_CAPABILITY`). Two versions without a difference are a result: there is no change | The text of two supplied documents, letter by letter, and a supplied list of policies. It reads no source of law, does not say whether a change matters, and gives no legal advice. A person has to confirm that a rule applies |
| GF-M88 | A proof is requested (`UNSUPPORTED_CAPABILITY`). A simulation with an impossible set of correlations, or with more than 250000 steps in all, is refused | Made-up indices with constant growth, volatility and correlation. Nothing is fitted to a market, and the stated errors come from the number of paths only. The same input gives the same numbers on one computer; on another the last digits can differ |
| GF-M92 | A proof is requested (`UNSUPPORTED_CAPABILITY`). Without a result for every accident year there is no total, and the run is inconclusive | A supplied triangle of claims for whole accident years, with supplied assumptions. The result has no range, and it is not an actuarial opinion. Years whose newest cell is missing, and factors from one year, are named in the result |
| GF-M63 | A proof is requested (`UNSUPPORTED_CAPABILITY`). An old price is used: the result is marked `stale` and says so in `warnings` | Supplied prices, carry and volatilities of two contracts. Only the two contract prices have a date. Two options whose volatilities contradict each other are refused (`TOTAL_VARIANCE_FALLS`) |
| GF-M62 | A proof is requested (`UNSUPPORTED_CAPABILITY`). Every round trip uses a price that is too old (`inconclusive`, `every_round_trip_has_an_old_price`). A gain that rounded prices could explain is a result, and its row says so | Supplied prices, sizes and fees of three currency pairs at one moment. The sender states to how many decimals each price was rounded. No order is sent |
| GF-M61 | The quote or the terms are stale, no public terms exist by the cutoff, or the outcome is already known (`signal_suspended`; the result lists the reasons), or the input asks for a proof | The gap is not a probability that the deal closes. Prices and sources are supplied and not checked. Dividends, borrowing, tax and trading costs are not modelled |
| GF-M65 | The input asks for a proof | A simulation on supplied events. No order is sent, and queue position, fees and funding are not modelled, so its profit is not a trading result |
| GF-M83 | The input asks for a proof (`UNSUPPORTED_CAPABILITY`) | It measures past accounts. Read `forecastAccuracy`: no balance forecast is supported |
| GF-M86 | The input asks for a proof. With too few usable quotes the run is `inconclusive` (`insufficient_coverage`), and never normal | Quotes and documents are supplied and not checked. How well it finds real depegs is not measured, and no alert is sent |
| GF-M89 | The input asks for a proof. When no price has a volatility that fits, the run is `inconclusive` (`unavailable_no_identifiable_quotes`) | Some prices can be left out: read `excludedCount` and the status of each. It is no volatility surface and no forecast. The last digits can differ between computers |
| GF-M90 | The cash plan breaks a floor or misses an obligation before any proposal is added (`infeasible_scenario_constraints`), or the input asks for a proof | The plan is not the best one, and no transfer is made. Rejected proposals are listed in the result |

For GF-M32, `passed` reports a computed result with a feasible required ownership. The `reference-two-round-dilution` case returns pre-money `500`, investment `100`, and post-money `600` in USD minor units. Dilution retention is `3/5`, implied current ownership is `1/6`, and exit ownership is `1/10`.

| GF-M32 situation | Attempt outcome | Retained artifact |
| --- | --- | --- |
| Zero exit equity or full future dilution | `inconclusive` with `no_exit_equity` or `full_future_dilution` | Diagnostic with `computationStatus: undefined` and null valuation and current ownership |
| Required current ownership above 100% | `blocked` with `infeasible_ownership_above_one` | Diagnostic with `computationStatus: computed`, the infeasible tag, and its exact valuation and ownership |
| Input fails the declared shape | `failed` with `valuation_input_invalid` | No receipt |

Reopen a retained run at `GET /v1/projects/:projectId/runs/:runId`. It returns the catalogue version, manifest identity, and attempt identifiers. Each attempt and its output receipt can be read through the scoped `/attempts/:attemptId` and `/receipts/:receiptId` routes. Fetch `artifact.uri` under current project grants. Verify the bytes against `receipt.artifact.sha256` and `X-Content-SHA256`. Share that receipt URI only through the authenticated API. A revoked activation prevents new execution. Historical output remains available to readers who still hold the current project grants.

When a model refuses an input, the run is stored as `failed` with the model's code. If the model also names the place, the first line of `result.limitations` gives it: "The model refused the input at periods.2.revenueMinor." The attempt route returns the same place as `evidence.refusedAt`, or `null`. A place holds only field names of the published input schema and row numbers. A name or an id that a person typed is left out. Some models name a field without its row, such as `revenueMinor`. If an engine stops with an error and the input does not fit the published schema, the reason is `valuation_input_invalid`, with the first wrong place.

## Input origins

A new run is stored with a manifest v2 that names each input, where it came from and, for a dataset, its as-of time.

| Input | `origin` | Recorded with it |
| --- | --- | --- |
| `valuation_input`, no `datasetSnapshotId` | `caller_supplied` | the digest of the submitted input |
| `valuation_input` with `datasetSnapshotId` | `source_snapshot` | the same digest, the snapshot binding and the snapshot's `asOf` |
| `scenario_assumption`, when a scenario is bound | `caller_supplied` | the digest of the recorded assumption: a project member entered it |

The manifest also lists the interpreter and the model modules it loaded. An origin says where a number came from, not that
it is right.

A model version whose accountability record declares `dataRequirement: snapshot` is refused with
`409 dataset_binding_required` when no snapshot is bound, and nothing is stored. No shipped version declares `snapshot`:
runway, startup, VC method and fund cash declare `none`, and the others declare nothing yet.

Runs stored before this change keep their v1 manifest, which records no origin. They are still returned and replayed, and
are never rewritten. The response examples linked above are from such runs.

## Replay a stored run

`POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays` with an `Idempotency-Key` runs the pinned
producer again on the run's own input. `GET` on the same path with `/:replayId` reads the outcome. The caller needs
`models:read`, `runs:read`, `runs:write`, `evidence:read`, `replay:read` and `replay:run`, plus `datasets:read` for a run on a
snapshot. Reading needs neither `runs:write` nor `replay:run`. An active activation is not required: a replay checks a
stored result and does not produce a new one.

| `mode` | Runs when | Outcome |
| --- | --- | --- |
| `exact_replay` | the model, source, engine, configuration and environment are the original's | `passed` when the output bytes equal the original receipt's, otherwise `failed` / `output_digest_mismatch` |
| `approximate_rerun` | the same, but the environment may differ | always `inconclusive`. Compare `replay.outputDigest` with the original; the output is not stored |

A replay adds a child attempt and one replay record with the runner's identity. The original manifest, attempt, receipt
and result are only read. The database refuses a passed exact replay without a complete runner identity, with another
runner than the original's, or with other output bytes.

| HTTP | Meaning |
| --- | --- |
| 200 | `passed`, or `inconclusive` for an approximate rerun |
| 202 | A request with this key is still running |
| 422 | `failed`: other output, a producer error, or a process lost for more than 30 seconds |
| 503 | `blocked`: this runner is not the original one, or `input_not_stored` |
| 409 | `idempotency_conflict`, `valuation_output_unavailable` (the run kept no output) or `replay_input_already_stored` |

The manifest of a run on a dataset snapshot holds only its input's digest. Send the same complete input in `input`; without
it, or with other bytes, the replay reads `blocked` / `input_not_stored`. The snapshot's current policy must still permit the
use, otherwise the answer is 403 `dataset_use_denied`.

To check a run without this API, build an evidence bundle file and run `pnpm evidence:reproduce`.

## Execute against a selected dataset snapshot

An optional `datasetSnapshotId` selects a provider-enrolled tenant snapshot
in the same project. Use the existing [dataset metadata API](dataset-rights.md)
to discover it and inspect current derived-artifact rights. The operator
registers a single-record snapshot whose `contentDigest` is the SHA-256 of
the complete producer input as UTF-8 [canonical JSON](../../packages/schemas/src/domain/common.ts).
The snapshot must have passed quality checks, be available as of execution
time and have a cutoff on or before the input's UTC calendar `valuationDate`.
This accepts an input available during the valuation day and refuses a later
snapshot even when its current policy permits use. Participant-local records
stay in their original environment.

Send the complete authorized input in the existing `input` field together
with its `datasetSnapshotId`. The API checks that the submitted input matches
the commitment, then records its digest and the snapshot, schema and current
policy identities in the manifest, together with the valuation date used
for the cutoff. The source object is omitted from a dataset-bound manifest. The result carries the exact snapshot ID in
`dataVersions`. Calls without a snapshot continue to use caller-supplied
assumptions under the existing contract.

Execution and artifact download require current `datasets:read` as well as
the existing model and run permissions. The API checks the policy before the
worker starts and again in the commit transaction. A snapshot with different
submitted bytes returns 409 `dataset_input_mismatch`. A later snapshot
returns 409 `dataset_after_valuation_date`. Unavailable rights
return 403 `dataset_use_denied` on execution or 403 `artifact_use_denied` on
download. Unknown or foreign snapshots remain 404. A policy change leaves the
old attempt and receipt as historical evidence and withholds its artifact.
A corrected snapshot and a fresh request key can create a new run under the
current policy. The policy check does not perform deletion or authorize
redistribution.

To reopen the workflow, read `GET /v1/projects/:projectId/runs/:runId` for
run identity, then the attempt and its scoped evidence and receipt routes.
The live valuation test below selects a snapshot, executes the real liquidation
worker, checks concurrent retry and an interrupted receipt write, revokes
rights during execution, and verifies corrected output and evidence after
PostgreSQL restart and restore.

## Fixture evidence

The GF-M19 and GF-M20 examples use synthetic cases, a fixture bearer, and PostgreSQL 17.12 against API revision `93865df2dab7449cbb02caa02bafca338c57e48c`. The execution interpreter was CPython 3.11.14. The two separately verified admission bundles came from a local financial-tier run at `4d1323194543bc6242dc289cf9625fb0d6ef18fa`. The fixture verifies original declaration identity, activation, concurrent idempotency, authorization, proof blocking, producer errors, an unresolved-ranking diagnostic and matching artifact bytes after PostgreSQL restart and restore.

The GF-M26 fixture at `29210a35` used PostgreSQL 17.12 and CPython 3.11.14. The resolved case retains 200 reported contribution, 160 allocated contribution and 115 standalone cash in USD minor units. The test also retained both diagnostic paths and restored all eight artifacts from the four-model test population with exact receipt digests.

The GF-M32 example uses the original synthetic declaration and study from [#697](https://github.com/GenerativeFinance/gefi/pull/697) and [#407](https://github.com/GenerativeFinance/gefi/pull/407). The live fixture used Node 24.22.3, CPython 3.12.14, and PostgreSQL 17.12. It adopted the GF-M32 bundle from the financial-tier run at `4d1323194543bc6242dc289cf9625fb0d6ef18fa` with bundle SHA-256 `ce2ef989abb72df297150055b5f2bf668486a9cafb63219a2a313a452f9ee502`. Its concurrent retry retained one attempt, a denied writer created no attempt, and a fresh API with execution unconfigured reopened the same version, attempt, receipt, and 1,290 artifact bytes after restart and restore. SHA-256 `503c3f2639b763e9e9374bc3b6c8a306b069eaec83aee8f77cd0f8aaba7b825b`. The restore check reads four VC receipts independently: feasible, undefined from full dilution, undefined from zero exit equity, and computed but infeasible. A zero-exit-equity retry returns the original diagnostic attempt and receipt.

To repeat the API test from `platform/`, provision a disposable database and point the fixture at the tier's verified bundle directory containing GF-M19, GF-M20, GF-M25, GF-M26, and GF-M32.

```bash
TEST_VALUATION_DATABASE_URL=postgres://.../valuation_test \
TEST_VALUATION_PYTHON=/absolute/path/to/python3.11 \
TEST_VALUATION_BUNDLES_DIR=/absolute/path/to/gfm-admissions \
pnpm --filter @gefi/db exec vitest run tests/valuation-runs.test.ts
```

Dump and restore the database into a second disposable database and rerun against that URL with `TEST_VALUATION_RESTORED=1`. Use a writable `TEST_VALUATION_EXAMPLES_DIR` to capture new examples. The passed run status refers to execution and artifact validation. The separate financial-tier experiments carry the numerical conformance evidence.

## Reopen saved runs

`GET /v1/projects/:projectId/model-registry/:versionId/runs?modelId=:modelId`
lists persisted runs for one authorized workspace model and the selected
catalogue version. The response contains `modelId`, `modelVersionId`,
`runs` and `next`. Each row contains the run, manifest and latest attempt
IDs and its creation time. The observed status requires `evidence:read`;
other authorized readers see null. The history works even when the
producer runtime or its execution activation is currently unavailable.

Results are newest first by retained creation time. Runs with the same
timestamp are ordered by ascending run ID. Use `limit` (1–50, default 25)
and pass a non-null `next` as `after` to read the next page. `next` is the
last returned run ID when more results remain. Keep the project, model,
version and optional scenario filter the same across pages. A cursor must
identify a run in the current selection. Query parameters are single-valued.
Repeated parameters return 400.

Every page reads current history. A run added ahead of the cursor appears
when the client refreshes from the first page. A run added behind the cursor
can appear in a later page. Follow the attempt's scoped evidence and receipt
links to inspect the result and download any currently permitted bytes.

## Compare reviewed scenario revisions

For liquidation and real options, a request may select the existing
workspace `scenarioId` together with the current workspace `modelVersion`.
Propose and independently approve its assumption change through the existing
tool review and apply routes before executing a new revision.

| Producer | Reviewed scenario assumption | Bound producer input |
| --- | --- | --- |
| Liquidation | `opening_cash_minor` | `openingCashMinor` |
| Real options | `asset_value_minor` | `assetValueMinor` |

The assumption uses `currency` and a nonnegative safe integer in minor units.
The producer input carries the equivalent minor-unit string. Other fields
follow the existing producer input contract. The API binds the selected
scenario, exact workspace snapshot, approved amount and source to the run
manifest. Older workspace revisions and substituted scenario amounts return
409. Requests without `scenarioId` retain the existing direct-input behavior.

For a dataset-backed scenario, send both `scenarioId` and `datasetSnapshotId`
in the same run request. The input must satisfy the reviewed workspace
assumption and match the exact snapshot commitment. Changing the reviewed
amount requires a snapshot with matching inputs and a fresh idempotency key.
The run's evidence carries the selected snapshot ID, and the scoped receipt
returns the original result bytes while access and dataset rights permit it.

Add `scenarioId` to history to compare runs for that same scenario. Each row
includes its scenario ID, when present, and the revision it used alongside the
current workspace revision. A stale row remains available through the scoped
attempt and receipt routes to authorized readers. Compare values from the two
receipt artifacts and preserve each digest and its original revision.

## Saved scenario comparisons

A saved comparison (#2310) holds one set of inputs and up to four named scenarios, each with up to eight changed values.
`domain_scenario_comparison_records` (migration `0090`) keeps it as an append-only history. It points at runs and copies no
result, so every figure is still read from the run and its receipt, with the reader's own access.

| Route under `/v1/projects/:projectId/scenario-comparisons` | What it does |
| --- | --- |
| `GET /` | Lists the comparisons of the project |
| `GET /:comparisonId` | Reads one. It never starts a run |
| `POST /` | Saves a plan. Needs an `Idempotency-Key` |
| `POST /:comparisonId/revisions` | Saves a changed plan as the next revision. Needs an `Idempotency-Key` and the revision it replaces |
| `POST /:comparisonId/resumptions` | Runs the next slot that has no stored run, and returns the comparison |

- **Before anything runs**, every scenario is checked: different names, values the input already has, the same kind of value, and at least one real change. One bad scenario refuses the whole plan.
- **Slots** are `base`, `s1`, `s2` and so on. A slot keeps its number for the life of the comparison. Its state is `pending`, `running`, `completed`, `failed` or `withheld` (the model refused the input, or the stored run no longer matches).
- **One slot for each request.** The page asks again for the next one. While a slot runs, another page gets `comparison_running`.
- **Lost connections.** A slot that never reported its end can be claimed again after 60 seconds. It is asked for with the same key, so a run that was stored comes back and is not calculated twice.
- **A failed slot** runs again only when the request says `retryFailed`.
- **A new revision** keeps the runs of the slots whose inputs did not change.
- **A changed model or engine** stops the slots that are left. The finished runs stay readable. Save a new revision to go on with the new model.
- **Only the person who made a comparison** changes or resumes it. Others with `models:read` and `runs:read` can read it.
- **Not supported yet:** model versions that need a stored dataset. A changed input matches no snapshot, so the plan is refused.

Limits: 100 comparisons in a project, 20 revisions of each, 512 KiB for one request and 16 MiB of saved plans in a project.

**On the page.** "Compare your own scenarios" under a model version saves, opens, changes and continues a comparison.
Opening one reads its exact runs and calculates nothing. A run whose input, outcome or result is not the recorded one is not
shown, and its column says why. Each figure stands beside its exact change from the base; amounts in another currency are not
subtracted. Saving the table reads everything again first, so nobody saves figures they may no longer read.

`scripts/test-venture-round-pack.sh` tests this with real runs: a restart after the second slot, two pages at once, and a lost answer.
`apps/web/scripts/model-run-browser-check.mjs` tests the page the same way, with the keyboard and at two widths.

## Interrupted requests

If the request signal is canceled before final persistence, the API stops
the direct Python subprocess and records a failed attempt with
`valuation_request_cancelled` and no output receipt. The same idempotency
key reopens that attempt. Use a new key for a new execution. A worker that
exits unexpectedly also records a failed attempt with no receipt.

An interruption observed after the result has committed leaves the committed
receipt available under its existing grants. These controls apply to the
request-owned subprocess. Recovery if the API process itself dies before
recording an attempt remains outside this synchronous execution path.
