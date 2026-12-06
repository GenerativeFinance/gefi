# Spin-off and carve-out model contracts

Refs #138 and #139. These declarations bind the accepted Python producers,
their dependencies and the existing reference studies. They do not add an API
adapter or activate a catalogue version.

| Model | Entry | Registry version | Declaration |
| --- | --- | --- | --- |
| GF-M25 | `gefi_quant.spin_off.spin_off` | `spin-off-1_0_0` | `services/quant-engine/declarations/spin-off-1.0.0.json` |
| GF-M26 | `gefi_quant.carve_out.carve_out` | `carve-out-1_0_0` | `services/quant-engine/declarations/carve-out-1.0.0.json` |

Each file contains input/output JSON Schemas, money and calendar conventions,
rounding, unavailable states, permitted use, limitations, source/dependency
SHA-256 values and the original registered protocol/input/observation digests.
The producer behavior and version have not changed. A registry configuration
must bind the exact declaration file bytes and digest, as the valuation runtime
already does for its own two allowlisted versions.

From the repository root, obtain that configuration identity without rewriting
or reserializing the declaration:

```sh
python3 - <<'PY'
from pathlib import Path
import hashlib, json
root = Path('platform/services/quant-engine/declarations')
for name in ('spin-off', 'carve-out'):
    raw = (root / f'{name}-1.0.0.json').read_bytes()
    version = json.loads(raw)['producer']['modelVersionId']
    print(json.dumps({'id': version + '-declaration', 'sha256': hashlib.sha256(raw).hexdigest(),
                      'bytes': len(raw), 'mediaType': 'application/json'}))
PY
```

## Inputs and arithmetic

All money uses canonical integer strings in one supplied currency. `minorDigits`
is the exponent, from zero through six. For the USD worked cases it is two:
`"600"` is USD 6.00, not USD 600. A presentation change must retain that code,
exponent and exact integer; it performs no FX conversion.

Historical revenue and direct-cost lines must reconcile to the reported totals.
Each historical shared pool is allocated using supplied revenue, headcount or
usage drivers. The exact rational shares use largest remainder; equal fractional
remainders use ascending entity key. Forecast pool outcomes are separate explicit
inputs. Parent, SpinCo and eliminated cost must add to the supplied unseparated
forecast cost. Parent-stranded cost is a subset of parent cost. It is not charged
again. A forecast pool may explicitly be zero even when its historical cost was
nonzero. Missing or duplicate outcomes do not become a balancing plug.

History spans one to 366 days. Forecast periods span one to 366 days, with at
most 120 periods. The first forecast starts no earlier than historical end;
subsequent periods are contiguous. Dates are start-inclusive/end-exclusive.
The supplied full-period transition fee is prorated by actual overlapping days,
rounded half-even once. It increases parent cash and reduces SpinCo cash by the
same amount, so it does not change combined cash.

Structural schema checks complement producer validation. The producer also
checks date order, signed 64-bit amounts, unique record IDs, driver consistency,
pool conservation and exact ledger/perimeter reconciliation. Aggregate sums
cannot establish that equal-valued source lines were mapped to the right entity;
that requires an approved source mapping outside this numerical kernel.

## Complete worked inputs and expected outputs

- [Spin-off example](examples/spin-off-worked-example.json).
- [Carve-out example](examples/carve-out-worked-example.json).

Both files retain complete input and hand-reconciled expected output objects.
The parent/SpinCo historical revenues are 600/400 minor units, direct costs
300/200 and shared cost 100. Revenue allocation gives 60/40.

| Independent calculation | Expected and observed minor units |
| --- | ---: |
| Parent operating cash: `600 − 300 − 70 − 5 + 20` | 245 |
| SpinCo operating cash: `400 − 200 − 20 − 30 − 15 − 20` | 115 |
| Combined: `245 + 115 = 400 + (10 − 30 − 5 − 15)` | 360 |
| Carve-out reported direct contribution: `400 − 200` | 200 |
| Carve-out allocated contribution: `200 − 40` | 160 |

The forecast 115 is a separate column from historical contribution 200 or 160.
Tolerance is zero minor units. The carve-out worked case has an unresolved ERP
dependency, retained as `computed_with_diligence_gaps` and a count of one.

The leap-day boundary case spans 2024-02-28 to 2024-03-01. One of its two days
overlaps transition service; a full-period fee of five minor units becomes
`5/2 = 2.5`, rounded to two. Parent/SpinCo operating cash becomes 227/133; combined
cash stays 360. A non-leap 2026-02-29 is rejected.

## Unavailable and blocked outcomes

Negative cash is retained, with a positive funding gap and `blocked_funding`.
Opening parent cash −246 plus operating cash 245 closes at −1, with gap one.
The forecast columns remain available as a blocked financing scenario.

An unmapped carve-out ledger line instead returns `blocked_unmapped_ledger`:
`columns` and `separation` are null. It does not invent zero revenue, cash or
allocation, and does not emit a successful ledger residual. Unresolved system,
staff and contract dependencies remain separately identified even when the
mapped ledger can be computed. A caller-supplied perimeter that fails its
reconciliation is a controlled `NumericalError`.

Run the acceptance package from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python3 -m unittest discover -s evaluation/tests -p test_separation_declarations.py -v
```

The existing canonical Python evaluation group collects this file. It validates
both schemas, source/protocol identities, all 13 frozen reference cases, complete
worked outputs, missing/invalid inputs, exact rounding and date boundaries,
unavailable results and input immutability. The registered GF-M25 six-case study
and GF-M26 seven-case study retain their own identities and outcomes. Per-call
`experimentStatus: not_run` does not change a retained experiment result.

## S01, S02 and S03 handoff

S01 owns current project authority, exact declaration/producer binding, registry
activation, authorized execution, dataset provenance and retained attempt/receipt
artifacts. These entries are not added to the valuation adapter's allowlist by
this work. S02 owns shared result admission and CI. Reuse the existing GF-M25 and
GF-M26 evidence identities rather than replacing their registered outcomes.
S03 can use these complete examples for separate history/forecast columns and
the blocked/missing states, while showing actual runtime availability.

Both models remain open for those integration criteria. Complete-workload proof
is unsupported; a proof-required request must be blocked by the authorized
execution boundary. Numerical reconciliation establishes neither source truth
nor legal, accounting, tax or transaction approval.

The original issues also request broader statements: #138 includes debt
allocation, and #139 includes working capital and monthly P&L. These existing
kernels return the declared historical contribution and operating-cash columns.
Accrual statements, working-capital bridges and financing/debt allocation need
their own explicit inputs and versioned accounting relationships. They are
additional model acceptance gaps; an operating-cash reconciliation does not
complete them.
