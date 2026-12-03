# European forward quote validation and implied volatility

Refs #201 / GF-M89. Producer `gefi_quant.quote_iv.quote_iv`, version
`quote-iv-black76-1.0.0`. This is the first bounded numerical slice, not completion
of the catalogue volatility-surface service or its full registered experiment.

## Convention and primary references

Supported: European call/put options on one supplied positive forward, with a
supplied positive discount factor and positive strike, no displacement, no early
exercise, dividends/carry inference, futures margin convention or smile model.
For annualized volatility sigma, standard deviation is sigma*sqrt(T):

`d1=log(F/K)/(sigma*sqrt(T))+sigma*sqrt(T)/2; d2=d1-sigma*sqrt(T)`

`C=D*(F*Phi(d1)-K*Phi(d2)); P=C-D*(F-K)`.

The zero-time/zero-volatility price is discounted intrinsic value. OTM pricing
plus parity avoids cancellation against large intrinsic values. Only a computed
negative OTM time value within8ULP of the price scale can be floored to zero;
a larger negative result fails. This is binary64 numerical pricing, not posted
cash arithmetic.

Conventions were checked against the primary QuantLibv1.40
[formula declaration](https://github.com/lballabio/QuantLib/blob/v1.40/ql/pricingengines/blackformula.hpp)
and [formula implementation](https://github.com/lballabio/QuantLib/blob/v1.40/ql/pricingengines/blackformula.cpp).
QuantLib itself was **not executed**. The independent reference engine actually
executed is mpmath1.3.0, with80decimal digits; see its primary
[Gaussian/error-function documentation](https://mpmath.org/doc/1.3.0/functions/expintegrals.html).
Production code is independently implemented using Python's standard library.

## Input and output contract for owners

Complete model-local input examples are in quote-iv-2026-12-03-inputs.json and
`tests/quote_iv_reference_inputs.py`; Session02 owns the shared production schema.

Root fields: currency, minorDigits, underlyingId, valuationDate,
pricingConvention=`european_black76_forward`, volatilityUnit=`annualized_decimal`,
dayCount=`ACT/365F`, solver, quotes and requestedAssurance. Unknown/missing fields
fail. There must be1..64quotes. Identity/source references are caller declared,
not independently authenticated or registry approved.

Each quote supplies id, sourceId, contractType=`european_forward_option`, expiryDate,
yearFraction, strike, optionType, forward, discountFactor, bid and ask. Decimal
numbers are strings, at most12fractional digits; no NaN/Infinity/exponent notation.
F and K are positive and at most1,000,000;0<D<=10; prices are nonnegative and at
most1,000,000. D>1 is permitted without inventing a rate. Actual calendar dates
determine ACT/365F T exactly,0<=T<=50. The explicitly supplied year fraction must
match within1e-12years; the exact rational day-count fraction is returned.

**Prices are currency per one underlying unit, unrounded binary64 values.**
minorDigits is display context only. Prices, vega and residuals must not be
converted to integer cash strings or lot-level contract values. Annualized decimal
sigma, sigma*sqrt(T), total variance sigma²*T and price units are distinct.

The solver supplies maximum annual volatility(0,5], absolute price tolerance,
absolute annual-volatility tolerance, minimum vega, maximum iterations(1..128)
and parity tolerance. Price/volatility/parity tolerances are in[1e-12,1e-4] in
their declared units; minimum vega is nonnegative. The ordinary reference uses
1e-10price/volatility/parity tolerances and1e-9minimum vega.

Malformed individual quotes retain controlled exclusions while other valid quotes
can proceed. Duplicate quote IDs fail the batch. Duplicate contract quotes and
conflicting same-expiry forward/discount contexts are excluded, not silently
pooled. Each expiry/strike/type has at most one supported market quote.

## Validation, inversion and failure semantics

Point-price bounds are D*max(F-K,0)..D*F for calls and
D*max(K-F,0)..D*K for puts. For executable spreads, ask below intrinsic or bid
above the upper bound fails. A bid below intrinsic by itself is not an arbitrage
violation. The chosen midpoint must separately lie inside the point-price bounds.

Matching calls/puts require the forward parity value D*(F-K) to lie between
Cbid-Pask and Cask-Pbid, within declared tolerance. Midpoint parity residual is
reported but is not required to be zero inside a valid spread interval.

Bisection is bounded to the configured[0,maxVolatility] bracket and128iterations.
Finite-root convergence requires **both** price residual and bracket-width
tolerances. Outputs retain actual iterations, residual, bracket, vega and failed
candidate. No failed candidate is turned into accepted implied volatility.

At expiry there is no identifiable volatility. An exact upper-bound price has
no finite implied volatility; a near-upper price is separately tagged as
unidentifiable at the declared price tolerance. A quote outside the configured
volatility bracket stays unavailable. At the zero-volatility boundary the ATM
right-hand vega is D*F*sqrt(T)/sqrt(2pi), whereas OTM/ITM local vega is zero.
An ill-conditioned numerical root remains a candidate with null accepted IV.

The full artifact contains every original input, quote result/exclusion, parity
diagnostic, model/version, configuration digest and canonical artifact digest.
The fitter pins those exact artifact bytes. Local half-spread/vega is only a
linearized price-resolution diagnostic, never a statistical confidence interval.

## Actual independent reference design

`build_black76_reference.py` imported no production model. It executed mpmath1.3.0
at80digits for11known-parameter prices/vegas, including discount factors below
and above1 and two tenors. Six also executed the direct lognormal terminal-payoff
integral and agreed with the analytical expectation within1e-65. Quote inputs are
independently rounded half-even to12decimals. `build_atm_inverse_reference.py`
uses the separate identity sigma=2*sqrt(2)*erfinv(P/(D*F))/sqrt(T), including a
one-day leap-date reference; it does not use production bisection.

The32-case quote study includes those independent prices and inverse references,
matching/failed spread parity, crossed/unsupported contracts, bounds, expiry,
zero/upper boundaries, a deliberately exhausted solver, conditioning policy,
calendar mismatch and proof-required blocking. Eight test methods additionally
check input immutability, extra round trips, extreme moneyness and controlled
malformed configurations. Round trips supplement rather than replace the oracle.

Complete observations, expected checks and actual outputs are retained with
source/runtime/input/module/log identities. Independent fixture builders and
their actual commands/hashes are preserved. Production and CI tests need only
Python3.11+stdlib; mpmath is an optional pinned oracle dependency, installed in
a separate temporary research environment and never added to production locks.

Archived raw binary64 diagnostic bytes identify an actual source/OS/runtime;
they are not a promise of byte identity across different libm implementations.
Reference numerical comparisons use declared tolerances and retain actual
observed values/differences. Any cross-runtime owner admission must preserve the
immutable receipt and execute the comparison plan rather than rewrite the archive.

## Adoption and remaining gates

Session02: root currency/display context, explicit per-underlying price units,
annualized volatility units and per-path numeric tolerances; preserve quote
exclusions, price residuals, failed candidates, artifact identity and actual
runtime. Keep this study separate from frozen154/39 and extended194/44.
Session01: bounded standard-library JSON producer, no network/market-data fetch
or trading side effects; stamp actual source/environment and immutable bytes in
the accepted run/receipt contract. Session05: show units, exclusions, bounds,
spread residuals and conditioning; a converged but ill-conditioned candidate is
not an available quote IV.

Next numerical slice is a separate bounded Black total-variance term-curve fit,
with flat strike slices, weighted convex objective, monotone variance, explicit
interpolation/extrapolation and grid diagnostics. It does not claim SABR/Heston
smile calibration or future realized-volatility forecasting. Full GF-M89,
professional/market-use acceptance and complete-workload proof remain gated;
proof-required attempts return blocked/UNSUPPORTED_CAPABILITY.
