# Overnight Session 03: financial models and financial tests

- **Night of** 23 to 24 December 2026. **Base:** `main` at `f6d2c1396`.
- **Scope:** 55 open issues: #113–#129, #138–#145, #151, #154–#162, #1225–#1245 (15 of them), #1559–#1561, #1563, #1564.
- **Result: none of the 55 can be closed.** Every fix below is in an open draft PR, and no independent review is recorded.

This ledger records what this session reviewed, fixed and found. The acceptance matrix for #113–#151 is in #1920, and the one for #154–#162 is in #1923. They are not repeated here. Live issues and PRs take precedence.

Passing tests show that the arithmetic and the refusals work as specified, on synthetic data. No model here is empirically validated or fit for investment, credit, compliance or tax use.

## What the owner needs to do

1. **Merge #2005 into #1970 before #1970 goes to `main`.** Seven of the 17 PRs it combines have a defect. A declared version cannot be edited once it is on `main`.
2. **Merge the other fix PRs into the branches they correct** (table below).
3. **Merge `main` into #1865, #1867, #1891 and #1923.** Their only failures are three page-template tests that #1842 corrected.
4. **Decide the questions in "Owner decisions".**

## Fix PRs

Each targets the branch of the PR it corrects.

| Fix | Corrects | Defect |
|---|---|---|
| #2005 | #1970 (#1869, #1875, #1883, #1895, #1901, #1907, #1949) | See its table: refinancing comparison, vendor score below its own bound, unrelated vendors paired, wrong party names accepted, late arrival crash, `computed` status with missing balances, one period counted twice |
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

## Reviews

| Verdict | PRs |
|---|---|
| Ready for independent review | #1384, #1845, #1859, #1918, #1944, #1950, #1955 |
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
| #1233 | Blocked. No component both allocates compute and meters it | Owner names the component; #1933 is related |
| #1234 | #1848 with #1988 is the reference | Policy for publishing |
| #1236 | #1845, #1950, #1955, #1991 | Enforcement; how equivalent faults are accepted |
| #1237 | Leakage fixtures held by Session 02 | Remaining entry points |
| #1238 | #1846 with #1990 | None found beyond review |
| #1240 | #1847 with #1989; #2001 | None found beyond review |
| #1241 | Blocked. The archives for the 169 cases are missing (SHA-256 starts `b3f86414`) | Owner supplies the original files |
| #1243 | #1845, #1950 | Rounding policy (#1242) |

### Seeded faults that no test catches

| Model | Count | Kind | Reason |
|---|---|---|---|
| GF-M35 | 4 | Probably equivalent | No difference in 308,109 random capital structures. This is bounded evidence, not a proof |
| GF-M23 | 2 | Equivalent | By argument: the changed branch cannot be reached |
| GF-M25 statements | 1 | Equivalent | The last balance check repeats an earlier one |

## Defects in versions already on `main`

These versions cannot be edited, so each needs a new version. #2001 pins each of the first group to an input that shows it.

| Version | Defect | Fix |
|---|---|---|
| `cross-sectional-reversion-1.0.0` | A return of `-1` (total loss) causes `ValueError` | none yet; ordinary data can contain it |
| `credit-oracle-1.0.0` | Decimal overflow | #1477 |
| `credit-oracle-missing-1.0.0` | The same | none yet |
| `trade-document-review-1.0.0` | `TypeError` for a list in place of a name | #1977 |
| `strategy-nonlinear-costs-1.0.0`, `momentum-screener-1.0.0` | Extreme values cause `OverflowError` or a result outside the schema | none yet |
| `project-finance-sensitivity-1.0.0`, `re-development-appraisal-1.0.0` | Results longer than the schema's 19 digits. The values are correct, and it takes amounts near 10^18 minor units | none; widen the limit in the next version made for another reason |
| `claim-anomaly-1.0.0`, `claim-anomaly-1.1.0`, `payment-router-1.0.0` | Years before 1000 written without leading zeros | none yet |
| `carry-trade-1.0.0`, `carry-trade-1.1.0` | A quote dated in year 1 gives a result outside the schema | none yet |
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

Common to all: no assigned model owner (#1255), no independent review, and no authorized project run for most versions (#82, #85). "Next" lists work that needs no owner decision.

| Issue | Tonight | Next | Needs an owner or data |
|---|---|---|---|
| #113 GF-M38 | #1859 reviewed, ready | Declare the intramonth module after #1859 | Same-day order; precision rule |
| #114 GF-M01 | #1759, #1907 reviewed; #1992 | Example files for the two 2.0.0 versions | When a value counts as observed |
| #115 GF-M02 | #1941, #1859 reviewed, ready | none found | Covariance, cost and liquidity policy |
| #116 GF-M03 | #2013 | none found | Annotated filings with rights; minimum sample sizes |
| #117 GF-M04 | #1859 reviewed, ready | Declare a forecast producer | Real quotes; retrospective-access policy |
| #118 GF-M05 | #1859 reviewed; #1992 | none found | Licensed voyage data |
| #119 GF-M06 | #1477 reviewed, ready | Successor for the missing-value variant | Saturate or refuse; lender data |
| #120 GF-M07 | #1915, #1859 reviewed, ready | none found | Liquidity rule pack; how shocks combine |
| #121 GF-M08 | #1888 reviewed, ready | none found | Servicing data |
| #122 GF-M09 | Fix for #1895; #2017 | Date the alias labels; evaluate the 1.1.0 vendor matching | Vendor data |
| #123 GF-M10 | #1384 ready; #2011 | Escalation wrapper after #1210 | Transactions with delayed labels |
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
| #156 GF-M44 | #2019 | none found | Whether to add the version, and the order of the losses |
| #157 GF-M45 | Defect recorded in #2001 | none worth a version alone | none beyond the common items |
| #158 GF-M46 | Fuzzed, no defect | none found | none beyond the common items |
| #159 GF-M47 | Fuzzed, no defect | Routing, which touches shared files | none beyond the common items |
| #160 GF-M48 | Fuzzed, no defect | New protocol version for completeness | Approval of that protocol |
| #161 GF-M49 | Fuzzed, no defect in versions with a stored input | Held by Session 14 | GF-M49-FA stays failed |
| #162 GF-M50 | Fuzzed, no defect in versions with a stored input | none found | Rights policy and split shape |
| #1244, #1245 | #1759 reviewed | Held by Session 15 | When a value counts as observed |
| #1559 | not started | none | Blocked by #1550, #1551, #99, #1264, #1275 |
| #1560 | #1865 reviewed; #1980 | none found | none beyond the common items |
| #1561 | #1867 reviewed; #1981 | none found | Whether to adjust the 5% level for many cohorts |
| #1563, #1564 | Held by Session 04 | none for this session | see the claims on each |

Branch `claude/zealous-babbage-1kde5c` holds work for #113, #117 and #122 that has no PR. It belongs to another session and was not changed.

## Owner decisions

Answered by the repository owner on 24 December 2026. Each is recorded on its issue or PR.

| Question | Answer | State |
|---|---|---|
| #1759: when is a survey value known? | From its publication date | Recorded there for its author |
| #1867: correct the 5% level for many cohorts? | Show both; the corrected one decides | Done in #1981 |
| #1236: does an uncaught fault block a merge? | Yes, unless the owner accepts a written reason | Needs a CI change, agreed with Session 01 |
| #1238: what happens to old observations? | The caller sets a maximum age; older data is calculated and marked stale | Needs new model versions |
| GF-M39: may a policy end before it starts? | No. The model already refused it | Test added in #1991 |
| #1241: are the original archives available? | No | Studies that need them are to be recorded as not reproducible |
| #2019: order of curtailment? | After degradation | Already so |
| #1255 part 1, five rows | The proposed defaults, decided | Recorded there; parts 2 and 3 are open |

Still open: **#1233**, which component allocates and meters compute.

## Merge order

1. #2005 into #1970, then #1970 into `main`.
2. #2008, then #2022 and #2024. #2017, then #2018 and #2031.
3. The rest in any order.

#2017 and #1970 change the same list of GF-M09 declarations in `test_gfm09_attempt_state_reconciliation.py`. Keep both sets of names.

## To resume

1. Check the live state of the PRs above.
2. After any merge that adds a declaration, regenerate `platform/docs/financial/model-evidence-register.json` with `python ci/run.py financial`. Git can merge a wrong total without a conflict.
3. Start with the "Next" column. The GF-M52 total-loss crash (#164) comes first, because ordinary data can trigger it.
