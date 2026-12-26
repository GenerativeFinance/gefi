# GF-M14 bounded cross-border payment route recommendation (issue #127)

`gefi_quant.payment_router.recommend_route` and `evaluate_routes`, version `payment-router-1.0.0`. This is a deterministic, model-local route enumerator and ranker over a corridor graph declared by the caller, for the Cross-Border Payment Router catalogue item. It is recommendation only. No payment is authorised, initiated or transmitted, and every result carries `paymentInitiation: not_supported_recommendation_only`. GF-M14 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- Payment: `paymentId`, `sourceNode` / `destinationNode` (they must differ), `sourceCurrency` / `destinationCurrency`, a positive integer `amountMinor`, and `referenceRate` (destination major per source major, > 0; it must be 1 for same-currency payments). It also has `requestTime` and an optional `deadline`. Times are UTC `YYYY-MM-DDTHH:MM:SSZ`.
- `currencies`: ISO code -> minor digits (0..6). `search`: `maxHops` 1..6 and `maxPaths` 1..10000. `objective`: `min_cost` | `earliest_arrival`.
- Hop (1–500 hops) fields:
  - `hopId`, `provider`, `fromNode`, `toNode`, `fromCurrency`, `toCurrency`;
  - `fixedFeeMinor` (≥ 0, in fromCurrency) and `percentageFee` in [0,1);
  - `cutoffTime` `HH:MM` UTC and `settlementMinutes` 0..43200;
  - boolean `complianceEligible`, `sanctionsCleared` and `available`;
  - `maxAmountMinor` (a liquidity limit, or null);
  - `fxQuote`, which must be null for same-currency hops. Otherwise it is `{quoteId, baseCurrency, quoteCurrency, rate (quote per 1 base), quotedAt, expiresAt}`, and the pair must be the hop's currencies in either direction.
- `evaluate_routes`: 1–200 replay cases `{caseId, router, observed: null | {routeId, landedAmountMinor, arrivedAt}}` and `baseline: cheapest_direct | fastest_direct`.

## Decision rules (also returned in `rules`)
- Enumeration is depth-first over hops sorted by hopId, starting at the source.
  - Only simple paths are allowed (no node is revisited), and each hop's fromCurrency must equal the running currency.
  - A candidate ends at the destination node in the destination currency and has at most `maxHops` hops.
  - Enumeration stops after `maxPaths` candidates. `searchExhaustive` is false only if more candidates existed.
- Fees: `fee = fixed + ceil(pct * amountIn)` and `net = amountIn - fee`. A route with `net <= 0` is rejected with `fees_exceed_amount`.
- Conversion: the effective rate is `rate` when `baseCurrency == fromCurrency`, otherwise `1/rate`. Then `exact = net * effective * 10^(toDigits - fromDigits)` and `out = floor(exact)`; the residual in [0,1) is reported. Conservation is checked explicitly: `amountIn = fee + net`, `out + residual = exact`, and each hop's input equals the previous hop's output. A failure raises `AMOUNT_CONSERVATION`.
- Point in time: quotes with `quotedAt > requestTime` are withheld (`quote_withheld_after_request`). They are counted and listed in `withheldQuotes`. A quote is expired (`expired_quote`) when the hop's start time is at or after `expiresAt`. A cross-currency hop without a quote is rejected with `no_quote`.
- Timing: the first hop starts at the request time, and each later hop starts at the previous hop's arrival. A start later than that UTC day's cut-off is `missed_cutoff`; a start exactly at the cut-off is accepted, and there is no next-day rollover. Arrival = start + settlementMinutes. A final arrival after the deadline is `misses_deadline`.
- Eligibility reasons: `hop_unavailable`, `ineligible_compliance`, `ineligible_sanctions`, `insufficient_liquidity` (amountIn > maxAmountMinor).
- A route is feasible only if it has no rejection reason. Every reason on every hop is listed.
- Cost: `referenceLanded = amountMinor * referenceRate * 10^(destDigits - sourceDigits)` and `cost = referenceLanded - landed`, in exact destination minor units. Cost can be negative.
- Ranking:
  - `min_cost` sorts by (cost, arrival, hops, routeId);
  - `earliest_arrival` sorts by (arrival, cost, hops, routeId).
- Rejected routes are listed by routeId. With no feasible candidate, `result: no_feasible_route` and `recommendedRoute: null`.
- Each feasible route reports per-hop amounts and fees, `feesByCurrency`, quote expiries with `earliestQuoteExpiry`, arrival time and elapsed minutes.
- Evaluation: the chosen route is rank 1 under the case's objective. The baseline is the best feasible single-hop route under min-cost (`cheapest_direct`) or earliest-arrival (`fastest_direct`) ordering. Per case:
  - `savingsDestinationMinor = chosen landed - baseline landed`;
  - `arrivalAdvanceMinutes = baseline arrival - chosen arrival`;
  - when the observed route matches the chosen one: `landedErrorMinor = predicted - observed` and `settlementErrorMinutes = observed - predicted`;
  - mismatched observations are excluded and labelled.
- Evaluation aggregates are computed per destination currency, never across currencies: route and baseline availability, mean savings, better/equal/worse counts, mean and mean-absolute landed error, the rate of settlements on or before the predicted time, and mean lateness. `selectionLatency` is `not_measured`.

## Units and exactness
Amounts and fees are integer minor units of their stated currency. FX rates, residuals, costs and the evaluation means are exact `{numerator, denominator}` ratios. Latency is in integer minutes and times are UTC instants. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of the declared hops.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_AMOUNT`, `AMOUNT_RANGE`, `NEGATIVE_DOMAIN`, `NONPOSITIVE_AMOUNT`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_INTEGER`, `INVALID_CURRENCY`, `CURRENCY_TABLE`, `UNDECLARED_CURRENCY`, `INVALID_TIMESTAMP`, `INVALID_TIME`, `INVALID_FLAG`, `SELF_LOOP`, `FEE_RANGE`, `FX_QUOTE_NOT_ALLOWED`, `QUOTE_CURRENCY_MISMATCH`, `NONPOSITIVE_RATE`, `QUOTE_WINDOW`, `SAME_ENDPOINT`, `REFERENCE_RATE_POLICY`, `DEADLINE_BEFORE_REQUEST`, `INVALID_OBJECTIVE`, `HOP_COUNT`, `DUPLICATE_HOP_ID`, `AMOUNT_CONSERVATION`, `BASELINE_POLICY`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`. Route infeasibility is not an error: it is reported as rejection reasons.

## Tests
`tests/test_payment_router.py` has 12 methods:
- hand-computed min-cost ranking: H2>H3 has fees 500 USD and ceil(399.8) = 400 EUR and lands 1,498,500 JPY at cost 1,500; direct H1 has fee 3,500 and lands floor(1,489,767.5) with residual 1/2 at cost 10,233. Also the rejected sanctions-ineligible/expired route, and a cycle that is excluded;
- the earliest-arrival objective and deadline rejection;
- conversion direction: an inverted EUR/USD 1.25 quote divides (799,600), the equivalent forward quote gives the identical result, and a quote with mismatched currencies is an error;
- an expired quote at exactly the expiry is rejected, a missed cut-off is rejected, and a start exactly at the cut-off is accepted;
- a future-dated quote is withheld, plus insufficient liquidity, outage and compliance flags;
- an explicit `no_feasible_route` (both when fees exceed the amount and when there is no structural path);
- bounded search: maxHops = 1, and maxPaths truncation flagged as not exhaustive;
- amount conservation and hop chaining across six amounts, from 1 to 1e12+7;
- evaluation vs cheapest direct, with savings 8,733 JPY, arrival advance -150 min, landed error 500, lateness 30 min, availability 2/3 vs 1/3, a mismatched observation excluded, and a separate USD group;
- specific error codes;
- `proof_required` blocked;
- immutability and independence from hop order.

Observed results: 12/12 for the module. The full quant suite ran 341 tests, all OK; that count includes other concurrently added slices.

## Not claimed
No payment is initiated, and no quote authenticity, liquidity, availability or settlement is verified or guaranteed. All of these are inputs declared by the caller. No sanctions or compliance screening is done: the eligibility values are input flags. Settlement latency is a declared constant, and there is no delay prediction, holiday calendar or next-day cut-off rollover. Any "savings" are conditional on the declared quotes and fixtures, and the baseline is a declared direct-route rule, not a market benchmark. Selection latency is not measured. These are arithmetic conformance tests, not evidence of predictive or cost-saving utility. No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Fee-tier routes: declaration and replay evaluation (#127)

`payment-router-fee-tiers-1.0.0` now has a declaration. `gefi_quant.payment_tier_eval.evaluate_tier_routes` (`payment-tier-route-eval-1.0.0`) compares its recommendations with a direct-route baseline. The baseline has its own complete single-hop search, so `maxPaths` can no longer hide it, and truncated cases are summarised apart from complete ones. `payment_router.evaluate_routes` keeps its behaviour. Settlement error is reported in exact seconds, with minutes truncated toward zero. The declaration states two router limits: `requestTime` must be before year 9999, because a later arrival raises an untyped overflow, and converted amounts and fees can exceed 64 bits. The evaluation refuses such an arrival as `DATE_RANGE`. Both versions are declared, not dispatched, and neither has a registered study. Recommendation only.
