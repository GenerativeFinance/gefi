# Recapitalization model — research and product specification

**Model:** GF-M27 · `model-recapitalization-model`  
**Research status:** design and scope review  
**Research cut-off:** 7 December 2026  
**Audience:** corporate finance, M&A, treasury, credit and investment professionals

## Executive conclusion

A recapitalisation model should not be presented as a single leverage calculator. It is a transaction model that reconciles (1) the opening balance sheet and capitalisation, (2) sources and uses at closing, (3) the new debt's contractual cash-flow schedule, (4) covenant and liquidity capacity, (5) the post-transaction capitalisation and ownership, and (6) the transaction's accounting, tax and securities-law decision points.

The most important product principle is to show the cash proceeds and the risk transferred to the company together. A dividend recapitalisation borrows against the company's future cash flows to distribute cash to existing owners; it does not create operating value by itself. A proposed distribution must be blocked or reduced when the closing sources, contractual reserve or forward mandatory debt service cannot support it.

The existing GeFi GF-M27 implementation already provides a useful, deterministic full-refinancing bridge and a debt-schedule composition. The funding-priority policy and rate/cash-sweep scenario work extend that slice. However, the public model description currently promises more than this engine establishes: ownership change, agreement-specific covenant interpretation, ratings impact and a general before/after coverage library are not yet supported by the described producer. The page should keep its research-specification / not-runnable status until the registry, execution and UI gates are satisfied, and should distinguish supported calculations from planned extensions.

## 1. What “recapitalisation” means

Recapitalisation is a change in the mix, priority, maturity or economic terms of a company's debt and equity. It is broader than a leveraged dividend recap. The model should identify the transaction structure before selecting calculations.

| Structure | Typical transaction | Primary analytical question |
| --- | --- | --- |
| Leveraged dividend recap | New debt funds a shareholder distribution | Can the company safely service the additional debt after the distribution? |
| Share repurchase recap | New or existing cash funds issuer share repurchases | What are the cash, share-count, ownership and legal consequences? |
| Refinancing / repricing | Existing debt is repaid or amended and replaced | What are the all-in financing cost, maturity and covenant changes? |
| Deleveraging recap | Equity is injected, assets are sold or debt is converted/forgiven | How much leverage and distress risk are removed, and who is diluted? |
| Debt-for-equity / hybrid | Debt converts into common or preferred equity, or new securities are issued | How do claims, priority, dilution and control change? |
| Distressed recapitalisation | New money, amendments, exchanges, waivers or debt forgiveness | Is the company funded through the plan, and how are creditor classes treated? |
| Sponsor-led recap | Sponsor sells a stake, adds equity, or combines new debt and rollover | What are the sponsor's realised proceeds, retained ownership and return? |

Do not conflate a liquidity injection with a balance-sheet equity restoration. A loan, guarantee or subordination may improve immediate liquidity or creditor ranking without increasing book equity. The Swiss tax analysis by Burckhardt, for example, distinguishes genuine recapitalisation contributions from debt measures and purely accounting entries; the treatment depends on legal form and facts. This is a jurisdiction-specific issue, not a universal rule.

## 2. Core analytical workflow

### 2.1 Establish the opening position

Capture an explicit measurement date and a reconciled opening balance sheet. At minimum:

- Cash, restricted cash and any cash unavailable for debt service.
- Each debt facility separately: principal, accrued interest, currency, lender, rank, maturity, amortisation, fixed/floating basis, spread, floor, reference-rate reset, fees, commitment and undrawn availability.
- Existing preferred instruments, convertibles, shareholder loans, guarantees and other debt-like claims.
- EBITDA and each adjustment, with period, source, permitted status and reviewer approval.
- Fully diluted share count by class, options, warrants, convertibles, preferences, treasury shares and ownership holder.
- Existing covenant definitions and test dates, copied from the actual executed agreement rather than inferred from a generic market definition.

The model should preserve source currency and minor-unit precision. Never silently convert blank inputs to zero. Missing, stale, disputed or unverified values should remain explicit exceptions.

### 2.2 Build transaction sources and uses

A closing bridge should make every source and use explicit.

**Sources** can include opening available cash, new debt proceeds, equity contributions, asset-sale proceeds and other documented funding. **Uses** can include old principal, accrued interest, prepayment premiums, transaction/advisory fees, original issue discount, debt issuance costs, required reserves, cash-to-balance-sheet and the proposed shareholder distribution.

For each source/use, retain amount, currency, timing, legal entity, priority, evidence and whether it is committed or conditional. Distinguish gross face amount from net proceeds after original issue discount, upfront fees and withheld amounts.

The closing identity is:

`Total sources + explicitly identified funding gap = mandatory uses + distribution + retained cash`

A funding gap is an output, not a source. Do not manufacture funding or allow a distribution when mandatory uses are not funded. Do not double-count accrued interest, prepayment fees or transaction costs in both the payoff and fees lines.

### 2.3 Model the debt schedule

The forward schedule must be built from facility-level contractual terms, not one blended rate alone. Each period should calculate:

- Opening principal and available commitment.
- Reference-rate reset, spread, contractual floor/cap and fixed-rate periods.
- Day-count convention and actual accrual days.
- Cash and, where applicable, PIK interest; fee accruals.
- Mandatory amortisation, bullet maturity and scheduled repayments.
- Revolver draws subject to commitment and conditions.
- Cash reserve and optional cash sweep after mandatory obligations.
- Ending principal, cash and unpaid obligations.

A blended rate is useful as a summary input/output but is not a substitute for the facility schedule. Interest expense should be split from cash interest paid when accruals, PIK, capitalised interest or unpaid interest differ.

### 2.4 Test covenant and liquidity capacity

Covenant headroom is agreement-specific. The engine must not infer “EBITDA”, “Net Debt”, permitted add-backs, cash netting, baskets, cure rights, testing periods or debt caps from a generic ratio.

Common analytical ratios include:

- Net leverage = covenant-defined net debt / covenant-defined EBITDA.
- Gross leverage = gross debt / covenant-defined EBITDA.
- Interest coverage = covenant-defined EBITDA (or EBIT) / covenant-defined interest expense, using the agreement's exact definition.
- Fixed-charge coverage = defined cash flow / defined fixed charges.
- DSCR = cash flow available for debt service / scheduled principal and interest.

These ratios are not interchangeable. A covenant may use a different numerator, denominator, period, pro forma adjustment or test. For a supplied maximum leverage covenant:

`Headroom (turns) = maximum permitted net leverage − calculated net leverage`

`Headroom (currency) = (maximum permitted leverage × covenant EBITDA) − covenant net debt`

Report the covenant test date, threshold, calculation definition, source clause and whether the result is a modelled estimate or a legal interpretation. Negative headroom means a calculated breach under the supplied terms; it is not a legal conclusion that a breach has occurred.

Liquidity should be tested separately from leverage. Include minimum cash, revolver availability, mandatory debt service, restricted payments, letters of credit, seasonal working capital and committed capex where the user supplies them. A company can pass a leverage test and still run out of cash.

### 2.5 Analyse shareholder proceeds and ownership

A dividend and a repurchase have different ownership consequences:

- A pro-rata dividend distributes cash without mechanically changing share count or ownership percentages.
- A repurchase reduces shares outstanding. Remaining holders' percentages rise depending on who sells and how many shares are retired.
- A tender offer can have uncertain participation and may include a premium or Dutch-auction price range.
- A primary equity injection generally increases cash and shares, diluting existing holders unless rights, pricing or conversion terms produce another result.
- Debt-for-equity conversion reduces debt claims but changes class ownership, preferences, voting and control.
- A sponsor secondary sale transfers proceeds to selling holders, not to the company; it must not be included in company funding sources.

For ownership analysis, maintain a dated, fully diluted cap table by class and holder. Calculate pre- and post-transaction shares, cash proceeds to each seller, new issuance, conversion ratios, option dilution, preference seniority, voting rights and residual ownership. Show company proceeds separately from shareholder proceeds.

A basic share repurchase bridge is:

`Shares repurchased = repurchase cash / price per share`

`Post-transaction ownership % = holder's post-transaction diluted shares / total post-transaction diluted shares`

These formulas are only valid after defining eligible shares, treasury-share treatment, price, fees, participation and conversion mechanics. Do not infer ownership change from the dividend amount or from debt issuance.

## 3. Scenario and sensitivity design

The scenario engine should support named, reproducible cases rather than probabilistic forecasts unless a separately validated probability model exists.

Recommended dimensions:

1. **Operating downside:** EBITDA / cash-flow decline, margin pressure, working-capital outflow and capex overrun.
2. **Rate risk:** parallel and tenor-specific reference-rate shocks, spread widening, floor effects and fixed/floating mix.
3. **Refinancing risk:** maturity wall, refinancing rate, reduced availability, delayed refinancing and transaction fees.
4. **Cash sweep:** zero, partial and full sweep above a contractual reserve; test priority and mandatory payment ordering.
5. **Distribution policy:** requested dividend, maximum permitted distribution, no-distribution alternative and withheld-distribution case.
6. **Funding stress:** lower debt proceeds, original issue discount, failed equity commitment, delayed asset sale and revolver capacity exhaustion.
7. **Covenant stress:** EBITDA add-back acceptance, cash netting, covenant threshold, test date and cure assumptions—only as explicit user-supplied alternatives.
8. **Ownership / conversion:** valuation, share price, conversion price, participation, preference and rollover alternatives, when implemented.

Every scenario should preserve the exact input snapshot and version. Report minimum cash, funding gaps, unpaid mandatory interest/fees/principal, maturity concentration, leverage, coverage, headroom and distribution paid/withheld. A scenario that remains unfunded after withholding a distribution must remain blocked. Do not attach probabilities or call a case “base case” unless the user explicitly supplies the basis.

## 4. Accounting, tax and legal boundaries

A recapitalisation is not a single accounting or tax event. Treatment depends on instrument terms, transaction structure, entity, jurisdiction and reporting framework. GeFi should provide decision support and flags, not an automated legal opinion.

### Accounting

- Under IFRS, IAS 32 distinguishes a financial liability from equity primarily by whether the issuer has a contractual obligation to deliver cash or another financial asset; substance, not merely legal label, controls classification. Compound instruments can contain both liability and equity components.
- Under US GAAP, debt modification versus extinguishment is assessed under ASC 470-50 and related guidance. The accounting can affect derecognition, fees, gain/loss and the effective interest rate. Revolving credit arrangements have specific considerations.
- Share repurchases, dividends, transaction costs, convertible features, preferred shares and debt issuance costs require their own accounting analysis.

The model should ask the user to select the reporting framework and refer material terms to qualified accounting review. It should not calculate a definitive accounting gain/loss until the applicable policy and instrument-level inputs are supported.

### Tax

Tax outcomes can differ for the issuer, shareholders, lenders and related entities. Relevant questions include debt-versus-equity characterisation, interest deductibility and limitations, withholding tax, stamp/issuance duties, capital contribution reserves, debt waiver income, tax basis, loss carryforwards and cross-border transfer rules. For US debt-for-debt exchanges, whether an exchange or modification is a taxable exchange and whether the debt is a “security” can matter. Swiss recapitalisation tax treatment can differ between shareholder contributions, third-party contributions, debt waivers and accounting-only measures.

The model should therefore collect jurisdiction, tax residence, entity type, instrument type, related-party status and transaction date, then produce a tax-review checklist. It must not apply one country's treatment globally.

### Securities and corporate law

For US issuer share repurchases, Rule 10b-18 is a voluntary safe harbour with manner, timing, price and volume conditions; it is not a general permission or complete defence. Issuer tender offers may trigger Rule 13e-4 and Regulation 14E requirements, including disclosure and procedural constraints. Debt buybacks/exchanges may also be constrained by indentures, credit agreements, restricted-payment covenants, equal-treatment provisions and securities laws. Corporate approvals, solvency/distribution tests, financial-assistance rules, shareholder rights and local exchange rules vary by jurisdiction.

The product should surface these as jurisdiction- and structure-dependent diligence flags and link to primary sources. It should never state that a proposed transaction is lawful or covenant-permitted without a reviewed rule set and counsel sign-off.

## 5. Risks and failure modes the model must make visible

| Risk | Why it matters | Required treatment |
| --- | --- | --- |
| EBITDA add-back optimism | Inflates capacity and understates leverage | Show reported and adjusted EBITDA separately; identify each add-back and source |
| Cash trapped or restricted | Net debt can be understated | Separate unrestricted, restricted and covenant-nettable cash |
| Floating-rate exposure | Interest can rise after closing | Facility-level resets, floors and rate-shock scenarios |
| Maturity concentration | Refinancing may be unavailable when due | Show principal by maturity and refinancing assumptions |
| Liquidity shortfall | Positive EBITDA does not guarantee cash to pay debt | Cash waterfall, reserve, minimum cash and unpaid obligations |
| Distribution leakage | Shareholders receive cash while company retains risk | Show proceeds beside post-distribution risk metrics |
| Covenant-definition mismatch | Generic ratios can be materially wrong | Bind calculations to executed agreement definitions |
| Ownership / preference errors | Can misstate control and economic value | Class-level cap table and waterfall, not a single ownership percentage |
| Tax/accounting misclassification | Can create material unexpected liabilities | Jurisdiction-specific review gates; no unsupported tax result |
| False precision | Estimated ratings or probabilities look authoritative | Label source, method, confidence and unsupported outputs |

## 6. GeFi implementation audit and capability boundaries

This section reflects the repository state inspected on 7 December 2026. It is an implementation map, not a claim that the public page is currently executable.

### Existing, evidenced components

- **GF-M27 / `gefi_quant.recapitalization`:** strict input fields, up to 50 old payoff facilities, unique payoff IDs, old principal/accrued interest/prepayment fees, opening cash, equity injection, new debt, transaction fees and a requested distribution. It reconciles sources, mandatory uses, funding gap, distribution and retained cash.
- **Debt composition:** new facilities are passed through the existing debt schedule, with explicit currency/minor-digit context, closing-date alignment and no opening arrears. Retained closing cash becomes debt-engine opening cash.
- **Numerics:** monetary values use canonical minor-unit strings and checked integer arithmetic; leverage is calculated with exact rational arithmetic. Non-positive EBITDA produces an explicit undefined status rather than a fabricated ratio.
- **Funding-priority revision:** `recapitalization-1.1.0` can withhold a proposed distribution when the proposed debt schedule would be unfunded, then rerun with the cash retained. It preserves the proposed funding outcome and reports whether the revised schedule remains blocked.
- **Rate / cash-sweep scenarios:** the separate scenario entry applies named signed shifts to explicitly selected floating reference resets, honours contractual floors and terms, and evaluates cash sweeps through the debt schedule. It does not force borrowing or invent probabilities.
- **Historical evidence:** the original GF-M27 experiment is registered against version 1.0.0 and its frozen reference study. The 1.1.0 funding-priority declaration and the rate-sweep entry are separate versioned work; their existence does not automatically promote the catalogue definition or make the public page runnable.

### Not established by the current producer

- Partial repayment or partial refinancing allocation across old facilities.
- Debt-to-equity conversion, share repurchase, dividend participation or class-level ownership/cap-table changes.
- Agreement-specific covenant parsing or interpretation; the current leverage output uses supplied net debt / EBITDA and a supplied maximum leverage limit.
- Interest coverage, fixed-charge coverage, DSCR and full covenant package comparisons as advertised page-level capabilities.
- Rating agency methodology, rating migration or market-comps estimation.
- Tax, accounting, legal permissibility, solvency or restricted-payment determinations.
- Live market debt pricing, lender quotes, refinancing probability or default probability.
- A complete, production-authorised execution and evidence chain for the public catalogue.

### Public-page wording recommendation

Keep the page labelled **Research specification — not runnable — not evaluated** until catalogue availability, approved version selection, experiment status, execution/API integration and the shared UI all agree. The existing lead sentence should be narrowed: the currently evidenced calculation is a full-refinancing and funding-priority bridge with debt-schedule composition and explicit supplied leverage limits. Remove or mark as planned the phrases “ownership change”, “covenant library”, “rating impact” and “comps-estimated” until their corresponding producers, inputs, evidence and UI are implemented.

The page should show no sample output as if it were a live model. If a synthetic example is added later, label it synthetic, show the complete input assumptions and identify the exact model version. Do not display an accuracy figure for deterministic arithmetic; report conformance evidence and its limits instead.

## 7. Recommended product roadmap

**P0 — Correct claims and model contract**
- Align page description, registry availability and version status.
- Publish an explicit supported / planned / unsupported capability table.
- Preserve not-runnable / not-evaluated until activation gates pass.

**P1 — Complete debt and liquidity analysis**
- Add partial refinancing and facility-level payoff allocation.
- Add interest, fixed-charge and debt-service coverage only when definitions and periods are explicit.
- Add cash, reserve, maturity and liquidity outputs across every scenario.
- Include downside cases with withheld distributions and residual funding deficits.

**P2 — Ownership and hybrid capital**
- Integrate a versioned fully diluted cap table.
- Add primary/secondary proceeds separation, buyback participation, conversion and preference mechanics.
- Reconcile share conservation and holder-level proceeds independently.

**P3 — Agreement, accounting and jurisdiction packs**
- Support user-supplied covenant clauses and reviewer-approved definitions.
- Add accounting-framework decision trees and jurisdiction-specific tax/legal checklists, each versioned and sourced.
- Keep legal interpretation and approval with qualified professionals.

**P4 — Evaluation and activation**
- Register new versions and experiments separately; never relabel historical v1.0.0 evidence as evidence for a later policy.
- Add independent hand-calculated reference cases for partial refinancing, coverage, ownership, conversion and jurisdiction-specific rules.
- Test funding shortfalls, non-positive EBITDA, zero/negative rates, floors, maturity walls, unpaid interest, duplicate IDs, rounding, currency/minor-digit boundaries and missing data.
- Activate only after the model declaration, experiment admission, API contract, catalogue availability and UI readback are consistent.

## 8. References

Primary and practitioner sources consulted; links are provided for review. These are research references, not an exhaustive jurisdictional legal opinion.

1. **SEC — Tender Offer Rules and Schedules, Corporation Finance Interpretations** (last updated 9 July 2026). Issuer tender offers and Rule 13e-4 interpretive guidance: https://www.sec.gov/rules-regulations/staff-guidance/corporation-finance-interpretations/tender-offer-rules-schedules
2. **SEC — Rule 10b-18 and Purchases of Certain Equity Securities by the Issuer and Others.** Scope and conditions of the issuer repurchase safe harbour: https://www.sec.gov/rules-regulations/2002/12/rule-10b-18-purchases-certain-equity-securities-issuer-others
3. **IFRS Foundation — IAS 32 Financial Instruments: Presentation.** Liability/equity classification and compound instruments: https://www.ifrs.org/issued-standards/list-of-standards/ias-32-financial-instruments-presentation/
4. **FASB — Staff Educational Paper, Topic 470: Borrower's Accounting for Debt Modifications** (28 October 2020). Modification versus extinguishment background: https://storage.fasb.org/10-28-20_FASB_staff_paper_on_Topic_470_FINAL.pdf
5. **FASB — Proposed ASU, Debt—Modifications and Extinguishments (Subtopic 470-50)** (2025 exposure draft). Illustrates the importance of current US GAAP requirements and proposal status: https://asc.fasb.org/layoutComponents/getPdf?fileName=Proposed_ASU_2025_ED200.pdf&isSitesBucket=true
6. **EY — Financial Reporting Developments: Issuer's accounting for debt and equity financings** (2025 edition). Issuer accounting for debt/equity instruments and repurchase structures: https://www.ey.com/content/dam/ey-unified-site/ey-com/en-us/technical/accountinglink/documents/ey-frd13740-211us-09-30-2025_.pdf
7. **RSM — Are debtholders taxable on a corporate recapitalization?** Debt-for-debt exchange and significant-modification tax questions: https://rsmus.com/insights/services/business-tax/are-debtholders-taxable-on-a-corporate-recapitalization.html
8. **Debevoise & Plimpton — An Insight Into Debt Liability Management Exercises of Non-U.S. Issuers** (19 February 2025). Debt buybacks, exchanges, covenant restrictions and US securities-law reach: https://www.debevoise.com/insights/publications/2025/02/an-insight-into-debt-liability-management-exercise
9. **Burckhardt — Recapitalisations raise tax issues in Switzerland** (8 March 2022). Swiss tax distinctions among capital contributions, debt waivers, mergers and accounting measures: https://www.internationaltaxreview.com/article/2a68rfy5bw2ycq1zyexxn/recapitalisations-raise-tax-issues-in-switzerland
10. **Peyer & Shivdasani — Leverage and internal capital markets: evidence from leveraged recapitalizations**, *Journal of Financial Economics* (2001). Empirical discussion of debt-related constraints on investment allocation: https://doi.org/10.1016/S0304-405X(00)00094-5
11. **Skadden — Leveraged Loans: Recapitalizations** (primer). Practical structures including dividends, stock repurchases and equity infusions: https://www.skadden.com/-/media/files/publications/2021/02/uptier-exchange-transactions/lcdprimerleveragedloans_ltr_updated.pdf

---

*Prepared for GeFi model research. All transaction, tax, accounting, securities-law and covenant conclusions remain subject to the executed documents, applicable jurisdiction, current rules and professional review.*
