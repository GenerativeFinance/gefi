# Financial models, Group A: acceptance matrix and progress ledger

- **Date:** 23 December 2026. **Base:** `main` `779139b6f`.
- **Scope:** the 31 open issues assigned to this workstream: 26 model issues in #113 to #151, and #1244, #1245, #1559, #1563 and #1564.
- **Result: no issue can be closed yet.** Nothing here is merged, and every issue still has an unmet criterion.
- This is a record for resuming work. The live issue and its comments take precedence.

## How to read it

The 26 model issues share six criteria:

| Key | Criterion |
|---|---|
| C1 | Every version declares its schemas, units, horizon, rounding, missing values, permitted use and limits |
| C2 | Authorized runs keep model, configuration, dataset and environment identity |
| C3 | The experiment's checks exist as collected tests or registered experiments |
| C4 | Every attempt emits the shared result envelope, and retries keep earlier outcomes |
| C5 | Invariants run in pull-request CI; statistical work runs in a scheduled or release tier |
| C6 | The interface shows real availability and failures, and documentation links model to evidence |

**C4, C5 and C6 are partial for all 26 issues**, so the table omits them. For C5, the weekly `research()` job in `ci/run.py` runs no GF-M study.

"Retained outcome" is the recorded result of a study. A pass on synthetic data shows numerical reproduction. It is not predictive validation and does not permit investment use. No model here is investment-qualified, and no model has an assigned owner (#1255).

## Model issues

| Issue | Model | C1 declared | C2 authorized runs | C3 checks | Retained outcome | Open PRs |
|---|---|---|---|---|---|---|
| #113 | GF-M38 Startup runway | partial | partial: `runway-1_0_0` | met | Passed, synthetic exact reproduction | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859), [#1841](https://github.com/GenerativeFinance/gefi/pull/1841) |
| #114 | GF-M01 Macro nowcast | partial | none | met | First vintage replay failed; named-target study passed | [#1759](https://github.com/GenerativeFinance/gefi/pull/1759), [#1907](https://github.com/GenerativeFinance/gefi/pull/1907) |
| #115 | GF-M02 Portfolio optimiser | partial | none | met | Minimum-variance study passed; regime study inconclusive | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859), [#1941](https://github.com/GenerativeFinance/gefi/pull/1941) |
| #116 | GF-M03 Filing sentiment | partial | none | partial | No permitted-corpus result | [#1907](https://github.com/GenerativeFinance/gefi/pull/1907) |
| #117 | GF-M04 Yield-curve forecaster | partial | none | met | Joint-scenario study passed | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859) |
| #118 | GF-M05 Commodity flows | partial | none | partial | No voyage-data result | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859), [#1907](https://github.com/GenerativeFinance/gefi/pull/1907) |
| #119 | GF-M06 Credit oracle | partial: 1.0.0 pins no producer hash | none | met | Calibration study inconclusive | [#1477](https://github.com/GenerativeFinance/gefi/pull/1477) |
| #120 | GF-M07 Liquidity stress | partial | none | met | Early-warning study inconclusive | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859), [#1915](https://github.com/GenerativeFinance/gefi/pull/1915) |
| #121 | GF-M08 Mortgage default and prepay | partial: 1.0.0 pins no producer hash | none | met | Study failed; stays failed | [#1888](https://github.com/GenerativeFinance/gefi/pull/1888) |
| #122 | GF-M09 Vendor risk | partial | none | met | Incident replay inconclusive; reviewer case failed (35 of 36) | [#1859](https://github.com/GenerativeFinance/gefi/pull/1859), [#1895](https://github.com/GenerativeFinance/gefi/pull/1895) |
| #123 | GF-M10 Fraud graph | partial | none | partial | Study failed | [#1384](https://github.com/GenerativeFinance/gefi/pull/1384), [#1210](https://github.com/GenerativeFinance/gefi/pull/1210) |
| #124 | GF-M11 Transaction-monitoring explainer | partial | none | partial | No independent blinded result | [#1883](https://github.com/GenerativeFinance/gefi/pull/1883) |
| #125 | GF-M12 Claim fraud vision | partial | none | partial | Study failed | [#1384](https://github.com/GenerativeFinance/gefi/pull/1384) |
| #126 | GF-M13 Trade finance documents | partial | none | met | Passed, synthetic | [#1951](https://github.com/GenerativeFinance/gefi/pull/1951), [#1954](https://github.com/GenerativeFinance/gefi/pull/1954) |
| #127 | GF-M14 Cross-border payment router | partial | none | partial | Passed, synthetic | [#1901](https://github.com/GenerativeFinance/gefi/pull/1901) |
| #128 | GF-M15 KYB graph | partial | none | met | Passed, synthetic | [#1210](https://github.com/GenerativeFinance/gefi/pull/1210) |
| #129 | GF-M16 Tax residency | partial | none | partial | No retained study | [#1211](https://github.com/GenerativeFinance/gefi/pull/1211) |
| #138 | GF-M25 Spin-off | met | partial: `spin-off-1_0_0` | met | Passed, synthetic exact reproduction | [#1869](https://github.com/GenerativeFinance/gefi/pull/1869) |
| #139 | GF-M26 Carve-out | met | partial: `carve-out-1_0_0` | met | Passed, synthetic exact reproduction | [#1875](https://github.com/GenerativeFinance/gefi/pull/1875) |
| #140 | GF-M27 Recapitalization | partial | partial: `recapitalization-1_0_0` | met | Passed, synthetic exact reproduction | [#1918](https://github.com/GenerativeFinance/gefi/pull/1918), [#1949](https://github.com/GenerativeFinance/gefi/pull/1949) |
| #141 | GF-M28 Purchase price allocation | partial | none | met | Passed, synthetic exact reproduction | [#1918](https://github.com/GenerativeFinance/gefi/pull/1918) |
| #142 | GF-M29 Growth equity | met | none | met | Passed, synthetic exact reproduction | [#1940](https://github.com/GenerativeFinance/gefi/pull/1940) |
| #143 | GF-M30 IPO | met | none | met | Passed, synthetic exact reproduction | [#1936](https://github.com/GenerativeFinance/gefi/pull/1936) |
| #144 | GF-M31 Startup financial model | met | largely met: `startup-1_0_0` | met | Passed, synthetic exact reproduction | [#1841](https://github.com/GenerativeFinance/gefi/pull/1841) |
| #145 | GF-M32 VC method valuation | met | partial: `vc-valuation-1_0_0` | met | Passed, synthetic exact reproduction | [#1841](https://github.com/GenerativeFinance/gefi/pull/1841), [#1935](https://github.com/GenerativeFinance/gefi/pull/1935) |
| #151 | GF-M39 Fund cash flows | partial | partial: `fund-cash-model-1_0_0` | partial | Two studies passed; no admitted GF-M39 protocol | [#1944](https://github.com/GenerativeFinance/gefi/pull/1944) |

### What remains for each

| Issue | Implementable work nobody has claimed | Exact owner or data blocker |
|---|---|---|
| #113 | Declare the intramonth module after #1859 merges | Owner decisions: G09 precision rule, G10 key format (draft #1369), intramonth payment option and same-day order, retry lineage |
| #114 | None unowned; Session 15 holds #1244 and #1245 | Survey semantics, source authentication, authentic data vintages |
| #115 | Route a version (Session 02) | Covariance, cost and liquidity policy (#1257, #1258); permitted return data |
| #116 | Calibration evaluator | Permitted annotated filings |
| #117 | None found after [#2015](https://github.com/GenerativeFinance/gefi/pull/2015) | ECB retrospective-access policy; real quotes |
| #118 | None found | Licensed voyage data; holdout-port rule |
| #119 | Bounded successor for the missing-value variant, after #1477; interval on default probability | Owner approval of saturation or refusal semantics; lender data |
| #120 | None found | Reviewed LCR and NSFR rule pack; owner approval of the shock combination rule |
| #121 | None found | Servicing data; hazard cap or refusal decision |
| #122 | Declare the identity evaluator and replay 2.0.0 | Vendor data; Session 16 holds replay maturity (#1767) |
| #123 | Escalation wrapper, after #1210 | Permitted transactions with delayed labels (#85); `modelVersion` on blocked output |
| #124 | Declare the review-metric modules | Fresh independent blinded set; qualified analysts |
| #125 | Declare the score and image evaluators | Adjudicated images with rights; `modifiedAt` decision |
| #126 | `proof_required` handling, after checking with the author of #773; new versions of the presentation check and the review: a shipment date in year 9999 crashes both, and the review's schema accepts it; typed refusals for a list or object in place of a field name | Representative document bundles |
| #127 | Declare the payment calendar and route evaluators | Permitted quotes and settled outcomes |
| #128 | Bind screening evidence to a result | Registry ground truth; edge-age policy |
| #129 | Conflicting-residence wrapper, coordinated with #1211 | Approved dated jurisdiction and treaty pack |
| #138 | Statement roll-forward | Approved perimeter; ledger rights |
| #139 | None found | Approved allocation mapping; ledger rights |
| #140 | None found | Covenant definitions |
| #141 | Route a version (Session 02) | Independent accounting, valuation and tax review |
| #142 | Route a version (Session 02) | Owner-approved successor for the break-even return residue (-9.09e-13) |
| #143 | Route a version (Session 02) | None recorded beyond the shared blockers |
| #144 | None found | Whole-customer cohort rounding policy |
| #145 | None found | None recorded beyond the shared blockers |
| #151 | Declare the forecast-error and reconciliation entries | Realized-outcome dataset; GF-M39 admission (Session 02) |

## Cross-model issues

| Issue | Subject | Held by | PR | State | What is missing |
|---|---|---|---|---|---|
| #1244 | GF-M01 input boundary | Session 15 | [#1759](https://github.com/GenerativeFinance/gefi/pull/1759) | Candidate on the PR, not on main | Model-owner decision on survey values; merge |
| #1245 | GF-M01 vintage replay v2 | Session 15 | none | Claimed on `codex/s15/1245-named-vintage-replay` | The session's own delivery and review |
| #1559 | Forecast edits against corrections and actions | unclaimed | none | No criterion met | #1550, #1551, #99, #1264 and #1275, all open and blocked |
| #1563 | Conversion, waterfall and fund performance | Session 04 | none | Synthetic reference slice claimed 23 Dec | The session's own delivery; the fund review screen is not claimed |
| #1564 | Valuation, macro and liquidity checks | Session 04 | none | Synthetic reference cases claimed 22 Dec | Inputs behind E01 (136.672483) are not in the repository; family selection and the MR01 to MR18 mapping |

## Progress ledger

Every pull request listed is open. Heads are as of this record.

| PR | Issue | Head | Delivers |
|---|---|---|---|
| [#1759](https://github.com/GenerativeFinance/gefi/pull/1759) | #114, #1244 | `370abfecd` | Observed-release checks at every nowcast entry point. Merged with main here; authored by Session 15 |
| [#1477](https://github.com/GenerativeFinance/gefi/pull/1477) | #119 | `d0a91089c` | Typed refusal for log-odds overflow |
| [#1384](https://github.com/GenerativeFinance/gefi/pull/1384) | #123, #125 | `b3e3ebd6a` | Point-in-time, unknown-entity and duplicate-image tests |
| [#1211](https://github.com/GenerativeFinance/gefi/pull/1211) | #129 | `eeadce59a` | `tax-residency-1.1.0`: presence outside the declared jurisdictions |
| [#1859](https://github.com/GenerativeFinance/gefi/pull/1859) | #113, #115, #117, #118, #120, #122 | `aec67b5c4` | Six diagnostics written by another session |
| [#1869](https://github.com/GenerativeFinance/gefi/pull/1869) | #138 | `a5bfa19c6` | `spin-off-1.2.0`: separation-date cash shortfall |
| [#1875](https://github.com/GenerativeFinance/gefi/pull/1875) | #139 | `1b1e93825` | `carve-out-1.2.0`: intercompany settlement carried through cash |
| [#1883](https://github.com/GenerativeFinance/gefi/pull/1883) | #124 | `db106c93b` | `tm-explainer-claim-review-1.1.0`: named counterparties |
| [#1888](https://github.com/GenerativeFinance/gefi/pull/1888) | #121 | `cd40958ce` | `mortgage-hazard-1.1.0`: dated rate and house-price path |
| [#1895](https://github.com/GenerativeFinance/gefi/pull/1895) | #122 | `db49c4cd2` | `vendor-risk-1.1.0`: a missing incident feed is a gap |
| [#1901](https://github.com/GenerativeFinance/gefi/pull/1901) | #127 | `86221b237` | Fee-tier route evaluator, and a declaration for the fee-tier router |
| [#1907](https://github.com/GenerativeFinance/gefi/pull/1907) | #114, #116, #118 | `ca97e7cfb` | Evaluators that count each row once |
| [#1915](https://github.com/GenerativeFinance/gefi/pull/1915) | #120 | `77ecae374` | `liquidity-stress-1.1.0`: shocks by declared exposure |
| [#1918](https://github.com/GenerativeFinance/gefi/pull/1918) | #140, #141 | `b4bd3f72f` | Declarations for two existing producers |
| [#1935](https://github.com/GenerativeFinance/gefi/pull/1935) | #145 | `c6b5dcff4` | `vc-valuation-1.1.0`: refuses a multiple on a different basis |
| [#1936](https://github.com/GenerativeFinance/gefi/pull/1936) | #143 | `8bca127f7` | `ipo-holder-ledger-1.0.0`: ownership, sales and lock-ups by holder |
| [#1940](https://github.com/GenerativeFinance/gefi/pull/1940) | #142 | `d4d870454` | `growth-equity-sensitivity-1.0.0`: growth, margin or exit date changed one at a time |
| [#1941](https://github.com/GenerativeFinance/gefi/pull/1941) | #115 | `58e984a42` | `black-litterman-returns-1.0.0`: expected returns from an equilibrium prior and investor views |
| [#1944](https://github.com/GenerativeFinance/gefi/pull/1944) | #151 | `4d2898e64` | Declarations for the fund cash plan, scenario and stress producers |
| [#1949](https://github.com/GenerativeFinance/gefi/pull/1949) | #140 | `7f1f02421` | `recapitalization-before-after-1.0.0`: keeping the old debt against refinancing it |
| [#1951](https://github.com/GenerativeFinance/gefi/pull/1951) | #126 | `140c6e3d1` | `trade-doc-recon-1.0.0`: declaration for the unchanged reconciliation producer |
| [#1954](https://github.com/GenerativeFinance/gefi/pull/1954) | #126 | `67107b967` | `trade-doc-presentation-1.0.0`, `trade-doc-bundle-1.0.0`, `trade-doc-bundle-confidence-1.0.0`: declarations for unchanged producers. Full evaluation suite passes on this branch |
| [#2015](https://github.com/GenerativeFinance/gefi/pull/2015) | #117 | `d43c35c2c` | `yield-curve-forecast-1.0.0`: the expected curve and bands from a published history. Not part of #1970 |

[#1210](https://github.com/GenerativeFinance/gefi/pull/1210) (KYB, fraud and Basel declarations) is held by another session and was not changed here.

### Verification so far

- A scratch merge of ten branches (#1869, #1875, #1883, #1888, #1895, #1901, #1907, #1915, #1918 and #1935): 2,373 quant tests and the nine TypeScript declaration checks pass. Of 2,253 evaluation tests, one errors:
  - `test_gfm73_execution_references`, only when the suite is split into shards. `test_execution_holdout_retained` patches the trainer and then imports `execution_stress` for the first time, which keeps the mock. It passes alone. Importing `execution_stress` at the top of that test would fix it. Not fixed here.
- The financial lane passes on the first seven of those branches merged: 2,362 Python and 76 TypeScript tests.
- #1936 added to that scratch merge: all 2,378 quant tests pass, and 2,257 evaluation tests ran with only the error above.
- #1940, #1941, #1944, #1949 and #1951 added to that merge, with the evaluation suite split into three parts: all 2,397 quant and 2,291 evaluation tests and the nine TypeScript declaration checks pass. The error above did not occur with that split.
- Hosted CI was queued for nearly every PR above. #1384 had three failures from the page-template mapping test that also fails on main; [#1842](https://github.com/GenerativeFinance/gefi/pull/1842) fixed it and is on `main` as `779139b6f`. That commit is now merged into every PR this session opened, where the mapping tests pass locally. The test totals above predate that merge, which changed two lines of one web file. At the owner's request it was also merged into #1384, #1477, #1211, #1759 and #1859. The #1859 branch was far behind `main`; its merged tree passes all 2,321 quant and 2,208 evaluation tests.

### Merge order

**Update, late 23 December:** [#1970](https://github.com/GenerativeFinance/gefi/pull/1970) (`ab0b322c5`) contains 17 of the pull requests above, unchanged, with one regenerated register: #1869, #1875, #1883, #1888, #1895, #1901, #1907, #1915, #1918, #1935, #1936, #1940, #1941, #1944, #1949, #1951 and #1954. Merge it instead of the 17, with **Create a merge commit**. On `main` `f6d2c1396` with #1970, 2,402 quant and 2,331 evaluation tests pass locally.

Heads that moved since the table: #1384 `b582667b7`, #1901 `3bce8bbf7`, #1918 `f7f3cc0a7`, #1944 `127ee57f1`, #1954 `ca700a686`. #1759 conflicts with `main`; Session 15 authored it.

**Update, 24 December:**

- [#1210](https://github.com/GenerativeFinance/gefi/pull/1210) (KYB, fraud and Basel declarations) and [#1841](https://github.com/GenerativeFinance/gefi/pull/1841) are on `main`.
- [#1970](https://github.com/GenerativeFinance/gefi/pull/1970) is now at `fdf45e87d`. It includes [#2005](https://github.com/GenerativeFinance/gefi/pull/2005), in which Session 03 fixed seven of the combined pull requests, and `main` at `a81d26931`. On that head all 2,451 quant and 2,376 evaluation tests pass locally.
- [#1977](https://github.com/GenerativeFinance/gefi/pull/1977) and [#1992](https://github.com/GenerativeFinance/gefi/pull/1992) are also in #1970, although GitHub shows them as open against their first bases.
- [#2015](https://github.com/GenerativeFinance/gefi/pull/2015) is at `b779e373a`.
- #123: the escalation wrapper waited for #1210. Session 03 has opened it as [#2041](https://github.com/GenerativeFinance/gefi/pull/2041).
- #129: [#2002](https://github.com/GenerativeFinance/gefi/pull/2002) holds Session 03's fixes for [#1211](https://github.com/GenerativeFinance/gefi/pull/1211) and should merge into it first.

Overnight Session 03 has since claimed most of the "Implementable work nobody has claimed" column: #116, #122, #124, #125, #126 ([#1977](https://github.com/GenerativeFinance/gefi/pull/1977)), #127, #128, #138 ([#1998](https://github.com/GenerativeFinance/gefi/pull/1998)) and #151. Rows still without a claim there: #113 (waits for #1859), #119 (waits for #1477), #123 (waits for #1210) and #129 (waits for #1211). Read the issue's latest comments before taking any of them.

For the pull requests that stay separate:

Every PR that adds a declaration changes `platform/docs/financial/model-evidence-register.json`. Each one after the first will conflict there. Regenerate the file with the financial lane (`python ci/run.py financial`); do not merge it by hand.

## Blockers shared by many issues

- **Model owners:** none is assigned (#1255). Owner approval is a closure condition for new semantics.
- **Authorized runs (C2):** #114 to #129, #141, #142 and #143 have no version that a project can run. Routing belongs with Session 02.
- **Database suites:** `valuation-runs.test.ts` and `fund-cash-runs.test.ts` never run in hosted CI (#1216).
- **Data:** most retained studies use synthetic data. Permitted data, or permission for the wider use, is missing for the predictive claims listed above.
- **Independent review** is required before closure and has not happened for any PR above.

## To resume

1. Check live claims and PR states; they change daily.
2. Fix legitimate CI failures on the PRs above. Do not rerun or dispatch workflows.
3. Continue with "Implementable work nobody has claimed", claiming on the issue first.
4. Close an issue only when all six criteria have evidence on main and independent review is recorded.
