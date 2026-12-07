# GF-M04 — Advanced research supplement
Date: 2026-12-07. Companion to [the initial dossier](GFM04-RESEARCH-AND-EXPERIMENT-PLAN.md). Refs #117. Literature-based design only; no study registration, data admission, empirical run or production promotion.

## 1. Separate pricing, expectations and prediction

For a continuously compounded zero yield of maturity T, a useful decomposition is y(t,T) = average expected future short rate under the physical measure P + term premium, where the premium is defined as the residual (including the effects of convexity under this definition). Under a risk-neutral measure Q, the discount price is E_Q[exp(-integral r ds)] under the usual money-market numeraire assumptions. The log of that expectation is not generally the expectation of the log. Never substitute Q expectations for P forecasts.

The ECB's [December 2, 2026 speech](https://www.ecb.europa.eu/press/key/date/2026/html/ecb.sp261202_1~29936d0754.en.html) emphasizes that neither investors' expected rates nor term premia are directly observable. Surveys are infrequent and may not represent marginal price-setting investors. The [BIS review](https://www.bis.org/publications/term-premia-models-and-some-stylised-facts) gives a complementary overview.

Coroneo and Golinski's [Banque de France Working Paper 1070, November 27, 2026](https://www.banque-france.fr/en/publications-and-statistics/publications/information-and-not-interest-rate-surveys), using US 1987–2024 data, reports survey-based ten-year premium estimates averaging 120 bp below price-based estimates. Their model distinguishes misperceptions of policy responses from misperceptions of state dynamics. Enforcing survey dynamics worsens prediction in their application. This is a working-paper result, not a GeFi estimate or universal correction factor.

**Proposal:** retain separately observed yield, market forward, survey expectation with release timestamp, model-implied P expectation, and estimated premium with uncertainty and methodology. Compare price-only, survey-anchored and survey-as-noisy-feature models. Never subtract 120 bp as a correction. Model risk in decomposition should be visible: range across independently fitted specifications, not a confidence interval unless justified.

## 2. Affine asset pricing and return forecasting

Candidate Gaussian affine model: X(t+1) = mu_P + Phi_P X(t) + Sigma epsilon(t+1); r(t) = delta_0 + delta_1' X(t). Q dynamics use mu_Q and Phi_Q, potentially different from P; with an affine market price of risk these parameters are related by the specified stochastic discount factor. Zero prices are exp(A_n+B_n'X_t); A_0=B_0=0. Under unit-period Gaussian Q dynamics:
- A_(n+1) = A_n + B_n' mu_Q + 0.5 B_n' Sigma Sigma' B_n - delta_0.
- B_(n+1) = Phi_Q' B_n - delta_1.
- y_n = -(A_n+B_n'X_t)/n.

All time steps and rate units must agree. This is a model family, not a claim that current code implements it. Verify zero-maturity, one-period pricing and recursion against direct Gaussian integration before using it.

[Adrian, Crump and Moench (2013)](https://www.newyorkfed.org/research/staff_reports/sr340.html) describe a computationally convenient three-stage regression approach; their five-factor specification motivates an independently estimated ACM-style challenger. Public estimated premiums can be used as descriptive comparison only after vintage and usage review; their underlying replication inputs include proprietary CRSP data. [Duffee (2002)](https://doi.org/10.1111/1540-6261.00426) warns that conventional affine restrictions may impair forecast skill relative to random walks. Fit under P and Q separately where justified and validate pricing errors as well as forecasts.

[Cochrane and Piazzesi (2005)](https://www.nber.org/papers/w9178) motivate predictors of excess bond returns based on forward-rate combinations. This is a DIFFERENT target from future constant-maturity yields. For a zero bond with n periods to maturity and one-period holding horizon, log excess return = log D_(t+1)(n-1) - log D_t(n) - r_t, with r_t the matching one-period continuously compounded risk-free rate. Return studies need their own registered population, roll-down, financing assumptions and transaction costs; do not infer alpha from low yield RMSE.

[Abrahams et al. (2016)](https://doi.org/10.1016/j.jmoneco.2016.10.006) motivate joint nominal/real curve analysis. Nominal-minus-indexed yield is inflation compensation, not pure expected inflation: inflation-risk and liquidity components matter. Real yields and inflation-linked cashflow indexation require their own source and pricing conventions.

## 3. Global and regime-dependent factor dynamics

[Diebold, Li and Yue (2008)](https://doi.org/10.1016/j.jeconom.2008.08.017) document common and country-specific factors in Germany, Japan, UK and US yield curves. Their historical sample is not today's euro-area AAA composite.

Proposed hierarchical DNS:
beta_(c,t) = a_c + L_c g_t + u_(c,t);
g_(t+1)=A g_t+eta_(t+1); u_(c,t+1)=B_c u_(c,t)+xi_(c,t+1).
Each country retains its own curve loadings, rate units, calendars and sovereign definition. Identify the latent factors (scale/sign/rotation constraints), regularize loadings, and estimate on train folds only. Compare local-only, pooled and partially pooled forecasts on paired country-origin-tenor outcomes. Do not backfill a US close into an earlier ECB decision; use the most recent observable curve for each market, recording its age. Missing panels can use masked state-space updates; never relabel imputation as observation.

[Bayesian time-varying VAR research (2022)](https://doi.org/10.1002/jae.2936) suggests testing stochastic volatility, shrinkage and switching dynamics. Candidate BVAR: beta_t = a + sum A_l beta_(t-l) + Gamma x_t + e_t; use lag-decay shrinkage and stronger cross-factor shrinkage, fixed before final read. For time-varying coefficients, theta_t=theta_(t-1)+v_t with tightly regularized innovation variance. Record posterior predictive parameter uncertainty; diagnose chain convergence, effective sample size, prior sensitivity and out-of-sample performance. Compare against fixed VAR and DNS-AR; no default assumption that a richer model is superior.

[Bauer and Rudebusch, Monetary Policy Expectations at the Zero Lower Bound](https://www.frbsf.org/economic-research/wp-content/uploads/sites/4/Bauer_Rudebusch_Monetary_Policy_Expectations_at_the_Zero_Lower_Bound.pdf) motivate shadow-rate challengers. A candidate observed policy rate is max(b_c,t, s_t), where s_t is latent and b_c,t is a specified jurisdiction/time-specific effective bound. Pricing longer maturities requires integration under Q, not max applied independently to every predicted yield. Do not impose zero as the global lower bound or clamp negative sovereign yields. Test negative-rate and tightening periods separately with predefined labels.

## 4. Survey and policy data intake

The [ECB Survey of Monetary Analysts](https://www.ecb.europa.eu/stats/ecb_surveys/sma/html/index.en.html) began regular rounds in June 2021 after a 2019 pilot; it publishes aggregate results after policy meetings. Questionnaire issue time is not response availability. Store round ID, questionnaire version, respondent aggregation, forecast target date, rate definition, distribution/quantiles, published-at timestamp, raw digest, and reuse authorization. Align horizon by target date rather than by assuming all survey questions refer to a constant maturity. Survey medians across horizons need not be one coherent respondent path.

Prospective candidates for separate qualification: NY Fed market surveys, Bank of England Market Participants Survey, macro release vintages, policy announcement surprise measures and nominal/real government curves. No coverage, rights or historical-access claim is made for these candidates. For policy event studies distinguish anticipated decision, unexpected policy component and information shock. Do not causally attribute yield changes to inflation or policy merely because a forecast feature has a large coefficient.

## 5. Functional curve forecasting and interpolation

A November 27, 2026 [functional PCA–VAR Treasury study](https://doi.org/10.3934/math.2026234) reports improved daily curve prediction and tighter simultaneous bands compared with its DNS baseline. Its FRED constant-maturity inputs and daily horizon differ from GF-M04's monthly zero-rate target. Treat it as motivation, not transferred performance.

Proposed functional challenger: represent log discount g_t(tau)=sum_j c_tj B_j(tau), using a spline basis and penalty lambda_s * integral (g''(tau))^2 d tau. Enforce g_t(0)=0 when constructing discounts; reproduce approved knots within a declared tolerance. Estimate mean, covariance and eigenfunctions only on training curves under a fixed maturity-weighted inner product. Project onto k functional components, forecast scores using a regularized VAR, reconstruct log discounts, then convert to zero yields. Select smoothing, k and lag count inside training/validation. Compare raw-grid PCA and DNS with identical observed target knots; dense interpolated points are not independent outcomes.

[Hagan and West (2006)](https://doi.org/10.1080/13504860500396032) discuss bootstrap and interpolation interactions. Compare existing log-linear discount interpolation with suitable spline and monotone-convex forward interpolation on controlled quote fixtures; do not impose positive forwards universally. Reprice input cashflows, check knot and boundary behavior, finite discounts, smoothness, and bump locality. Bootstrapping coupon yields needs actual cashflows, accrued interest, settlement, calendars and price quotes; a par-yield panel alone is not a complete bond-price dataset. Never extrapolate beyond the approved domain silently.

## 6. Joint probabilistic predictions

Begin with transparent factor residual block bootstrap and Gaussian state-space draws; compare multivariate Student-t innovations, conditional normalizing flows and diffusion in low-dimensional factor space only after sufficient training data. Each sampled path must preserve cross-tenor, cross-horizon and cross-country dependence. Draw correlated residuals jointly rather than resampling each tenor independently. Fit transformations on train only, fix seeds and sample budgets, and distinguish physical scenario distributions from risk-neutral pricing paths.

For a matured calibration forecast i and tenor j, let standardized absolute residual r_ij=abs(y_ij-m_ij)/s_ij with strictly positive scale fixed using eligible past data. Define R_i=max_j r_ij. Using n matured calibration curves, q is the ceil((n+1)*(1-alpha))-th order statistic; if index exceeds n, report unavailable rather than substitute a narrower interval. The joint rectangular band is m_j +/- q*s_j. Under exchangeability the finite-sample conformal rationale applies; dependent, shifting rates need direct out-of-sample coverage audits, not unconditional guarantees. Joint horizon coverage needs max over both registered horizon and tenor, and only complete matured path labels. Missing cells are explicit.

[Gibbs and Candès (2024)](https://www.jmlr.org/papers/v25/22-1218.html) motivate online adaptive calibration under shifts. Test rolling, weighted and adaptive calibration against static conformal; update only once outcomes are published, account for feedback delay and overlapping forecasts, and audit local and long-run coverage separately.

For sample X_1,...,X_M of a joint predictive distribution and observed vector y, energy score = (1/M) sum ||X_i-y|| - (1/(2 M^2)) sum_i sum_k ||X_i-X_k||. This is the empirical-distribution score; a fair-ensemble U-statistic is a distinct version and must be labelled. Use predeclared scaling and sample count for comparable models. Complement with the variogram score sum_(j<k) w_jk (|y_j-y_k|^p - mean_i |X_ij-X_ik|^p)^2 (e.g. p=0.5, fixed nonnegative weights), because energy score may be weak at detecting correlation misspecification. See [Scheuerer and Hamill (2015)](https://doi.org/10.1175/MWR-D-14-00269.1). Also score marginal CRPS, coverage and widths; assess steepener/flattening event probabilities via Brier score, and portfolio-loss quantiles with proper quantile loss. Fix event definitions beforehand.

## 7. Independent worked examples (synthetic, not forecast evidence)

- With continuous y(1)=2%, y(2)=3%, D(1)=exp(-.02), D(2)=exp(-.06); the one-year rate starting in one year is 4%, not 3% or 1%. At y(1)=-1%, D(1)=exp(.01)>1 is valid.
- A zero bond with maturity 2y and notional 100, initial continuous rate 3%, has initial PV 100 exp(-.06)=94.17645. If its remaining 1y yield after one year is 4%, PV becomes 100 exp(-.04)=96.07894. Holding log return is 2%, not the change in the 2y constant-maturity rate. With initial 1y risk-free rate 2%, log excess return is 0.
- If four matured standardized max residuals are [0.5,1,1.5,2], 80% simultaneous conformal rank is ceil(5*.8)=4 and q=2. At 90%, rank 5 is unavailable. This fixture tests rank handling, not empirical calibration.
- Equal-tenor errors [10,-10] bp give bias 0, MAE 10 and RMSE 10; average signed error is not accuracy.
- For two equally likely scalar predictions 0 and 2 and truth 1, empirical energy score is 1 - 0.5 = 0.5. This is a scoring oracle, not an investment result.
- For two-dimensional outcomes, compare scenario ensembles {(0,0),(2,2)} and {(0,2),(2,0)} against truth (1,1). Marginals and energy scores coincide; the p=1 single-pair variogram scores are 0 and 4 respectively. This demonstrates why dependence-aware scoring matters.

## 8. Experiments and decision rules

Proposed additional work, subordinate to the original authorized study:
A1: global versus local DNS, with leave-country-out transfer assessed separately from ordinary time splits.
A2: fixed versus Bayesian time-varying VAR, matched information and compute logs.
A3: price-only versus survey-anchored versus noisy survey covariates; score yield prediction and descriptive decomposition separately.
A4: shadow-rate versus unconstrained forecast during predefined effective-bound episodes; explicitly retain negative-rate cases.
A5: FPCA versus raw PCA versus DNS, with original knot outcomes and curve-price reconstruction diagnostics.
A6: residual bootstrap versus probabilistic state-space versus generative challenger, joint energy/variogram/coverage scores and matured calibration.
A7: distinct bond-return and portfolio-risk protocol; never infer trading merit from A1–A6.

For all comparisons predeclare primary metrics, horizons, paired sample eligibility, uncertainty estimator and multiplicity policy. Use block bootstrap across synchronized monthly origins (resampling whole country/tenor panels where appropriate), not independent tenor rows. Overlapping h-month targets reduce effective sample size; disclose raw N and uncertainty. Use nested-model inference where appropriate, do not claim significance from an unadjusted winner selected across many models. A single 132-month ECB availability audit leaves limited effective information for high-capacity neural methods; choose model capacity using validation and consider larger authorized panels or prospective data collection. Do not manufacture extra independent observations with interpolation or generation.

Add synthetic conformance fixtures for missing/stale country data, late survey publication, Q/P measure labels, negative rates, factor sign consistency, joint score oracle, delayed calibration, and nonconsecutive months. Follow existing S01/S02/S06 admission and holdout governance; do not consume a final population or preregister retrospectively in this document. GF-M04 remains not_run; no implementation tests or empirical scoring were performed in preparing this supplement.
