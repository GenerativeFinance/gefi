# GF-M39 fund cash conformance

Refs #151. The [protocol](protocols/gfm39-fund-cash-conformance-v1.json) was
committed as `6a6404ea` before scoring.
[Final attempt 1](results/gfm39-fund-cash-conformance/final-attempt-1.json)
was produced from measurement commit `d1f4f2e3` under CPython 3.12.16 with a
30-second subprocess deadline. The report is 13,656 bytes, SHA-256
`d66928597599e4cfb0553e0f49509c2e489643ff5478463c0937dabf720b7742`.

| Recorded check | Mismatches / denominator |
| --- | ---: |
| Independent hand references | 0 / 129 checks |
| Complete replay and repeatability | 0 / 22 cases for each |
| Cash, calls, distributions, commitments and recycling | 0 / 99 reconciliation checks |
| Maximum funding-gap scope | 0 / 6 evaluated stress cases |
| Call dates, frequencies and nearest-rank dates | 0 / 8 call bundles |
| Feasible-only funding-gap and cash-dispersion population | 0 / 7 evaluated dispersion cases |

The 22 cases comprise eight stress cases, six deterministic/timing cases and
eight dispersion cases. Each study retains its own version and byte pins.
The dispersion cases produced 25 synthetic draws, with 19 feasible and six
infeasible. Landing counts include all draws and preserve beyond-term
calls. Cash dispersion excludes infeasible draws. The largest gap in the
declared stress set was 32 USD minor units in the combined accelerated
deployment and default fixture.

The existing fund numerical suite passed 41 tests. Three new evaluation tests
also passed, including checks that detect edited recycling residuals, a
dropped infeasible stress, incomplete call-date counts and a changed
funding-gap count. Three separate lossless seed tests verified the
already-declared string-seed interface. Those tests do not reattribute the
historical numeric-seed results to v1.1.

To reproduce, from the repository root:

```sh
python3 -B platform/evaluation/gfm39_fund_cash_conformance.py --output /tmp/gfm39-replay.json
```

The report covers synthetic conformance and scenario frequencies under the
supplied assumptions. Forecast error is unavailable without permitted
realized fund/LP cash outcomes. Call notices were never issued. Authorized
activation, receipt retention, shared result admission and the UI remain
separate integrations.
