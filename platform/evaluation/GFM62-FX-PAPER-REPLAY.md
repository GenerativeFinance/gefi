# GF-M62 synthetic FX quote feasibility

Ten registered scenarios audit both directions through the merged #721 `fx-triangular-cycle-1.0.0` declaration and pinned scanner. The fresh control starts with 1,000 USD. The quote perturbations isolate elapsed quote age, spread at an unchanged midpoint, output fees, top-of-book quantity limits and partial fills. The existing #406 and #721 receipts are preserved. [Registered protocol](protocols/gfm62-fx-paper-replay-v1.json) · [Declaration PR](https://github.com/GenerativeFinance/gefi/pull/721)

## Target direction, USD → EUR → GBP → USD

| Scenario | Allocated USD | Quoted margin | Feasibility and amount returned |
| --- | ---: | ---: | --- |
| Fresh control | 1,000 | +240 bps | Eligible. Returns 1,024 USD. |
| Exactly consistent rates | 1,000 | 0 bps | No edge. Returns 1,000 USD in each direction. The forward legs carry 800 EUR and 625 GBP. |
| Wider spread, same midpoint | 1,000 | −144 bps | Loses eligibility. Executable sides would return 985.60 USD. |
| Exact age boundary | 1,000 | +240 bps | Eligible. The GBP/USD quote is exactly 500 ms old. |
| One millisecond beyond the boundary | 1,000 diagnostic | +240 bps diagnostic | GBP/USD is 501 ms old. The 1,024 USD calculation is counterfactual. |
| Fee control, unrestricted size | 1,000 | +102.143744 bps | Eligible. Returns 1,010.2143744 USD with the declared fees. |
| Ask size capped at 300 EUR | 375 | +102.143744 bps | Eligible at reduced size. Returns 378.8303904 USD. The remaining 625 USD is unallocated. |
| Zero ask size | 0 | +240 bps diagnostic | Loses eligibility because displayed capacity is zero. |
| Missing GBP→EUR conversion | — | — | `UNSUPPORTED_CONVERSION` for that direction and `NO_SUPPORTED_CYCLE` for the scan. |

In the size-capped cycle, 375 USD buys 300 EUR before the output fee of 3 EUR. The net 297 EUR sells for 237.6 GBP before the 0.594 GBP fee. The remaining 237.006 GBP sells for 379.2096 USD before the 0.3792096 USD fee, leaving 378.8303904 USD. The independent ledger checks the pre-fee base capacity, gross receipt, fee currency, net credit and closing balance for each leg.

Applying `80% / 50% / 75%` fills to the same 375 USD allocation returns 113.64911712 USD. The unmarked residuals are **75 USD, 118.8 EUR and 23.7006 GBP**. The allocated wallet therefore closes with 188.64911712 USD, 118.8 EUR and 23.7006 GBP. In the zero-final-fill variant, all 237.006 GBP remain and no USD is returned. The scanner's cash-only difference of −261.35088288 USD for the first partial run excludes every residual, including the unspent 75 USD. The economic P&L remains unmeasured. [Exact ledgers and refusal evidence](results/gfm62-fx-paper-replay-v1.json)

All 18 supported cycles matched the independent exact arithmetic, per-currency ledger and quote-state checks. The stale, spread, capacity and missing-pair outcomes are eligibility losses. The partial case measures execution incompleteness after the quote-only check.

## Replay

The final preregistration `518dd945379890f936de678902eb60cf6bad36b1` was published before execution at `abf353ac55cae47fac8c12b03a45624a85cc9108`, under CPython 3.12.14 on Linux. Report SHA-256 `b4a6d7e6fbbcb90802f5c171397a811c52f17cace949839c7b93c1f65ca63d4b`. Run from `platform`:

```bash
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p 'test_fx_triangular*.py'
PYTHONPATH=services/quant-engine \
  python -m unittest discover -s services/quant-engine/tests -p 'test_m62_fx*.py'
python evaluation/fx_triangular_paper_replay.py --verify evaluation/results/gfm62-fx-paper-replay-v1.json
out=$(mktemp -d)
timeout 20s python evaluation/fx_triangular_paper_replay.py --out "$out/replay.json"
cmp "$out/replay.json" evaluation/results/gfm62-fx-paper-replay-v1.json
```

Empirical GF-M62 remains `not_run`. It still needs permitted synchronized quotes, measured fee, funding, settlement, latency and partial-fill assumptions, and an independent preregistered evaluation. Workspace activation requires authorized runtime execution, exact clock handling across the JavaScript boundary, immutable attempt/result receipts and genuine availability and failure states. Exposure of the separate depth-ladder model requires its own reviewed declaration. [#174](https://github.com/GenerativeFinance/gefi/issues/174)
