# Capital budgeting, fund returns and realised-risk successors

The repository owner approved these three Python entry points on 22 December 2026 (#1246, #1247, #1248). Approval covers the model rules below. It does not add an API route or an experiment result: GF-M40, GF-M41 and GF-M70 experiments keep their registered status. Their tests use retained public synthetic inputs. The existing declarations, API dispatch and registered experiment outcomes continue to identify the original versions.

## GF-M41 capital budgeting 1.0.1

`gefi_quant.capital_budgeting_101.capital_budget` uses the original exact allocator and returns independent copies of each project's dependency list. The result reconciles selected commitments from the input against the reported commitment. If those agree, the residual checks selected commitments plus unused capital against the original budget. The residual is a signed integer string in minor units.

The seven-row reference profile `capital-budgeting-101-2026-12-15` uses the same cases as the earlier s04 profile. A regression compares the complete observations between versions, permitting only the version change. The zero residual remains at all valid fixture observations. A separate corruption test verifies that a one-cent discrepancy remains visible.

**Approved rules (#1246).** This module is the fix route; the 1.0.0 bytes stay unchanged. `capitalResidualMinor` stays as a real check. `capital_budgeting_dates` and `capital_budgeting_sensitivity` stay on `capital-budgeting-1.0.0`, which the shared list does not affect.

## GF-M40 fund performance 1.0.1

`gefi_quant.fund_performance_101.fund_performance` keeps the original gross/net validation, dated cash ledger and ACT/365F search. It independently reprices the two final decimal bracket endpoints against the dated cash ledger and chooses the endpoint with the smaller absolute residual.

For a unique result, `gross.irr.annualRate` and `net.irr.annualRate` are authoritative JSON decimal strings. The bracket endpoints and minor-unit NPV residual are decimal strings, and the residual is evaluated using the exported rate. If neither endpoint meets the residual bound, the rate is null and the state is inconclusive. Other undefined and unavailable states retain their original meanings. Consumers must preserve the string for calculations and can convert it for display.

**Approved rules (#1247).** The decimal string is authoritative. The 18 existing declarations that pin `dated_returns.py` stay on that solver; moving one is a separate model-version change.

**Contract for the 1.0.1 rate**

| Field of `gross.irr` and `net.irr` | JSON type | Meaning |
|---|---|---|
| `annualRate` | string, or null when not unique | Authoritative rate, ACT/365F, as a decimal ratio |
| `lowerAnnualRate`, `upperAnnualRate` | string | Final bracket; it contains `annualRate` |
| `npvResidualMinor` | string | Net present value at exactly `annualRate`, in minor units |

**Float tolerance review.** The financial conformance profile `fund-performance` compares float fields with an absolute tolerance of 1e-12. That setting measures agreement between two runs of 1.0.0, not the accuracy of its rate, and it stays unchanged for 1.0.0. It must not be carried over to 1.0.1: the rate, bracket and residual are strings, so a 1.0.1 profile compares them exactly and needs a tolerance of 0 for them.

**Declaration.** `declarations/fund-performance-1.0.1.json` carries this contract, with the Founder as accountable owner (named by the repository owner on 22 December 2026). It adds no API route and moves no dependent model. It pins `dated_returns.py` too, because 1.0.1 runs that solver before choosing the exported rate.

## GF-M70 realised evaluation 1.1.0

`gefi_quant.risk_parity_realised_110.risk_parity_realised` uses `market.asOfDate` as the allocation date. Date-only observations must be strictly later. Before or on that date the producer refuses with `EVALUATION_NOT_AFTER_ALLOCATION` on `realisedReturns.dates`.

The proposal, equal weight and constrained minimum variance each stop at their own first observation with zero or negative equity. A breached evaluation returns `capital_exhausted`, its observed return prefix, the breach date, and signed equity and nonnegative shortfall as exact fractions of initial capital. The cumulative return uses equity at the breach and the realised dispersion fields are null. This is a period-close evaluation without an intraperiod margin or liquidation model. Healthy evaluations retain the previous exact statistics.

**Approved rules (#1248).** `market.asOfDate` is the decision time, and a return dated on that day is refused. Equity of exactly zero is a breach. GF-M70 has no declaration or API run path; adding either is separate work.

## GF-M60 fixed-income relative value 1.0.1

`gefi_quant.fixed_income_arb_101.fixed_income_arb` runs version 1.0.0 and replaces only the spread and the convergence label. It calculates the spread from the exact supplied yields.

Version 1.0.0 subtracts two binary yields. In 80 of 315 cases where both yields moved by the same amount, it called the unchanged spread `non_convergence_widened`. In 238 of 315 cases where the spread met the target exactly, it did not report `converged`. Prices, amounts, risk figures and refusals were not affected, and version 1.0.1 returns the same ones.

**Not yet approved.** The rule needs the repository owner's review (#172). Version 1.0.0, its declaration and its results stay unchanged.

## GF-M58 pair replay with financing 1.1.0

`gefi_quant.pairs_financing_110.pairs_financing` replaces the signal and the ledger of version 1.0.0 with one exact calculation. It takes the same input.

Version 1.0.0 fits the hedge in binary floating point and calls a price constant only when its variation is below 1e-300. The mean of equal prices is often one rounding step away from the price, so the variation is about 1e-27 and the fit is accepted. In a check of 1,500 replays with a leg that never moves, 231 traded on such a hedge ratio, and the largest was 44.8. The declaration of 1.0.0 says that these bars make no decision. A second limit, 1e-12 for the residuals, has the same weakness: at prices near 4,650 it accepted 1,120 of 2,000 windows that lie exactly on a line.

Version 1.1.0 keeps the supplied decimals as exact numbers:

- A window without price movement, or without residuals, is recognised exactly. The bar is listed with the reason and makes no decision.
- `z` is compared with its limits through exact squares, so a value exactly at a limit counts as in the rules.
- The locked hedge is the fitted slope rounded to 12 decimals, half to even. Every amount after that is an exact decimal and is written as a string.
- The result lists every decision with its `z`. An evaluation may have at most 2,000 bars (`EVALUATION_TOO_LONG`).

For ordinary prices the schedule, the refusals and the amounts are those of 1.0.0, within 1e-8. The test compares 60 replays.

**Not yet approved.** The rules need the repository owner's review (#170). The versions `pairs-trading-1.0.0` and `pairs-financing-ledger-1.0.0`, their declarations and their results stay unchanged.

## GF-M50 securitization waterfall 1.2.0

`gefi_quant.securitization_120.model_securitization` changes one rule of version 1.1.0: what the collateral test counts. It takes the same input.

Version 1.1.0 divides the pool after the period's repayments by the notes before they receive that cash. With a pool of 100,000 and senior notes of 70,000, a prepayment of 20,000 without any loss gives 80,000 / 70,000 and fails a limit of 120%, although the notes are then covered by 160%. The junior interest stops and the excess interest is diverted. In 3,000 random deals, 1,493 of 13,315 collateral tests failed only because of cash collected on the same date.

Version 1.2.0 adds the scheduled principal, prepayments and recoveries of the period to the numerator. All of that cash goes to the notes on the same date. Everything else stays as declared, including this: without a failed test, excess interest leaves the deal before a loss of the same date is written down. A deal without a collateral test gives the same amounts in both versions.

Three answers are more exact:

- A tranche without a price reports `PURCHASE_PRICE_REQUIRED` in place of `PRICE_AND_DATED_IRR_POLICY_REQUIRED`.
- A yield is reported only when the reported number discounts the receipts to the price, to one part in a billion. Close to a total loss within weeks it does not, and the answer is `rate_too_close_to_total_loss`.
- When two tests on the same tranche fail together, the one whose id comes first in the alphabet is named as the cause. Version 1.1.0 names the first in the list.

**Not yet approved.** The rule needs the repository owner's review (#162). Version 1.1.0, its declarations, studies and results stay unchanged.

## GF-M55 macro surprise signal 1.2.0

`gefi_quant.macro_signal_120.macro_signal` changes one rule of version 1.1.0: which number of a series counts at a signal. It takes the same input and returns the same fields.

The declarations of 1.0.0 and 1.1.0 say that the latest period with a visible first release is used. Their code takes the period whose first release came last. The two differ when an old number is delayed. Suppose the January price index comes out on 12 March and the delayed December index on 13 March. On 14 March the earlier versions trade on December, and the January surprise is lost. Version 1.2.0 uses January. A late release of an older period is old news and changes nothing.

Two other answers differ:

- A series that mixes months and quarters is refused (`MIXED_PERIODS`), because the latest of the two is not clear.
- Sums over events and roots are taken with 50 digits, and each reported number is the nearest binary64 number. The last digits therefore no longer depend on the Python version. When numbers come out in order, the results are those of 1.1.0, within 1e-12.

**Not yet approved.** The rule needs the repository owner's review (#167). Versions 1.0.0 and 1.1.0, their declarations and the failed replay of 1.0.0 stay unchanged.

## GF-M09 vendor risk 1.2.0

`gefi_quant.vendor_risk_120.assess_vendors` changes one rule of version 1.1.0: how names are compared. It takes the same input and returns the same fields.

Version 1.1.0 compares names in plain ASCII with each other, and all other names with each other. "O'Brien Ltd" with a straight apostrophe and with a curly one have the same normalized name, but the pair is not reported. The same happens with a long dash or full-width letters. Version 1.2.0 reports every pair with the same normalized name in one country. A person still decides, and no spend is combined.

Scores, bounds, dates, cases and refusals are those of 1.1.0. Only the possible duplicates, the task `identity_review` and the review list can differ.

**Not yet approved.** The rule needs the repository owner's review (#122). Versions 1.0.0 and 1.1.0, their declarations, studies and results stay unchanged.

## GF-M13 trade document reconciliation 1.2.0

`gefi_quant.trade_doc_120.reconcile_documents` changes one rule of version 1.1.0: how a number that begins with zero and has a comma is read. It takes the same input and returns the same fields.

Version 1.1.0 takes every comma for a thousands separator. It reads "0,500 KG" as 500 kg and "USD 0,999" as 999 dollars, and accepts both. No group of thousands begins with zero, so the comma is more likely a decimal comma, and the value is then a thousand times too large. Version 1.2.0 reports such a number as `unparseable`. It goes to the review list and is not used in a check.

"1,500 KG" stays 1,500 kg, as declared. Whoever supplies the texts must know that a comma separates thousands here. Documents without such a number give the result of 1.1.0.

**Not yet approved.** The rule needs the repository owner's review (#126). Versions 1.0.0 and 1.1.0, their declarations, studies and results stay unchanged. The reviewer draft `trade-document-review` still reads numbers with the earlier rule.

## GF-M03 filing language 1.1.0

`gefi_quant.filing_sentiment_110.analyse_filing` takes the input of version 1.0.0 and returns the same fields. It changes how a text is cut into sentences and what a sentence may contain.

| Text | Version 1.0.0 | Version 1.1.0 |
| --- | --- | --- |
| "The net loss was $3.5 million against a gain of $1.2 million." | Three pieces, cut at the decimal points. One reads as negative and one as positive | One sentence with one negative and one positive word, so without a tone |
| "Costs did not change. Growth was strong." | "not" turns "Growth" of the next sentence into a negative word | "Growth" is positive |
| "We keep going. Forward sales may fall." | "going forward" is found across the two sentences | Not found |
| A heading, an empty line and a paragraph | One sentence | Two sentences |
| "didn’t" with a curly apostrophe, where the word list has "didn't" | Not recognised | Recognised |

Two more rules concern the previous filing. If one of the two filings could not be measured, the change is empty and not counted from zero. If two previous filings have the same time and version, the id decides and not the order of the list. Two previous filings with the same id and version are refused (`DUPLICATE_FILING`).

An abbreviation such as "U.S. sales" still ends a sentence, and a negation still turns only positive words.

**Not yet approved.** The rules need the repository owner's review (#116). Version 1.0.0, its declaration, tests and evaluators stay unchanged.

## GF-M05 commodity flows 1.1.0

`gefi_quant.commodity_flow_110.estimate_observed_flows` takes the input of `commodity-flow-interface-1.0.0` and returns the same fields. Three rules differ.

| Case | Version 1.0.0 | Version 1.1.0 |
| --- | --- | --- |
| A record is revised twice, and the first revision has no confirmed arrival | The first and the last record both count. One ship with 100 tonnes gives 200 | Only the last record received counts: 100 |
| The last record received says that the ship has not arrived yet | The older record still counts | Nothing counts until the arrival is confirmed. The record is listed as `provisionalArrival` |
| A supplied factor contradicts a fixed one, such as 0.01 tonnes in a kilogram | The supplied factor is used | Refused (`CONVERSION_CONTRADICTS_DEFINITION`) |

Dates at the end of the year 9999 stopped version 1.0.0 without an error code. They no longer do.

Records of one voyage are still not added up. If a ship's cargo is declared in several parts under the same cargo class, only one part counts, and `mergedRecordIds` names the others.

**Not yet approved.** The rules need the repository owner's review (#118). Version 1.0.0, its declaration, tests and evaluators stay unchanged.

## GF-M72 news signal 1.1.0

`gefi_quant.sentiment_signal_110.sentiment_signal` takes the input of `sentiment-signal-1.0.0`. Both versions count a text once, however many sources print it. They differ in which texts are the same.

| Case | Version 1.0.0 | Version 1.1.0 |
| --- | --- | --- |
| "Result: +5%" and "Result: -5%", or "rose 1.5%" and "rose 15%" | One text. The later report and its label disappear | Two texts |
| Two texts of punctuation or symbols only, such as "!!!" and "???" | One text | Two texts |
| Words that differ in a vowel sign, as in Hindi | One text | Two texts |
| The same letter with an accent, stored in two ways | Two texts | One text |
| The window starts before the year 1 | Stops without an error code | The window starts with the first day |
| A date before the year 1000 | Comes back without its leading zeros | Comes back as it was given |

Version 1.1.0 compares texts in lower case, with one space between words and without punctuation. It keeps percent signs, all other symbols, and a point, comma, bracket, slash, colon or minus directly before a digit. All dashes count as a minus. When in doubt two texts stay apart: "covid-19" and "covid 19" are two texts.

The result gives the signal, the agreement and the weights as exact fractions only. The rounded copies are gone.

`holdout_split` and `evaluate_signal` exist in version 1.0.0 only and still use its comparison.

**Not yet approved.** The rules need the repository owner's review (#184). Version 1.0.0 and its tests stay unchanged.
