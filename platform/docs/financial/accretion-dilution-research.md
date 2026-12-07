# GF-M22 — Accretion / Dilution: financial research and implementation specification

**Research date:** 7 December 2026  
**Model:** [Accretion / Dilution](https://gefi.io/explore/models/accretion-dilution) · `GF-M22` · Deals & M&A  
**Status:** Research and implementation guidance. **Not a public runnable model, not a forecast, and not an investment recommendation.**  
**Scope:** Public-company acquisition EPS, mixed consideration, explicit purchase accounting, multi-period timing, controlled scenario generation, evidence and disclosure. All numerical illustrations below are fictional.

## Executive findings

Accretion/dilution measures the change in **the acquirer's earnings per ordinary share** after a hypothetical acquisition, relative to the **same-period standalone acquirer**. It is an earnings and capital-structure diagnostic, **not** a measure of shareholder-value creation. A correct model must connect an auditable earnings bridge to time-weighted, appropriately diluted shares; funding and acquisition accounting can change the sign of the answer. [1–5]

Four research conclusions govern the product:

1. **A percentage is meaningless without its basis.** The numerator must use a consistent reported or explicitly adjusted earnings policy, with attribution to ordinary shareholders; the denominator must use matching weighted-average shares. For zero or negative standalone EPS, show the *absolute* EPS movement and flag the relative percentage as not meaningful rather than report a misleading percentage. [1]
2. **Break-even synergies are conditional.** They vary with purchase price, funding mix, borrowing cost, tax assumptions, share price, purchase-accounting charges, and close date. They **can** be lowered or raised by restructuring financing. They do not prove the savings can be achieved or funded.
3. **A first-year result can be a calendar effect.** Including target profits and newly issued shares only after the acquisition date changes the stub-period EPS. A deal may be marginally accretive on a full-year basis yet dilutive when it closes midyear. IAS 33 explicitly ties acquisition shares to the acquisition date. [1]
4. **Arithmetic tests are not business validation.** GeFi's repository contains exact-rational GF-M22 numerical slices and a passed *synthetic frozen-reference experiment*, but the public catalogue continues to mark the model as a specification. Neither synthetic reference agreement nor a computed EPS percentage establishes delivered synergies, real-world predictive performance, approved accounting or authorization to use a hosted workflow.

## 1. Definition, audience and outputs

**Decision question:** Under a defined acquisition, accounting basis, financing policy, and realization path, how do the acquirer's EPS and credit/liquidity constraints change over the next three to five years?

**Target users:** corporate-development and FP&A teams, investment bankers, M&A advisory, buy-side diligence, board/IC reviewers, accounting and transaction-tax reviewers.

**Required outputs for each financial period** (in a displayed currency and earnings policy):

- Acquirer standalone reported basic/diluted EPS and, separately if provided, explicitly reconciled adjusted EPS.
- Pro forma basic/diluted EPS, absolute EPS change and relative accretion/(dilution) only when the baseline permits a meaningful percentage.
- Numerator bridge: buyer and target earnings, eliminated historical interest, new financing interest, lost cash interest, phased revenue and cost synergies, dis-synergies, depreciation/amortization, integration costs, tax effects and any other adjustments.
- Denominator bridge: buyer weighted shares, actual new acquisition shares from closing, additional equity-linked instruments, buybacks and appropriate anti-dilution treatment.
- Break-even **pre-tax and after-tax** run-rate synergies, explicitly conditional on all other assumptions; a feasibility and funding status; a negative required synergy must stay negative rather than be silently clamped to zero.
- Year-by-year sources and uses, debt/cash balances, financing fees, maturity and covenant headroom; sensitivity tables with blocked/unaffordable cells displayed as blocked.
- Three views, **reported/GAAP-or-IFRS**, **management-adjusted/non-GAAP** and **forward-looking scenarios**, with definitions and reconciliations, never a blended, unlabelled “pro forma” number. [2, 3, 6]

### Why EPS alone is not the investment decision

An accretive deal can overpay for a target, raise insolvency risk, or destroy net present value. The economic control calculation must be separate: incremental free cash flow and the incremental purchase premium/transaction costs, discounted for risk; test transaction IRR/ROIC against an appropriate cost of capital and inspect leverage and liquidity. McKinsey explicitly cautions against equating EPS accretion with value creation. [8]

Academic results are nuanced, not contradictory: Andrade (1999) finds a positive association between mechanically measured accretion and bidder abnormal returns in a historical 224-deal sample; Amel-Zadeh and Meeks (2019) find that disclosed bidder EPS forecasts correlate with completion/closing outcomes particularly for stock-financed deals and credible forecasters. Neither result makes EPS accretion a causal measure of deal value. [9, 10]

## 2. Accounting policies must be versioned inputs

**IFRS basis:** IFRS 3 determines the acquisition method, recognition of identifiable assets and liabilities and resulting goodwill or bargain purchase. IAS 33 specifies EPS numerators, weighted shares, potential ordinary shares and anti-dilution. IAS 36 governs impairment testing of goodwill and indefinite-lived intangibles. IAS 33 `22 includes acquisition-consideration shares from the acquisition date, not automatically from the first day of the financial year. [1, 4, 5]

**US GAAP basis:** ASC 805 covers business combinations, ASC 260 EPS, and ASC 350 goodwill subsequent accounting. The accounting acquirer may differ from the legal acquirer, including some VIE transactions, which matters to which historical earnings and asset balances are carried forward. Public-company goodwill normally is not amortized; relevant private-company accounting alternatives must not be silently applied to public acquirers. [7, 11]

**Transaction classification:** distinguish a business combination, an asset acquisition, a minority investment, common-control transaction, reverse acquisition and staged acquisition. The accounting and EPS bridge differ. Unless the engine supports an explicitly selected transaction class and reporting standard, do not auto-apply one generic PPA treatment to all deals.

**SEC disclosure is not the same as management's forecast.** Article 11 Regulation S-X requires transaction accounting adjustments and, when applicable, autonomous entity adjustments; it permits separately presented management adjustments meeting its conditions, including synergies and dis-synergies. A forward-looking acquisition-synergy scenario is *not automatically* SEC Article 11 pro forma information. SEC non-GAAP guidance requires clear labelling, appropriate reconciliation and caution with exclusions of recurring expenses; calling an adjusted EPS value “pro forma” can itself be misleading if it does not comply with Article 11. [2, 3, 6]

**2027 policy consideration:** IFRS 18 becomes effective for annual reporting periods beginning on or after 1 January 2027 (early adoption permitted) and includes consequential IAS 33 changes. The accounting ruleset needs an effective date, basis and review checkpoint, not an eternal `IFRS` flag. [12]

## 3. Mathematical model: units, timing and equations

Let `t` be a reporting period; money is in currency units for exposition, while implementations should retain integer minor units and exact fractions until presentation.

| Symbol | Definition |
|---|---|
| `NI^A_t` | Acquirer's standalone net income **attributable to ordinary shareholders** for period `t`, already after tax |
| `NI^T_t` | Target standalone annualized net income after tax on a compatible accounting/FX basis |
| `W^A_t` | Acquirer's standalone weighted-average ordinary shares (basic or diluted, as selected) |
| `f_t` | Target ownership fraction of the reporting period, using declared day-count and acquisition date |
| `N^{new}_t` | New ordinary shares issued in consideration, in the correct dated share basis |
| `C_t` | Period-specific **pre-tax** incremental earnings adjustment excluding target standalone NI |
| `Tax_t(C_t)` | Explicit incremental current/deferred tax effect, not necessarily one flat tax rate |
| `O_t` | Other **after-tax** parent-attributable adjustments (NCI, preference allocation, one-off taxes etc.) |
| `\Delta W_t` | Net weighted share adjustments from options, warrants, convertibles, repurchases and share changes |

The reporting policy, period boundaries and definition of earnings must match in both columns:

\[
 EPS^A_t = \frac{NI^A_t}{W^A_t}, \qquad
 EPS^{PF}_t = \frac{NI^A_t + f_t NI^T_t + C_t - Tax_t(C_t) + O_t}
 {W^A_t + f_t N^{new}_t + \Delta W_t}.
\]

The `f_t N^{new}_t` term is an *illustrative constant-share-price/issuance simplification*; production calculations should integrate a dated share ledger. Do not apply `f_t` a second time if the supplied target earnings or adjustment cash flows are already stub-period amounts.

\[
 \Delta EPS_t = EPS^{PF}_t-EPS^A_t.
\]

\[
 Accretion_t = \frac{EPS^{PF}_t}{EPS^A_t}-1
 \quad \text{only when } EPS^A_t>0,\; W^{PF}_t>0.
\]

If standalone EPS is zero or negative, use ``undefined_zero_baseline` / ``undefined_negative_baseline`, disclose both EPS values and the absolute difference. Do not promote a loss-per-share “improvement” to an unqualified accretive percentage. Present **basic and diluted EPS separately**, correctly applying each period's anti-dilution tests; merely appending all possible shares to a diluted denominator is wrong. [1]

### Net-income bridge

Define the incremental pre-tax adjustment for one period:

\[
 C_t = CostSynergy_t + (RevenueSynergy_t\times ContributionMargin_t)
       - DisSynergy_t - IntegrationExpense_t
       - IncrementalPPA\_D\&A_t - IncrementalDebtInterest_t
       - ForegoneCashInterest_t + ReversedOldInterest_t
       - OtherIncrementalExpense_t.
\]

All terms need dates and accounting classification. `ReversedOldInterest` is required when the target's reported NI already includes interest on debt refinanced or extinguished at closing; otherwise the model may charge both old and new debt. Do not double-tax target NI by multiplying the whole combined earnings numerator by `(1-\tau)`. A constant incremental tax assumption `Tax_t(C_t)=\tau_t C_t` is only a transparent illustrative simplification; tax deductibility, tax losses, jurisdictions and timing may make it invalid.

For issuance, an uncomplicated fixed-value offer gives:

\[
 EquityValue = OfferPricePerTargetShare\times TargetFullyDilutedShares;
\quad N^{new}=\frac{StockConsiderationValue}{AcquirerIssuePrice}.
\]

A fixed-exchange-ratio offer, price collar, earnout, preferred stock, rollover and target options each need their own contract; “cash percentage” is not interchangeable with “debt percentage”.

### Sources and uses / balance-sheet identity

At close:

\[
 \sum Sources = \sum Uses.
\]

Uses may include equity consideration, debt actually refinanced, change-of-control payments, transaction costs, financing fees and closing cash needs. Sources may include buyer's usable excess cash, new acquisition debt, shares issued, seller rollover and other approved capital. **Do not add assumed target debt to financing uses unless it is being repaid/refinanced.** Differentiate enterprise value from equity value and clearly distinguish target cash acquired from buyer cash used. Check minimum operating liquidity and debt covenants after funding.

### Acquisition date and shares

For a reporting period `[start,end)`, use an explicit calendar-day convention and track each instrument/share event by effective date:

\[
 W_t = \frac{\sum_i Shares_i \times Days_i}{Days_t},
\]

with acquisition shares counted only after closing and appropriate split/retrospective EPS presentation policies implemented separately. A forecast's *prospective unit weighting* is **not** itself IAS 33-compliant historical restatement for a stock split. The existing GeFi dated-share numerical methods explicitly identify this limitation. [1]

## 4. Purchase price allocation, financing and taxes

An acquisition balance-sheet model should track at minimum: cash and debt settled; target assets and liabilities recognized at fair values; identifiable intangible assets (technology, customer relationships, brands, licenses); useful lives; PP&E step-ups; deferred tax assets/liabilities; non-controlling interest; contingent consideration; acquisition-related expenses; and goodwill/bargain purchase. IFRS 3 and ASC 805 have details and exceptions, so journal entries and accounting approval precede a label of “reported EPS”. [4, 7, 11]

The PPA affects EPS through future depreciation/amortization, inventory step-up through COGS, interest accretion, and deferred tax effects. A high goodwill balance is not a recurring goodwill-amortization expense for a US listed company; test impairment separately. Integration and restructuring cash outflows may affect leverage even when excluded from a *reconciled* management-adjusted EPS view. [4, 5, 6, 7]

For debt, model each facility's draw, repayment, rate type, forward base curve, spread, interest convention, commitment fee, original-issue discount, fee amortization, covenants and debt-sweep priority. A revolving line's modeled available balance is not evidence of an executable financing commitment. Show tax shields only to the extent legally supportable; US ownership-change rules can restrict use of pre-acquisition net operating losses. [13]

Across currencies, align both companies to a disclosed reporting currency and period-specific translation policy. Keep balance-sheet spot rates distinct from income-statement average rates; exchange assumptions are scenarios rather than invented consensus.

## 5. Synergy generation, calibration and uncertainty

“Generative” should mean **bounded, explainable scenario construction**, not an LLM making up accounting numbers. An analyst should supply or review every assumption and source, and the deterministic financial kernel should recalculate all candidate outcomes.

| Driver | Bottom-up input | Required counterweight |
|---|---|---|
| Procurement/operations | Overlapping spend × negotiated savings % × phased adoption | Transition expense, supplier concentration, execution risk |
| Workforce/facilities | Duplicated roles/facilities × attainable removal | Severance, retention, lease exit and lost capability |
| Revenue cross-sell | Addressable customers × conversion × incremental revenue × contribution margin | Cannibalization, churn, price erosion, fulfillment cost |
| Technology/platform | Retired systems × actual avoidable run-rate cost | Migration cost, outage, cyber/integration risk |
| Tax/finance | Verified carryforwards, capital structure, funding spreads | Restrictions, refinancing risk, cash-flow timing, covenants |

Use separate **one-time costs to achieve**, recurring net savings, and any revenue dis-synergies. Distinguish *run-rate claimed*, *in-period booked*, *cash realized* and *after-tax attributable* amounts. A credible study compares management forecasts with realized outcomes; evidence on forecast disclosure and synergy estimation does not justify presuming all claimed synergies will arrive. [10, 14–16]

Recommended generative extension (not claimed as implemented): generate constrained correlated scenarios for deal value, close date, synergy realization rate/ramp, interest rates, FX, contribution margin, integration delay, tax shields and debt capacity. Use a reproducible seeded sampling design or structured adverse/base/upside grids, and retain input-source links and distribution assumptions. If historical realized-synergy data are lawfully available, test hierarchical or Bayesian estimation and calibrated interval models against **pre-deal information only**, grouped by acquirer/deal and time. No predictive interval or AI “confidence” claim until held-out coverage and calibration are measured.

## 6. Conditional break-even synergy — derivation

Assume a single period, a fixed share denominator, fixed funding and an incremental **pre-tax** synergy `S` realized uniformly over ownership fraction `f`, with effective marginal tax rate `\tau` and all *other* adjustments held fixed. Let `NI^{PF,0}` be pro forma net income at zero incremental synergy. Then:

\[
 EPS^{PF}(S) =
 \frac{NI^{PF,0}+f(1-\tau)S}{W^{PF}}.
\]

Setting this equal to `EPS^A` yields:

\[
 \boxed{S_{\mathrm{BE,pretax}} =
  \frac{EPS^A\cdot W^{PF}-NI^{PF,0}}{f(1-\tau)}}
\quad
(f>0,\; \tau<1).
\]

The break-even **after-tax full-period** synergy is instead
`(EPS^A W^{PF}-NI^{PF,0})/f`. Document which definition the UI displays.
If `S_BE<0`, the current deal is already accretive at zero additional synergy and can tolerate some negative synergies (under the stated linear assumptions).

The derivative `∂S_BE/∂W^{PF}=EPS^A/[f(1-\tau)]` demonstrates directly that share issuance changes the answer; debt interest changes `NI^{PF,0}` and thus the answer. **Break-even synergies are not invariant to financing or price.** Changes to funding, taxes, debt sweeps, step-up and close timing require a fresh evaluation. If taxes, leverage or availability produce kinks, do **not** extrapolate the linear formula: solve a constrained root on the full scenario engine, report the feasible interval/multiple roots, and return `blocked` when a funded scenario cannot be constructed.

## 7. Independently recomputable fictional worked case

Use a **full financial year** first; amounts are **USD millions**, shares **millions**, and incremental costs/synergies **pre-tax** unless indicated. This is a standalone textbook-style illustration, **not the existing GF-M22 frozen test fixture**.

| Assumption | Value | Meaning |
|---|---:|---|
| Acquirer NI / ordinary shares / EPS | 100 / 50 / $2.00 | Same-period standalone baseline |
| Acquirer issuance price | $40 | Fixed-value share consideration |
| Target NI | 12 | Already after tax |
| Target equity purchase consideration | $240 | Excludes debt treatment; assume no separate debt refinance |
| Consideration | $120 stock + $60 buyer cash + $60 new debt | Sources and uses balance at $240 before costs |
| New issued shares | 3 | 120 / 40 |
| Debt rate / forgone cash yield | 6% / 2% | $3.6m interest / $1.2m lost interest, per year |
| Incremental PPA amortization | 8 | No goodwill amortization |
| Integration expense | 4 | Entire amount booked in modeled year |
| Pre-tax annual synergies | 12 | Already net of revenue delivery costs, before integration expense |
| Marginal tax on incremental items | 25% | Illustration only; no limitations assumed |

\[
 NI^{PF}=100+12+(12-8-4-3.6-1.2)\times(1-0.25)=108.4.
\]
\[
 W^{PF}=50+120/40=53;\quad EPS^{PF}=108.4/53=\$2.045283\ldots.
\]
\[
 Accretion=(2.045283\ldots/2.00-1)\times100=+2.26415\%.
\]

With **zero** synergy, `NI^{PF,0}=99.4`, `EPS^{PF,0}=$1.875472` and dilution is **−6.2264%**. For the **same deal terms**, `NI_BE=2.00×53=106`; additional post-tax earnings required are `106−99.4=6.6`, so annual **pre-tax break-even synergies are $8.8m**. Replacing $12m by $8.8m recomputes exactly $2 EPS. Distinguish a **$6.6m incremental after-tax benefit** from the **$8.8m pretax run rate**.

### Sensitivity to the annual pre-tax synergy assumption

| Synergy ($m) | PF NI ($m) | PF EPS ($) | Accretion/(dilution) |
|---:|---:|---:|---:|
| 0.0 | 99.4 | 1.87547 | −6.226% |
| 6.0 | 103.9 | 1.96038 | −1.981% |
| **8.8** | **106.0** | **2.00000** | **0.000%** |
| 12.0 | 108.4 | 2.04528 | +2.264% |
| 18.0 | 112.9 | 2.13019 | +6.509% |

**Financing counterexample:** If the same $240m were instead **100% stock** at $40/share (six new shares) with no debt/cash interest, the required pre-tax synergy would be **$12m** (versus **$8.8m** for the mixed deal), holding PPA, integration and target earnings fixed. The mixed deal's apparent “improvement” partly reflects its financing; neither scenario guarantees its own funding viability or value creation.

**Close-date counterexample:** Assume the original mixed deal closes exactly halfway through the year; the target, share issuance, synergies, new interest, lost cash interest and PPA charges are halved, but the $4m integration expense remains fully booked on closing. Then:
`NI^{PF}=100+6+(6−4−4−1.8−0.6)×0.75=102.7`;
`W^{PF}=50+3×0.5=51.5`;
`EPS^{PF}=$1.994175` and **−0.2913% dilution**. The corresponding *full-period* annualized break-even pretax synergy rises to **$12.8m**. This is an explicit half-period thought experiment, not a substitute for day-level weighted shares and actual contractual cash-flow dates.

### What this example intentionally excludes

No target debt assumption/refinance, deferred tax accounting, contingent consideration, target employee awards, NCI, tax-loss limitations, financing fees, operating synergies' different ramps, changes in buyer earnings, options, interest amortization, dynamic debt sweeps or impairment. Its numerical agreement validates **the displayed algebra only**, not a complete merger forecast.

## 8. Scenario and sensitivity design

Always show both **EPS outcome** and **economic/feasibility guardrails**. Useful grids:

1. Offer premium or target purchase price × consideration mix (with acquirer price, shares and funding capacity linked).
2. Realized annualized synergies × borrowing spread (after changing debt schedule and tax).
3. Closing month/day × year-1 EPS; include elapsed ownership and actual issued-share dates.
4. PPA intangible allocation/amortization life × integration delay.
5. Acquirer share-price fall/collar activation × fixed-value stock issuance.
6. Stochastic joint downside: slower synergy ramp + higher rates + worse FX + deferred close + lower target earnings; don't treat these drivers as independent by default.

**Grid integrity:** each cell must carry a hash of its fully materialized inputs, model version, accounting policy, assumption-source IDs, status, and reason when blocked. Do not interpolate across missing/unfundable cells. Never invent “accuracy” bands around deterministic algebra; uncertainty intervals apply only to *estimated inputs* and must be distinguished from output arithmetic precision.

**Attribution:** start with standalone EPS, apply target earnings, financing, PPA, operating synergies and issued shares with an explicitly documented decomposition order. Because EPS is a ratio, an additive “EPS waterfall” may be order dependent; for order-neutral attribution consider a declared Shapley decomposition over a fixed feasible set of toggles. Label any approximation and do not present incomplete factors as a full reconciliation.

## 9. Data lineage and reproducibility

For every input, capture `value`, `unit`, `period`, `effectiveDate`, `currency`, `accountingBasis`, `sourceDocument`, `sourceAsOf`, `recordedAt`, `reviewer` and `overrideReason`. Sources should be ranked rather than silently blended:

1. Filed acquirer/target statements and acquisition exhibits; point to exact filing, note, period and restatement status.
2. Contractual deal terms and definitive financing documentation; differentiate announced vs signed vs approved vs closed.
3. Analyst consensus as-of the model's decision date, only where licensed and supplied; expose missing/stale coverage and dispersion.
4. User-constructed forecasts and synergy forecasts, labelled as assumptions, not facts.
5. Generated stress scenarios, flagged as generated and never promoted to observed data.

US public-company data may be obtained from SEC EDGAR filings and companyfacts XBRL, but standardized taxonomy facts do **not** automatically provide acquisition notes, conditional terms or comparable EPS definitions. SEC notes custom tags, different fiscal calendars and API restrictions. Users must not infer a missing earnings bridge from a retrieved EPS number alone. [17]

Use an “as-of” cutoff to prevent future restatements, price movements and deal-closing information from leaking into historical backtests. For non-US issuers, require a separately licensed/approved exchange or filing source; do not promise universal financial coverage.

Recommended canonical result:
- `modelDefinitionId`, `modelVersionId`, `accountingPolicyId`, `runId`, `asOf`, exact input/protocol/version digests;
- standalone and PF EPS with basic/diluted policy, units, signed exact ratios, defined/undefined status;
- numerator, denominator, sources/uses, debt and PPA bridges, per-period adjustments and exposure flags;
- break-even solution, basis and funding feasibility, scenario coordinates, computation status and errors;
- evaluation/proof state **separate from** model availability and report publication state.

## 10. Validation strategy: what tests can and cannot certify

### Deterministic reference and property tests

- Reconcile sources = uses; acquired debt and interest never double-count; balance-sheet consolidation and cash flow balance.
- Buyer-only identity: setting target ownership and all incremental adjustments to zero returns standalone EPS and shares.
- EPS = exact attributable earnings / appropriate weighted shares; bridge adds to that earnings and denominator exactly.
- Baseline: zero and negative EPS report undefined percentages but retain signed absolute difference.
- Break-even equation: re-executing **the complete funded case** at the candidate gives an EPS residual below declared tolerance and no breach; a purely algebraic residual is not enough to certify fundability.
- Cash/stock/debt mix; debt cap, cash minimum and leverage covenant failures are explicit blocked states.
- Closing on report start/end, leap day, split on/before/after close, calendarization, and fiscal year crossings.
- Contractual split/share policy versus retrospective accounting policy, options, convertibles and anti-dilutive securities.
- IFRS/US GAAP purchase-price allocation, amortization, deferred taxes, target interest reversals and unusual cases; accounting reviewer sign-off where judgement is required.
- Symmetric pricing/FX/tax shocks, non-monotonic tax shields, negative synergy, scenario-matrix cap and numerical overflow.
- Temporal leakage/no-look-ahead: only historical versions of statements and deal terms available as of a simulated decision date.
- Determinism: same inputs/version/configuration yield byte-identical receipts; independently authored spreadsheet calculations agree within declared numerical tolerance.

### Model-risk and empirical evaluation (future work)

If a data-driven component estimates synergy realization or projected target earnings, use deal-family/acquirer-level leakage controls, **time-separated** validation and holdout; register comparison with a transparent deterministic baseline, MAE/scale-normalized errors, directional errors, interval coverage/calibration, stability across industry/financing regimes and missing-data strata. Track restatements and deal selection bias. Distinguish **forecasting the EPS numerator** from mechanically computing EPS conditional on it.

An observed correlation between announced EPS forecasts and stock performance is not a substitute for a causal claim, a return strategy, or transaction approval. [8–10]

## 11. Current GeFi repository evidence and remaining gates (as inspected 2026-12-07)

| Layer | Repository entry | Observed status / caveat |
|---|---|---|
| Catalogue | `_models/accretion-dilution.md`; `platform/apps/web/src/lib/site/inventory.ts` | Public-facing status **Research specification**, not runnable |
| Exact single-period bridge | `platform/services/quant-engine/gefi_quant/accretion_dilution.py` | `accretion-dilution-1.0.0`, rational EPS and conditional break-even; producer metadata says `not_run` / incomplete workload assurance |
| Multi-period | `platform/services/quant-engine/gefi_quant/accretion_forecast.py` | `accretion-forecast-1.0.0`; period EPS, conditional break-even and forecast-linked adjustments |
| Bounded sensitivity | `accretion_forecast.py` | `accretion-sensitivity-1.0.0`; bounded price × cash mix × synergy scenarios, with funding block reasons |
| Dated-share variants | `platform/services/quant-engine/gefi_quant/accretion_dated.py` | Numerical share-basis adapters; **prospective share policy is not statutory EPS restatement** |
| Frozen experiment | `platform/evaluation/gfm_protocols/GF-M22.json`; `platform/evaluation/GFM-EXPERIMENTS.md` | **Passed synthetic arithmetic reference:** 8 cases / 33 hand checks, zero EPS and break-even residuals and no re-execution mismatches in registered criteria |
| Additional evidence | `platform/docs/financial/session03-model-evidence.md`; `platform/services/quant-engine/ACCRETION-FORECAST-HANDOFF.md`; `DATED-SHARES-HANDOFF.md` | Independent synthetic spreadsheet/reference work documented, not a real-world predictive claim |

These are **different scopes**, not interchangeable statuses: (a) the registered frozen-reference protocol is reported *passed*; (b) producer metadata and public catalogue are not evidence of a complete, released execution capability; (c) model availability remains *specification* pending approved project activation and API/UI route. The public page must not show a fake demo curve, price, confidence interval, user-run button or “validated in real deals” badge on the strength of synthetic arithmetic evidence.

### Engineering sequence, prioritized

**P0 — publish the method and keep claims honest.** Link this research from the model page; correct the legacy copy's false statement that break-even synergy cannot be improved by financing changes. Preserve `Research specification` and no-run states.

**P1 — approve minimum EPS/accounting contract.** Decide GAAP/IFRS + basic/diluted EPS, target interest reversals, PPA journals, tax and intercompany eliminations, full dated share ledger and explicit definitions of one-off versus adjusted earnings. Request accounting sign-off before publishing “reported” outputs.

**P2 — acceptance-grade scenario and export.** Reuse existing numerical functions instead of duplicating JSX calculation. Add date-dependent financing, close-timing grid, earnout/collar, feasible funding checks, current-versus-annualized synergy, audit annotations and independent workbook parity. All cells include exact inputs and status.

**P3 — evidence-bound authorized delivery.** Register a revisioned model declaration; connect approved project-scoped execution to the catalogue/API/UI, surface version/digests, model availability, evaluated/not-evaluated states and report receipts. Run the registered experiment for any changed engine/protocol; do not overwrite or reinterpret frozen observations.

**P4 — probabilistic extension only after a legal data path exists.** Test optional uncertainty on estimated inputs using out-of-time realized-deal data with rights, provenance and calibration. Publish sample-size, coverage, errors and limitations; allow an explicit “not enough data” outcome.

**Acceptance before customer exposure:** (i) owner-approved accounting policy and reviewed source contracts, (ii) independent tests of complete ordinary and edge-case deals, (iii) unfundable scenarios blocked, (iv) data rights/PII/tenant isolation, (v) exact reproducible outputs and documented limitations, (vi) publication and activation separated from research CI, and (vii) clear audit/export trail.

## 12. References (checked 2026-12-07)

Sources are linked to their publisher/standard setting body. Dates are publication dates where available; use the **effective date of the applicable accounting rule** for a modeled reporting period.

1. [IFRS Foundation — IAS 33, *Earnings per Share*](https://www.ifrs.org/issued-standards/list-of-standards/ias-33-earnings-per-share.html). Standard overview; numerator, weighted shares, diluted EPS.
2. [US SEC — Financial Disclosures about Acquired and Disposed Businesses](https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/financial-disclosures-about-acquired-disposed-businesses) (30 Dec 2020). Regulation S-X Article 11 and permitted adjustment categories.
3. [US SEC — Final Rule, Release 33-10786](https://www.sec.gov/files/rules/final/2020/33-10786.pdf) (2020). Detailed Article 11 amendments and management adjustment conditions.
4. [IFRS Foundation — IFRS 3, *Business Combinations*](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-3-business-combinations.html). Acquisition method, fair values and goodwill.
5. [IFRS Foundation — IAS 36, *Impairment of Assets*](https://www.ifrs.org/issued-standards/list-of-standards/ias-36-impairment-of-assets.html). Goodwill and intangible impairment.
6. [US SEC — Non-GAAP Financial Measures C&DIs](https://www.sec.gov/rules-regulations/staff-guidance/corporation-finance-interpretations/non-gaap-financial-measures) (last updated 13 Dec 2022). Labels, reconciliation, adjusted EPS and recurring cost exclusions.
7. [FASB — Business Combinations: ASC 805 and accounting acquirer](https://fasb.org/news-and-meetings/in-the-news/business-combinations-%28topic-805%29-and-consolidation-%28topic-810%29%3A-determining-the-accounting-acquirer-in-the-acquisition-of-a-variable-interest-entity-421871) (12 May 2025).
8. [McKinsey — The CEO's guide to corporate finance](https://www.mckinsey.com/capabilities/strategy-and-corporate-finance/our-insights/the-ceos-guide-to-corporate-finance) (2010). EPS accretion versus value creation.
9. [Gregor Andrade — *Do Appearances Matter? The Impact of EPS Accretion and Dilution on Stock Prices*](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=172868) (1999 working paper). Historical empirical association, not proof of economic value.
10. [Amir Amel-Zadeh & Geoff Meeks — *Bidder Earnings Forecasts in Mergers and Acquisitions*](https://www.sciencedirect.com/science/article/abs/pii/S0929119918304425) (*Journal of Corporate Finance*, 2019). Disclosure and bidder forecast reputation.
11. [FASB — ASU 2023-05, Topic 350 goodwill accounting text](https://storage.fasb.org/ASU%202023-05.pdf) (2023; see codification amendments for applicable policy/alternatives).
12. [IFRS Foundation — IFRS 18, *Presentation and Disclosure in Financial Statements*](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-18-presentation-and-disclosure-in-financial-statements.html). Effective from 1 January 2027; early application permitted.
13. [Internal Revenue Service — Net Operating Loss Cases, section 382 context](https://www.irs.gov/irm/part4/irm_04-011-011). Ownership-change constraints; case-specific tax review.
14. [Dutordoir, Roosenboom & Vasconcelos — *Synergy Disclosures in Mergers and Acquisitions*](https://www.sciencedirect.com/science/article/pii/S105752191300135X) (*International Review of Financial Analysis*, 2014). Announced synergy estimates and disclosure selection.
15. [Bauer & Friesl — *Synergy Evaluation in Mergers and Acquisitions: An Attention-Based View*](https://onlinelibrary.wiley.com/doi/10.1111/joms.12804) (*Journal of Management Studies*, 2023). How valuation practices shape estimates.
16. [Paugam, Wang, Stolowy & Binder — *The Construction of Financial Value: Crafting Synergy Estimates in Acquisitions*](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6149046) (HEC Paris research paper, revised 17 Mar 2026). Emerging evidence; **working paper**, not settled consensus.
17. [US SEC — EDGAR application programming interfaces](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) (6 Jun 2024). XBRL access, taxonomy constraints and fiscal period cautions.

---

**Editorial conventions:** This document is a research/engineering specification, not an assertion of production features. Worked-case figures were independently recalculated as exact rational arithmetic; they are fictional and have **not** been submitted as an approved GF-M22 model validation, accounting audit, or investment backtest. The registered synthetic GF-M22 experiment is an independent existing repository record and has not been rerun or changed by this documentation PR.
