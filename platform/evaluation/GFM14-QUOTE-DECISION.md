# GF-M14 quote-to-route decision and independent reconciliation

Refs #127. Fixed synthetic population, baseline, independent expected amounts,
information cutoff, metrics and zero-error criteria were committed at
`c23b2546` before execution. There is no new holdout scoring, training, payment
transmission or credential handling. Existing #663 attempts and outcomes are
retained; only their report bytes and contracts are read back.

## Decision composition

`gefi_quant.payment_quote_decision.recommend_payment_quote`, version
`payment-quote-decision-1.0.0`, composes unchanged
`payment-router-1.0.0` and `payment-route-eval-1.0.0`.
It selects an actual surviving route body in the existing ranking order,
reranks survivors, and moves outage-hit routes into explicit rejections. It
never rebuilds amounts from a route ID or retains the pre-outage recommendation
as the chosen route. Exact source/configuration/quote/outage identity accompanies
the result. A changed payment, quote, request time or outage set invalidates its
research readback through `validate_payment_quote`.

No survivor in exhaustive search means `no_feasible_route`. No survivor in a
truncated search means `undetermined_search_truncated`, with no recommended
route. A survivor in truncated search is a bounded candidate, not evidence of a
globally optimal route. This is a local numerical adapter for authorized shared
workflow adoption, not an API deployment or permission boundary.

## Registered cases and independent oracle

25 cases: 23 computed decisions and two typed input refusals. Cases include:

- Expired/stale FX at the request and a later leg; expiry exactly at leg start is
  invalid. A quote one second before expiry is valid at that planned start.
  Quotes published after the request are withheld.
- Hop/provider partial outages, all-route outages, outage-end exclusion and
  arrival-end inclusion under the existing evaluator's declared time convention.
- Caller-selected fee quotes immediately below/at/above a declared tier boundary.
- Liquidity exactly at its limit and exceeded at the first/later leg; limits
  bind incoming principal before fees, not post-fee proceeds.
- Fees exceeding principal, different minor digits, forward/inverse FX, and
  rejection of an unrelated quote pair or unsupported fee-tier table field.

The oracle uses the frozen hand-derived route IDs, landed amounts and rejection
reasons plus separate 60-digit Decimal arithmetic (`ROUND_CEILING` fees,
`ROUND_FLOOR` conversion). It does not call router private helpers or #663's
truth helpers. It checks per-leg principal = fees + net, currency scaling,
conversion direction, rounding residual, hop chaining, timing, eligibility,
liquidity, outage overlap, destination cost and fees grouped by currency.

Worked case, all amounts in stated minor units:

| Hop | Principal in | Fee | Net | Conversion | Output |
|---|---:|---:|---:|---|---:|
| H1 USD→GBP | 10000 USD cents | 20 USD cents | 9980 USD cents | 0.5 GBP/USD | 4990 GBP pence |
| H2 GBP→EUR | 4990 GBP pence | 15 GBP pence | 4975 GBP pence | 1.6 EUR/GBP | 7960 EUR cents |
| Direct USD→EUR | 10000 USD cents | 110 USD cents | 9890 USD cents | 0.8 EUR/USD | 7912 EUR cents |

The quoted difference is 48 EUR cents in this fixture, conditional on all
supplied terms. The two fee currencies are not summed as if interchangeable.
This is not realised savings. Reference landed8000 EUR cents minus7960 equals
40 EUR cents cost. Inverse EUR/USD1.25 divides USD net by1.25; it does not multiply.
JPY has0 minor digits, so USD98.90 ×150 JPY/USD is14835 JPY, not1483500.

## Fee-tier and freshness limits

The existing hop contract has a fixed fee and percentage, **no tier table or
lower amount bound**. The study's independently selected terms are:

| Amount USD cents | Declared quote tier | Fee USD cents | Landed EUR cents |
|---|---|---:|---:|
| 9999 | low[1,10000]:100 + ceil(0.001A) | 110 | 7911 |
| 10000 | low[1,10000] | 110 | 7912 |
| 10001 | high[10001,1000000]:50 + ceil(0.0005A) | 56 | 7956 |

The fixture verifies range/terms binding independently, and tests actual router
fee application. It does **not** establish automatic provider tier selection.
Adding `feeTiers` to the accepted hop is rejected (`INPUT_FIELDS`, `hops[0]`).
Automatic tier/provider amount validity needs a versioned quote/fee schedule
contract, source/effective dates and per-hop incoming-amount binding. S01/S02
own adoption; this patch does not infer provider policy or silently add fields
to the accepted router input.

FX validity is `quoted_at_and_expires_at_only`: there is no separate maximum
quote-age policy. An old but explicitly unexpired caller quote can still be
valid under that contract; a test retains its original date and marks
`quoteAuthenticity: not_assessed`. Validity is at the supplied request/planned
hop-start times, not a promise at later viewing, approval or execution. A new
request at expiry rejects the route, and an old successful result cannot be
read back under that changed context. Outages, eligibility and liquidity are
caller declarations, not authenticated monitoring, screening or reserved funds.

## Existing evidence and replay

The existing #73 criteria/metrics/outcomes/states shape and #663's own status
functions are reused. The conformance contract is distinct from #663's original
primary experiment. Original development and final outcomes remain `passed`
on their declared synthetic world. Its +98.3bps mean realised-savings result
and poor settlement calibration are not recomputed, generalized or relabeled.
The original registration-time erratum remains unchanged.

From platform/, supported Python3.12.14 and `ci/requirements.lock`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m payment_quote_decision_study --out /tmp/payment-decision-new.json
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_payment*.py' -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_payment_quote_decision_study.py -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm14_payment_routing_experiment.py -v
PYTHONPATH=evaluation:services/quant-engine python -m record_payment_quote_decision --out /tmp/payment-decision-record-new
```

The recorder requires clean committed source after registration and a fresh
output directory. It records the actual canonical counted workers, complete
logs, exact source/file identities and runtime. Empty/skipped/failing suites
cannot qualify; prior attempts cannot be overwritten. Existing `test_*.py` CI
selectors already collect the tests. Host wall time is observational; RSS,
cost and enforced bounds are unmeasured.

## Original issue criteria and exact gates

| Criterion | Supplied here | Remaining acceptance |
|---|---|---|
| Version/schema/units/missing policy | Versioned adapter, exact source/fee/FX units, no-route versus truncated distinction | Approved declaration/shared contract; provider tier/amount and quote-age policy if required |
| Authorized run provenance/artifacts | Frozen synthetic input, source/configuration pins and full artifacts | Rights-bound provider snapshots and authorized model/config/run/artifact admission |
| Distinct GF-M14 validation | Independent quote/outage/fee/liquidity cases; #663 evidence preserved | Permitted dated quotes plus actual fee/settlement/availability outcomes and censoring policy |
| Shared per-attempt evidence | Existing criterion/metric/state shape reused; append-only research record | Durable shared attempt, retry and artifact adoption |
| Counted CI and broader tier | Existing collector and focused local gates | Hosted PR checks and applicable approved-data broader experiment |
| Shared UI | Actual surviving route body, exclusions, quote timestamps and unavailable states | S03 authorized workspace rendering, stale-result handling, permissions and recovery |

#127 remains open. No quote authenticity, guaranteed settlement, sanctions
screening, payment execution or production activation is established. FZKML is
outside this patch.
