# Overnight Session 03: financial models and financial tests

- **Night of** 23 to 24 December 2026. **Base:** `main` at `a81d26931`. Last updated 25 December 2026.
- **Scope:** 55 open issues: #113–#129, #138–#145, #151, #154–#162, #1225–#1245 (15 of them), #1559–#1561, #1563, #1564.
- **Result: none of the 55 can be closed.** Every fix below is in an open draft PR, and no independent review is recorded.

This ledger records what this session reviewed, fixed and found. The acceptance matrix for #113–#151 is in #1920, and the one for #154–#162 is in #1923. They are not repeated here. Live issues and PRs take precedence.

Passing tests show that the arithmetic and the refusals work as specified, on synthetic data. No model here is empirically validated or fit for investment, credit, compliance or tax use.

## What the owner needs to do

1. **Merge #2112 into the branch of #1970, then #1970, then #2147.** #2147 combines 21 of the PRs below and regenerates the register once. Use "Create a merge commit".
   Older note on #2112: #2112 brings it up to date with `main`. #1970 combines 17 PRs, and #2005, which fixes defects in seven of them, is now part of it. Most declaration PRs below wait for it.
2. **Merge the other fix PRs into the branches they correct** (table below).
3. **Merge `main` into #1865, #1867, #1891 and #1923.** When reviewed, their only failures were three page-template tests that #1842 corrected.
4. **Start the cancelled "Platform / Python" job of #1970 again.** It reached its 15-minute limit; no test had failed. #2082 makes three slow test files faster.
5. **Decide the questions in "Owner decisions".**

## Night of 25 December

Work of the session that took over this pack. `main` was at `63aeb9c7c`.

| PR | Head | What it does | Local tests at that head |
|---|---|---|---|
| #2112 | `7d8ed36a4` | #1970 with the current `main` | All checks of the financial (105 TypeScript, 3,164 Python), Python and TypeScript lanes, with the evaluation tests and 14 PostgreSQL scripts run outside the lane command |
| #2147 | `befe80dac` | 21 PRs on top of #2112, one register with 192 declared versions, and a proven replay test for each version | Financial lane (122 TypeScript, 3,278 Python), 2,658 evaluation, 2,205 CI and 64 declaration tests |
| #2149 | `de0ae7b5a` | Tests for two faults that had been accepted by mistake, and two tools | 3,021 engine and 2,207 CI tests |
| #2150 | `6767d5b3b` | GF-M51 and GF-M63 mark old prices (1.2.0 of both), and the GF-M06 missing-value variant refuses an overflow (1.1.0). Not declared yet, because a declaration changes the register | 3,027 engine and 2,202 CI tests |
| #2056 | `aa3886cbf` | Correction: undoing a forecast edit brought back the old sign-off, even that of a person who had since edited the forecast | The 16 tests of its file |

#2147 contains #1211, #1477, #1759, #1847, #1987, #1988, #1990, #2001, #2008, #2011, #2013, #2015, #2017, #2018, #2019, #2022, #2041, #2053, #2081, #2086 and #2089. It includes the replay rows that Session 01 was to add.

**Read in this session, no defect found:** the model changes of #1477, #1759, #1847, #1987, #1988, #1990, #2001, #2008, #2017, #2022, #2041, #2053 and #2062. #2056 had the one defect above. The same kind of assistant wrote and read them, so this is not the independent review that the issues require.

**Boundary values:** the 72 versions that are not on `main` were run with up to 400 inputs each that their own schema accepts. None crashed or gave a result outside its schema.

**Seeded faults:** all 127 records, including those of #2079, #2090, #2092 and #2116, were replayed: 4,924 entries in 8 minutes with three processes. Each recorded detection holds, apart from two test names that depended on test order (corrected in #2149).

| Surviving faults | Result |
|---|---|
| GF-M42 `unpaid-interest-lost`, `unpaid-fees-lost` | **Not equivalent.** A loan can start with unpaid amounts, which the fault charges again in every later period. GF-M31 (`financed_startup.py`) had the same untested rule |
| The 16 in #2090, #2092 and #2116 | The reasons hold, checked against the code. For GF-M70 `budget-check` there is now an argument: with at most four assets the error stays near four tolerances, and the check allows ten. Rounding adds little, because the solver does not converge within its iteration limit when two assets are almost exactly opposite |
| The other 33 | The reasons were not checked again by reading. No difference in at least 8,000 changed inputs each |

**Mutation tier for Session 01:** replaying every record takes about 23 minutes of processor time. That does not fit the Python lane. A separate check that runs when a model or a record changes, or on a schedule, would fit. The owner has not decided this.

## Fix PRs

Each targets the branch of the PR it corrects, except #1988, #1990 and #2011. Those now target `main`, because the PRs they correct have merged.

| Fix | Corrects | Defect |
|---|---|---|
| #2005, merged into #1970 | #1970 (#1869, #1875, #1883, #1895, #1901, #1907, #1949) | See its table: refinancing comparison, vendor score below its own bound, unrelated vendors paired, wrong party names accepted, late arrival crash, `computed` status with missing balances, one period counted twice |
| #1977 (also in #2005) | #1954 | GF-M13 `TypeError` and `OverflowError`, as new 1.1.0 versions |
| #1980 | #1865 | Principal due at maturity, repaid principal and unpaid interest were not shown |
| #1981 | #1867 | A cohort with most rows withheld was still scored |
| #1982 | #1891 | Loan-life ratio reduced when the last period is construction |
| #1987 | #1870 | A study could be linked to another study's results |
| #1988 | #1848 | Parties missing from the cohort list; no metric direction |
| #1989 | #1847 | The replay table accepted tests that the runner does not collect |
| #1990 | #1846 | Three `stale` cells said old data is refused when it is used |
| #1992 | #1907 (also in #2005) | One target period written two ways counted twice |
| #2002 | #1211 | Extreme travel dates crashed the model or took 7 seconds |
| #2011 | #1210 | Two examples named the wrong function |
| #2065 | #2015 | No defect. Tests for six rules that no test checked |

## New work

| PR | Issue | Adds |
|---|---|---|
| #1991 | #1236 | Seven financial faults that no test caught, each now caught |
| #1998 | #138 | GF-M25: balanced statements for both companies after the separation |
| #2001 | #1240 | Every declared version tested with boundary values that its own schema accepts |
| #2008 | #127, #128, #151 | 11 declarations for payment calendar and route, KYB review and freshness, and fund cash evaluators |
| #2017 | #122, #124, #125 | 9 declarations for vendor identity, monitoring review and grounding, and claim score and image evaluators |
| #2022 | #151 | Corrected fund cash checks, 1.1.0. Based on #2008 |
| #2024 | #127, #128 | Corrected source freshness and payment arrivals, 1.1.0. Based on #2008 |
| #2018 | #125 | Corrected claim split check, 1.1.0. Based on #2017 |
| #2031 | #124, #125 | Masks sensitive values in the grounding result (1.1.0), and declares `claim-image-eval-1.1.0`. Based on #2017 |
| #2013 | #116 | Calibration of filing-sentiment probabilities |
| #2019 | #156 | Curtailed, outage and delivered energy per period |
| #2035 | #1245 | GF-M01 named-target replay: the command runs again and gives the two retained results |
| #2041 | #123 | GF-M10: says when a payment needs human review and why; a stale graph never gives a "no" |
| #2042 | #1236 | Seeded faults for GF-M49, GF-M90 and the shared dated returns |
| #2053 | #1238 | GF-M01: the caller sets a maximum age; older data is calculated and marked stale |
| #2070 | #1238 | GF-M53: the same stale mark for breakout replays |
| #2055 | #1236 | Seeded faults for GF-M64, GF-M48 and GF-M01 |
| #2056 | #1559 | Reference for forecast edits, approval and scoring: no storage, routes or screens |
| #2062 | #1564 | Reference for the shared accounting schedule and the inflation index lag |
| #2069 | #1236 | Seeded faults for 28 producers of 27 models, and tests for the ones missed |
| #2071 | #1236 | The same for GF-M81, GF-M82, GF-M83, GF-M84 and GF-M91 |
| #2078 | #1236 | The same for GF-M20, GF-M40, GF-M65, GF-M88 and GF-M92 |
| #2079 | #1236 | The same for GF-M77 to GF-M80 |
| #2083 | #1236 | The same for nine signal, execution and deal models |
| #2087 | #1236 | The same for five fund and digital asset models |
| #2090 | #1236 | The same for GF-M17, GF-M18, GF-M59, GF-M60, GF-M69, GF-M70 and GF-M89 |
| #2092 | #1236 | The same for GF-M57, GF-M58, GF-M71, GF-M72 and GF-M74 |
| #2093 | #1236 | The same for the extensions of GF-M21, GF-M22, GF-M33, GF-M34, GF-M36, GF-M37 and GF-M69 |
| #2095 | #1236 | The same for GF-M53, GF-M54, GF-M56 and GF-M61 |
| #2116 | #1236 | The same for GF-M51, GF-M52, GF-M55, GF-M62 and GF-M63, both versions |
| #2115 | none | Removes an unused Ruby tool with a published vulnerability, which fails the marketing site check |
| #2081 | #1236 | GF-M67: equal factor values score zero, `multifactor-ranking-1.1.0` |
| #2085 | #1236 | GF-M67: no t-statistic for a constant rank correlation, `multifactor-walk-forward-1.1.0`. Based on #2081 |
| #2086 | #1236 | GF-M87: known findings stay in the overall risk tier, `defi-protocol-risk-1.1.0` |
| #2088 | #1236 | GF-M17 and GF-M18: repeated rule changes are reported, repeated unit conversions refused, 1.1.0 of both |
| #2089 | #1238, #1236 | GF-M69: old prices are marked stale, and a loss of all capital ends the cumulative returns, `value-low-vol-1.1.0` |
| #2091 | #1236 | GF-M74: a loss of all capital ends the compounding, and overlapping periods are not compounded, `alt-data-panel-1.1.0` |
| #2094 | #166 | GF-M54: a bar whose outcome is not known yet is no longer scored as wrong, `reversal-detector-1.1.0` |
| #2082 | none | Three slow evaluation test files run faster, with the same tests |

## Reviews

| Verdict | PRs |
|---|---|
| Ready for independent review | #2015 (with #2065), #1384, #1845 (since merged), #1859, #1918, #1944, #1950, #1955 |
| Ready once the evidence register is regenerated | #1477, #1888, #1915, #1935, #1936, #1940, #1941, #1951, #1954 (all but #1477 are in #1970, which regenerates it) |
| Needs its fix PR | #1210, #1211, #1846, #1847, #1848, #1865, #1867, #1869, #1870, #1875, #1883, #1891, #1895, #1901, #1907, #1949 |
| Needs an owner decision and an example file | #1759 |

Minor points that need no change before merging:

- **#1845:** one fault record in `gfm38-runway.json` (`input-mutated`) names `test_independent_proration_and_conservation`, which does not catch it. Another named test does.
- **#1936:** a holder with an empty timeline can still carry a nested lock-up.

## Phase 1: financial test quality

Every fault recorded in #1845, #1950 and #1955 was seeded again: 201 of 201 were caught.

| Issue | State | What is left |
|---|---|---|
| #1225 | #1424 is on `main`; #1870 with #1987 finds the rest | Owner decides the remaining result layouts |
| #1226 | All seven listed PRs have merged | Owner decisions only |
| #1227 | Disagreement fields are on `main` for 4 models and 5 pairs | Owner decides how each is resolved |
| #1229 | #1826 covers the code | Owner signs off the inventory and turns on enforcement |
| #1232 | Example replay inventory held by Session 02 | Owner sets the scope |
| #1233 | Blocked. No component both allocates compute and meters it | Owner names the component; #1933 now offers one |
| #1234 | #1848 with #1988 is the reference | Policy for publishing |
| #1236 | #1845 merged; #1950, #1955, #1991, #2042, #2055, #2069, #2071, #2078, #2079, #2083, #2087, #2090, #2092, #2093, #2095, #2116 | GF-M76 (Copilot) has no financial calculation. The other 91 models have at least one list, but 141 of the 271 engine files are not in any list. They are mostly evaluators, extensions and helpers; GF-M68 1.1.0 is one of them. The merge-blocking check (a CI change, agreed with Session 01); acceptance of the 40 other equivalent faults below; where the records live |
| #1237 | Leakage fixtures held by Session 02 | Remaining entry points |
| #1238 | #1846 with #1990; #2053 for GF-M01; #2070 for GF-M53 | #2089 for GF-M69; #2150 for GF-M51 and GF-M63 |
| #1240 | #1847 with #1989; #2001 | None found beyond review |
| #1241 | The owner said on 24 December that the archives do not exist | Owner decides whether to close it as not planned |
| #1243 | Items 1 to 3 are on `main`; #1845, #1950. Claimed by another session | Rounding policy (#1242) |
| #1245 | #2035 | Owner clarifies what "the first target" means in version 1 |

### Seeded faults

PRs #2042, #2055, #2069, #2071, #2078, #2079, #2083, #2087, #2090, #2092, #2093, #2095 and #2116 record 4,579 one-line faults. The quant-engine tests missed 2,044 of them, and evaluation tests caught 252 of those. Every one is now caught except 45 that cannot change a result, as far as this session can show. The owner has accepted 12 of the 45. The faults are chosen, not exhaustive.

An earlier count in this session said that no test noticed the missed faults. It covered only the quant-engine tests.

### Seeded faults that no test catches

| Model | Count | Kind | Reason |
|---|---|---|---|
| GF-M35 | 4 | Probably equivalent | No difference in 308,109 random capital structures. This is bounded evidence, not a proof |
| GF-M23 | 2 | Equivalent | By argument: the changed branch cannot be reached |
| GF-M25 statements | 1 | Equivalent | The last balance check repeats an earlier one |
| GF-M16, GF-M27, GF-M31, GF-M42, GF-M43, GF-M44, GF-M46 | 10 | Equivalent | By argument, given in each record in #2069 |
| GF-M81, GF-M82 | 2 | Equivalent | By argument, given in each record in #2071 |
| GF-M65, GF-M92 | 3 | Equivalent | By argument, given in each record in #2078 |
| GF-M36, GF-M67, GF-M68, GF-M73 | 4 | Equivalent | By argument, given in each record in #2083 |
| GF-M59, GF-M89 | 3 | Equivalent | By argument, given in each record in #2090 |
| GF-M70 | 1 | Probably equivalent | No difference in about 4,000 random inputs (#2090). This is bounded evidence, not a proof |
| GF-M57, GF-M58 | 3 | Equivalent | By argument, given in each record in #2092 |
| GF-M21, GF-M33, GF-M34, GF-M36 | 9 | Equivalent | By argument, given in each record in #2093 |
| GF-M56 | 1 | Equivalent | By argument, given in the record in #2095 |
| GF-M51, GF-M52, GF-M55, GF-M62, GF-M63 | 9 | Equivalent | By argument, given in each record in #2116 |

On 24 December 2026 the owner accepted the 12 in #2069 and #2071. **Two of those 12 were wrong** (GF-M42 `unpaid-interest-lost` and `unpaid-fees-lost`): they do change results. #2149 tests them. The other 40 are not accepted yet.

## Defects in versions already on `main`

These versions cannot be edited, so each needs a new version. #2001 pins each of the first group to an input that shows it.

| Version | Defect | Fix |
|---|---|---|
| `cross-sectional-reversion-1.0.0` | A return of `-1` (total loss) causes `ValueError` | `1.1.0` in #2036, merged |
| `credit-oracle-1.0.0` | Decimal overflow | #1477 |
| `credit-oracle-missing-1.0.0` | The same | #2150 |
| `trade-document-review-1.0.0` | `TypeError` for a list in place of a name | #1977 |
| `strategy-nonlinear-costs-1.0.0`, `momentum-screener-1.0.0` | Extreme values cause `OverflowError` or a result outside the schema | none yet |
| `project-finance-sensitivity-1.0.0`, `re-development-appraisal-1.0.0` | Results longer than the schema's 19 digits. The values are correct, and it takes amounts near 10^18 minor units | none; widen the limit in the next version made for another reason |
| `claim-anomaly-1.0.0`, `claim-anomaly-1.1.0`, `payment-router-1.0.0` | Years before 1000 written without leading zeros | none yet |
| `carry-trade-1.0.0`, `carry-trade-1.1.0` | A quote dated in year 1 gives a result outside the schema | none yet |
| `tm-explainer-1.2.0` | `TypeError` when a rule's `metric` or an `availableEvidence` item is a list | none yet; the declared input schema refuses the same input first |
| `vol-arb-black76-residual-1.0.0`, `vol-arb-black76-residual-1.1.0` | `TypeError` when `calibrationQuoteIds` contains a list or an object | none yet; #2055 records it |
| `alt-data-panel-1.0.0` | Compounds after a loss of all capital, so two such losses can show as a small one. Compounds overlapping periods | #2091 |
| `value-low-vol-1.0.0` | Compounds after a loss of all capital: -100.1% then -100% gives -99.9999%. Uses prices of any age | #2089 |
| `reversal-detector-1.0.0` | Scores a bar as wrong when its outcome window runs past the end of the prices | #2094 |
| `breakout-sensitivity-1.0.0` | `TypeError` when `volatilityRegimeUpperBounds` is not a list | none yet |
| `defi-protocol-risk-1.0.0` | Known findings can drop out of the overall risk tier | #2086 |
| `multifactor-ranking-1.0.0`, `multifactor-walk-forward-1.0.0` | Rounding gives equal factor values a score, and a constant rank correlation a very large t-statistic | #2081, #2085 |
| `regulatory-change-1.0.0` | A change that happens again is dropped as a duplicate | #2088 |
| `esg-materiality-1.0.0` | Accepts the same unit conversion twice | #2088 |
| `tax-residency-1.0.0` | One stay ending in the year 9998 takes 7 seconds | #2002 |

Found while declaring existing evaluators (#2008, #2017). The declarations state each one as a limit.

| Evaluator | Defect | Fix |
|---|---|---|
| Fund cash forecast error | A supplied plan that repeats a period is scored twice, and the look-ahead check covers only the last repeat | #2022 |
| Fund cash reconciliation | Passes a plan with a wrong currency, period end or status, or a call moved between investors | #2022 |
| KYB source freshness | Dropping an out-of-date record can turn incomplete coverage into complete | #2024 |
| Payment arrivals | An arrival before the payment request counts as on time | #2024 |
| Claim scores | One claim in training and test data can be reported as a clean split | #2018 |
| Payment routes, KYB control links | The path limits do not count dead ends, so a dense input within the limits can run for hours. No service route calls either one | none yet, not urgent |
| Vendor matching | Tax numbers `-` and `.` both become empty, and names in a non-Latin script lose every letter, so unrelated vendors are paired | #2005, in `vendor-risk-1.1.0`. The two 1.0.0 evaluators keep it |
| Grounding check | A sentence flagged for sensitive data is returned in full | #2031 |
| Alias incident replay | Labels carry no date, so a scenario can use a match not yet known | none yet; needs a new input field |

## Model issues

Every assigned model now has recorded seeded faults, on `main` or in the PRs listed under #1236. Common to all: no assigned model owner (#1255), no independent review, and no authorized project run for most versions (#82, #85). "Next" lists work that needs no owner decision.

| Issue | Tonight | Next | Needs an owner or data |
|---|---|---|---|
| #113 GF-M38 | #1859 reviewed, ready | Declare the intramonth module after #1859 | Same-day order; precision rule |
| #114 GF-M01 | #1759, #1907 reviewed; #1992; #2053 | Example files for the two 2.0.0 versions | none beyond the common items |
| #115 GF-M02 | #1941, #1859 reviewed, ready | none found | Covariance, cost and liquidity policy |
| #116 GF-M03 | #2013 | none found | Annotated filings with rights; minimum sample sizes |
| #117 GF-M04 | #1859 and #2015 reviewed, ready; #2065 | none found | Real quotes; retrospective-access policy |
| #118 GF-M05 | #1859 reviewed; #1992 | none found | Licensed voyage data |
| #119 GF-M06 | #1477 reviewed, ready | Declare the version in #2150 | Saturate or refuse; lender data |
| #120 GF-M07 | #1915, #1859 reviewed, ready | none found | Liquidity rule pack; how shocks combine |
| #121 GF-M08 | #1888 reviewed, ready | none found | Servicing data |
| #122 GF-M09 | Fix for #1895; #2017 | Date the alias labels; evaluate the 1.1.0 vendor matching | Vendor data |
| #123 GF-M10 | #1384 ready; #2011; #2041 | none found | Transactions with delayed labels |
| #124 GF-M11 | Fix for #1883; #2017; #2031 | none found | Blinded set and analysts |
| #125 GF-M12 | #1384 ready; #2017; #2018; #2031 | none found | Adjudicated images with rights |
| #126 GF-M13 | #1951, #1954 ready; #1977 | none found | Representative documents |
| #127 GF-M14 | Fix for #1901; #2008; #2024 | Bound the route search | Permitted quotes and outcomes |
| #128 GF-M15 | #2011; #2008; #2024 | Bind screening evidence to a result; bound the control search | Registry ground truth; edge-age policy |
| #129 GF-M16 | #2002 | Conflicting-residence wrapper after #1211 | Approved jurisdiction rules |
| #138 GF-M25 | #1998; fix for #1869 | none found | Approved perimeter |
| #139 GF-M26 | Fix for #1875 | none found | Approved allocation mapping |
| #140 GF-M27 | #1918 ready; fix for #1949 | none found | Covenant definitions |
| #141 GF-M28 | #1918 ready | none found | Accounting and valuation review |
| #142 GF-M29 | #1940 reviewed, ready | none found | Successor for the break-even residue |
| #143 GF-M30 | #1936 reviewed, ready | none found | none beyond the common items |
| #144 GF-M31 | Fuzzed, no defect | none found | Cohort rounding policy |
| #145 GF-M32 | #1935 reviewed, ready | none found | none beyond the common items |
| #151 GF-M39 | #1944 ready; #2008; #2022 | none found | Realized outcomes |
| #154 GF-M42 | Defect recorded in #2001 | none worth a version alone | none beyond the common items |
| #155 GF-M43 | #1982 | none found | Whether a termination payment is revenue |
| #156 GF-M44 | #2019 | none found | Whether to add the version |
| #157 GF-M45 | Defect recorded in #2001 | none worth a version alone | none beyond the common items |
| #158 GF-M46 | Fuzzed, no defect | none found | none beyond the common items |
| #159 GF-M47 | Fuzzed, no defect | Routing, which touches shared files | none beyond the common items |
| #160 GF-M48 | Fuzzed, no defect | New protocol version for completeness | Approval of that protocol |
| #161 GF-M49 | Fuzzed, no defect in versions with a stored input | Held by Session 14 | GF-M49-FA stays failed |
| #162 GF-M50 | Fuzzed, no defect in versions with a stored input | none found | Rights policy and split shape |
| #1244, #1245 | #1759 reviewed; #2035 | Part B held by Session 15 | What "the first target" means in #1245 |
| #1559 | #2056 | Storage, routes and screens, once the blockers clear | Blocked by #1550, #1551, #99, #1264, #1275 |
| #1560 | #1865 reviewed; #1980 | none found | none beyond the common items |
| #1561 | #1867 reviewed; #1981 | none found | none beyond the common items |
| #1563 | not started | Blocked on the decisions beside it | Rounding policy (#1242); stored agreement versions |
| #1564 | #2062 | none until the inputs arrive | Which case family; the E01 inputs and the MR01 to MR18 list, which are not in the repository |

Branch `claude/zealous-babbage-1kde5c` holds work for #113, #117 and #122 that has no PR. It belongs to another session and was not changed.

## Owner decisions

Answered by the repository owner on 24 December 2026. Each is recorded on its issue or PR.

| Question | Answer | State |
|---|---|---|
| #1759: when is a survey value known? | From its publication date | Recorded there for its author |
| #1867: correct the 5% level for many cohorts? | Show both; the corrected one decides | Done in #1981 |
| #1236: does an uncaught fault block a merge? | Yes, unless the owner accepts a written reason | Needs a CI change, agreed with Session 01 |
| #1238: what happens to old observations? | The caller sets a maximum age; older data is calculated and marked stale | Done for GF-M01 in #2053 and GF-M53 in #2070; for GF-M69 in #2089; for GF-M51 and GF-M63 in #2150 |
| GF-M39: may a policy end before it starts? | No. The model already refused it | Test added in #1991 |
| #1241: are the original archives available? | No | Studies that need them are to be recorded as not reproducible |
| #2019: order of curtailment? | After degradation | Already so |
| #1255 part 1, five rows | The proposed defaults, decided | Recorded there; parts 2 and 3 are open |

Still open:

| Issue | Question |
|---|---|
| #1233 | Which component allocates and meters compute. Suggested: the durable job coordinator with the approved cap from #1933 (merged into #1864, not yet on `main`), one job as the billable unit, and the job id as the retry key. Also: what a customer pays after a cancellation or a late invoice, and whether data usage shares the ledger |
| #1236 | Accept the 40 other equivalent faults listed above; keep the records in `platform/ci/financial-faults/` |
| #1229 | Sign off the inventory and turn on enforcement |
| #1227 | Should a disagreement between references block activation |
| #1225, #1226 | Which older result layouts count as attempts |
| #1245 | What "the first target" means in version 1 |
| #1241 | Close as not planned |

## Merge order

1. #1970 into `main`. Then close #1977 and #1992, which it already contains.
2. #2008, then #2022 and #2024. #2017, then #2018 and #2031. #2081, then #2085.
3. The rest in any order.

#2017 and #1970 change the same list of GF-M09 declarations in `test_gfm09_attempt_state_reconciliation.py`. Keep both sets of names.

### Merged on 25 December

The owner merged #1860, #2070, #2082, #2088, #2091, #2093 and #2094. The nine equivalent faults in #2093 are on `main`, but the owner has not accepted them.

Later that day the fault lists #2042, #2055, #2069, #2071, #2078, #2083, #2087 and #2095, the fixes #1977, #1980, #1981, #1982, #2065 and #2085, and #1998 and #2036 were merged too. A fix that targeted another PR's branch reaches `main` only with that PR.

- **#2109 is merged.** It corrected the register total and a CI24 test, the two faults on `main` that failed the checks of every open PR.
- **#2112 brings #1970 up to date with `main`.** Merge it into the branch of #1970, then merge #1970.
- **#1847 waits for #1970.** Session 01 then adds the missing replay rows for every declared version at once.
- **Evidence review stack, from the top down:** #2044, #2032, #2025, #1993, #1932, #1926, #1919, #1899, then #1854 into `main`. The upper four contain the current `main`; the conflicts in the lower ones go away as the stack merges down.
- **#1987** now goes to `main`, because #1870 is merged.
- #2008, #2017, #2036 and #2053 conflict in the register. They need a refresh after #1970.

### All of them merged together, tested on 24 December

I merged #1970, #2036 and 42 Session 03 pull requests locally on `main` at `a81d26931`. That branch was not pushed. All tests passed: 122 TypeScript and 3,345 Python tests in the financial lane, 2,535 evaluation tests, 2,049 CI tests and 54 declaration tests. The stacks on Session 01 and Session 06 branches and the evidence review stack were not part of it.

Three files need care when these merge:

- `model-evidence-register.json` conflicts almost every time. Regenerate it with the financial lane; do not merge it by hand.
- `SPIN-OFF-HANDOFF.md` conflicts between #1970 and #1998. Keep both sections.
- `test_gfm09_attempt_state_reconciliation.py` conflicts between #1970 and #2017. Keep every file name of both lists.

**CI limit:** with all of them merged, "Platform / Python" would take about 17 minutes, and its limit is 15. The measurements and a suggestion are with Session 01, on #1877. This needs a fix before the last of these pull requests can pass.

## To resume

1. Check the live state of the PRs above.
2. After any merge that adds a declaration, regenerate `platform/docs/financial/model-evidence-register.json` with `python ci/run.py financial`. Git can merge a wrong total without a conflict.
3. When #1970 has merged, refresh the declaration PRs and regenerate `platform/ci/model-example-inventory.json` once, in one PR.
