# Benchmark suites for the venture round pack

Each suite runs one pinned model version on invented cases and compares the output with values that were derived by hand.

```bash
pnpm evidence:benchmark            # all suites; writes ci/benchmarks/results/
pnpm evidence:benchmark runway     # one suite
pnpm evidence:benchmark --check    # compares with the committed results; writes nothing
```

It needs Python 3.11 or later (`--python <path>` or `GEFI_PYTHON`) and no database, API or network. Exit code 0 means every
comparison that has a reference passed, 1 that one failed or differs from its record, and 2 that it could not run.

| Suite | Model version | Reference | Compared | Not observed |
| --- | --- | --- | --- | --- |
| `startup` | `startup-1.0.0` (GF-M31) | hand-derived cases of 4 December 2026 | 17 | 2 |
| `vc-valuation` | `vc-valuation-1.0.0` (GF-M32) | hand-derived cases of 4 December 2026 | 21 | 3 |
| `runway` | `runway-1.0.0` (GF-M38) | the same, and the three runway boundary vectors of #1239 | 31 | 3 |

"Not observed" counts registered checks the producer does not return: it reports a refused case as a code without its field,
and its input schema refuses one GF-M32 case before the model runs. They count neither as passed nor as failed.

## What is not compared

- **GF-M31 against a naive forecast.** The baseline is declared: the first month's net cash flow held flat. No held-out series
  with a registered generating rule exists, so the comparison reads `not_run`.
- **GF-M38 against the Atlas balances of #1249.** Those come from the web example's own cash-flow method, which has not been
  shown to match the model, so the comparison reads `not_run`.

## Files

- `ci/benchmarks/<suite>.json` is the registered [research protocol](../../packages/schemas/src/domain/RESEARCH-PROTOCOL.md):
  the model version and declaration, the references with their digests, the baselines, and each threshold with its rationale.
- `ci/benchmarks/results/<suite>.json` is its result. It starts as `not_run`. Each baseline has its own outcome; there is no
  overall one.

A changed reference reads `failed` with `reference_changed`, and a changed model byte `failed` with
`valuation_producer_source_unapproved`. CI runs the suites and fails when an outcome differs from the committed result.
Changing a suite after its first run also fails: register a new suite file instead.

## Limits

Agreement on invented cases shows that the arithmetic matches on those cases. It is not evidence of forecast accuracy, of
performance on real companies, or that anyone has approved the model.
