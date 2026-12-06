# Lease versus buy economic-cost contract

Refs #159. `services/quant-engine/declarations/lease-buy-1.0.0.json` binds the
existing `gefi_quant.lease_buy.lease_vs_buy` producer and its source dependencies,
original GF-M47 protocol and six-case reference study. The registry version is
`lease-buy-1_0_0`; an execution adapter must bind the declaration file's exact
SHA-256 and byte length as its configuration identity.

The declaration supplies JSON Schemas and explicit unit, timing, rounding,
error and unavailable-state policies. It preserves the producer and retained
study. Per-call `experimentStatus: not_run` does not replace a registered result.

## Complete worked case

[The complete input and independently expected output](examples/lease-buy-worked-example.json)
use USD minor units with exponent two. Purchase costs 100 minor units at date
zero and realizes 22 at period one. Lease costs 110 at period one. The rate is
100,000 ppm, or 10%, **per explicit period**:

- Lease present cost: `110 / 1.1 = 100` minor units.
- Buy present cost: `100 − 22 / 1.1 = 80` minor units.
- Lease minus buy: 20 minor units; the lower economic cost is buy.
- Break-even terminal residual: zero. Residual scenarios zero/22 give buy
  present costs 100/80 and differences zero/20.

Cash costs may be negative when an explicitly supplied residual/refund exceeds
the payment on that date. All input amounts remain nonnegative. Exact rational
results use arbitrary-size numerator and positive denominator strings; they
must not be truncated to the signed 64-bit width of posted money.

Displayed present costs round once, half-even. Ranking uses the exact difference:
a lease cost of one minor unit discounted by a factor of two has exact cost
`1/2` and displays zero. Against a zero-cost purchase, both displayed amounts
are zero but the lower economic cost remains buy. S03 should preserve the exact
ratio and ranking rather than relabeling the alternatives as equal.

The existing early-termination case deposits 30 at date zero, pays 100 plus a
20 termination fee less a 30 refund at date one, and pays 50 replacement-service
cost at date two. Its total at zero discount is `30 + 90 + 50 = 170`, compared
with purchase cost 200. A terminal purchase residual of 30 breaks even. Later
lease payments are rejected after termination; explicit replacement costs
preserve the common service horizon.

## Boundaries and acceptance

Dates form an exact regular grid of one to 366 actual days per period, with one
to 120 periods. A day count does not silently become a calendar month or year.
The rate is ppm per that period, from −999,999 through 10,000,000; no annual
rate or jurisdiction is inferred. Optional-looking fields are still required:
null termination explicitly means no termination, and zero amounts must be
supplied. Missing, invalid and inconsistent terms are controlled errors.

Accounting remains `unavailable/no_reviewed_dated_accounting_policy_pack`;
tax remains `excluded_by_explicit_pre_tax_policy`; flexibility remains
`unpriced/no_option_value_model`. These are separate states, not zero measured
benefits. Financing, utilisation forecasts, renewal/option value and a reviewed
dated accounting policy remain original issue gaps. No tax treatment is
transferred across jurisdictions.

Run from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python3 -m unittest discover -s evaluation/tests -p test_lease_buy_declaration.py -v
```

The existing evaluation CI group collects this file once. Tests check schema
and source/protocol binding, all six retained cases, full worked outputs,
input immutability, rational discounting, half-even display, termination,
leap-day dates, missing/invalid inputs and unavailable accounting.

S01 owns current authority, activation, an allowlisted producer adapter and
retained shared attempts/artifacts. S02 owns shared evidence admission and CI;
S03 owns actual availability and economic/accounting presentation. This
declaration alone enables no execution or catalogue availability. Complete
workload proof remains unsupported; proof-required execution must be blocked.
The issue stays open until its own model and integration criteria are met.
