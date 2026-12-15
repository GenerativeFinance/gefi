# Project Finance Modeler: dated result validation

Refs [#154](https://github.com/GenerativeFinance/gefi/issues/154). The additive research reader `evaluation/project_finance_result_readback.py` traces existing `project-finance-1.0.0` results against independently supplied configuration. It reuses the independent arithmetic measurements admitted with [#407](https://github.com/GenerativeFinance/gefi/pull/407). It does not execute or replace the producer, independently reprice every interest term, authorize a run or approve lender covenants. The joint stress sampler and its owner's work are unchanged.

## Worked sculpted schedule

All inputs and amounts in this document are **public synthetic USD minor units**. CFADS is revenue less cash opex, tax, working-capital increase and maintenance capex. Construction capex and sponsor equity are outside CFADS. The accepted case has a 600 loan at 10% ACT/365F, a 50 reserve target and explicitly supplied principal repayments of 160 and 440. Repayments are not automatically optimized.

| Period end | CFADS | Construction capex | Sponsor equity at start | Draw | Interest paid | Principal paid | Sponsor distribution | Closing cash/reserve | Closing principal |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2027-01-01 | 0 | 1,000 | 510 | 600 | 60 | 0 | 0 | 50 / 50 | 600 |
| 2028-01-01 | 275 | 0 | 0 | 0 | 60 | 160 | 55 | 50 / 50 | 440 |
| 2028-12-31 | 605 | 0 | 0 | 0 | 44 | 440 | 121 | 50 / 50 | 0 |

Construction cash: `0 - 1000 + 510 + 600 - 60 = 50`. First operating CFADS is `500 - 150 - 50 - 15 - 10 = 275`; second is `800 - 150 - 50 + 15 - 10 = 605`. Cash rolls forward as `50 + 275 - 60 - 160 - 55 = 50`, then `50 + 605 - 44 - 440 - 121 = 50`. Shares of project economics and sponsor investment are not conflated: project cash is CFADS less construction capex; sponsor cash is explicit equity outflow plus permitted distributions.

Due service is 220 then 484. Both DSCRs are `5/4`, as are the operating portfolio LLCRs at the supplied 10% loan discount rate. The covered principal is 600 then 440 **before** payment; using closing principal would misstate coverage. Threshold equality passes a defined finite ratio. Construction is not covenant-tested.

The reserve is a designation **within** cash, not another asset added to it. Net changes between period boundaries are reported; gross intraperiod reserve draws/refills or liquidity are not established. Closing reserve 50 is not assumed distributed or liquidated at the horizon.

## Exhaustion, default and the horizon

The existing `rampup-breach-reserve-draw` fixture opens its first operating period with cash/reserve 10. CFADS 30 pays principal 40, leaving cash/reserve 0: unpaid service is **0**, reserve deficit **10**, and reported funding shortfall **10**. The next period's CFADS 60 pays principal 40, refills reserve 10 and distributes 10. A reserve-only deficit must not be described as an unpaid lender payment.

In `construction-delay-default-block`, opening cash 10 pays only 10 of principal 40 due. The reported shortfall **40 = unpaid principal 30 + reserve deficit 10**. The path stops on **2028-01-01**, retaining debt 70 and one unexecuted period. Its requested horizon is 2028-12-31, so the reader returns `remainingPrincipalAtObservedEndMinor: "70"` and `remainingPrincipalAtHorizonMinor: null`. It does not invent subsequent repayment or recovery. Both IRRs remain unavailable for the stopped path.

The original registered one-period-delay grid similarly stops early, retaining principal 600, unpaid mandatory service 170 and reserve deficit 50 (shortfall 220). This is observed debt at the stop, not measured horizon debt. When a path actually reaches its horizon, that date's remaining principal is reported separately from any unpaid fees/interest. `computed` alone does not assert that a debt tail is zero or that the project is acceptable.

## Undefined coverage and an outstanding policy gap

The original zero-service/no-debt grid returns undefined DSCR and LLCR, no numeric values, no minimum-operation DSCR, and `not_applicable_no_debt`. It is neither a zero ratio nor a covenant pass. Each readback ratio has a nullable `value`, the source status/reason, its supplied threshold, and an explicit assessment. Undefined/unavailable coverage never receives `meets_declared_minimum`.

The new hand-defined zero-interest grace control leaves principal 600 drawn while no interest or principal is due in the first operating period. The unchanged kernel returns **undefined DSCR but aggregate `compliant_with_declared_definitions`**, because its legacy rule tests only finite ratios and LLCR is finite. The readback retains that exact raw `kernelCovenantStatus`, assesses DSCR and combined coverage as **unavailable**, emits `legacy_undefined_coverage_compliance`, and sets **`reviewReadiness: blocked_policy_review`**. It never turns the missing ratio into a green assessment.

This exposes a remaining activation gate, not a retroactive change to the admitted experiment: the finance/API owner must approve explicit zero-service/grace-period covenant applicability, distribution eligibility and their versioned producer/contract semantics. The reader does not change funding or distribution decisions. The control deliberately permits no grace-period distribution; it supplies no authority for one. At maturity the producer requires principal 600, giving DSCR `605/600 = 121/120 < 1.2`, a breach, closing cash 390 and no distribution. Keeping the raw legacy label separate is necessary until the approved service and UI consume a complete coverage policy.

## Frozen evidence and executed checks

The [plan](../../evaluation/protocols/gfm42-project-finance-readback-v1.json) and [complete inputs](../../evaluation/fixtures/gfm42-project-finance-readback-v1-inputs.json) were committed at `81e15256` before implementation/scoring. Population: the accepted seven cases, their six registered grid points, two existing exhaustion/default fixtures and one hand-defined grace control. This is deterministic conformance, with no fitted model, new statistical holdout or market-performance claim. Original studies, protocol, measurement and producer bytes are pinned and unchanged.

The [retained attempt](../../evaluation/results/gfm42-project-finance-readback/attempt-1.json) binds source **`8f6eb6a3d916ab0b2f693422a5f8a4a918109d29`**, the plan, input, reader, test and recorder bytes, Python/environment, complete results and dated readbacks, mutations, original experiment and test logs.

| Frozen criterion | Actual | Threshold |
| --- | ---: | ---: |
| Accepted numerical paths | 14 paths, 40 period rows | 14 |
| Original input rejections | 2 cases | 2 |
| Hand-reference mismatches | 0 checks | 0 |
| Accepted corrupted results | 0 of 14 controls | 0 |
| Changed original complete receipt observations | 0 fields | 0 |

The fourteen paths produce 958 readback checks. The grace policy warning remains present despite passing numerical conformance; numerical validity and review readiness are separate. Controls reject changed CFADS/cash/principal, double-counted reserve, erased deficits/arrears/tail, changed dates/currency/version, truncated periods, false completion and undefined coverage coerced to zero/compliance. Malformed, nonfinite and oversized results return no publishable trace. Inputs/results remain unmodified, and reading cannot call the producer.

Actual focused outcomes: **10 reader tests + 5 registered project-group tests + 9 existing core/sensitivity tests = 24 passed, 0 skipped**. The existing canonical `run_python_suite` collector separately collected/passed all **10** new methods, 0 skipped; shared CI was not edited. Hosted checks are reported separately on the PR.

The accepted `project-finance-2026-12-04` receipt reproduces its complete seven cases/24 checks exactly. GF-M42 replays **passed**, seven cases/13 executions, with zero CFADS, principal and cash residuals, zero coverage/reserve violations and zero reexecution mismatches. Its scope and limitations remain those of the [original registered evidence](../../evaluation/GFM-EXPERIMENTS-S03.md#gf-m42-project-finance-modeler-154-passed).

Python 3.12.14 on macOS arm64 observed 1.691362 seconds recorder wall time and peak parent RSS 35,880,960 bytes. Child RSS and monetary cost are unavailable. These are observations, not enforced OS resource limits. No empirical pricing, forecast or financing outcome was measured.

| Artifact | SHA-256 |
| --- | --- |
| Frozen plan | `2d4aee3be173819441aa212c2d49c47cf29274f0acea639ea16f01fef03865e2` |
| Frozen inputs | `ae254e617bd42efe2ed5c4890cb6a52780df012a43b2ce89258723ccc9b35fa9` |
| Retained attempt | `f11768a89a08fd16d7bc886fb97a41077681e90ab52538f139b7f89bd7e0f1ff` |

The three files above were renamed without changing a byte, so study discovery (`ci/registered-studies.mts`) reports this readback under GF-M42 with its one retained attempt. The plan and attempt were first committed as `evaluation/protocols/project-finance-readback-v1.json` and `evaluation/results/project-finance-readback/v1-attempt-1.json`, and the inputs as `evaluation/protocols/project-finance-readback-v1-inputs.json`; the inputs now sit in `evaluation/fixtures/` because every JSON file in `evaluation/protocols/` is read as a protocol. The plan's `population.path` and the attempt's `artifacts` keys still name the original paths. The digests in the table are unchanged, and the reader test checks the relocated plan and inputs against the digests the attempt recorded. The attempt records no top-level `protocolSha256`, so discovery reports its protocol binding as unrecorded. The reader, test and recorder digests in the attempt are those of source `8f6eb6a3`; the test has since changed to follow the renamed files and gained that one check, so it now collects 11 methods.

## Reproduction and owner handoff

From `platform`, Python 3.12 (the actual host interpreter was `/private/tmp/gefi-s04-model-validation/bin/python`):

```sh
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_project_finance_result_readback.py -v
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm_s03_project.py -v
(cd services/quant-engine && PYTHONPATH=.:tests python -m unittest -v test_project_finance test_m42_project_finance_sensitivity)
PYTHONPATH=evaluation python evaluation/record_project_finance_readback.py --output /tmp/project-finance-readback-new.json
```

The recorder requires a clean committed checkout and a new output path; it refuses to replace an attempt. Compare pinned financial observations rather than wall/RSS/environment fields. The normal collector can run from the repository root with `PYTHONPATH=platform/ci`, importing `run` and calling `run.run_python_suite(run.ROOT/'evaluation/tests', 'test_project_finance_result_readback.py')`.

Issue #154 remains open. The numerical collected-check criterion is supported; all six issue criteria are not complete. Standalone model declaration/input/output schemas and approved policies, authorized tenant/configuration/model/dataset bindings, service activation and artifact provenance, shared attempt-envelope admission and retained retries, and shared review/export availability remain required (when written, tracked in #81/#73/#67, which closed on 6-7 December 2026; whether their merged contracts meet these items has not been re-checked; and API/UI owners). The reader is model-local research evidence, not a competing shared result system. Its expected inputs must be independently authorized before service use.

The existing adapter handoff also retains the separate negative-cash/capex-overrun policy review. Lender-specific covenants, default/recovery terms, intraperiod liquidity and permitted dated project data need approval/evidence before production financing claims. The joint stress sampler's dependence assumptions and validation remain with its current owner. This slice neither duplicates that work nor closes #154.
