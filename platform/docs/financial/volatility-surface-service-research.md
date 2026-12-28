# Volatility Surface Service (GF-M89): research dossier and validation design

**Research date:** 7 December 2026  
**Product:** [GeFi Volatility Surface Service](https://gefi.io/explore/models/volatility-surface-service)  
**State:** **Research specification — not runnable or market-validated.** This document is a proposed scientific and product contract, not a newly deployed model or observed performance report.

> **Evidence boundary.** GeFi has implemented bounded European Black-76 implied-volatility inversion and a flat-strike monotone total-variance curve, with a passed *constructed-data* GF-M89 protocol. The existing raw-SVI smile fitter belongs to the separate GF-M64 work. Nothing reviewed establishes an authorized end-to-end SABR/Heston/eSSVI production surface, realized-volatility forecast, licensed live option feed, market holdout result, or global no-arbitrage proof. A good in-sample calibration is not a claim of executable mispricing or reliable hedging.

## 1. Research conclusions and recommended direction

1. **Model the price surface, display implied volatility.** European option prices under a common pricing convention are the fundamental observable; volatility is a price-inversion coordinate. Smooth implied volatilities need not correspond to arbitrage-free prices. Price bounds, strike monotonicity/convexity, parity, maturity consistency and wing behavior matter jointly ([Gatheral & Jacquier, 2014](https://doi.org/10.1080/14697688.2013.819986); [Breeden & Litzenberger, 1978](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2642349)).
2. **Market-data quality is part of the model.** Every quote needs contract identity, bid/ask, timestamp, carry/forward inputs, rights, provenance and exclusions. Cboe distinguishes American-style binomial implied volatility and European-style forward/discount inversion in its published methodology ([Cboe methodology](https://cdn.cboe.com/resources/indices/governance/Cboe_American_and_European-Style_Theoretical_Options_Calculation_Methodology.pdf)).
3. **Use a model ladder, not interchangeable toggles.** Black-76 and a flat-strike term curve are useful numerical baselines; raw SVI fits individual expiry smiles; constrained SSVI/eSSVI is the leading research candidate for a coherent European implied surface. SABR is a rates/FX smile candidate (with normal/shifted variants); Heston models dynamic stochastic variance; GARCH forecasts conditional historical-return variance, not an option-implied surface by default ([Hendriks & Martini, 2019](https://www.risk.net/ja/node/6555351); [Heston, 1993](https://doi.org/10.1093/rfs/6.2.327); [Empirical Option Pricing Models](https://doi.org/10.1146/annurev-financial-111720-091255)).
4. **Arbitrage diagnostics are necessary even when fit error is small.** Validate both discrete quote grids and continuous representation constraints, distinguish executable bid/ask arbitrage from midpoint-shape abnormalities, and show the exact supported region. A no-violation result on a finite grid does not certify every strike, maturity or wing.
5. **Publish errors and missing evidence.** Each model/underlying needs held-out price errors, bid/ask coverage, excluded-quote counts, no-arbitrage diagnostics, calibration stability, runtime, independently evaluated uncertainty where possible, and the reference-version identity. Realized-volatility prediction scores must remain absent until an independent realized-return study.
6. **Approval is not implied by an experiment passing.** Use the existing [activation policy](model-capabilities.md) to distinguish synthetic mathematical evidence, accepted model version, project authorization and market-use readiness.

## 2. What actually exists in the GeFi repository

| Component | File / evidence | Established capability | Important limitation |
|---|---|---|---|
| Live product page | [GF-M89 public page](https://gefi.io/explore/models/volatility-surface-service) | Research specification; Run disabled | No published runnable customer service |
| Historical product write-up | [Legacy model](../../../archive/2026-jekyll-claims/_models/volatility-surface-service.md) | Intended SABR/Heston/GARCH features | Aspirational description and historical GA metadata, not activation |
| European quote inversion | [Producer](../../services/quant-engine/gefi_quant/quote_iv.py), [handoff](../../services/quant-engine/QUOTE-IV-HANDOFF.md) | Black-76 call/put, explicit forward and discount, bid/ask and put-call parity checks, bounded IV solver and exclusions | No American options, normal-vol markets or cross-strike smile |
| Monotone term curve | [Producer](../../services/quant-engine/gefi_quant/black_variance_curve.py), [handoff](../../services/quant-engine/BLACK-VARIANCE-CURVE-HANDOFF.md) | Flat-strike total variance; bounded PAVA fit, variance-linear interpolation and diagnostics | No cross-strike smile, extrapolation or empirical market fit |
| SVI from separate GF-M64 | [Raw-SVI producer](../../services/quant-engine/gefi_quant/svi_fit.py), [tests](../../services/quant-engine/tests/test_m64_svi_fit.py) | Per-expiry SVI fit, wing/finite-grid butterfly and calendar diagnostics | Report-only violations; not structural no-arbitrage SSVI or a GF-M89 activation |
| GF-M64 options residual service | [vol_arb.py](../../services/quant-engine/gefi_quant/vol_arb.py) | Model-vs-quote residual/Greek diagnostics on a supplied Black-76 per-expiry volatility | Residuals are not proof of tradeable arbitrage |
| GF-M89 synthetic protocol | [Protocol](../../evaluation/gfm_protocols/GF-M89.json), [measure](../../evaluation/gfm_measures/gf_m89.py), [reported results](../../evaluation/GFM-EXPERIMENTS.md) | Constructed quote and flat-variance tests passed in [PR #414](https://github.com/GenerativeFinance/gefi/pull/414) | Market-heldout-error and realized-volatility forecast error unavailable; no proof |
| Shared platform | [Model capabilities](model-capabilities.md), [evidence coverage](experiment-coverage.md) | Explicit version/evidence/authorization separation | A passed GF-M89 result does not itself enable a project run |

**Implementation discipline:** build inside the current quant-engine and shared project workspace; use the existing admission/receipt/model-version contracts rather than inventing competing schemas. Do not rewrite frozen protocol criteria to accommodate a new fit. Avoid changing admitted producer bytes in a documentation PR.

## 3. Conventions and mathematical foundation

### 3.1 European Black-76 forward coordinates

For positive forward \(F_T\), strike \(K\), discount factor \(D_T\), annualized decimal volatility \(\sigma\), and strictly positive time \(T\) in declared year fractions:

\[
d_1=\frac{\ln(F_T/K)+\frac12\sigma^2T}{\sigma\sqrt{T}},
\quad d_2=d_1-\sigma\sqrt{T},
\]
\[
C=D_T[F_T\Phi(d_1)-K\Phi(d_2)], \qquad
P=C-D_T(F_T-K).
\]

Log-forward-moneyness and total implied variance:

\[
k=\ln(K/F_T),\qquad
w(k,T)=\sigma_{\mathrm{imp}}(k,T)^2T,\qquad
\sigma_{\mathrm{imp}}(k,T)=\sqrt{w(k,T)/T}.
\]

- **Price unit:** currency per **one underlying unit**, not a lot-level option contract or rounded posted cash amount. Preserve full precision for diagnostics.
- **IV unit:** annualized decimal (0.20 = 20%). A difference of 0.01 is **one volatility percentage point**; variance and standard deviation are different units.
- **Maturity:** actual expiry instant, valuation timestamp, timezone and day-count policy. The existing quote producer uses ACT/365F; other conventions require separate implementation.
- **Market:** explicit contract type/exercise style, cash/physical settlement, dividend and carry conventions, discount factor and forward identity. European forward pricing does not license using Black-76 on American options.
- **Negative forward/strike:** undisplaced lognormal inversion is not defined. Define and separately validate normal/Bachelier or shifted-vol conventions for suitable markets; never clip negative rates silently.
- **Boundaries:** \(T=0\) prices reduce to intrinsic value but IV is unidentified; near-zero vega, prices at finite-volatility upper bounds and roots outside the declared solver bracket remain distinctly unavailable, not accepted as zero volatility.

### 3.2 No-arbitrage checks at fixed maturity

For European calls in a coherent same-expiry forward/discount convention,

\[
D_T(F_T-K)^+\le C(K,T)\le D_TF_T,\qquad
-D_T\le\frac{\partial C}{\partial K}\le0,\qquad
\frac{\partial^2 C}{\partial K^2}\ge0.
\]

Parity requires \(C-P=D_T(F_T-K)\). On irregular strike grids, successive slopes \((C_{i+1}-C_i)/(K_{i+1}-K_i)\) must lie in \([-D_T,0]\) and be nondecreasing. Do not use an equal-strike-spacing shortcut. Midpoint convexity failures are **data-shape flags**; prove an *executable* spread arbitrage using tradable bid/ask combinations if making an execution claim.

**Constructed butterfly test, not market data:** with \(F=100,D=1\), calls at strikes \(80,100,120\) have prices \(21,11,0.5\). They are decreasing with legal vertical slopes, but the midpoint price 11 exceeds its convexity interpolation ceiling \((21+0.5)/2=10.75\) by **0.25**. A valid grid check must detect this failure.

### 3.3 Calendar spread and density conditions

For a consistent normalized-forward representation, no calendar spread arbitrage implies

\[
w(k,T_2)\ge w(k,T_1),\quad T_2>T_1
\]

at **fixed log-forward-moneyness** \(k\), with coherent forward/discount/carry semantics. Naively comparing discounted call prices at identical raw strike across changing forwards/discounts is not a general test.

For a smooth strictly positive variance slice \(w(k)\), Gatheral–Jacquier's butterfly-density factor is

\[
g(k)=\left(1-\frac{k w'(k)}{2w(k)}\right)^2
-\frac{w'(k)^2}{4}\left(\frac1{w(k)}+\frac14\right)+\frac{w''(k)}2.
\]

Nonnegative \(g(k)\) **and the relevant tail condition** characterize absence of butterfly arbitrage for the smooth slice. Finite-grid checks alone are not proofs for all strikes. Breeden–Litzenberger relates \(C_{KK}\) to discounted risk-neutral density, while Roger Lee constrains extreme-strike total-variance slopes ([Gatheral–Jacquier author preprint](https://www.ma.imperial.ac.uk/~ajacquie/index_files/GJ%20-%20NoArbSVI.pdf); [Lee, 2004](https://doi.org/10.1111/j.0960-1627.2004.00200.x); [Breeden–Litzenberger](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2642349)).

## 4. Model families: equations, role and risks

| Family | Core idea / degrees of freedom | Primary intended role | Do not claim |
|---|---|---|---|
| Black-76 and flat-strike variance | One \(w(T)\) per expiry | Arithmetic/term interpolation baseline | Smile calibration |
| Raw SVI | Five parameters per expiry | Cross-strike fit and diagnostics | Guaranteed calendar/butterfly freedom from a fitted slice |
| SSVI / eSSVI | ATM variance term structure, skew function and possibly maturity-varying correlation | Constrained cross-maturity representation | All-strike no-arbitrage without satisfying complete theorem conditions |
| SABR | \(\alpha,\beta,\rho,\nu\), displacement / normal variant | Rates/FX-specific expiry smile | Globally exact/no-arbitrage Hagan approximation |
| Heston | \(\kappa,\theta,\xi,\rho,v_0\), numerical characteristic function | Dynamic stochastic-volatility model benchmark | Stable identifiable parameters from vanilla fit alone |
| GARCH / EGARCH / GJR | Historical conditional variance recursion | Future realized-return variance forecast | An option-implied surface without pricing/measure-change assumptions |
| Dupire local volatility | Derived from smooth call-price surface | Downstream pricing/density *diagnostic* | Stable exotic hedging automatically from vanilla fit |

### 4.1 SVI and a reproducible hand-check

Raw SVI parameterizes total variance at one expiry:

\[
w(k)=a+b[\rho(k-m)+\sqrt{(k-m)^2+s^2}],
\quad b\ge0,\quad |\rho|<1,\quad s>0.
\]

Choose parameters ensuring nonnegative \(w\); the two asymptotic slopes \(b(1\pm\rho)\) must meet the relevant tail bound but that alone does **not** guarantee butterfly or calendar freedom. Existing GF-M64 code checks \(g(k)\) on a disclosed finite grid and compares expiry smiles; it does not repair violations.

**Independent arithmetic illustration using the existing synthetic fixture parameters:** \(a=.02,b=.15,\rho=-.4,m=.05,s=.2\) gives \(w(0)=0.05392329219\) and ATM annualized \(\sigma=0.3284000371\) for \(T=.5\). Maximum asymptotic wing slope \(0.15(1+0.4)=.21\). These numbers are constructed calculations, **not** real option fit accuracy.

### 4.2 Constrained SSVI / extended SSVI

The Gatheral–Jacquier surface representation is

\[
w(k,\theta)=\frac{\theta}{2}
\left[1+\rho\varphi(\theta)k+
\sqrt{(\varphi(\theta)k+\rho)^2+1-\rho^2}\right],
\quad \theta(T)=w(0,T).
\]

Its sufficient butterfly conditions include, for **all** represented \(\theta>0\),

\[
\theta\varphi(\theta)(1+|\rho|)<4,\qquad
\theta\varphi(\theta)^2(1+|\rho|)\le4.
\]

These inequalities are **not by themselves** sufficient for a surface: calendar conditions on \(\theta\) and \(\partial_\theta[\theta\varphi(\theta)]\), domain/boundary behavior and a compatible interpolation also matter ([Gatheral–Jacquier, Theorems 4.1–4.2 and Corollary 4.1](https://www.ma.imperial.ac.uk/~ajacquie/index_files/GJ%20-%20NoArbSVI.pdf)). eSSVI lets skew/correlation vary with maturity; do not apply constant-correlation SSVI theorems mechanically to eSSVI. Compare an analytically constrained SSVI baseline with sequential and global eSSVI calibrations ([Hendriks & Martini, 2019](https://www.risk.net/ja/node/6555351); [Cohort et al., 2019](https://doi.org/10.1007/s10203-019-00249-8); [global parametrization, 2022](https://doi.org/10.1080/14697688.2022.2117076)).

**Research priority:** SSVI with theorem-compatible calibration/interpolation and independent diagnostics first, then eSSVI for any demonstrated improvement in held-out fit, robustness and support coverage. Reject or mark candidate-only any slice failing the required structural or numerical checks.

### 4.3 SABR: asset-class and approximation limits

A standard positive-forward SABR formulation is

\[
dF_t=\alpha_t F_t^\beta dW_t^1,\quad
d\alpha_t=\nu\alpha_t dW_t^2,\quad
d\langle W^1,W^2\rangle_t=\rho\,dt.
\]

The user must select Black, normal or shifted implied volatility with consistent forward, premium and delta definitions. FX 25-delta risk reversals/butterflies cannot be converted to strike prices without a declared FX delta and premium-adjustment convention. The Hagan expansion is asymptotic and may produce low-strike arbitrage; a PDE or separately proven/validated alternative is needed for a stronger claim ([Managing Smile Risk](https://www.wilmott.com/managing-smile-risk/); [Arbitrage-Free SABR, 2014](https://doi.org/10.1002/wilm.10290)).

### 4.4 Heston: dynamic model, numerical complexity

A common Heston specification is

\[
dS_t=(r_t-q_t)S_tdt+\sqrt{v_t}S_tdW_t^S,\quad
dv_t=\kappa(\theta-v_t)dt+\xi\sqrt{v_t}dW_t^v,\quad
d\langle W^S,W^v\rangle_t=\rho\,dt.
\]

Use explicit bounds, multiple starts, integration precision, stable characteristic-function evaluation, input conventions and identifiability/sensitivity diagnostics. The Feller inequality \(2\kappa\theta\ge\xi^2\) is a *sufficient positivity condition* for CIR variance, not a universal condition for valid Heston option prices. Assess multiple equivalent parameter fits and extrapolation/Greek stability, not just in-sample IV RMSE ([Heston, 1993](https://doi.org/10.1093/rfs/6.2.327)).

### 4.5 GARCH is a different statistical experiment

Simple GARCH(1,1) conditional historical variance is

\[
h_t=\omega+\alpha\epsilon_{t-1}^2+\beta h_{t-1},
\quad \omega>0,\ \alpha,\beta\ge0.
\]

The usual basic stationary setup uses \(\alpha+\beta<1\) for finite unconditional variance. Historical-return volatility is estimated under the physical probability measure; option prices encode risk-neutral quantities and variance risk premia. A forecast of \(h_t\) is **not** an implied-volatility surface without a separately specified pricing or measure-change model. Evaluate physical-measure forecasts using chronological realized-variance targets, QLIKE/MSE, bias and uncertainty, not option-IV fitting scores ([Empirical Option Pricing Models](https://doi.org/10.1146/annurev-financial-111720-091255); [GARCH/ARSV comparison, 2025](https://www.mdpi.com/2227-9091/13/2/31)).

### 4.6 Derived density and Dupire local volatility

Under the correct numeraire, \(C_{KK}(K,T)=D_T f_T(K)\). Local volatility derived from the strike second derivative and maturity derivative of call prices can be highly unstable for sparse tenors or thin wings. A negative/near-zero denominator or invalid derivative is a **failed/unavailable diagnostic**, not something to clip into an accepted exotic pricing feed. Compare downstream prices and sensitivities only with a vetted independent reference ([Deep Local Volatility, 2020](https://www.mdpi.com/2227-9091/8/3/82)).

## 5. Data pipeline and quote-quality controls

A versioned source snapshot must preserve:

- **Contract:** unique option ID, venue, underlying, currency, type, exercise/settlement, expiry timestamp, strike, multiplier, adjustments/corporate actions and trading session.
- **Quotes:** bid/ask, sizes, quote-condition flags, exchange/source IDs, market event timestamp, receipt timestamp, latency, native units and rounding, lock/cross status. A computed midpoint must be traceable to its two sides.
- **Carry:** spot/forward, discount factors, dividends/corporate actions, FX/rates convention, synchronized observation time, provenance and source rights. No ad-hoc mixing of marks from different times.
- **Governance:** license/redistribution scope, retention, project authorization, raw-snapshot digest, frozen exclusions and rate-limit/cost constraints.

Differentiate exclusion codes: unsupported exercise, expired/zero-time, impossible bounds, crossed quotes, parity interval failure, missing/suspicious source, stale option vs underlying, zero vega, insufficient strike coverage, inconsistent same-expiry forward/discount, duplicate contracts, and data-rights denial. Retain every excluded source row and threshold. Midpoint deviations do not necessarily imply executable arbitrage within bid/ask.

## 6. Fitting, interpolation and acceptance design

Pre-register the quote universe, time cutoff, calibration/validation/holdout split, weighting strategy, excluded-data policy, model/convention/optimizer versions, initialization seeds, sensitivity grid, regularization, tail policy and thresholds **before** evaluation.

For market bid \(b_i\), ask \(a_i\), midpoint \(m_i\), model price \(P_i(\vartheta)\), consider the **proposed** price-space objective

\[
\mathcal L(\vartheta)=\sum_{i\in\mathrm{cal}}\omega_i
\bigl(P_i(\vartheta)-m_i\bigr)^2+\lambda R(\vartheta),
\quad
\omega_i=\frac{1}{\max[(a_i-b_i)/2,\epsilon]^2}.
\]

Any weight caps, \(\epsilon\), penalty \(R\), \(\lambda\), constraints and optimizer budget must be chosen beforehand. This is **not** the existing GF-M89 flat-strike engine objective; it is an experiment proposal. Compare a simple unweighted price baseline and a variance-space objective. Avoid infinite weight on tight/zero spreads and unstable implied-vol residuals at low vega.

**Mandatory diagnostics and units:**

- Weighted/unweighted in-sample and truly held-out price RMSE/MAE, p95 and maximum error in currency per one underlying unit; predicted-price share inside observed bid/ask.
- Volatility RMSE and maximum residual in annualized **vol percentage points**, but only for identified market/model IVs; show denominator and exclusions.
- Per-expiry strike range, tenor range, liquidity/vega coverage, convergence status, seeds/restarts, optimizer boundary hits, source timestamps and reasons for every excluded or missing result.
- Distinct midpoint parity/shape flags, *executable* spread tests where testable, calendar violations, and continuous-theorem status where applicable; minimum \(g(k)\), grid range/resolution and allowed extrapolation.
- Sensitivity to forward, discount/dividend, quote perturbations, holdout regime, initial seed and prior model version; parameter instability separately from price stability.
- Actual calibration runtime distribution and compute budget; uncertainty estimates only with a declared statistical noise/bootstrap model. Otherwise uncertainty is **not estimated**, not zero.

**Interpolation:** the current baseline interpolates *total variance* between expiry knots and forbids extrapolation. Constrained SSVI/eSSVI must use an interpolation/wing scheme under which the relevant no-arbitrage conditions remain valid **between** observed maturities and outside observed strike points in the stated support. Raw cubic interpolation of implied-vol points or free SVI parameters can reintroduce arbitrage. Unsupported queries return an explicit unavailable code. A candidate that fails arbitrage diagnostics must retain its residuals but cannot be published as an accepted surface.

**Model selection:** compare by asset class/regime and show a Pareto profile of holdout price error, arbitrage status, parameter stability, coverage and latency. Do not claim one universal winner or promote GARCH scores as market-implied-volatility fit quality.

## 7. Real-data validation plan — proposed, not executed

**Rights gate:** obtain historical time-stamped option quotes, matched forwards/rates/dividends and adjustment history with permitted research/production/redistribution scope. OPRA/Cboe are possible *providers*, not evidence of GeFi access or an existing license.

1. Start with a declared liquid **European-style index-option** cohort; treat American stocks/ETFs, FX-delta surfaces and negative-rate normal-vol instruments as separate cohorts requiring new pricing conventions and tests.
2. Freeze the observation calendar and a rolling **chronological** calibration, model-selection validation and untouched future holdout. A fit at time \(t\) may only access information published by \(t\); no later corrected quotes, realized returns or revised corporate actions.
3. Run equivalent quote screens and splits for Black-76 flat-strike baseline, raw SVI, constrained SSVI and then eSSVI. Compare SABR/Heston only where pricing convention and assets justify them.
4. Stratify by near/far expiry, wing/ATM, spread/vega, sparse grid, calm/stress market sessions and quote staleness. Keep deliberately corrupted synthetic markets as a **separate numerical-quality** cohort.
5. Measure after-cutoff out-of-sample option-price errors, bid/ask coverage, numerical/arbitrage failures, calibration latency, parameter stability and allowed downstream risk/Greek sensitivity. For Heston or local-vol exotic tests obtain an independent pricing oracle.
6. For statistical intervals specify resampling units that respect market-date/underlying dependence. Report denominators and missing data. Pre-register thresholds and economically justified baselines **before** final holdout inspection; otherwise classify the empirical gate *inconclusive*.
7. Run GARCH-family predictive evaluation separately on historical point-in-time returns/realized variance, including QLIKE, MSE, calibration and uncertainty. Never interpret an option IV as a realized-volatility target without specifying that proxy's limitations.

**No fabricated dataset sizes, scores, SLA or profitability.** Rights, underlying count, date range, representative spread and statistical test thresholds require actual licensed data and a preregistered study, not guesses in documentation.

## 8. Independent-oracle and CI test matrix

| Test family | Cases | Required evidence |
|---|---|---|
| Price/IV numeric | Black-76 prices, parity, deep wings, \(T=0\), zero vol, D>1, unavailable high bound, near-zero vega, solver exhaustion | Independent high-precision/closed-form oracle and numerical tolerances |
| Data validation | crossed/locked/stale, duplicate, mismatched expiry, unsupported American contract, incompatible source/carry, unlicensed quote | Named exclusion; no silent pooling or accepted wrong convention |
| Static arbitrage | negative call/vertical/convexity, parity-spread failure, inverted calendar variance, known bad-SVI butterfly, wing violation | Caught on grid; structural constraints independently verified if claimed |
| Interpolation | expiry knots, nonmonotone input, sparse tenors, irregular strikes, zero-time anchor, unsupported tail and between-knot interpolation | No silent extrapolation; candidate rejected on failing guarantee |
| Stability | permuted quotes, repeated seeded fit, optimizer multistarts, quote/forward/discount bumps and limit hits | Reproducible mathematical result with actual sensitivity and failure trace |
| Empirical holdout | future data, missing holdout, stressed regime, unavailable rights, low vega | Separate synthetic and market metrics; null has explicit reason |
| Governance | model/config/source/environment digests, immutable artifact, project scope, retry, revocation, consumer pinned version | No project access without activation; no silent consumer refit |
| Assurance | proof required when unsupported; structurally outside model domain | Blocked with appropriate unsupported capability, never fabricated proof |
| CI collection | each numerical suite, fixture and experiment runner | Fail if required suite collects zero tests; retain total counts |

For SVI, reproduce the Gatheral–Jacquier negative-density (Vogt) counterexample exercised in the [GF-M64 test](../../services/quant-engine/tests/test_m64_svi_fit.py). Add a *separate structural SSVI/eSSVI* reference check before labelling a complete surface arbitrage-free. A finite strike grid is not a structural oracle.

## 9. Existing GF-M89 evidence, accurately scoped

[PR #414](https://github.com/GenerativeFinance/gefi/pull/414) reports that the pre-registered **synthetic** GF-M89 experiment passed 11/11 criteria across 43 executions, including zero price-bound, strike-grid, calendar-grid, interpolation and inconsistent-market acceptance violations in its declared population. The issue's [detailed evidence](https://github.com/GenerativeFinance/gefi/issues/201) reports 85 quote-IV reference checks and 58 curve reference checks; on constructed data it reports weighted fit error **0.0110888** and held-out error **0.0430534** USD per underlying unit. These are *not* market out-of-sample validation metrics and were not recalculated in this research PR.

The protocol explicitly sets **market-heldout-error** and **realised-volatility-forecast-error** to unavailable/null because licensed market option quotes and a realized-volatility forecasting model were absent. The current Black-76/flat-strike machinery cannot claim a SABR, Heston, SSVI or GARCH market result; the separate GF-M64 raw-SVI diagnostic does not change GF-M89 activation. Complete-workload proof remains **unsupported_complete_workload**. Adopt the immutable experiment receipt, not rounded prose, as the authoritative numerical evidence.

## 10. Proposed model-local output and operational lifecycle

This is a **design checklist**, not an implemented endpoint or an alternative to shared platform schemas.

**Input identity:** project authorization; model-definition and version; source quote-snapshot SHA-256 and license; valuation timestamp; underlying/currency; pricing and volatility conventions; source forward/discount/dividend references; immutable quote artifact; declared calibration/holdout roles and thresholds; optimizer/model config; queries and assurance requirement.

**Output identity:** attempted and accepted statuses separately; requested versus actual units; model/engine/config/environment/input and artifact digests; surface and support-domain version; provenance; per-quote exclusions, bid/ask and model residuals; price/variance/volatility slices; structural and grid diagnostics; calibration/holdout denominator and errors; uncertainty methodology (or unavailable reason); per-query accepted or candidate-only state; explicit limitations and all failed attempts.

**Lifecycle:** licensed snapshot → synchronized contract/carry reconciliation → quote inversion/filtering → frozen split/objective → candidate fit → structural and numerical diagnostics → independent evaluation and model-risk review → signed/immutable receipt → permitted project activation → version-pinned API/consumer registry → monitor degradation with reported threshold → explicit approved refit/revocation. A refit must never silently change a consumer's pinned version.

**Research priorities:**

| Priority | Deliverable | Approval gate |
|---|---|---|
| P0 | Research note and honest public status, preserve existing GF-M89 evidence | No GA/live/market-accuracy implication |
| P0 | Rights-aware source/quote/carry contract for current Black-76 domain | Every input reconciled or excluded with reason |
| P1 | Continuous-arbitrage-controlled SSVI with declared interpolation/wings; raw SVI as baseline | Structural theorem conditions plus adversarial oracle |
| P1 | Licensed rolling market evaluation, no-leakage holdout and independent uncertainty | Pre-registered thresholds and specialist review |
| P1 | Shared authorization, source/engine digests, API/query receipts and consumer pinning | Activation distinct from passing synthetic criteria |
| P2 | eSSVI, rates/FX SABR, dynamic Heston and derivative diagnostics | Asset-specific conventions, fit and risk comparison |
| P2 | Separate realized-volatility forecasting cohort for GARCH family | Historical physical-measure holdout, not IV-fit advertising |
| P2 | Operations and performance | Observed SLOs, rollback and failure handling |

**Known gates:** market-data licensing/rights; asset-class conventions; an independently validated constrained SSVI/eSSVI implementation; admissible model version plus authorized activation; empirical holdout and risk review; compatible consumer versioning. Supported proof of the complete calibration workload is **not** available.

## 11. Bibliography and reproducibility notes

**Primary research and published methodology**

1. Gatheral, J. & Jacquier, A. (2014), *Arbitrage-free SVI volatility surfaces*, Quantitative Finance 14(1), 59–71. [DOI](https://doi.org/10.1080/14697688.2013.819986), [author preprint with equations/theorems](https://www.ma.imperial.ac.uk/~ajacquie/index_files/GJ%20-%20NoArbSVI.pdf).
2. Lee, R. (2004), *The Moment Formula for Implied Volatility at Extreme Strikes*, Mathematical Finance 14(3), 469–480. [DOI](https://doi.org/10.1111/j.0960-1627.2004.00200.x).
3. Breeden, D. & Litzenberger, R. (1978), *Prices of State-Contingent Claims Implicit in Option Prices*, Journal of Business 51(4). [Paper record](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2642349).
4. Hagan, P., Kumar, D., Lesniewski, A. & Woodward, D. (2002), *Managing Smile Risk*, Wilmott. [Article](https://www.wilmott.com/managing-smile-risk/).
5. Hagan, P. (2014), *Arbitrage-Free SABR*, Wilmott. [DOI](https://doi.org/10.1002/wilm.10290).
6. Heston, S. (1993), *A Closed-Form Solution for Options with Stochastic Volatility*, Review of Financial Studies 6(2). [DOI](https://doi.org/10.1093/rfs/6.2.327).
7. Hendriks, S. & Martini, C. (2019), *The Extended SSVI Volatility Surface*, Journal of Computational Finance. [Abstract](https://www.risk.net/ja/node/6555351).
8. Cohort et al. (2019), *Robust calibration and arbitrage-free interpolation of SSVI slices*, Decisions in Economics and Finance 42. [DOI](https://doi.org/10.1007/s10203-019-00249-8).
9. *No arbitrage global parametrization for the eSSVI volatility surface* (2022), Quantitative Finance. [DOI](https://doi.org/10.1080/14697688.2022.2117076).
10. Cboe Global Indices (2026), *American and European-Style Theoretical Options Calculation Methodology*. [Publisher PDF](https://cdn.cboe.com/resources/indices/governance/Cboe_American_and_European-Style_Theoretical_Options_Calculation_Methodology.pdf). Exercise style, source and carry distinctions.
11. QuantLib v1.40 [BlackVarianceCurve code](https://github.com/lballabio/QuantLib/blob/v1.40/ql/termstructures/volatility/equityfx/blackvariancecurve.cpp) and [Black formula code](https://github.com/lballabio/QuantLib/blob/v1.40/ql/pricingengines/blackformula.cpp). **Conventions reviewed, not independently executed in this work.**

**Reviews and emerging work**

12. *Empirical Option Pricing Models* (2023), Annual Review of Financial Economics. [DOI](https://doi.org/10.1146/annurev-financial-111720-091255).
13. *Deep Local Volatility* (2020), Risks 8(3). [Open research article](https://www.mdpi.com/2227-9091/8/3/82).
14. *On GARCH and Autoregressive Stochastic Volatility Approaches for Market Calibration and Option Pricing* (2025). [Open research article](https://www.mdpi.com/2227-9091/13/2/31).
15. Singh, S. (2026), *Fit Is Not Enough: An Empirical Study of eSSVI Calibrations Through the Local Volatility They Induce*, [September 2026 SSRN preprint](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=7543001). **Preliminary**; relevant as a proposed stress-test direction, not as consensus or GeFi-measured accuracy.
16. GeFi [GF-M89 protocol](../../evaluation/gfm_protocols/GF-M89.json), [measurement module](../../evaluation/gfm_measures/gf_m89.py), [experiment report](../../evaluation/GFM-EXPERIMENTS.md), [issue #201](https://github.com/GenerativeFinance/gefi/issues/201). Evidence from synthetic fixtures **only**.

**Reproduction boundary:** This document reviews public literature and the existing repository. No new licensed historical-option-data calibration, QuantLib execution, live data feed, production rollout, statistical market study or trading experiment was performed. The hand examples are constructed arithmetic checks. Reference-study observations and immutable experimental receipts, not this prose, are the authority for already reported synthetic GF-M89 results.
