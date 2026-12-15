# Session 03 model evidence

This page links each Session 03 catalogue model and its experiment to the producers, frozen reference
studies, owner tests and handoff specifications that exist on `main`. It is generated from
`ci/financial-owner-reference-plans.json`, the catalogue and the frozen study files; it records
evidence, not a release decision.

## Status common to every model below

- Catalogue availability stays `planned` and the experiment stays `not_run`. Full-model activation is a
  Session 01 approval through the model registry ([model capabilities](model-capabilities.md)) and is
  outside this record.
- Every producer below is deterministic. Money is posted in exact integer minor units with explicit
  rounding, ratios are exact rationals, IRRs are Decimal-derived, and invalid inputs are controlled
  rejections (`NumericalError` code and field) instead of silent defaults. The one exception to exact
  replay is the Basel IRB risk weight, which uses floating-point normal-distribution functions; its
  archive is compared within the owner test's 1e-12 tolerance. The deposit beta standard error is a
  correctly rounded `math.sqrt` of an exact value and replays exactly. The
  handoff specification for each producer declares its input schema, units, timing, rounding,
  missing-value behaviour and limitations.
- Each frozen study pins hand-derived checks, its input digest and an archived receipt. The financial
  tier replays it ([financial-conformance.mts](../../ci/financial-conformance.mts)) and fails if a
  suite collects nothing. A passing arithmetic check is not evidence of predictive or investment utility.
- FZKML: complete-workload proofs are `unsupported_complete_workload`. Producers that accept
  `requestedAssurance` return `blocked` with `UNSUPPORTED_CAPABILITY` when a proof is required.
- Money context: when a study is bound to an input path, admission requires the result currency and
  minor digits to equal those at that path. `/` means the input root; `model identity` means
  only the model, version and `not_run` status are bound.

- Where a model has a pre-registered experiment ([Session 02](../../evaluation/GFM-EXPERIMENTS.md),
  [Session 03](../../evaluation/GFM-EXPERIMENTS-S03.md)),
  the financial tier freezes its run manifest, plan and attempt and ingests an `ExperimentResult` through
  the #73 contracts; the section below gives that outcome. The catalogue status itself was to be published through #73 (closed 6 December 2026; the list below was not re-checked when this sentence was corrected).

## Acceptance criteria not yet met

For every model below:

- Model-version admission in the registry and catalogue activation (Session 01, #81).
- Shared UI availability and failure states for the model (Session 05).

## GF-M77 IC & Credit Memo Generator ([#189](https://github.com/GenerativeFinance/gefi/issues/189))

Definition `model-ic-credit-memo-generator`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M77.json`](../../evaluation/gfm_protocols/GF-M77.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `credit_memo_facts.credit_memo_facts` | `credit-memo-facts-1.0.0` | `credit-memo-facts-2026-12-04` | 8 / 25 | `/` | `aa01b2d9ddec` / `8d68b3db7235` |

Owner tests: [`test_credit_memo_facts.py`](../../services/quant-engine/tests/test_credit_memo_facts.py).
Specification: [GROUNDING-PRODUCERS](../../services/quant-engine/GROUNDING-PRODUCERS-HANDOFF.md).

## GF-M78 Board & LP Report Generator ([#190](https://github.com/GenerativeFinance/gefi/issues/190))

Definition `model-board-lp-report-generator`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M78.json`](../../evaluation/gfm_protocols/GF-M78.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `lp_report_facts.lp_report_facts` | `lp-report-facts-1.0.0` | `lp-report-facts-2026-12-04` | 6 / 23 | `/performance` | `b43b4dd6eb8e` / `0ebdd37d0a29` |

Owner tests: [`test_lp_report_facts.py`](../../services/quant-engine/tests/test_lp_report_facts.py).
Specification: [GROUNDING-PRODUCERS](../../services/quant-engine/GROUNDING-PRODUCERS-HANDOFF.md).

## GF-M79 Scenario Narrative Engine ([#191](https://github.com/GenerativeFinance/gefi/issues/191))

Definition `model-scenario-narrative-engine`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M79.json`](../../evaluation/gfm_protocols/GF-M79.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `scenario_comparison.scenario_comparison` | `scenario-comparison-1.0.0` | `scenario-comparison-2026-12-04` | 6 / 25 | model identity | `2a872eb00fe8` / `1272619b4f41` |

Owner tests: [`test_scenario_comparison.py`](../../services/quant-engine/tests/test_scenario_comparison.py).
Specification: [GROUNDING-PRODUCERS](../../services/quant-engine/GROUNDING-PRODUCERS-HANDOFF.md).

## GF-M80 Disclosure Drafter ([#192](https://github.com/GenerativeFinance/gefi/issues/192))

Definition `model-disclosure-drafter`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M80.json`](../../evaluation/gfm_protocols/GF-M80.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `disclosure_facts.disclosure_facts` | `disclosure-facts-1.0.0` | `disclosure-facts-2026-12-04` | 5 / 24 | `/` | `59112f5fe889` / `9b5cfdf5fff8` |

Owner tests: [`test_disclosure_facts.py`](../../services/quant-engine/tests/test_disclosure_facts.py).
Specification: [GROUNDING-PRODUCERS](../../services/quant-engine/GROUNDING-PRODUCERS-HANDOFF.md).

## GF-M81 CECL / IFRS 9 ECL Engine ([#193](https://github.com/GenerativeFinance/gefi/issues/193))

Definition `model-cecl-ifrs9-ecl-engine`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M81.json`](../../evaluation/gfm_protocols/GF-M81.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `ecl.ecl` | `ecl-1.0.0` | `ecl-2026-12-04` | 8 / 25 | `/` | `52d5aa18e15d` / `85e01f9e24e4` |

Owner tests: [`test_ecl.py`](../../services/quant-engine/tests/test_ecl.py).
Specification: [BANKING-BOOK](../../services/quant-engine/BANKING-BOOK-HANDOFF.md).

## GF-M82 IRRBB / ALM Modeler ([#194](https://github.com/GenerativeFinance/gefi/issues/194))

Definition `model-irrbb-alm-modeler`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M82.json`](../../evaluation/gfm_protocols/GF-M82.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `irrbb.irrbb` | `irrbb-1.0.0` | `irrbb-2026-12-04` | 6 / 22 | `/` | `81adacb2af09` / `73539b833f3d` |

Owner tests: [`test_irrbb.py`](../../services/quant-engine/tests/test_irrbb.py).
Specification: [BANKING-BOOK](../../services/quant-engine/BANKING-BOOK-HANDOFF.md).

## GF-M83 Deposit Behavior Model ([#195](https://github.com/GenerativeFinance/gefi/issues/195))

Definition `model-deposit-behavior-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M83.json`](../../evaluation/gfm_protocols/GF-M83.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `deposit_behavior.deposit_behavior` | `deposit-behavior-1.0.0` | `deposit-behavior-2026-12-04` | 7 / 23 | `/` | `ccf4aaf7fd7c` / `26d3014a9df0` |

Owner tests: [`test_deposit_behavior.py`](../../services/quant-engine/tests/test_deposit_behavior.py).
Specification: [BANKING-BOOK](../../services/quant-engine/BANKING-BOOK-HANDOFF.md).

## GF-M84 Basel RWA & Capital Calculator ([#196](https://github.com/GenerativeFinance/gefi/issues/196))

Definition `model-basel-rwa-capital-calculator`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M84.json`](../../evaluation/gfm_protocols/GF-M84.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `basel_rwa.basel_rwa` | `basel-rwa-1.0.0` | `basel-rwa-2026-12-04` | 8 / 25 | `/` | `288b9ea7720b` / `ebcdd269d400` |

Owner tests: [`test_basel_rwa.py`](../../services/quant-engine/tests/test_basel_rwa.py).
Specification: [BANKING-BOOK](../../services/quant-engine/BANKING-BOOK-HANDOFF.md).

## GF-M17 Regulatory Change Summariser ([#130](https://github.com/GenerativeFinance/gefi/issues/130))

Definition `model-regulatory-change-summariser`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M17.json`](../../evaluation/gfm_protocols/GF-M17.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `regulatory_change.regulatory_change` | `regulatory-change-1.0.0` | `regulatory-change-2026-12-04` | 8 / 23 | model identity | `6db864917b2c` / `a738a3201db4` |

Owner tests: [`test_regulatory_change.py`](../../services/quant-engine/tests/test_regulatory_change.py).
Specification: [REGULATORY-ESG](../../services/quant-engine/REGULATORY-ESG-HANDOFF.md).

## GF-M18 ESG Materiality Scorer ([#131](https://github.com/GenerativeFinance/gefi/issues/131))

Definition `model-esg-materiality-scorer`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M18.json`](../../evaluation/gfm_protocols/GF-M18.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `esg_materiality.esg_materiality` | `esg-materiality-1.0.0` | `esg-materiality-2026-12-04` | 8 / 25 | model identity | `0d4a33e6529f` / `35db8622e68a` |

Owner tests: [`test_esg_materiality.py`](../../services/quant-engine/tests/test_esg_materiality.py).
Specification: [REGULATORY-ESG](../../services/quant-engine/REGULATORY-ESG-HANDOFF.md).

## GF-M21 Merger Model ([#134](https://github.com/GenerativeFinance/gefi/issues/134))

Definition `model-merger-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M21.json`](../../evaluation/gfm_protocols/GF-M21.json), admitted `ExperimentResult` **passed** (Session 02, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `merger.merger` | `merger-1.0.0` | `merger-2026-12-04` (Session 02) | 9 / 45 | `/` | `8273628b220f` / `5c7958c121fd` |
| `merger_forecast.merger_forecast` | `merger-forecast-1.0.0` | `merger-forecast-2026-12-04` | 7 / 24 | `/transaction` | `c7959f784903` / `abf7566747dd` |
| `merger_accrual.merger_accrual_forecast` | `merger-accrual-1.0.0` | `merger-accrual-2026-12-04` | 7 / 22 | model identity | `90b67c4fcf8d` / `b36a60b8bc3a` |

Notes: `merger-accrual-2026-12-04`: the borrowing-contract blocked outcome reports no root currency, so the study binds model identity.

Owner tests: [`test_merger.py`](../../services/quant-engine/tests/test_merger.py), [`test_merger_accrual.py`](../../services/quant-engine/tests/test_merger_accrual.py), [`test_merger_forecast.py`](../../services/quant-engine/tests/test_merger_forecast.py).
Specification: [MERGER](../../services/quant-engine/MERGER-HANDOFF.md), [MERGER-ACCRUAL](../../services/quant-engine/MERGER-ACCRUAL-HANDOFF.md), [MERGER-FORECAST](../../services/quant-engine/MERGER-FORECAST-HANDOFF.md).

## GF-M22 Accretion / Dilution ([#135](https://github.com/GenerativeFinance/gefi/issues/135))

Definition `model-accretion-dilution`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M22.json`](../../evaluation/gfm_protocols/GF-M22.json), admitted `ExperimentResult` **passed** (Session 02, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `accretion_dilution.accretion_dilution` | `accretion-dilution-1.0.0` | `accretion-dilution-2026-12-04` (Session 02) | 8 / 33 | `/transaction` | `ab40f2902a1c` / `9f43dd57f1bc` |
| `accretion_forecast.accretion_dilution_forecast` | `accretion-forecast-1.0.0` | `accretion-forecast-2026-12-04` | 7 / 22 | `/forecast/transaction` | `444d803ea1c0` / `8102e8a0c15a` |
| `accretion_dated.accretion_dilution_dated_forecast` | `accretion-dated-shares-1.0.0` | `accretion-dated-2026-12-04` | 6 / 23 | `/forecast/transaction` | `0b093bcbfb6b` / `0b8e343cd48b` |
| `accretion_forecast.accretion_dilution_sensitivity` | `accretion-sensitivity-1.0.0` | `accretion-sensitivity-2026-12-04` | 6 / 25 | `/baseForecast/transaction` | `198f6315b306` / `311224cdef8b` |
| `accretion_dated.accretion_dilution_dated_sensitivity` | `accretion-dated-sensitivity-1.0.0` | `accretion-dated-sensitivity-2026-12-04` | 6 / 24 | `/sensitivity/baseForecast/transaction` | `32068a060be5` / `061954e5e73c` |

Owner tests: [`test_accretion_dated.py`](../../services/quant-engine/tests/test_accretion_dated.py), [`test_accretion_dilution.py`](../../services/quant-engine/tests/test_accretion_dilution.py), [`test_accretion_forecast.py`](../../services/quant-engine/tests/test_accretion_forecast.py), [`test_partial_period_oracle.py`](../../services/quant-engine/tests/test_partial_period_oracle.py), [`test_transaction_oracle.py`](../../services/quant-engine/tests/test_transaction_oracle.py).
Specification: [ACCRETION-DILUTION](../../services/quant-engine/ACCRETION-DILUTION-HANDOFF.md), [ACCRETION-FORECAST](../../services/quant-engine/ACCRETION-FORECAST-HANDOFF.md), [PARTIAL-PERIOD-REFERENCE](../../services/quant-engine/PARTIAL-PERIOD-REFERENCE-HANDOFF.md).

## GF-M25 Spin-Off Model ([#138](https://github.com/GenerativeFinance/gefi/issues/138))

Definition `model-spin-off-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M25.json`](../../evaluation/gfm_protocols/GF-M25.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `spin_off.spin_off` | `spin-off-1.0.0` | `spin-off-2026-12-04` | 6 / 24 | `/` | `9feec00b0160` / `1b8cbdf28267` |

Owner tests: [`test_spin_off.py`](../../services/quant-engine/tests/test_spin_off.py).
Specification: [SPIN-OFF](../../services/quant-engine/SPIN-OFF-HANDOFF.md).

## GF-M26 Carve-Out Model ([#139](https://github.com/GenerativeFinance/gefi/issues/139))

Definition `model-carve-out-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M26.json`](../../evaluation/gfm_protocols/GF-M26.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `carve_out.carve_out` | `carve-out-1.0.0` | `carve-out-2026-12-04` | 7 / 22 | `/separation` | `db3a6c862443` / `3468f2af3668` |

Owner tests: [`test_carve_out.py`](../../services/quant-engine/tests/test_carve_out.py).
Specification: [CARVE-OUT](../../services/quant-engine/CARVE-OUT-HANDOFF.md).

## GF-M27 Recapitalization ([#140](https://github.com/GenerativeFinance/gefi/issues/140))

Definition `model-recapitalization-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M27.json`](../../evaluation/gfm_protocols/GF-M27.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `recapitalization.recapitalization` | `recapitalization-1.0.0` | `recapitalization-2026-12-04` | 6 / 23 | `/` | `00292a04c1e5` / `0c391d858286` |

Owner tests: [`test_recapitalization.py`](../../services/quant-engine/tests/test_recapitalization.py).
Specification: [RECAPITALIZATION](../../services/quant-engine/RECAPITALIZATION-HANDOFF.md).

## GF-M28 Purchase Price Allocation ([#141](https://github.com/GenerativeFinance/gefi/issues/141))

Definition `model-purchase-price-allocation`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M28.json`](../../evaluation/gfm_protocols/GF-M28.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `purchase_allocation.purchase_allocation` | `purchase-allocation-1.0.0` | `purchase-allocation-2026-12-04` | 7 / 24 | `/` | `b2ceb8ad6826` / `780e9af1c659` |
| `purchase_allocation_stepup.purchase_allocation_stepup` | `purchase-allocation-stepup-1.0.0` | `purchase-allocation-stepup-2026-12-04` | 7 / 23 | `/allocation` | `edc661cc4e72` / `913838460e35` |
| `purchase_journals.purchase_accounting_journals` | `purchase-policy-journals-1.0.0` | `purchase-journals-2026-12-04` | 8 / 24 | `/stepup/allocation` | `d730592b8a93` / `fde0a6559c06` |

Owner tests: [`test_purchase_allocation.py`](../../services/quant-engine/tests/test_purchase_allocation.py), [`test_purchase_allocation_stepup.py`](../../services/quant-engine/tests/test_purchase_allocation_stepup.py), [`test_purchase_journals.py`](../../services/quant-engine/tests/test_purchase_journals.py).
Specification: [PURCHASE-ALLOCATION](../../services/quant-engine/PURCHASE-ALLOCATION-HANDOFF.md), [PURCHASE-JOURNALS](../../services/quant-engine/PURCHASE-JOURNALS-HANDOFF.md), [PURCHASE-STEPUP](../../services/quant-engine/PURCHASE-STEPUP-HANDOFF.md).

## GF-M29 Growth Equity Model ([#142](https://github.com/GenerativeFinance/gefi/issues/142))

Definition `model-growth-equity-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M29.json`](../../evaluation/gfm_protocols/GF-M29.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `growth_equity.growth_equity` | `growth-equity-1.0.0` | `growth-equity-2026-12-04` | 7 / 25 | `/` | `7433a86833a0` / `85db4a954cf3` |

Owner tests: [`test_growth_equity.py`](../../services/quant-engine/tests/test_growth_equity.py).
Specification: [GROWTH-EQUITY](../../services/quant-engine/GROWTH-EQUITY-HANDOFF.md).

## GF-M30 IPO Model ([#143](https://github.com/GenerativeFinance/gefi/issues/143))

Definition `model-ipo-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M30.json`](../../evaluation/gfm_protocols/GF-M30.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `ipo.ipo` | `ipo-1.0.0` | `ipo-2026-12-04` | 7 / 22 | `/` | `f5e6e7c96b22` / `6bc3266c0dcc` |

Owner tests: [`test_ipo.py`](../../services/quant-engine/tests/test_ipo.py).
Specification: [IPO](../../services/quant-engine/IPO-HANDOFF.md).

## GF-M31 Startup Financial Model ([#144](https://github.com/GenerativeFinance/gefi/issues/144))

Definition `model-startup-financial-model`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M31.json`](../../evaluation/gfm_protocols/GF-M31.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `startup.startup_model` | `startup-1.0.0` | `startup-2026-12-04` | 6 / 19 | `/` | `75453c834d37` / `96d884bcbc89` |
| `financed_startup.financed_startup_model` | `financed-startup-1.0.0` | `financed-startup-2026-12-04` | 6 / 24 | `/operating` | `2e95e1620f12` / `875d118e3344` |

Owner tests: [`test_financed_startup.py`](../../services/quant-engine/tests/test_financed_startup.py), [`test_startup.py`](../../services/quant-engine/tests/test_startup.py).
Specification: [FINANCED-STARTUP](../../services/quant-engine/FINANCED-STARTUP-HANDOFF.md), [STARTUP](../../services/quant-engine/STARTUP-HANDOFF.md).

## GF-M32 VC Method Valuation ([#145](https://github.com/GenerativeFinance/gefi/issues/145))

Definition `model-vc-method-valuation`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M32.json`](../../evaluation/gfm_protocols/GF-M32.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `vc_valuation.vc_valuation` | `vc-valuation-1.0.0` | `vc-valuation-2026-12-04` | 7 / 24 | `/` | `b55dc831329a` / `b0d8acee3690` |

Owner tests: [`test_vc_valuation.py`](../../services/quant-engine/tests/test_vc_valuation.py).
Specification: [VC-VALUATION](../../services/quant-engine/VC-VALUATION-HANDOFF.md).

## GF-M38 Startup Runway Tracker ([#113](https://github.com/GenerativeFinance/gefi/issues/113))

Definition `model-startup-runway-tracker`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M38.json`](../../evaluation/gfm_protocols/GF-M38.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `runway.plan_runway` | `runway-1.0.0` | `runway-2026-12-04` | 7 / 24 | model identity | `198349abcfb1` / `212c28d01fde` |

Owner tests: [`test_runway.py`](../../services/quant-engine/tests/test_runway.py).
Specification: [SESSION03-EXTENDED-QUEUE](../../services/quant-engine/SESSION03-EXTENDED-QUEUE-HANDOFF.md).

## GF-M42 Project Finance Modeler ([#154](https://github.com/GenerativeFinance/gefi/issues/154))

Definition `model-project-finance-modeler`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M42.json`](../../evaluation/gfm_protocols/GF-M42.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `project_finance.project_finance` | `project-finance-1.0.0` | `project-finance-2026-12-04` | 7 / 24 | `/` | `98bc9190a423` / `abd08bd08755` |

Owner tests: [`test_m42_project_finance_sensitivity.py`](../../services/quant-engine/tests/test_m42_project_finance_sensitivity.py), [`test_project_finance.py`](../../services/quant-engine/tests/test_project_finance.py).
Specification: [PROJECT-FINANCE](../../services/quant-engine/PROJECT-FINANCE-HANDOFF.md).

## GF-M43 Infrastructure Investment Modeler ([#155](https://github.com/GenerativeFinance/gefi/issues/155))

Definition `model-infrastructure-investment-modeler`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M43.json`](../../evaluation/gfm_protocols/GF-M43.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `infrastructure.infrastructure` | `infrastructure-1.0.0` | `infrastructure-2026-12-04` | 7 / 23 | `/project` | `c8278d37a0ce` / `5ab348bcee39` |

Owner tests: [`test_infrastructure.py`](../../services/quant-engine/tests/test_infrastructure.py), [`test_m43_tariff_escalation.py`](../../services/quant-engine/tests/test_m43_tariff_escalation.py).
Specification: [INFRASTRUCTURE](../../services/quant-engine/INFRASTRUCTURE-HANDOFF.md).

## GF-M44 Renewable Project Modeler ([#156](https://github.com/GenerativeFinance/gefi/issues/156))

Definition `model-renewable-project-modeler`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M44.json`](../../evaluation/gfm_protocols/GF-M44.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `renewable.renewable` | `renewable-1.0.0` | `renewable-2026-12-04` | 6 / 25 | `/project` | `0f03669a7af4` / `419c9701313a` |

Owner tests: [`test_renewable.py`](../../services/quant-engine/tests/test_renewable.py).
Specification: [RENEWABLE](../../services/quant-engine/RENEWABLE-HANDOFF.md).

## GF-M45 RE Development Modeler ([#157](https://github.com/GenerativeFinance/gefi/issues/157))

Definition `model-re-development-modeler`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M45.json`](../../evaluation/gfm_protocols/GF-M45.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `re_development.re_development` | `re-development-1.0.0` | `re-development-2026-12-04` | 7 / 25 | `/debt` | `e9d5e234671a` / `2a3b5454308a` |

Owner tests: [`test_re_development.py`](../../services/quant-engine/tests/test_re_development.py).
Specification: [RE-DEVELOPMENT](../../services/quant-engine/RE-DEVELOPMENT-HANDOFF.md).

## GF-M46 RE Acquisition Underwriter ([#158](https://github.com/GenerativeFinance/gefi/issues/158))

Definition `model-re-acquisition-underwriter`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M46.json`](../../evaluation/gfm_protocols/GF-M46.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `real_estate.underwrite_acquisition` | `re-underwriting-1.0.0` | `real-estate-2026-12-04` | 7 / 25 | `/` | `be86cce4ff62` / `8b5bfbfe2f91` |

Owner tests: [`test_real_estate.py`](../../services/quant-engine/tests/test_real_estate.py).
Specification: [REAL-ESTATE](../../services/quant-engine/REAL-ESTATE-HANDOFF.md).

## GF-M47 Lease vs. Buy Analyzer ([#159](https://github.com/GenerativeFinance/gefi/issues/159))

Definition `model-lease-vs-buy-analyzer`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M47.json`](../../evaluation/gfm_protocols/GF-M47.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `lease_buy.lease_vs_buy` | `lease-buy-1.0.0` | `lease-buy-2026-12-04` | 6 / 21 | `/` | `a7e96916739e` / `6efa5ad8a568` |

Owner tests: [`test_lease_buy.py`](../../services/quant-engine/tests/test_lease_buy.py).
Specification: [LEASE-BUY](../../services/quant-engine/LEASE-BUY-HANDOFF.md).

## GF-M48 Debt Schedule Engine ([#160](https://github.com/GenerativeFinance/gefi/issues/160))

Definition `model-debt-schedule-engine`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M48.json`](../../evaluation/gfm_protocols/GF-M48.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `debt.debt_schedule` | `debt-1.0.0` | `debt-2026-12-04` | 7 / 25 | `/` | `1719bfd05066` / `f4f6fc14609f` |

Owner tests: [`test_debt.py`](../../services/quant-engine/tests/test_debt.py).
Specification: [DEBT](../../services/quant-engine/DEBT-HANDOFF.md).

## GF-M49 Working Capital Forecaster ([#161](https://github.com/GenerativeFinance/gefi/issues/161))

Definition `model-working-capital-forecaster`; catalogue `planned`, catalogue experiment status `not_run`.

Registered experiment: protocol [`evaluation/gfm_protocols/GF-M49.json`](../../evaluation/gfm_protocols/GF-M49.json), admitted `ExperimentResult` **passed** (Session 03, [GF-M experiments](../../evaluation/GFM-EXPERIMENTS-S03.md)).

| Producer | Version | Study | Cases / checks | Money context | Inputs / receipt sha256 |
|---|---|---|---|---|---|
| `working_capital.working_capital_period` | `working-capital-1.0.0` | `working-capital-2026-12-04` | 6 / 23 | `/` | `a6d5bca7f463` / `9cff26d8131f` |
| `working_capital.forecast_working_capital` | `working-capital-1.0.0` | `working-capital-forecast-2026-12-04` | 6 / 24 | model identity | `6a2c0bd7d8b2` / `42b92d415338` |

Notes: `working-capital-forecast-2026-12-04`: the forecast reports currency and minor digits per period, not at its root, so the study binds model identity.

Owner tests: [`test_working_capital.py`](../../services/quant-engine/tests/test_working_capital.py).
Specification: [SESSION03-EXTENDED-QUEUE](../../services/quant-engine/SESSION03-EXTENDED-QUEUE-HANDOFF.md).
