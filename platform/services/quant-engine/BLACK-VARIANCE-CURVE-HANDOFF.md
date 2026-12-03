# Bounded Black total-variance calibration

Refs #201 / GF-M89. Producer `gefi_quant.black_variance_curve.black_variance_curve`,
version `black-term-variance-1.0.0`. Depends on the immutable European quote/IV
artifact from #368. This is a flat-strike term-variance model, not SABR/Heston
smile calibration, a GARCH forecast or completion of the full volatility service.

## Primary basis and supported representation

The primary QuantLibv1.40
[BlackVarianceCurve source](https://github.com/lballabio/QuantLib/blob/v1.40/ql/termstructures/volatility/equityfx/blackvariancecurve.cpp)
represents total variance, anchors it at zero time, permits monotone variance and
uses linear variance interpolation. This implementation uses those mathematical
conventions but explicitly disables extrapolation. QuantLib was not executed.
The objective/weighted pooling basis was read in de Leeuw, Hornik and Mair,
[JSS2009](https://www.jstatsoft.org/article/view/v032i05), including the authors'
[updated primary vignette, sections2/3](https://cran.r-project.org/web/packages/isotone/vignettes/isotone.pdf).
No R/isotone execution is claimed.

At each calibration expiry i there is one parameter w_i=annualizedSigma_i²*T_i.
Volatility is flat across strike. Between expiry knots, interpolate **total
variance**, including w(0)=0, then recover sigma(T)=sqrt(w(T)/T). Do not interpolate
volatility itself. At expiry there is no identifiable annualized volatility.
Queries outside[0,last calibrated T] or outside the configured moneyness range
remain unavailable. Query forward/discount inputs are supplied independently;
there is no inferred forward/discount interpolation or future-volatility forecast.

## Complete model-local producer contract

Root fields are modelPolicy=`flat_strike_black_total_variance`, quoteArtifact,
observationWeights, minimumCalibrationQuotes, requireHoldout,
maximumTotalVariance, maxMerges, maximumWeightedVarianceRMSE,
maximumAbsolutePriceResidual, diagnosticMoneyness, diagnosticTolerance,
sensitivityBump, queries and requestedAssurance. Unknown/missing fields fail.
Examples and every reference input are in black-variance-curve-2026-12-03-inputs.json.

The input money/display context is **`/quoteArtifact`**, with result context at
root. Prices remain unrounded currency per one underlying unit; minorDigits is
display context, not posted money. Annualized sigma, total standard deviation,
total variance, normalized call prices and objective units are distinct. Session02
owns any new shared selector/schema/admission; none is authored here.

The quote artifact must have the exact supported producer/version and a valid
self-digest. Its source inputs are semantically replayed. Types, identities,
statuses and discrete outcomes must match. Raw binary64 prices/residuals may vary
within max(2*source price tolerance,1e-12*scale); IV/bracket values within twice
the source volatility tolerance; vega/spread-resolution diagnostics within
1e-10*scale. Each actual difference is returned. This preserves archived bytes
and source identity; it is **not registry authentication**. Session01 independently
observed only price/residual last-bit differences across macOS/Linux for #368.

Every accepted quote has exactly one supplied positive weight and role
`calibration` or `holdout`. Roles and acceptance thresholds are input commitments,
not selected after inspecting a held-out result. Unsupported/excluded source
quotes prevent a usable fit and retain their controlled reasons. Too few
calibration quotes remain unavailable. Up to64quotes and16calibration tenors are
supported. This synthetic split tests numerical mechanics, not predictive utility.

## Objective, bounds and convergence

Minimize `sum_calibration qWeight*(w(expiry)-sourceIV²*T)²` subject to
`0<=w_1<=...<=w_n<=maximumTotalVariance` (cap in[0,100]). Weights are supplied
dimensionless assumptions, not implicitly statistical precision estimates.
The optimization uses exact rational arithmetic on the archived decimal
representations of IV estimates; this does not make market IV or prices exact.

Initialization is the unconstrained weighted total-variance mean at each expiry.
Bounded PAVA pools violating adjacent blocks using the original weighted sums,
clipping each block mean to the common parameter bounds. At most n-1merges are
needed; caller maxMerges is0..15. If it is exhausted, the partial blocks/targets
are retained with no curve. A finished solution returns its exact objective,
actual merge count, parameter bounds, blocks and binding-bound flags.

The fitting objective is in total-variance space. Separate outputs report
in-sample weighted price RMSE, maximum absolute price residual and held-out price
RMSE. Missing holdout is not_run with null error. A required holdout outside the
non-extrapolating representation is inconclusive and prevents acceptance.
The configured RMSE and absolute price gates apply as declared, never as a
threshold chosen from the final observations.

## Required diagnostics and failure states

- Variance bounds and monotonicity must hold.
- Every represented tenor is priced on3..21strictly ordered moneyness points.
  In units C/(D*F) versus K/F, check price bounds, decreasing calls, vertical
  spread slopes in[-1,0], and nonnegative divided-difference convexity.
- Check normalized Black calendar monotonicity at fixed moneyness, including the
  zero-time intrinsic anchor. This is a conditional model diagnostic, not a
  general executable-market calendar-arbitrage guarantee under unspecified carry.
- Input midpoint strike grids are also required to be consistent where the
  relevant pairs/triples exist. Prefer call midpoint, else convert put midpoint
  by parity. Report checkability; a sparse grid does not prove absence of a
  violation. This conservative midpoint-quality rule is not a claim that every
  midpoint violation creates executable arbitrage inside broad spreads.
- Distinct exact decimal strikes must remain distinct in the binary64 diagnostic
  representation. Collapsed grids fail or remain explicitly rejected; no silent
  division by zero, deduplication or false convexity pass is allowed.
- Every calibration observation receives up/down total-variance bumps, bounded
  at zero, followed by a fresh constrained solution. Exact parameter deltas are
  retained. A failed required sensitivity run prevents acceptance.

A fit that fails any required diagnostic retains `candidateCurve` and residuals
but has `accepted=false`, `curve=null`. Optional queries are then labelled
`candidate_only_not_accepted`; they are not usable accepted prices. Independently
invalid/outside-representation queries retain their own unavailable states.

Parameter sensitivity is a finite local response of this constrained objective,
not a statistical confidence interval. Parameter uncertainty remains not_run
without a sampling/error model. Flat strike slices cannot establish smile fit.

## Versioned numerical artifact and actual runtime

The curve definition seals source quote-artifact identity, currency/underlying,
valuation/day count, exact knots and representation policies. Its versionId hashes
that mathematical definition; the curve artifact digest also binds derived
binary64 displays. A version ID alone is not approval or authorization.

`measuredRuntimeSeconds` actually measures artifact replay, fitting, diagnostics,
sensitivity and queries, before final digest serialization. The execution digest
binds the resulting timed record. Repeated executions can have identical curve
definitions but distinct timing/artifact bytes. Preserve every execution; do not
use strict full-byte replay for a timed receipt. Re-execute the declared reference
checks and retain complete observed outputs, per-path numeric differences and
actual runtime. Hard bounds include16tenors,64quotes,21grid points,32queries and
15pool merges; no broad empirical runtime claim follows from one host's timings.

## Independent references and owner handoff

The19-case study uses independent mpmath1.3.0/80digit quote inputs plus hand
solutions. For example: sigma0.2 gives w1=0.04,w2=0.08;0.16and0.02 pool to0.09;
weights3:1 instead give0.125; a1e-6bump in one equal-weight pooled observation
moves both parameters by5e-7. At T=547/365, interpolation between0.04and0.18 gives
w=1002/9125 and sigma=sqrt(1002/13675). Expected parameters never come from the
fitter or its solved IV values. The quote producer is used only to prepare the
intended versioned input artifact from independently specified prices.

Ten collected test methods cover every independent case, full input immutability,
artifact tampering/cross-runtime comparison, required failures, holdouts, zero
variance, queries, precision collapse, work limits and timing separation. A
different oracle enumerates all contiguous partitions for small weighted problems
and compares every exact optimum to PAVA, including binding/zero parameter caps.
Complete observations, numeric differences, reference engine/commands, source,
runtime and input/module/log digests are retained. Production/ordinary tests use
Python3.11+stdlib only; the optional oracle dependency is isolated from production.

Session02: adopt `/quoteArtifact` input units and root outputs, exact variance
ratios, binary64 price tolerances, required diagnostics, runtime observations and
source quote/curve/execution identities in the accepted shared contracts. Register
this separate study; leave154/39,194/44 and all historical reference bytes intact.
Session01: bind the actual input/source/environment and immutable quote/curve
bytes; do not treat a candidate or a digest match as an accepted authorized fit.
Session05: expose fit/holdout residuals, limited flat-strike scope, checkability,
unavailable extrapolation, sensitivity and actual runtime without a forecast or
statistical-confidence label. No owner production code is changed in this slice.

Full GF-M89, empirical market/forecast performance, professional approval and
complete-workload proof remain gated. Proof-required attempts stay blocked with
UNSUPPORTED_CAPABILITY. The bounded numerical reference study can pass separately.
