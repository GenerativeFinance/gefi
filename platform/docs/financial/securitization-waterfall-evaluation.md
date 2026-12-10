# Explicit-schedule securitization waterfall evaluation

GF-M50-WF evaluates the existing `gefi_quant.securitization.model_securitization` entry under `securitization-1.1.0` on eight public synthetic schedules. The protocol and expected values were committed and published before execution in `d6c46df6`. The separate GF-M50-SC joint stress study still describes its original 240-deal scenario population and attempts. [Protocol](../../evaluation/protocols/gfm50-waterfall-v1.json) · [Frozen inputs and expectations](../../services/quant-engine/tests/reference_studies/securitization-waterfall-2026-12-07-inputs.json)

## Observed results

The run at `666b999fd1886add0820498bb7e448fef7e214df` matched all 165 reference checks. Six schedules computed and two rejected recovery in the default interval or recovery beyond the original default. It had zero independent cash or pool residual, seniority violations, reserve/credit-enhancement/WAL violations and replay mismatches. At exact overcollateralization of 900/750, the 1.2 trigger passes. At 900/751 it fails. In the total-loss case, 30 of later recovery goes entirely to senior and leaves 50 of senior and 20 of junior principal shortfall, in USD minor units. The senior WAL is 1 year and the junior WAL is undefined. [Final attempt and complete outputs](../../evaluation/results/gfm50-waterfall/final-attempt-1.json)

The cash check rebuilds source cash from pool interest, scheduled principal, prepayment, recovery and reserve liquidity. It compares those sources to posted note cash, fees, deposits and residual. It calculates closing collateral from performing principal reductions and defaults, with recovery assigned to cash. Credit enhancement is (closing performing pool + reserve − cumulative balance through the tranche) ÷ closing performing pool, undefined at a zero pool balance. WAL weights principal and write-down reimbursements by elapsed ACT/365F days.

On Linux, run from `platform/` with a fresh destination. The CLI uses a 20-second wall alarm, 20 CPU seconds, a 256 MiB virtual memory limit, and no GPU or external data.

```bash
python evaluation/securitization_waterfall_evaluation.py /fresh/path/final-attempt.json
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_securitization_waterfall_evaluation.py -v
```

The experiment is a registered research study and has no product activation. The [explicit-schedule declaration](../../services/quant-engine/declarations/securitization-waterfall-1.1.0.json) proposes `securitization-waterfall-1_1_0` for `model_securitization`. The raw calculation still identifies its implementation as `securitization-1.1.0`. The supplemental `securitization-1_1_0` declaration continues to name `stress_securitization`. Before project use, the runtime owner must bind the standalone declaration to the approved producer entry, project activation and admitted result evidence. Market calibration, investment use, proof and privacy have no results in this population.
