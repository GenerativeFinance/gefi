# GF-M74 — Alternative Data Alpha Scanner: research and evaluation specification

**Status:** research specification; not a deployed scanner or investment recommendation  
**Research review:** 7 December 2026  
**Catalogue:** Alternative Data Alpha Scanner / alt-data-alpha-scanner / GF-M74  
**Scope:** licensed satellite/footfall, aggregated payment-panel and web-interest signals; source attribution; empirical validation; evidence and privacy controls  
**Companion:** [catalogue model](/GenerativeFinance/gefi/blob/main/_models/alt-data-alpha-scanner.md) (repository-relative path should be read from the root), [issue #186](https://github.com/GenerativeFinance/gefi/issues/186), [slice 1 handoff](../../services/quant-engine/ALT-DATA-HANDOFF.md), [slice 2 handoff](../../services/quant-engine/ALT-DATA-PANEL-HANDOFF.md)

> **Evidence boundary.** The literature supports testing whether particular alternative datasets contain incremental information in specific markets. It does **not** establish an alpha score, return, Sharpe ratio, coverage lift, privacy guarantee or deployable federation for GeFi. The public catalogue currently identifies this model as **not runnable** and **not evaluated**. The Python components below provide bounded arithmetic and synthetic reference tests, not a completed GF-M74 empirical study.

## 1. Decision summary

The useful question is not "can we collect more data?" but "**does a lawful, historically available, economically relevant data source improve a pre-registered forecast beyond a strong conventional baseline, on a held-out population, and does any resulting strategy survive costs?**"

The scanner should support **two non-interchangeable endpoints**:

1. **Fundamental nowcast** — forecast a clearly defined future revenue, same-store-sales or earnings-surprise outcome using observations available before the decision time. This tests informational content even if the market has already priced it.
2. **Market signal** — predict a predeclared forward excess return or cross-sectional ranking using the same point-in-time restrictions and realistic execution timing. This tests *potential tradable information*, which can fail even when the nowcast improves.

Both endpoints require matched universes, timestamps, baselines and explicit missingness. The product should display source coverage, stale/blocked sources, estimated incremental value, uncertainty, and the last verified evidence state before showing any score. **No ranking based only on the mere presence of an alternative feed should be called alpha.**

### Evidence strength and applicability

| Evidence | What is supported | What is not supported |
| --- | --- | --- |
| Peer-reviewed evidence on internet search | Search intensity improves retail sales nowcasts and predicts retail-forecast errors in the specific studied setting [R4] | A universal web-traffic-to-stock-return rule or reproducibility on GeFi's future feed |
| Consumer card/debit spend research | In the studied sample, spending predicted earnings surprises, with stronger associations for some smaller companies [R3] | Absence of panel drift, leakage, coverage bias or capacity constraints |
| Satellite and parking-lot research | Satellite-derived retail activity has documented forecasting and information-asymmetry applications [R5, R6] | Guaranteed pricing edge or a fixed market-wide "decay in hours" |
| Forecast-horizon research | Short-horizon information can improve nearer forecasts while reducing attention to longer-horizon forecasting [R2] | Permanent accuracy gains across all horizons |
| Data-mining research | Multiple testing and selection bias can make historical factor results overstated [R8, R9] | That a favorable backtest is independently confirmed |
| Official oversight | Provider derivation, MNPI, rights, privacy and performance-marketing controls matter [R10–R14] | That aggregation alone legalizes a dataset or prevents re-identification |

A 2024 review categorizes alternative data from consumer behavior, business processes and sensors and documents both potential applications and substantial noise/sampling challenges [R1]. Its broad review is **context, not an effect-size estimate for GF-M74**.

## 2. Target and decision-time specification

Declare one target per registered experiment. Do **not** tune target choice after inspecting final test outcomes.

| Question | Target (example definition) | Decision cadence | Observation horizon | Evaluation |
| --- | --- | --- | --- | --- |
| Will retail demand surprise? | Reported fiscal-quarter revenue minus the analyst consensus **as it stood at forecast time**, normalized by a preregistered scale | Weekly / pre-earnings | Next specified earnings release | MAE, RMSE, calibration, uncertainty |
| Can observed spend nowcast sales? | Quarter-on-quarter growth adjusted for the same fiscal calendar and entity perimeter | Weekly / monthly | Current quarter, future release | MSE against seasonal/fundamental baseline |
| Does an observation rank future returns? | Total-return-adjusted security return over a fixed forward holding window minus predeclared sector/market benchmark | At each eligible data release | 5 / 20 trading days or other predeclared horizon | Rank IC, gross and net portfolio outcomes |
| Is a source worth keeping? | Incremental held-out performance and governance/cost burden | Per retrain / per vendor vintage | Rolling | Incremental loss, ablation, stability, acquisition cost |

The source release time and the **earliest feasible decision/execution time** must be separate fields. A Friday vendor delivery available after market close cannot support a Friday closing-price trade. Earnings consensus must be the historical as-of forecast, not today's revised analyst history. Adjust corporate actions, delistings, ticker/name reuse, merger mappings, and the historical investible universe.

If the target is an earnings quantity, the default output is a **forecast**, not an expected security return. If the target is a return, specify currency, benchmark, dividends, corporate actions, horizon, trading calendar and whether it is a raw, excess or risk-adjusted return.

## 3. Taxonomy, economic mapping and main failure modes

| Source | Economic mechanism to test | Suggested engineered features | Coverage/quality gates | Common false signal |
| --- | --- | --- | --- | --- |
| Satellite / aerial store traffic | Location activity may precede retailer sales | Valid-observation car count, site-open exposure, weekday/calendar-adjusted count, comparable-store index, month-on-month and year-on-year growth | Cloud/occlusion, resolution, observation hour, site inventory, holiday/opening hours, parking shared with other tenants | New imagery coverage, different revisit time, store closures misclassified as demand |
| Mobile/geolocation footfall | Visits can proxy demand at mapped locations | Unique aggregated visit index, dwell/time-of-day mix, same-store index, geography concentration | Consent/collection rights, minimum privacy-safe cohort, SDK/device sampling, population weights, venue polygon version | SDK market share or geofence changes masquerading as store growth |
| Credit/debit card and receipts | Consumer spend may lead recognized sales and margin | Stable-card spend index, transaction count, estimated ticket, category/merchant mix, merchant-market-share change, seasonally adjusted surprise | Provider consent and rights; stable panel; merchant-to-issuer/parent mapping; returns/refunds; FX; household/region strata | Bank acquisition, consumer mix shifts, payment acceptance changes |
| Web and search interest | Attention/purchase intent may precede revenue; not all queries imply a purchase | Topic-query momentum, branded-vs-category search share, web visit quality, repeat-visitor ratio, referral mix | Sample/re-normalization, bot filtering, geographic availability, site/app changes, provider API version | Query rescaling, bot amplification, news interest without conversion |
| App activity / app-store rank (optional future family) | Usage can proxy adoption or transactions | Active-session trend, download growth, conversion proxy | Rights, third-party confidential-data controls, methodology version | Reconstructed confidential source data or changed panel |
| Logistics, vessel, inventory, jobs (future extensions) | Operational activity can lead orders, costs, supply constraints | Shipment intensity, inventory build, hiring-to-sales ratio | Entity graph, route coverage, unit harmonization | Commodity/geographic confounds, scraped historic reclassifications |

**Sources are not substitutes.** Satellite car counts do not directly equal retail footfall; footfall does not equal transactions; observed card spending is not total revenue; search interest is not absolute search volume. The scanner must show the intermediate economic mapping and not convert an input to a monetary claim without a separately validated scale model.

Google states its public Trends series is **sampled, normalized for query/time/geography and generally scaled 0–100**; its alpha API uses a different, consistent scaling approach that still represents interest rather than absolute volume [R7]. Record the retrieval method and version: rescoring a historical series with a different query window creates a vintage problem.

For a stable observed payment panel, an illustrative reweighted spending index is:

\[
\widehat{S}_{i,t}=\sum_{g \in \mathcal{G}} w^{\mathrm{train}}_{i,g}\,
\frac{\sum_{c \in P_{g,t}\cap P_{g,t-1}} \mathrm{spend}_{c,i,t}}
     {\sum_{c \in P_{g,t}\cap P_{g,t-1}} \mathrm{spend}_{c,i,t-1}},
\]

where \(g\) identifies prespecified consumer/region strata, \(P_{g,t}\) the panel vintage, and weights are fixed using admissible **training-only** calibration. This is an **illustrative candidate index**, not an implemented estimator. Empty or zero-denominator cells are missing with reasons; do not silently backfill or extrapolate them.

### Vendor economics

A vendor feed is useful only when it has (i) valid permitted use, (ii) a defensible company/asset mapping, (iii) meaningful coverage at the intended decision time, (iv) plausible horizon alignment, and (v) value beyond its purchase, engineering and trading costs. Evaluate substitutability between vendors and reserve the right to reject a low-quality source even when its isolated backtest appears strong.

## 4. Temporal, rights and entity provenance contract

For every observation, store and bind the following **conceptual** metadata (schema adoption requires platform contract review; this is not a claim the fields exist in the current API):

| Layer | Minimum required fields |
| --- | --- |
| Source and rights | providerId, datasetId, sourceId, license/policy version + digest, permitted training/evaluation/derived-output uses, raw-sharing restrictions, permitted jurisdictions, retention, expiration, revocation, DPIA/MNPI diligence decision and reviewer |
| Immutable snapshot | snapshotId/digest, source time range, collectionAt, ingestAt, vendor releaseAt, revision publicationAt, acquisition method/version, content digest, historical policy digest and correction lineage |
| Entity mapping | vendor entity/location/merchant ID, security and economic beneficiary ID, effective-date interval, mapping-method version, ownership/merger history, ambiguous-map status |
| Quality and panel | observation unit, currency, calendar and timezone, geography, source coverage, row count, panel cohort/vintage, coverage weights, missingness reason, reliability flags |
| Prediction and label | decisionAt, dataAvailableAt, effective executionAt, labelStart/labelEnd, target source/vintage, forecast horizon, baseline and universe identifiers |
| Run evidence | model and feature versions/digests, transformation graph, split/embargo protocol, random seed, environment and data digests, hyperparameter trials, rights decision, measured metric units, receipts, statuses |

Define an admissible observation for decision time \(\tau\) as one whose **latest usable historical version** satisfies all arrival and rights requirements:

\[
x^{\mathrm{PIT}}_{s,i,\tau} =
x_{s,i,v^*},\qquad
v^*=\arg\max_{v}\,\mathrm{availableAt}_{s,i,v}
\quad\text{subject to}\quad
\mathrm{availableAt}_{s,i,v} \leq \tau-\ell_s
\]

with \(\mathrm{availableAt}\) reflecting the *latest* of publication, provider dissemination, ingestion and user entitlement, and \(\ell_s\) a declared conservative operational lag. This is an **evaluation policy**, not a statement that all vendors expose each timestamp. If a timestamp is unknown, fail closed or mark the observation unusable; do not replace it with event time. For overlapping labels, training rows require purging; an embargo alone is insufficient.

Pseudocode of admission ordering:

1. Resolve a **current** rights decision for the exact snapshot, use and output; a revoked/expired license blocks new use even if earlier evidence was lawful.
2. Resolve provider, schema and entity-map versions effective at the decision time; exclude ambiguous parent attribution, and retain a rejection receipt.
3. Select only historical snapshots and revisions observable at the decision time, including realistic ingestion delay; mark any later revision as unavailable rather than applying it retroactively.
4. Apply geography, coverage, staleness and missingness gates *before* a score is computed.
5. Join contemporaneous market/fundamental baseline features and later labels with no overlap into training/selection.
6. Emit rights, availability, mapped-universe and rejected-source findings alongside the analysis.

**Important implementation distinction:** existing **gefi_quant.alt_data.admit_snapshots** performs declared-license checks and dated revision selection but **does not independently verify** a provider registry or actual licensing truth. Existing **gefi_quant.alt_data_panel.panel_drift** reports dated panel-composition changes. Neither proves the cleanliness of provider-supplied histories. See the two handoffs linked above.

### Panel drift

For mapped entities with valid measurements in snapshots \(t\) and \(t-1\):

\[
J_{s,t}=\frac{|U_{s,t}\cap U_{s,t-1}|}{|U_{s,t}\cup U_{s,t-1}|},
\qquad
C_{s,t}=\frac{|U_{s,t}\cap U^{\mathrm{eligible}}_t|}{|U^{\mathrm{eligible}}_t|}.
\]

Publish **Jaccard overlap**, additions/exits, weighted and unweighted coverage, changes in region/device/payment mix, revision frequency, release lag, and empty-denominator reasons. Estimate what portion of a reported growth jump is due to panel composition or vendor recoding rather than underlying economic activity. Set minimum gates prospectively based on training/operations data, not the final test.

## 5. Feature and modeling plan

### Preprocessing

- Normalize time zones, exchanges, fiscal calendars, currency, corporate actions and same-store boundaries.
- Use strictly training-period medians/scalers, imputation, seasonal patterns, factor betas and categorical dictionaries. Preserve missingness indicator and source-quality uncertainty; do not replace missing with zero.
- Apply source-specific variance stabilization (for example \(\log(1+x)\) for nonnegative volume) only where units make sense; cap outliers using training-only rules.
- Separate *changes* in economic quantity from changes in panel measurement process. Include provider-vintage and geography effects.
- Require stable, effective-dated issuer mappings and exclude/investigate unmapped and multiply mapped records.

### Registered baselines and challengers

**B0: investible reference.** A market/sector/factor return forecast for return tasks, or lagged revenue, seasonality, analyst consensus and known financial statements for fundamental tasks. Frozen as-of versions are required.

**B1: simple regularized source model.** Ridge/elastic net or additive linear model; interpretable source groups and transparent missingness.

**B2: nonlinear challenger.** Gradient-boosted trees with monotonic constraints when economically defensible, limited depth and sample weights. Fit only inside development folds; use grouped feature attribution.

**B3: sequence/image challenger.** Optional temporal model for irregular sequences or image-derived embeddings only after B1/B2 pass data-quality gates; compare incremental utility *net of compute and complexity*. No black-box model should receive raw personal, confidential or unlicensed information by default.

Conceptual formulation for a registered horizon \(h\):

\[
\widehat{y}_{i,\tau+h}
= f_{\theta}^{(h)}
\left(B^{\mathrm{PIT}}_{i,\tau},
X^{\mathrm{PIT}}_{i,\tau},
M_{i,\tau},Q_{i,\tau}\right),
\]

where \(B\) is the conventional baseline, \(X\) the approved source features, \(M\) missingness, and \(Q\) data-quality/revision metadata. This is an **intended** forecasting equation, not a fitted GeFi result.

### Contribution without double counting

For loss \(L\) measured on a common held-out population, smaller is better:

\[
\Delta L_s^{\mathrm{add}}
=L(B)-L(B+X_s), \qquad
\Delta L_s^{\mathrm{ablate}}
=L(B+X_{-s})-L(B+X_{\mathrm{all}}).
\]

A positive difference indicates lower loss under the richer model. It **does not** automatically imply statistical significance or tradable profitability. With correlated sources, these contributions need not add up to the total gain; **do not present them as a pie chart summing to 100%** unless a separately defined allocation (e.g. order-averaged Shapley attribution) is used and its reference distribution is disclosed.

Existing **incremental_evaluation** uses exact-rational OLS and a strict common-complete-case population. That design avoids comparing different denominators but may induce a **coverage selection bias** if missingness is informative. Always report both matched-population and full-eligible-universe coverage; run inverse-propensity or bounded missingness stress as sensitivity, not as a hidden replacement.

## 6. Experimental design: GF-M74

All hypotheses, primary endpoints, data rights, splits, exclusion rules, metrics, uncertainty procedures and acceptance thresholds must be **registered before reading final holdout labels**. The primary experiment should be a causal-sounding but observational **incremental-information test**, not a declaration that an input creates alpha.

### Study registration

- Freeze **universe** (with delisted names), period, jurisdiction, sources, license right, vintage hashes, source release calendars, target, label windows and permissible executions.
- Freeze **primary metric**: e.g. out-of-sample relative MSE reduction on revenue surprise; choose *one* primary outcome/horizon. Register rank IC and cost-adjusted portfolio metrics separately as secondary or distinct experiments.
- Build **rolling forward origins**. Fit transforms and model on past train data, tune only on a subsequent validation block, and evaluate once on a future holdout after information release.
- Purge every training observation whose target interval overlaps the validation/test label interval; use a conservatively registered embargo for dependence and data publication lag.
- Predefine finite hyperparameter and source-selection budgets; record **every** trial and negative result. Use time-block and issuer-cluster bootstrap intervals; for overlapping labels, preserve the time dependence.
- Partition by **source/vendor**, geography and sector for external validity, plus an issuer-time holdout when entity leakage is plausible.
- Use **historically reproducible** corporate action, consensus, macro and benchmark vintages.

### Primary metrics

For held-out \(N\) observations, set \(e_{i}=y_i-\widehat y_i\):

\[
\mathrm{MSE}=\frac{1}{N}\sum_{i=1}^N e_i^2,
\qquad
\mathrm{MAE}=\frac{1}{N}\sum_{i=1}^N |e_i|,
\qquad
\mathrm{Relative\ MSE\ gain}
=1-\frac{\mathrm{MSE}_{\mathrm{full}}}{\mathrm{MSE}_{B0}}.
\]

If baseline MSE is zero, the ratio is **undefined**; return null with reason. Report the absolute squared-target-unit difference alongside the dimensionless relative gain. For ranked returns, report per-date:

\[
\mathrm{IC}_t=\operatorname{Spearman}\bigl(
\widehat y_{\cdot,t},r^{\mathrm{excess}}_{\cdot,t\to t+h}
\bigr),
\]

then summarize its across-date mean, dispersion, sample size, intervals and sign stability. IC is not Sharpe, a probability of outperformance, or a causal effect.

### Net-of-cost portfolio diagnostic

When legally permitted and when the predictive target actually is a return, define a reproducible **signals-only** hypothetical portfolio. Use a registered top/bottom fraction, gross/net exposure, sector/industry/size constraints, borrow availability and a clear holding-period calendar. Return:

\[
R^{\mathrm{net}}_{t+1}=
\sum_i w_{i,t}R_{i,t+1}
-\mathrm{commission}_t-\mathrm{spread}_t-\mathrm{impact}_t
-\mathrm{borrow}_t-\mathrm{financing}_t-\mathrm{fees}_t.
\]

Report turnover with **explicit convention**: one-way \(\frac{1}{2}\sum_i|w_{i,t}-w_{i,t-1}|\) vs the existing **signal_portfolio** module's two-sided sum \(\sum_i|w_{i,t}-w_{i,t-1}|\). Do not silently compare these as the same statistic. Add fills, ADV participation, borrow/short constraints, price delay and missed trades in a later executable protocol; existing module arithmetic has no market impact or borrow modeling. Include total return index, corporate action and risk-factor-adjusted comparator; do not present positive gross returns as portfolio economics.

### Registered test matrix

| ID | Test | Controls / primary failure it detects | Required artifact |
| --- | --- | --- | --- |
| T01 | Licensing and current entitlement | Wrong use, expired/revoked license, forbidden redistribution, provider scope | Accepted/rejected snapshots and reasons |
| T02 | Point-in-time replay | Backfilled/corrected vendor observations; data release and ingestion lags | All vintage IDs and effective availability timestamps |
| T03 | Entity and perimeter history | Spinoffs, mergers, merchant-parent remaps, store openings | Historical mapping lineage, unresolved-count |
| T04 | Panel composition and freshness | Bank/SDK onboarding, cloudiness, observation delay, sudden coverage collapse | Jaccard, coverage, drift and refresh-gap time series |
| T05 | Baseline versus one source | Source provides no information beyond common fundamentals | Same-population loss delta and interval |
| T06 | All sources versus leave-one-out | Redundancy, correlated vendors, spurious contribution | Group-level ablation, uncertainty |
| T07 | Vendor-to-vendor transfer | Vendor-specific transforms overfit | Within-vendor and cross-vendor held-out losses |
| T08 | Time-lag stress | Result vanishes after realistic delivery + execution delay | Lag-by-lag metrics and eligibility counts |
| T09 | Universe/missingness sensitivity | Complete-case selection, survivorship and geography bias | Eligible-vs-scored distribution and reweighted sensitivity |
| T10 | Negative controls | Randomized asset labels, future-release placebo, stale source | Null/permutation diagnostics, rejected-leakage count |
| T11 | Market diagnostic | Favorable forecast but priced-in information or untradable return | Rank IC and cost/borrow/impact sensitivity |
| T12 | Alpha decay and crowding | Source advantage declines across chronological cohorts | Rolling signed IC/loss delta and uncertainty |
| T13 | Privacy and MNPI review | Raw-user leakage, small cells, re-identification and provenance red flags | Signed assessment and fail-closed decisions |
| T14 | Failed/null source preservation | Favorable-only reporting and score on a degenerate vendor | All attempted sources including unavailable/failed |

**Negative controls:** a deliberate **future-information fixture** must be rejected, not used as a valid predictive feature; randomized asset/target alignments should show the method's false discovery behavior. Record trials per source/horizon; use multiple-comparison correction or a separately held untouched test. Harvey–Liu–Zhu's factor-mining and Bailey–López de Prado's deflated-Sharpe work motivate stricter evidence than selecting the best historical result [R8, R9].

### Temporal decay and uncertainty

Plot per-source rolling held-out incremental performance by *decision cohort* and by *elapsed time after vendor release*. A simple descriptive measure is:

\[
D_s(\delta)=
\mathbb{E}\!\left[\mathrm{IC}_{s,t}(\delta)\,\middle|\,t\in\mathcal T_{\mathrm{holdout}}\right]
\]

for a declared lag \(\delta\). These cohorts are subject to sample selection and shifts in the underlying economics. **Do not claim a universal decay half-life or that satellite information is always priced in within hours**: timing differs by dataset, asset, dissemination channel and release. Show a confidence band, cohort sizes and the relevant data/revision vintage.

Declare pass/fail/inconclusive thresholds *before* the final holdout. A practical decision rule can require that (i) the primary incremental-loss interval is favorable, (ii) there is no unresolved leak/rights violation, (iii) the improvement survives lag and cross-vendor checks, (iv) turnover and net outcomes are reported if tradeability is asserted. **No numeric threshold is proposed here**: choosing one without a registered population and economic costs would manufacture rigor.

## 7. Privacy, licensing and securities-law controls

- **Contract and provenance:** independently verify the source's collection pathway, right to sell, redisplay, process for ML, derive signals, retain and export; rerun diligence after collection or methodology changes. Document that being publicly *viewable* is not equivalent to being licensed for automated bulk collection. The SEC cited insufficient alternative-data MNPI policies and provider diligence in its 2022 risk alert [R11].
- **Confidential information:** review material nonpublic information (MNPI), contractual confidentiality, expert-network and third-party data risk; escalate before ingestion and block suspected sources from the signal path pending review. In the 2021 App Annie action the SEC found that supposedly aggregated/anonymized estimates had been altered using confidential, non-aggregated inputs [R10].
- **Privacy:** aggregation, pseudonymization and anonymization are distinct. The EDPB explains pseudonymization can remain personal data, while truly anonymous data must not remain linkable to an individual; as of July 2026 its updated anonymization guidance was under public consultation [R12]. Privacy-safe aggregation requires defensible thresholds, overlap/differencing attacks analysis, suppression of small cells, retention/access audits and documented legal basis—not a "federated" badge.
- **Federated pooling:** a possible *future* architecture, **not** a prerequisite for the scanner's centralized, licensed research study. Existing GF-M74 modules explicitly report **unavailable_requires_reviewed_protocol** and privacy checks **not_run**. Do not say raw records stay local, audits run continuously or participants can safely pool before a reviewed protocol, threat model and permissioned integration exist.
- **Presentation:** a signal is not execution. Expose sample vs out-of-sample vs forward/paper vs live evidence; never mix real results with simulated visuals. US registered advisers' marketing use of hypothetical performance is subject to SEC Rule 206(4)-1 conditions, and SEC staff clarify gross-vs-net presentation [R13, R14]. Applicability depends on business/activity/jurisdiction and requires legal review.

**Operational fail-closed policy:** block when rights are absent, source lineage contradicts itself, issuer mapping is ambiguous, data release is after the decision, privacy review is pending, or metrics are not computed. Do not re-label a blocked run as zero signal or weak signal.

## 8. Proposed output contract and presentation

This is a **design proposal**, not a deployed API or a competing shared schema. Adopt via the existing platform's versioned schema, rights and evidence mechanisms ([model capabilities](model-capabilities.md), [dataset rights](dataset-rights.md), [research admission](research-admission.md), [experiment coverage](experiment-coverage.md)).

| Field | Meaning and unit | Required interpretation |
| --- | --- | --- |
| modelId / experimentId / version | GF-M74 plus immutable producer and protocol identity | Does not imply activation |
| status / runState / availability | not_run, blocked, failed, passed, inconclusive plus project activation | Never collapse experiment evidence into runnable status |
| task / target / horizon / decisionAt | Forecast definition, currency and units, observation cutoff | Never show an unlabeled generic "alpha score" |
| score | If supported: a normalized predictive rank, **unitless** with registered calibration, or an explicit expected-return estimate with decimal return unit | Not a probability absent calibration; null if unvalidated |
| uncertainty | Sampling confidence/forecast interval and coverage | State bootstrap/splitting method |
| sourceContributions | Group-wise loss improvement or additive attribution with explicit method | Do not mix OLS coefficients, SHAP values and P&L |
| sourceCoverage | Eligible/observed count, fraction, geography, time | Missingness not silently dropped |
| rights / lineage / privacyStatus | Current permitted use, snapshots, revisions, lineage, reviewer, privacy tests | No unsupported assurance badge |
| empiricalEvidence | Baseline, out-of-sample loss, rank IC, lag/vender holdouts, multiple-testing, uncertainty | Null + reason when no evidence |
| hypotheticalPortfolio | Turnover convention, gross/net outcomes, spread/impact/borrow model, limits | Separate from prediction evidence |
| artifacts / limitations | Digests, dataset/split/engine/config identity, failed-source reports | Reproducible, auditable |

**Public page wireframe:** research status and question → what is predicted and why → permitted sources, coverage and freshness → planned method and formulas → experiment/evidence status → risks and open gates → references. For a model with no empirical study, show **"No validated score available"** rather than rendering an invented numeric 0–100 gauge. A "Run" control must stay disabled until an admitted version is project-activated and permitted sources are available.

## 9. Current repository alignment and engineering handoff

At the **7 December 2026 review**, code and model handoffs establish the following **bounded** functionality:

| Component | Present behavior | Main missing evidence |
| --- | --- | --- |
| **gefi_quant.alt_data**, version **alt-data-1.0.0** | Declared license rules; cutoff-aware snapshot and revision selection; exact OLS incremental evaluation on common complete cases; Spearman; ablation and lag stress | Verifiable real-world vendor rights, historical availability, registered empirical holdout, provider leakage controls |
| **gefi_quant.alt_data_panel**, version **alt-data-panel-1.0.0** | Snapshot composition/Jaccard and refresh gaps; cross-vendor holdout on a matched population; simple dated long-short portfolio accounting | Live source provenance, executable trading constraints/cost models, independent empirical results |
| **GF-M74 reference studies** | Synthetic, hand-derived arithmetic cases/recorded receipts | Not a proof of real-data predictiveness, tradability or privacy |
| **Shared platform** | Catalogue/evidence, rights and research-admission infrastructure exists in the repository | Model-specific integrated empirical admission/activation and truthful project UI for this model |

**Do not rewrite these modules to claim success.** Their handoffs warn about caller-declared source identity, unmodeled trading costs, and unavailable federation. Their tests validate deterministic behavior on synthetic fixtures; the official public page correctly says **not evaluated / not runnable**.

### Implementation order

**P0 — source truth:** select one licensed provider/asset universe, map consent and rights to the existing scoped dataset ledger, preserve original and revised snapshots, record actual release plus ingestion timestamps, audit mapping and missingness.

**P1 — preregistered study:** freeze one fundamental target and conventional baseline, loss/interval metric, period, initial and final holdouts, purge/embargo and source-transformation recipe. Reuse the financial research admission path and append-only evidence receipts.

**P2 — matched studies:** run T01–T10 with a completely untouched final period; analyze vendor portability, lag stress, full-universe missingness, negative controls and feature ablation. Report failed sources.

**P3 — trading diagnostic:** only if the endpoint is forward returns, run T11/T12 on executable delayed prices, cross-sectional risk controls, realistic market-impact/borrow constraints and capacity limits; publish gross and net figures distinctly.

**P4 — integration and release:** adopt a versioned shared input/output contract; connect result envelopes to the project registry, expose evidence and failure states on the public/workspace surfaces; require owner activation and current data rights. Optional aggregation/federation remains a separately reviewed protocol, not a shortcut.

### Minimum acceptance bundle for a future genuine experiment

A complete submission needs: signed source-rights and MNPI review; dated snapshot/revision digests; approved issuer/merchant map; eligible universe and labels; locked preregistration and hypotheses; source availability logs; purged rolling splits; all hyperparameter/feature-selection attempts; matched baseline and challengers; source-by-source metrics including negative results and nulls; intervals; vendor/geography/period transfer; realistic time-lag sensitivity; risk and turnover/cost diagnostics where relevant; red-team privacy findings; and independently reproducible manifests/results.

**Blockers are data and evidence, not a missing shiny dashboard.** No data vendor, license, actual historical observations or preregistered threshold is asserted to have been supplied. Experimental status must remain evidence-led.

## 10. References and source quality

Sources were checked 7 December 2026. Results from third-party studies describe **their** samples and methods and should not be copied into the GeFi model performance panel. Primary journal articles, official regulators and provider documentation are preferred over vendor marketing.

- **[R1]** Sun et al. (2024), "Alternative data in finance and business: emerging applications and theory analysis", *Financial Innovation*, review of ~100 papers. https://doi.org/10.1186/s40854-024-00652-0
- **[R2]** Dessaint, Foucault & Frésard (2024), "Does Alternative Data Improve Financial Forecasting? The Horizon Effect", *Journal of Finance* 79(3). https://doi.org/10.1111/jofi.13323
- **[R3]** Gupta, Leung & Roscovan (2022), "Consumer Spending and the Cross-Section of Stock Returns", *Journal of Portfolio Management* 48(7). https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3968780
- **[R4]** Lind & Ramesh (2025), "Using internet search data to predict aggregate retail sales and enhance firm-level revenue expectations", *Contemporary Accounting Research* 42(3). https://doi.org/10.1111/1911-3846.13043
- **[R5]** "On the Capital Market Consequences of Big Data: Evidence from Outer Space", *Journal of Financial and Quantitative Analysis* 60(2), 2025. https://doi.org/10.1017/S0022109023001448
- **[R6]** "An empirical investigation of forward-looking retailer performance using parking lot traffic data derived from satellite imagery", *Journal of Retailing* 98(4), 2022. https://doi.org/10.1016/j.jretai.2022.03.004
- **[R7]** Google Trends Help, "FAQ about Google Trends data" and Google Search Central, "Introducing the Google Trends API (alpha)" (2025). https://support.google.com/trends/answer/4365533 and https://developers.google.com/search/blog/2025/07/trends-api
- **[R8]** Harvey, Liu & Zhu (2016), "… and the Cross-Section of Expected Returns", *Review of Financial Studies* 29(1). https://doi.org/10.1093/rfs/hhv059
- **[R9]** Bailey & López de Prado (2014), "The Deflated Sharpe Ratio: Correcting for Selection Bias, Backtest Overfitting and Non-Normality", *Journal of Portfolio Management* 40(5). https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2460551
- **[R10]** US SEC (14 September 2021), "SEC Charges App Annie and its Founder with Securities Fraud". https://www.sec.gov/newsroom/press-releases/2021-176
- **[R11]** US SEC Division of Examinations (26 April 2022), "Investment Adviser MNPI Compliance Issues" (risk alert on alternative data and provider diligence). https://www.sec.gov/investment-adviser-mnpi-compliance-issues
- **[R12]** European Data Protection Board, "Anonymisation / pseudonymisation" and "Guidelines 02/2026 on Anonymisation" (consultation, 8 July 2026). https://www.edpb.europa.eu/topics/ai-and-technology/anonymisation-pseudonymisation_en and https://www.edpb.europa.eu/documents/guideline/guidelines-022026-on-anonymisation_en
- **[R13]** US SEC, "Investment Adviser Marketing" (Rule 206(4)-1 compliance guide). https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/investment-adviser-marketing
- **[R14]** US SEC Division of Investment Management, "Marketing Compliance — Frequently Asked Questions" (staff views updated 15 January 2026, not law). https://www.sec.gov/rules-regulations/staff-guidance/division-investment-management-frequently-asked-questions/marketing-compliance-frequently-asked-questions
- **[R15]** Ha (2025), "Institutional trading and satellite data", *Finance Research Letters*. https://doi.org/10.1016/j.frl.2024.106341

### Research caveats

* Literature evidence is heterogeneous across periods, countries, datasets, proprietary vendor transformations, issuer sizes and econometric assumptions. A paper's reported outperformance is not a GeFi backtest and must not be presented as one.
* No third-party vendor dataset was purchased or ingested for this note; no empirical training, holdout or live-market performance evaluation was executed in preparing it.
* Equations and test plans above are methodological proposals; existing model-local Python implementations have different bounded capabilities as specified in their handoffs.
* Financial regulations and licensing interpretations depend on jurisdiction, business activity and the facts of the specific source; compliance review is required before deployment.

---
**Review objective:** make the Alternative Data Alpha Scanner an evidence-producing financial research instrument, not an unverified alpha marketing badge.