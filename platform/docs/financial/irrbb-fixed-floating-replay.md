# IRRBB fixed/floating replay: horizons, cash timing and shock units

Refs [#194](https://github.com/GenerativeFinance/gefi/issues/194). This additive independent reference replays the unchanged `irrbb-1.0.0` producer. It imports none of its principal, discounting or rounding helpers for its oracle. No repricing-gap ledger, producer, declaration, shared schema/CI/API/UI or historical evidence is edited. [#750](https://github.com/GenerativeFinance/gefi/pull/750), inspected open at `0424b905189479d31e8118e1ab27a3a034557879`, retains its separate exact posting-ledger scope.

## Supported synthetic book and conventions

All amounts are **synthetic USD minor units**. The grid is quarterly (`periodsPerYear: 4`), with four supplied annual-nominal zero rates of 30,000 ppm (3%). This is a periodic model, not an actual calendar, day-count or settlement-date reconstruction. Original coupons pay on opening principal; principal pays at the period end.

| Instrument | Side | Opening principal | Supplied annual coupon | Repayment | Future reset margin |
| --- | --- | ---: | ---: | --- | ---: |
| Fixed asset | Asset | 100,000 | 6% | Bullet at period 4 | None |
| Floating asset | Asset | 40,000 | First coupon 5% | 20,000 at periods 1 and 2 | 1% |
| Floating liability | Liability | 80,000 | First coupon 4% | Bullet at period 4 | 1% |
| Fixed liability | Liability | 30,000 | 2% | Bullet at period 1 | Replacement spread 0.2% |

The model fixes the **first floating coupon** at its supplied current rate, even in a stress. From period 2, floating interest uses the one-period forward from the supplied zero curve plus the annual margin divided by four. For zero rate `z_t` in ppm:

`DF_t = (1 + z_t / (1,000,000 × 4))^(−t)` and `f_t = DF_(t−1)/DF_t − 1`.

EVE discounts signed **full contractual run-off** principal plus interest through period 4. NII sums **undiscounted interest only**, over the declared one- or two-quarter horizon. Principal is not income. Under constant-balance NII, repaid principal is replaced at the model's supplied forward-plus-spread convention and held through the NII horizon. Replacement begins the **following** period and does not enter EVE. This is a stipulated calculation, not an observed management/reinvestment strategy.

## Independent cash reconciliation and actual results

At base, the fixed asset pays interest 1,500 each quarter and principal 100,000 in period 4. The floating asset pays interest 500 then 200, with principal 20,000 each period. Floating-liability interest is 800 each quarter and principal 80,000 at period 4. The fixed liability pays interest 150 and principal 30,000 in period 1. The independent reference retains opening/closing principal, interest, principal, discount factor and discounted cash for every instrument/period, reconciled to the producer's rational portfolio and instrument PV/NII. The producer itself does not emit settlement records; the reference schedule is not a claim of actual cash settlement.

Two-quarter run-off NII is `3000 + 700 − 1600 − 150 = 1950`. Constant balance adds 200 on the floating asset's 20,000 already repaid before quarter 2, and subtracts 240 on the fixed liability's 30,000 replacement: `1910`. There is no same-quarter replacement income.

| Scenario | Full run-off EVE | ΔEVE from original base | Two-quarter run-off NII | Two-quarter constant-balance NII |
| --- | ---: | ---: | ---: | ---: |
| Base | 32,482 | 0 | 1,950 | 1,910 |
| Curve +100 bp | 31,665 | −816 | 1,800 | 1,735 |
| Liability reset-margin +25 bp | 32,335 | −147 | 1,900 | 1,860 |
| Both stresses | 31,520 | −962 | 1,750 | 1,685 |

All table values are posted minor units. **Changes are rounded once from unrounded differences**, rather than subtracting posted levels: `31,665 − 32,482 = −817` is not the correct ΔEVE of −816. The new wrong-delta control rejects that error. The combined EVE change is not the sum of separately priced base-curve impacts: added margin coupons are discounted on the shocked curve. The report binds each paired child input and compares the same curve scenario; a child's native delta is relative to its own child base and is not mislabeled as a basis impact.

One-quarter NII is **1,050** in every curve/margin case, because the first floating coupons are locked and there is no earlier repayment available for replacement. Changing the NII horizon or balance-sheet treatment leaves full-run-off EVE unchanged. A nonparallel tenor stress `[0,25,50,100]` bp is also independently replayed, including its implied forwards.

## Unit checks and the precise basis limitation

One annual basis point is **100 ppm**, not one percent and not one quarterly basis point. A +100 bp curve shift takes the annual zero rates from 30,000 to 40,000 ppm; on this flat curve the per-quarter forward change is 0.0025. The original net floating opening exposure in quarter 2 is `20,000 − 80,000 = −60,000`, producing NII change −150. Constant balance adds a net replacement exposure of −10,000, contributing another −25.

The paired margin stress is +25 annual bp = 2,500 ppm = 0.000625 per quarter. It changes the floating liability's supplied `spreadPpm` only. Principal, first current coupon, discount curve and curve-shock definitions are unchanged. Its period 2–4 extra coupon is 50 each, giving basis-only EVE change `−50 × (DF_2 + DF_3 + DF_4)` and two-quarter NII change −50. A separate +1 bp curve case has exact run-off NII change −1.5 minor units, posted half-even to −2. Percent/ppm/quarterly unit labels and a fixed-instrument basis target are refused; the existing kernel rejects fractional `bps` inputs.

**This is a static reset-margin basis proxy**, not a separately calibrated index/funding/discount multi-curve model. It is represented through the existing supplied margin input, not a new native shock kind or an amendment of an actual loan contract. Independent-index basis risk remains unestablished. The fixture has no NMDs, caps/floors, prepayment options, behavioral deposit calibration or off-balance hedges. Behavioral-model error, optionality value and the independent-index basis model are explicitly unavailable, not zero. No supervisory outlier test or regulatory acceptance is inferred.

## Frozen protocol, independent checks and retained attempts

The [four-setting fixture](../../evaluation/fixtures/irrbb-fixed-floating-replay-v1.json) and [plan](../../evaluation/protocols/gfm82-irrbb-fixed-floating-replay-v1.json) were committed at **`af803cb4` before execution**. They fix hand cash/NII/basis anchors, shock definitions, baseline, units, metrics and acceptance thresholds. Nothing is fitted, no empirical holdout is scored, and thresholds were not selected from outcomes.

Four combinations of NII horizon/treatment are each run with the original and margin-stressed configuration: **8 producer executions / 32 curve rows / 752 comparison checks**. The independent oracle uses standard-library **80-digit Decimal**, whereas the accepted producer uses rational arithmetic. Actual maximum PV/NII difference is **`1e-74` USD minor units**, below the registered `1e-50` threshold. Every posted value/delta and all literal anchors match exactly. All **15** deliberately corrupted results are rejected, covering coupon timing, discounted/principal-inclusive NII, truncated EVE, premature replacement, rate units, identity, posting and invalid rationals.

The [current clean-source receipt](../../evaluation/results/gfm82-irrbb-fixed-floating-replay/attempt-2.json) binds source **`807a13699480fe47f58930fe000656a424a0bd2b`**, inputs, oracle/test/recorder bytes, full producer outputs, independent cash schedules, per-field residuals, paired impacts, negative controls and complete test logs. [Attempt 1](../../evaluation/results/gfm82-irrbb-fixed-floating-replay/attempt-1.json) remains unchanged; attempt 2 adds the explicit rounded-level-subtraction negative control without changing inputs, thresholds, pricing or observed values.

The plan and both receipts are stored at the paths the shared registered-study reader discovers (`evaluation/protocols/gfm82-…-v1.json`, `evaluation/results/gfm82-irrbb-fixed-floating-replay/attempt-N.json`), so the replay is listed beside GF-M82, the model it measures, as `not_admitted` and never merged into GF-M82's own registered outcome. Only the file names changed: plan and receipt bytes, and therefore the digests below, are identical. The receipts' `artifacts` maps were written before the move, so they name the plan at its original path `evaluation/protocols/irrbb-fixed-floating-replay-v1.json` (same digest), and they pin the test and recorder bytes as executed, which differ from the current files only in that one plan path. The receipts record no top-level `protocolSha256`, so the reader reports their protocol binding as `unrecorded`.

**28 focused methods passed, 0 skipped**: 11 new replay methods, 14 existing IRRBB/NMD methods and 3 declaration methods. The canonical Python collector separately collected/passed all 11 new methods; no CI wiring changed. Hosted PR checks are reported separately. Python 3.12.14 on macOS arm64 observed 0.622215 seconds recorder wall time and peak parent RSS 37,175,296 bytes; child RSS/cost are unavailable, with no OS resource-enforcement claim.

## Three separate historical/new evidence identities

| Evidence | Population and actual status | What stays separate |
| --- | --- | --- |
| Registered GF-M82 primary | Original `irrbb-2026-12-04`: 6 cases / 12 executions; replays **passed** | Existing registered protocol/outcome is unchanged. |
| NMD reference supplement | `irrbb-nmd-stress-2026-12-05`: 33 cases, 1,164 exact numeric + 315 exact structural comparisons, difference 0 | Reference conformance passed; its own registered-experiment state remains **not_run**. |
| New fixed/floating replay | Four settings / 8 executions / 32 curve rows, deterministic conformance passed | Model-local replay, not a replacement or newly admitted GF-M82 experiment. |

The kernel's per-execution generic `experimentStatus: not_run` is not rewritten by running this tool; the registered primary outcome is recorded separately. [#750](https://github.com/GenerativeFinance/gefi/pull/750) remains a distinct gap-posting component and was not executed or revised here. Neither its analytical repricing quotas nor a cash/PV reference constitute approved accounting postings. Original producer/declaration/protocol/primary/NMD files are digest-pinned and unchanged.

| Artifact | SHA-256 |
| --- | --- |
| Plan | `a65febd41aee072dcf898e58e6457e7066fde85b9fbf3d7f1c2f8132f081f17b` |
| Inputs | `0bed1636b11f1fc8239161b35286d4e586a07108109e44a351e0ad11ef808aa0` |
| Attempt 1 | `c351cea7c93c36946bf3a137b7b1b803c464f0c5d99e77bc41495ff91372fe91` |
| Current attempt 2 | `f0a8a3014e72d2f5592b37293116472d8fa040315429e10573d1c3646a7e7295` |

## Reproduction and remaining gates

From `platform` (actual interpreter `/private/tmp/gefi-s04-model-validation/bin/python`, Python 3.12.14):

```sh
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_irrbb_fixed_floating_replay.py -v
(cd services/quant-engine && PYTHONPATH=.:tests python -m unittest -v test_irrbb test_irrbb_nmd_stress)
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_irrbb_declaration.py -v
PYTHONPATH=evaluation python evaluation/record_irrbb_fixed_floating_replay.py --output /tmp/irrbb-fixed-floating-new.json
```

The recorder requires clean committed source and a new output path, and refuses to overwrite attempts. It separately replays the existing registered GF-M82 arithmetic experiment; it does not register/admit the new replay or modify historical results. Compare pinned cash/measure observations, not wall-time/source/environment fields, across new attempts.

The bounded fixed/floating cash, shock-unit and measure-separation checks now have this independent replay. **#194 remains open.** Current authorized project/source/curve/model/behavioral settings, durable configuration/dataset/attempt/artifact receipt binding, shared result/availability/UI adoption and applicable permissions remain owner gates. The existing version declaration is available; it does not authorize this replay as a product execution. Institution-specific behavioral deposits, optionality and independent-index basis models require their own approved implementations, inputs and validation before broader risk claims. Existing NMD/reference success is not empirical behavioral-model calibration or supervisory certification. No `Closes #194` claim is made.
