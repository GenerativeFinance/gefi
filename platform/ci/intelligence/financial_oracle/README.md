# Financial reference oracles (GEFI-INT-08)

These are independent, standard-library-only reference implementations used to check GeFi's product financial kernels. They are test infrastructure. They are not a product API, they are not used by any service, and nothing here is deployed.

- **Parent:** #1600.
- **This slice:** #1639, contract `gefi.financial-oracle.money.v1`.
- **Later slices:** #1640 (valuation and working capital) and #1641 (debt and accounting) build on this contract.

## Independence rule

The oracle modules (`__init__.py`, `money.py`, `money_cases.py`) import only the Python standard library. The test `platform/ci/tests/test_financial_oracle_money.py` scans their imports and fails if a product kernel (`gefi_quant`, `@gefi/calc`) appears.

Only `crosscheck.py` touches product code, and only when called. It is the bridge used by the tests and the evidence command.

Expected values in `fixtures/money-v1.json` were entered by hand. Neither the oracle nor a kernel produced them.

## Contract `gefi.financial-oracle.money.v1`

| Topic | Rule |
| --- | --- |
| Amount | A signed integer count of minor units in the closed int64 range. The wire form is the same decimal-integer string the kernels accept: no sign on zero, no leading zeros, no exponent, no whitespace. |
| Currency | Three uppercase ASCII letters plus an explicit `scale` (minor digits) from 0 to 6. Only the syntax is checked; this is **not** an ISO 4217 catalogue. |
| Combining | Different currencies never combine. The same currency at different scales does not combine either. A total over mixed currencies is a mapping keyed by `(currency, scale)`. An empty sum is refused rather than treated as zero. |
| Rounding | There is no default. Every rounding names `half_even`, `half_up` (ties away from zero), `half_down` (ties toward zero), `floor`, `ceiling` or `toward_zero`. Rescaling names a mode even when the result is exact. |
| Exactness | Arithmetic is done with `fractions.Fraction`. Rounding has a second, separately written `decimal` path, and the tests require the two paths to agree. Floats and bools are refused everywhere. |
| Overflow | Any result outside int64 raises `OVERFLOW`. Nothing wraps or clips. |
| Allocation | Largest remainder (Hamilton), with ties going to the lower index. Each share is within one minor unit of its exact value. The total is conserved exactly, including for negative amounts. |
| Rates | Every rate has a unit: `ppm`, `bps`, `percent` or `ratio`. `rate(250, "bps") == 1/40`. |
| FX | Conversion needs an explicit positive rate, quoted as target major units per one source major unit, and a rounding mode. A missing rate raises `FX_RATE_REQUIRED`. The oracle has no rate source. |
| Failures | `OracleError(code, field)` with a stable code. A refusal is a result, never a success with a placeholder. |

## Evidence

```sh
cd platform/ci && python3 -m intelligence.financial_oracle.evidence money --out /tmp/money-evidence.json
```

The report records:
- the git revision and whether the tree was clean;
- SHA-256 hashes of the fixture and every source file;
- the oracle compared with the hand-entered fixture;
- the oracle compared with `gefi_quant.cash.round_even`, `amount`, `format_money` and `gefi_quant.waterfall.largest_remainder`;
- the oracle compared with `@gefi/calc` `roundEven`, `amount` and `formatMoney`, run under Node with `--experimental-transform-types`.

Exit codes:
- `pass` (0): everything ran and agreed.
- `fail` (1): something disagreed.
- `incomplete` (2): a runtime was missing.

Missing evidence is never reported as `pass`.

The tests run in the existing lanes, so `ci/run.py` and the workflow are unchanged:
- `platform/ci/tests/test_financial_oracle_money.py` runs in `python-ci-tests` (Node is on that lane).
- `platform/evaluation/tests/test_financial_oracle_money_kernels.py` runs in `python-evaluation-tests`, which has `services/quant-engine` on its import path.

## Audit at main `6958fd36` (money and units)

| Concern | Location | Owner (per its own handoff text) |
| --- | --- | --- |
| Minor-unit parsing, int64 range, half-even rounding, display | `platform/services/quant-engine/gefi_quant/cash.py` (`amount`, `checked`, `round_even`, `format_money`) and `platform/packages/calc/src/cash-flow.ts` (`amount`, `checked`, `roundEven`, `formatMoney`) | #65 component; publication via `@gefi/schemas` belongs to Session 02 |
| Conventions | `platform/packages/calc/NUMERICAL-CONVENTIONS.md` | same |
| Largest remainder | `platform/services/quant-engine/gefi_quant/waterfall.py` (`largest_remainder`, ties by key) | GF-M35 |
| Rates | Integer `ppm` fields in kernel inputs, e.g. `growthPpm` and `spreadPpm`. There is no shared rate-unit type. | — |
| FX | No conversion in the cash kernels; `formatMoney` refuses with `FX_REQUIRED`. FX lives in model-specific modules such as `gefi_quant/fund_fx.py`. | per model |

Findings:
- The kernels and the oracle agree on every comparison here.
- The kernels implement only `half_even`. Any product rule that needs a different tie rule, for example statutory `half_up`, has no kernel today.
- Allocation exists only in the GF-M35 waterfall.
- The kernels have no shared rate-unit type.

The kernels are not changed by this slice.

## Limits and rollback

- Currency codes and exponents are checked for syntax only. Real exponents (JPY 0, BHD 3 and so on) must come from an approved catalogue, which is out of scope.
- No FX rate is sourced, cached or assumed.
- The cross-language check covers the three exported TypeScript money functions. Other TypeScript kernels are compared in later slices.
- Rollback: delete this directory and the two test files. No other file depends on them.
