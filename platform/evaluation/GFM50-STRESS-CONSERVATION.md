# GF-M50 stress conservation and payment-priority study (#162): final attempt 1

**Status: passed.** Every registered criterion passed.

**Scope.** The result describes the declared deal process `gfm50-stress-deals-1.0.0`: seed 162, 240 deals, half `sequential_pay_oc_ic_turbo_v1` and half `pro_rata_until_trigger_v1`. It covers two scenarios:
- **base:** the pool as drawn;
- **severe:** the declared joint shock, with default rate ×4, prepayment rate ×0.5 and recovery 25%.

The study makes no claim about credit risk, pricing or any real deal. The severe scenario is declared by the caller; it is not estimated and not historical. The producer `gefi_quant.securitization` (`securitization-1.1.0`) was not modified. Proof remains `blocked`/`UNSUPPORTED_CAPABILITY`.

## Identity

| Item | Value |
|---|---|
| Protocol | `protocols/gfm50-stress-conservation-v1.json`, id `gfm50-stress-conservation` v1, experiment `GF-M50-SC` |
| Protocol file sha256 | `869c0f97b490a35c752a0930db425328c672216a1be3ca8fc10fe6bff51a6230` |
| Protocol digest (in result) | `8f692b3da06c2ca5cebe960229c75d3aeadbdb6248fa557cf17e48a3ddf126c8` |
| Registered | commit `a5db00f5`, before the final stage. It changes only `registration` and `registeredAt`. |
| Deal set digest | `50231f2d45bffa25c8e4002cd56ef3b3cde583f7c95deff995353f09debb72d9` |
| Producer views sha256 = reference sha256 | `93a4cec577d23bd7eb5f6e8e3e60450ec1da4191479f8689cf3e739890890da4` (identical) |
| `final-attempt-1.json` sha256 | `6910c26d84f28818923c69815ce4ecffaa463b0b6f37dec4bb604ab1378915f4` (source `a5db00f5`, clean tree) |

Reproduce (about 8 s, 245 MB; this appends an attempt):

```bash
cd platform/evaluation && PYTHONPATH=../services/quant-engine python3 securitization_stress_experiment.py --stage final
```

Calling `run(protocol, "final")` in-process on the same commit reproduces the same artifact and deal digests.

## Independent expected values

`securitization_reference.py` was written from `SECURITIZATION-HANDOFF.md` and the protocol.
- It does not import `gefi_quant`.
- It uses exact `Fraction` arithmetic, with its own half-even rounding and its own largest-remainder apportionment (ties by tranche id).
- Before it was used here, it reproduced every stated value of Session 08's four hand-reconciled deals (`tests/securitization-fixtures.json`) from their explicit pool schedules. These include the OC breach with turbo, the reserve draw, total loss with reimbursement, and the pro-rata to cumulative-loss lock. See `tests/test_securitization_stress_experiment.py`.

## Results

| Criterion | Value | Denominator |
|---|---|---|
| Completeness (no missing output) | 0 | 720 model and stress calls |
| Cash conservation, per date and over the deal life | 0 violations | 31,178 dates + 480 lives |
| Pool identity and roll-forward | 0 | 31,178 dates |
| Payment priority (10 checks) | 0 | 311,780 date-checks |
| Exact agreement with the reference (tolerance 0 minor units) | 0 mismatches | 1,763,236 values |
| `stress_securitization` = `model_securitization` on the shocked pool = reference | 0 | 480 deal-scenarios |
| Undetected canaries | 0 of 10 | 10 |
| Severe deals with a failed test | 94.6% (227 of 240) | threshold ≥ 10% |

The 10 priority checks are:
- interest by priority;
- zero junior interest under diversion;
- sequential principal;
- pro-rata shares within one minor unit;
- the permanent lock after the first failed test;
- arrears by priority;
- reimbursement by priority;
- junior-first write-down;
- residual only after arrears and reimbursements;
- reserve within [0, target] with no deposit on a diverted date.

### Descriptive (not criteria)

| | base | severe |
|---|---|---|
| Deals with a failed test, sequential / pro-rata | 61 / 71 of 120 | 112 / 115 of 120 |
| Senior principal shortfall: tranches with loss; shortfall as a share of opening | 89 of 240; 8.7% | 140 of 240; 13.4% |
| Mezzanine principal shortfall | 147 of 258; 30.1% | 229 of 258; 64.8% |
| Most-junior principal shortfall | 178 of 240; 37.3% | 225 of 240; 81.2% |

- The declared pool process is lossy even in base: default rates up to 1% per period over up to 120 periods. Seniors lose in base too.
- In 39 deals the severe scenario lowers some tranche's principal shortfall. Lower prepayment and earlier turbo diversion can do that. It is reported, not treated as a violation.

### Observation for the owner (not a priority violation under the documented rules)

On 67 dates, the residual holder was paid while servicing or trustee fee arrears were outstanding.

The documented rules pay fees from interest funds and the reserve only. Leftover principal-side cash goes to arrears, reimbursement and then the residual, never to fee arrears. So this is the documented behaviour, and the reference reproduces it. Whether fee arrears should rank ahead of the residual is a waterfall-design question for the GF-M50 owner and would need a new waterfall version. It is not changed here.

## Retained development attempts (seed 16200, 24 deals; the final seed was not used)

| Attempt | Status | Cause |
|---|---|---|
| 1 | incomplete | Harness input error: `requestedAssurance` value. |
| 2 | incomplete | Harness input error: money must be minor-unit strings. |
| 3 | failed | Evaluator bug: the life conservation formula counted reserve deposits as outflow. Per-date conservation was 0. Fixed and covered by a test. |
| 4 | failed | The `stress-exercised` threshold was absolute (24 deals). It was restated as the share the protocol text already declared (≥ 10%). |
| 5 | passed | |

None of these changed the producer, the reference rules or the shock.

## Not compared

- Weighted-average life, cash multiple and credit-enhancement ratios. They are derived, and their integer inputs are compared.
- Realised yield: no `investorPricing` is used in this study.
