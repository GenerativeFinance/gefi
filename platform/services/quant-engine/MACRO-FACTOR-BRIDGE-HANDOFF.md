# GF-M01 two-step factor/Kalman bridge — Refs #114 #81

`gefi_quant.macro_factor_bridge.factor_nowcast`, version
`macro-factor-bridge-1.0.0`, is a separately identified numerical research
component. `macro_nowcast.py` and its OLS version, retained protocols and earlier
study outcomes are unchanged. In particular, the existing final unemployment
failure in [the original replay](../../evaluation/GFM01-VINTAGE-REPLAY.md) stays
failed. This component supplies no new empirical accuracy result or release.

## Statistical method and supported profile

One quarterly target and one geography, one to three monthly indicators, four
to two hundred contiguous training quarters before the target. Origin and
previousOrigin must be in the target calendar quarter. Target GDP/inflation/
unemployment units and transformation/annualisation rules reuse the existing
validated vocabulary; values are not silently transformed or annualised again.
This entry is not a nowcast of an already ended quarter in the release gap.

1. Freeze latest release vintages at the origin, using strict UTC publication
   timestamps, vintage order, actual calendar years and matching geography.
   A later-published revision of a past period stays unavailable until release.
   A reference month after its publication month is rejected. Source identifiers
   and values remain caller declarations, not authenticated official observations.
2. Use **training months only** for observed-cell means/scales and iterative
   rank-one PCA completion. Completion does not modify observed cells and is
   not the likelihood EM algorithm. Constant/insufficient columns are disclosed;
   an unidentified leading factor or unconverged completion is unavailable.
3. Fit a zero-intercept monthly AR(1) to the completed factor. Constrain its
   coefficient to the supplied stationary range, estimate innovation and
   diagonal observation variances with a declared numerical floor, and retain
   the unconstrained coefficient. No current-quarter input or target is fitted.
4. Filter the state `[f_t,f_(t-1),f_(t-2)]` through every calendar month, including
   empty months. Missing measurements cause prediction, never zero observations.
   Independent scalar measurement updates use Joseph-form covariance. Future
   target-quarter months have no observations and are forecast through state
   transitions. Parameter fitting does not smooth future target information
   back into training. Earlier training revisions visible at the origin are
   allowed and identified by their exact selected-release digest.
5. Fit an intercept/slope bridge from historical filtered quarter-factor
   averages to visible training target labels. The quarter average is a learned
   proxy; **it is not Mariano–Murasawa GDP-growth temporal aggregation**.
6. Return the target estimate, conditional Gaussian plug-in interval, full
   cross-lag factor covariance, fit diagnostics and actual last-release and
   unchanged OLS-bridge comparisons. A missing benchmark stays unavailable.

The interval includes conditional factor uncertainty, target regression
residual variance and a regression parameter term. It omits uncertainty in
estimated loadings/dynamics and does not establish empirical coverage. Zero
predictive variance is unavailable rather than a spurious certain forecast.
`intervalCalibration:not_established` is required. This is not full joint
maximum-likelihood mixed-frequency factor estimation or serial-idiosyncratic AR.

When no current-quarter indicator is visible, the state can still produce a
model-only prediction, explicitly labelled `predictionOnly:true`. The original
OLS bridge remains unavailable in that case; its status is not overwritten.
New/revised release identities and a total forecast revision are returned, with
parameter-refit effects included. No additive orthogonal-news attribution is
invented. A target already released at an origin is flagged; it cannot be scored
as an unreleased forecast in an approved evaluation.

## Exact-reference and conformance observations

The scalar Gaussian reference has phi1/2, innovation variance3/4, observation
noise1 and observations1,2. The final current factor mean is16/15; the three-lag
average is13/18. Production matches a separately computed dense Gaussian
posterior/covariance within1e-14, including reversed multi-indicator update order.

An additional end-to-end reference uses exact Fractions in unstandardized
coordinates. It independently obtains phi15/17, the filtered historical quarter
features, OLS bridge, point and predictive variance. Production agrees within
1e-10. This checks the full pipeline rather than comparing it with its own
residual fields.

On the earlier **invented** S09 four-quarter example: point12.611764689042,
conditional80% interval[11.204571505216,14.018957872868], last release9 and
unchanged OLS12.55, in the declared target percent units. This is not measured
forecast accuracy. No actual country data, new holdout, MAE/RMSE result or
calibration study is claimed by this reference.

Sixteen new numerical methods plus nine unchanged nowcast and six unchanged
macro-signal methods pass:31/31. Five additional declaration methods validate
eight complete worked interfaces, all source/import pins, GDP/inflation/
unemployment conventions, model-only forecasts, unavailable/proof states and
wire refusals. Future-release canaries preserve estimates/intervals/parameters
while correctly changing the whole-request digest. Current-quarter outcomes
never enter training. Cross-geography releases, false annualisation integers,
invalid periods, duplicate vintages, future reference periods and bad origins
fail closed.

## Versioned wire and runtime

`declarations/macro-factor-bridge-1.0.0.json` closes input/output shapes, pins the
six-file local producer closure and identifies the old OLS producer as historical,
not this new component's experiment. `-example.json` records eight complete
interfaces. These are version declarations, not an activated registry entry.

Pinned Python3.12.14/NumPy2.2.6 are already in the repository CI lock. Estimation
and filtering use float64; only input parsing and selected-release identity retain
exact rational decimals. Numeric displays use the existing12-place half-even
formatter. Rounded diagnostic coefficients/covariances are not a serialization
format for re-execution. Retain original configuration, selected data, complete
producer bytes and actual environment/BLAS identity. Cross-BLAS bit equality is
not promised. Example numerical displays use a prespecified absolute1e-9
regression tolerance; adjacent convergence-iteration counts may differ by one.
Statuses, structure, source/configuration digests and wire refusals stay exact.
Independent Gaussian/rational references use the tighter tolerances above.

## Owner integration and remaining validation

S06 must bind current project/tenant authority, admitted source/vintage snapshots,
declaration/configuration, interpreter/environment, attempt and canonical result
artifacts before product execution. Source strings cannot authorize another
tenant or attest data rights. No API/database/shared contract/CI/UI change,
official-data retrieval, financial approval, real trade, privacy or proof is
performed. `proof_required` remains blocked/UNSUPPORTED_CAPABILITY and
complete-workload proof unsupported. Registered experiment status remains not_run.

Existing CI discovery collects the new quant/evaluation methods. A separate
preregistered walk-forward study must compare this version against last release
and the original statistical bridge, report each target/geography/horizon's
MAE/RMSE, interval coverage/calibration and revision stress, and preserve failures.
Real validation still requires approved authentic first/revised vintages and
appropriate release/transform policies. This PR does not complete or close #114.

Method context: [Bańbura and Modugno, ECB1189](https://www.ecb.europa.eu/pub/pdf/scpwps/ecbwp1189.pdf)
describe the substantially richer missing-data likelihood approach;
[statsmodels DynamicFactorMQ](https://www.statsmodels.org/stable/generated/statsmodels.tsa.statespace.dynamic_factor_mq.DynamicFactorMQ.html)
documents why mixed-frequency growth aggregation needs care. This bounded
two-step bridge neither implements nor claims those full methods.
