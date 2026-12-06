# Board and LP report fact contract

Refs #190. `services/quant-engine/declarations/lp-report-facts-1.0.0.json`
declares the existing numeric fact producer, its complete local import closure,
input/output JSON Schemas and explicit financial scope. It changes no producer,
shared serializer, GF-M78 protocol, frozen input, observation or experiment receipt.
It supplies a model-owned declaration for S01's existing activation interface;
that declaration alone neither authorizes a run nor enables a language provider.

The producer entry is `gefi_quant.lp_report_facts.lp_report_facts`, version
`lp-report-facts-1.0.0`, registry-compatible version ID `lp-report-facts-1_0_0`.
An execution adapter must bind the declaration file's exact SHA256/byte length
and recheck the source/dependency identities. Input/output schemas describe this
component; the existing producer enforces semantic date/currency/uniqueness,
aggregate and composite-ID constraints, and accepted shared validators govern
artifact/result admission. Invalid normal inputs raise `NumericalError(code,field)`;
proof-required computation stays blocked without an output payload.

## Worked corrected mark

The [complete input and retained output](examples/lp-report-worked-correction.json)
use the registered public synthetic `mark-correction` input. Amounts use USD
minor units with exponent2. Net paid-in110, distributed20 and residual80 become
major-unit1.10,0.20 and0.80. Investor allocations reconcile to all three totals.
The supplied superseded residual85 gives correction−5 minor units (−0.05USD),
explicitly unrealised and critical. Gross paid-in100/distributed30/residual90
remain separate from net records. TVPI is `(distributions+residual)/paidIn`, not
cash realised; net100/110 displays0.909091 at six decimal places.

The original registered baseline also has net residual80. The worked correction
uses its explicit superseded85 term; it does not claim the original GF-M78
baseline was85 or invent a prior experiment run. Regeneration produces marks-v2
fact identities; old marks-v1 citations cannot resolve against that new payload.
Historical report attribution and current-recipient authorization remain service
responsibilities, exercised separately in #573/#580.

## Units, dates and unavailable values

Input money and checked aggregate totals are canonical signed64-bit integer
strings, nonnegative where required. Computed money facts use major-unit decimal
strings, multiples are dimensionless, IRR is an annual decimal rate and mark age
is in actual days. There is one currency and explicit0–6 minor digits; no FX is
inferred. Gross and net must use their distinct named fee/carry bases. Fees and
carry are supplied in the records; this report layer does not calculate them.

The as-of date must equal the reporting end. **Metrics use all supplied cash
flows through that date; they are not filtered by reporting start.** A pre-start
inception contribution remains in paid-in and IRR. The reporting label therefore
does not turn cumulative fund performance into interval-only performance. A
consumer must identify supplied cash-history coverage and disclose the intended
cumulative/period presentation rather than silently relabeling the values.

Fund scope emits gross/net fund totals. Investor scope emits that investor's net
totals, but **fund gross/net IRR remains present**. The producer neither checks
recipient access nor establishes investor data isolation. A service must authorize
the complete included source/result, not treat an investorScope string as access
control. No other investor's allocation is selected by that projection.

Money retains minor precision. Rational multiples display half-even at
`ratioPlaces`0–12. Unique ACT/365F IRR uses the midpoint of its bounded Decimal
root bracket, then half-even display. The solver uses70-digit precision,
log(1+r) bounds−32/32 and at most256 iterations. These are numerical algorithm
bounds, not measured service resource ceilings. Zero paid-in gives null multiples
with `zero_paid_in`; empty/no-opposite-sign or nonconventional cash flows do not
produce an invented IRR. Out-of-bracket/residual limits remain inconclusive.

Stale marks either reject under `block` or remain explicit critical findings
under `allow_with_warning`. Allocation mismatch returns failed reconciliation
and a critical residual. No standards label establishes certification or an
audit. Output retains `distribution:not_performed`, `standardsCertification:
not_established`, caller-declared source identity and unsupported complete-workload
proof. Narrative, reviewer quality, permitted language evaluation and actual
recipient delivery are separate capabilities.

## Evidence and handoff

Run from `platform`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p test_lp_report_declaration.py -v
```

The existing canonical Python evaluation group collects `test_*.py`; no shared CI
wiring is changed. This gate validates both schemas, exact source/protocol/input/
archive hashes, every registered reference outcome, full worked output and
independent money/multiple/correction calculations. It also checks cumulative
history, investor/fund scope, zero denominators, nonconventional IRR, stale marks,
allocation mismatch, invalid units/assurance/inputs and proof-required blocking.

S01 owns current grants, declaration admission, allowlisted execution and shared
attempt/result/artifact retention. S02 owns canonical promotion. S03 can retain
the source-bound reader's financial labels while exposing actual run availability.
The provider owner must supply permitted configured/evaluated language and review
studies. #190 remains open for those original integration and language criteria.


At `a73b05c91aa7f5db49c69537b9600109b415744f`,9 declaration tests and6 existing
producer-owner tests passed, zero skips, using Python3.11.14/jsonschema4.23.0.
The six registered reference outcomes are replayed inside the declaration gate.
Exact declaration identity, results and earlier failed fixture expectations are
retained in [`lp-report-declaration`](../../evaluation/results/lp-report-declaration).
The model implementation and registered experiment files are unchanged.
