# GF-M60 regular coupon and settlement-date fixtures — Refs #172

Start: refreshed main `2534c4fee361615b777ee2c7a82fa13ea2f83271`, isolated
`codex/s13/172-accrual-calendar-fixtures`, verified origin GenerativeFinance/gefi.
Original issue/comments, active claims, canonical ADR, original specification,
#730 declaration/runtime and #830 were inspected. No applicable AGENTS.md exists
in this checkout or its filesystem ancestors.

## Preserved scope and evidence

#830 is the separate curve/funding/cost paper replay at inspected head
`26455f98384685f0b80adc497c8093305b86bc54`. Its protocol (5,234 bytes) has SHA
`836b53d34948d21993ff7e38af4155f006fc9a2e6358d48f110b2727c4239f02`;
its report (60,935 bytes) has SHA
`997ba0b7d50323fd0baa1e0e599cd39e535077305c599cd513369dec56342e6c`.
These exact Git blobs were read, not imported or replayed. They are context,
not a new runtime dependency or a replacement attempt.

The accepted `fixed-income-arb-1.0.0` producer, four imported sources,
declaration, worked example, original input/observed receipt and independent
Decimal reference are preserved with ten SHA pins. The declaration explicitly
pins the producer's `30/360` function, including its February handling. These
fixtures do not relabel it as another market convention, change its rules or
claim general calendar qualification. The only tested day counts are its
existing `30/360` and `ACT/ACT_ICMA` identifiers.

## Independent frozen references

Fixture `fixtures/gfm60-accrual-calendar-v1.json` was committed as `66c89407`
before execution: 20 supported regular-coupon cases and 16 missing/unsupported
input controls. Dates/counts were independently enumerated; no expected answer
comes from a model output. This is deterministic synthetic numerical validation,
not a statistical population, final holdout, empirical score or market dataset.

For frequency f and annual coupon fraction r, coupon per100 is C=100*r/f.
Accrued interest is C*n/d, with exact integer reference counts. ACT/ACT ICMA
uses actual elapsed/current regular-period days, not a fixed annual denominator.
The `30/360` references use separately recorded counts under the exact accepted
function. This is elapsed fraction of one coupon period, not an extra year
fraction to divide by f again. All rational comparisons have zero tolerance.

At 6% semiannual coupon C=3, examples per100 face are:

| Settlement / reference period | Declared day count | n/d | Accrued per100 |
| --- | --- | --- | --- |
| 2028-02-29 / 2027-11-15 to2028-05-15 | 30/360 |104/180|26/15|
| Same | ACT/ACT_ICMA |106/182|159/91|
| 2028-03-31 / 2028-02-29 to2028-08-31 | pinned30/360 |32/182|48/91|
| Same | ACT/ACT_ICMA |31/184|93/184|
| 2028-05-14 / 2027-11-15 to2028-05-15 | 30/360 |179/180|179/60|
| Same | ACT/ACT_ICMA |181/182|543/182|
| 2028-05-15, exactly on coupon | both |0|0|
| 2028-05-16, after coupon | 30/360 |1/180|1/60|
| Same | ACT/ACT_ICMA |1/184|3/184|

Annual leap-period references give accrued1/60 versus1/61. Quarterly clamped
references give12/23 versus93/184. Zero-coupon inputs produce exact zero;
missing/null coupon rates are refused. Mid-period settlement keeps the full
regular coupon and only prorates accrual; it is not an irregular first stub.

Identical long/short bonds with100,000 face make hedge face independently known.
A 6% semiannual coupon is+3,000 long and-3,000 short. A path across May15 pays
once per leg in(previous,current], excludes a coupon already paid at settlement,
and does not duplicate it at the following mark. The September30,2028 coupon
falls on a Saturday and remains on its literal unadjusted date. No following
business-day adjustment is fabricated.

Yield, funding, cost and haircut values are fixed mechanical controls. They are
not new curve/funding research or evidence that executable financing is free.
All complete native outputs are retained, but no new pricing/P&L performance
conclusion is drawn. Clean+accrued=dirty is checked within1e-10 per100 solely for
binary64 subtraction; rational amounts, dates, identities and signs remain exact.

## Native contract boundaries and missing metadata

Both the model-local JSON Schema (with date-format checking) and native runtime
are exercised. Sixteen controls retain exact schema/runtime observations:
missing convention/frequency/maturity/settlement/coupon, null terms, negative
coupon, unsupported convention, invalid leap date, settlement at maturity,
explicit irregular first coupon/schedule, calendar, adjustment and settlement lag.
Schema range/cross-field gaps are not hidden: a negative decimal coupon and a
well-formed maturity-date settlement pass shape validation but are refused by
the native runtime. Native validation is still required.

True irregular stubs are not supported: issue/first-coupon/explicit schedule
metadata cannot be supplied through this closed model version. The extra stub
fields are refused with INPUT_FIELDS and no output/stub price, rather than
silently interpreted as a regular coupon. This candidate does not add a stub
formula or another convention.

Calendar identity, holidays, ex-coupon/record-date rules, business-day adjustment
and trade-date lag also have no native input/output fields. The model binds only
the supplied literal settlement through its configuration digest. An authored
synthetic holiday exclusion demonstrates that an accepted literal settlement
is not a verified business date. Calendar identity, business-day rule and
adjusted settlement stay explicitly null/unavailable in this audit. That audit
metadata is not a new production output field or a successful calendar binding.

## Commands and actual observations

From repository root, using the existing locked Python environment:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -B -m unittest discover -s platform/evaluation/tests -p test_fixed_income_calendar_fixtures.py -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -B platform/evaluation/fixed_income_calendar_fixtures.py --out /tmp/gfm60-calendar-observed.json
```

The normal counted `platform/ci/run.py:run_python_suite` entry collects16 methods.
All16 pass. The complete fixture report has596/596 matched checks across20
regular cases and16 refusal controls, zero mismatches. Exact rational strings,
model/configuration version and unavailable calendar status survive JSON
round-trip. Deliberately wrong convention-derived accrual, next coupon, cash
flow and fabricated calendar claims are rejected. Inputs remain immutable.

`evaluation/results/gfm60-accrual-calendar/` retains complete expected/observed
outputs, controls, environment, commands, source digests and checksums from the
clean candidate. No original pricing study is replayed locally. Hosted standard
regression collection and results are reported separately against the actual
GitHub merge revision; a recorded old pass is not presented as a current run.

## Remaining original acceptance

Keep #172 open; empirical GF-M60 isnot_run. The requested supported regular-case
checks are reviewable. Genuine irregular stubs and market settlement-calendar
metadata need reviewed versioned contracts/source policies from their owners.
They cannot be enabled by changing a fixture or silently substituting a calendar.
#830 retains the numerical curve/funding replay; permitted timestamped bond,
funding and executable quote data, empirical evaluation, authorized exact-version
execution, durable per-attempt evidence and genuine workspace availability are
still required. No production kernel/declaration/shared schema/API/UI/CI policy
or protection change, alternate registry or excluded-system work is included.
