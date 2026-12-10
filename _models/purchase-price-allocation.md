---
title: Purchase Price Allocation
slug: purchase-price-allocation
category: M&A
featured: false
risk: medium
maturity: Research specification
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Acquisition-date allocation of consideration to identifiable tangible and intangible assets, assumed liabilities, deferred taxes and residual goodwill, with valuation support, amortisation schedules and a complete reconciliation.
---

> **Research specification — not a live valuation engine.** This page defines the accounting and valuation methodology, required inputs, controls and intended outputs for GeFi's Purchase Price Allocation (PPA) model. It does not currently execute calculations, provide a valuation opinion, or claim tested accuracy. All numerical examples below are illustrative.

## Executive overview

Purchase Price Allocation is the process of assigning the acquisition-date value of consideration in a business combination to the identifiable assets acquired and liabilities assumed, with the residual generally recognised as goodwill. It is an accounting exercise supported by valuation work: it is not simply a negotiation-price split, a tax allocation, or an arbitrary assignment of the residual to goodwill.

A defensible PPA must connect five workstreams:

1. **Transaction perimeter and consideration:** determine whether the transaction is a business combination, identify the acquirer and acquisition date, and measure consideration transferred, non-controlling interests and any previously held interest.
2. **Recognition and classification:** identify assets and liabilities that qualify for separate recognition, including assets not previously recognised by the acquiree.
3. **Fair-value measurement:** value tangible assets, identifiable intangible assets and assumed liabilities using market-participant assumptions and appropriate valuation techniques.
4. **Tax accounting:** compare acquisition-date book fair values with tax bases and calculate applicable deferred tax assets and liabilities.
5. **Reconciliation and subsequent accounting:** calculate goodwill or a bargain-purchase gain, reconcile the allocation to the transaction, and produce depreciation, amortisation and impairment-monitoring schedules.

The model should support both IFRS and US GAAP as distinct accounting frameworks. It must not silently combine their recognition, measurement, tax or subsequent-accounting requirements.

## 1. Accounting framework and scope

### IFRS

The principal standards are:

- **IFRS 3 — Business Combinations:** acquisition method, recognition and measurement of identifiable assets and liabilities, goodwill, bargain purchases, contingent consideration, measurement period and disclosures.
- **IFRS 13 — Fair Value Measurement:** exit-price definition, market-participant assumptions, valuation approaches, input hierarchy and measurement disclosures.
- **IAS 12 — Income Taxes:** current and deferred tax consequences, including temporary differences created by acquisition-date fair-value adjustments.
- **IAS 38 — Intangible Assets:** identifiability, finite or indefinite useful lives, amortisation and impairment interactions.
- **IAS 16 — Property, Plant and Equipment:** classification and subsequent accounting for tangible operating assets.
- **IAS 36 — Impairment of Assets:** impairment of goodwill and other assets.
- **IFRS 16 — Leases:** acquisition-date accounting for leases where the acquiree is a lessee.
- **IAS 19 — Employee Benefits** and **IAS 37 — Provisions, Contingent Liabilities and Contingent Assets:** relevant recognition and measurement exceptions and liabilities.

IFRS 3 applies when the acquired set is a business. If the acquired set is not a business, the transaction is an asset acquisition: the cost is allocated to identifiable assets and liabilities on a relative-fair-value basis and no goodwill is recognised. The IFRS 3 optional concentration test can simplify the assessment of whether an acquired set is a business; it is an election and should be documented rather than assumed.

The acquisition date is the date control is obtained, which may differ from legal closing. The model must capture the basis for the selected date and use it consistently for fair values, exchange rates and tax assumptions.

### US GAAP

The US GAAP path should be based on **ASC 805 — Business Combinations**, **ASC 820 — Fair Value Measurement**, **ASC 740 — Income Taxes**, and the relevant asset-specific topics (including ASC 350 for goodwill and intangible assets and ASC 842 for leases).

ASC 805 also uses the acquisition method for a business combination and generally recognises acquired identifiable assets and assumed liabilities at acquisition-date fair value, subject to specified exceptions. The model should expose differences in areas such as measurement exceptions, tax accounting, private-company accounting alternatives and subsequent accounting. A framework selector is mandatory; an IFRS result must not be presented as a US GAAP result.

### Out of scope unless separately configured

- Common-control combinations and group reorganisations.
- Reverse acquisitions and transactions involving a shell company.
- Investment-entity acquisitions accounted for at fair value through profit or loss.
- Step acquisitions requiring complex previously held interest remeasurement.
- Joint arrangements, combinations of entities under common control and transactions that are not business combinations.
- Jurisdiction-specific tax opinions, legal opinions and specialist actuarial valuations.

These cases should trigger a scope warning and specialist review, not a default calculation.

## 2. Transaction perimeter and consideration

### Acquisition method workflow

The model should require the user to document:

- Acquirer and acquiree legal entities.
- Transaction type and whether the acquired set is a business.
- Control analysis and acquisition date.
- Ownership acquired, retained and any non-controlling interest.
- Reporting currency, functional currencies and acquisition-date FX sources.
- Accounting framework and applicable jurisdiction(s).
- Whether the deal is a share acquisition, asset acquisition, merger, step acquisition or other structure.

### Consideration transferred

Capture each component separately and measure it under the selected framework, generally at acquisition-date fair value for IFRS 3 / ASC 805 business combinations:

- Cash paid at closing.
- Equity instruments issued, using an evidenced acquisition-date fair value.
- Deferred or seller-financed consideration.
- Contingent consideration and earn-outs, including probability-weighted scenarios, timing and discounting.
- Other assets transferred or liabilities incurred to former owners.
- Any replacement share-based awards, separated between consideration and post-combination compensation where required.

Do not automatically include all deal-related cash outflows in consideration. Acquisition-related advisory, legal, accounting and due-diligence costs are generally expensed as incurred under IFRS 3 and ASC 805, except costs to issue debt or equity, which follow the relevant financial-instrument guidance. Payments that settle pre-existing relationships, remunerate employees for future service or reimburse the seller for its costs may be separate transactions.

### Goodwill equation

For a standard business combination:

**Goodwill = consideration transferred + NCI + fair value of previously held interest − identifiable net assets acquired**

The model must separately display each term. Under IFRS, NCI for present ownership interests may be measured at fair value (full goodwill) or at the proportionate share of recognised identifiable net assets (partial goodwill), on a transaction-by-transaction basis where permitted. The selected method changes reported goodwill. US GAAP generally measures NCI at acquisition-date fair value.

For a step acquisition, remeasure the previously held interest to acquisition-date fair value and separately present the resulting gain or loss where required. For a bargain purchase, force a reassessment of identification and measurement before recognising any residual gain in profit or loss. Never force goodwill to zero or conceal a negative residual.

## 3. Recognition of identifiable assets and liabilities

An acquired item is not separately recognised merely because it appears in management's synergy plan or deal model. It must meet the applicable definition and recognition conditions at the acquisition date and be part of the business-combination exchange rather than a separate transaction.

The recognition workpaper should include the item, description, owner, evidence, framework reference, recognition conclusion, valuation method, fair value, tax base, useful life and reviewer sign-off.

### Tangible and financial assets

Potential classes include:

- Land, buildings, plant, machinery, equipment and leasehold improvements.
- Inventory, including raw materials, work in progress and finished goods.
- Trade receivables and contract assets, including expected credit losses and relevant measurement exceptions.
- Cash, deposits, investments and other financial assets.
- Mineral rights, natural resources and other specialised operating assets.
- Right-of-use assets and lease liabilities under the applicable lease standard.

Inventory may require separate consideration of finished goods, work in progress and raw materials. Property and equipment may require a market or cost approach, with obsolescence, physical deterioration, functional obsolescence and economic obsolescence considered. Receivables should reflect collectability, timing and credit risk rather than simply carrying forward face value.

### Identifiable intangible assets

Under IAS 38, an intangible asset is identifiable when it is separable or arises from contractual or other legal rights. The assessment is not limited to assets recognised on the acquiree's historical balance sheet. Internally generated brands, customer relationships, software and technology may be recognised in a business combination when the applicable criteria are met.

The inventory should screen at least:

| Asset class | Recognition and valuation considerations | Typical method |
|---|---|---|
| Customer relationships | Contractual and non-contractual relationships, attrition, churn, customer concentration, margins and contributory assets | Multi-period excess earnings (MPEEM) |
| Trade names and brands | Legal protection, market recognition, royalty evidence, remaining economic life | Relief from royalty |
| Developed technology and software | Existing functionality, obsolescence, remaining development, replacement cost and economic life | Relief from royalty or replacement cost |
| Patents and proprietary IP | Legal rights, remaining term, marketability, competing technologies and cash flows | Relief from royalty / income approach |
| Order backlog | Enforceable orders, expected fulfilment margins, cancellations and working capital | With-and-without or excess earnings |
| Licences, permits and franchises | Contractual/legal rights, transferability, renewal, restrictions and remaining term | Income or market approach |
| Non-compete agreements | Enforceability, geographic and temporal scope, probability of breach and competitive impact | With-and-without |
| In-process R&D | Project stage, technical feasibility, remaining spend, probability of success and obsolescence | Multi-scenario income approach |

**Assembled workforce is not normally recognised as a separate identifiable intangible asset** in a business combination under IFRS 3 / ASC 805. Its value is generally subsumed into goodwill, even though replacement-cost analysis may help assess contributory asset charges or transaction economics. Do not create a separate recognised workforce line merely because a valuation report estimates its value.

Avoid double counting. For example, customer relationships, order backlog, brand value and technology must not each capture the same revenue or cash flows without explicit separation of the economic benefits.

### Liabilities and other obligations

Screen for:

- Borrowings, accrued interest and other financing obligations.
- Trade payables and contract liabilities.
- Employee benefits, pensions and termination obligations that meet recognition requirements.
- Provisions, litigation, environmental remediation and onerous contracts.
- Contingent liabilities that qualify for recognition under the applicable business-combination rules.
- Lease liabilities and related right-of-use assets.
- Indemnification assets, where the seller contractually indemnifies the acquirer for a specific recognised item.

Do not recognise anticipated restructuring or integration costs as acquisition-date liabilities merely because management intends to incur them after closing. A present obligation and the relevant standard's recognition criteria are required.

## 4. Fair-value methodology

IFRS 13 defines fair value as an exit price in an orderly transaction between market participants at the measurement date. The model must use market-participant assumptions, not only the acquirer's entity-specific synergies or intended use. Maximise relevant observable inputs and minimise unobservable inputs.

### Valuation approaches

**Market approach**

Use observable transactions involving identical or comparable assets, adjusted for differences in rights, remaining life, geography, scale, profitability, exclusivity and market conditions. Comparable business multiples may support reasonableness checks but are not automatically direct evidence of an individual intangible asset's fair value.

**Income approach**

Convert expected future economic benefits into a present value. Inputs should include forecast cash flows, timing, growth, attrition, margins, contributory asset charges, tax assumptions and a market-participant discount rate. Cash-flow risk and discount-rate risk must be consistent to avoid double counting.

**Cost approach**

Estimate current replacement or reproduction cost, adjusted for physical, functional and economic obsolescence. This is often relevant to specialised tangible assets and certain technology or software assets where the economic benefit is tied to service capacity rather than separately attributable excess cash flows.

A valuation may use more than one approach. The selected technique and weighting should be justified, and the model should retain the alternative indications and reconciliation rather than silently selecting the highest value.

### Intangible valuation techniques

**Multi-period excess earnings method (MPEEM)**

Often appropriate for customer relationships and other primary income-generating intangible assets.

1. Forecast revenue attributable to the existing asset base.
2. Apply market-participant margins and operating expenses.
3. Remove cash flows attributable to new customer acquisition, new technology or other assets not being valued.
4. Deduct contributory asset charges for working capital, fixed assets, assembled workforce and other supporting assets as appropriate.
5. Apply relevant taxes and discount the resulting excess earnings using a rate consistent with the asset's risk.
6. Consider attrition, obsolescence and the economic life of the asset.

The model must identify each contributory asset and charge to prevent an intangible asset from absorbing returns generated by the rest of the business.

**Relief-from-royalty (RFR)**

Often appropriate for trade names, brands, patents and licensed technology.

1. Forecast revenue to which a market participant would apply a royalty.
2. Select and evidence a royalty rate from comparable licensing arrangements, adjusting for scope, exclusivity, geography, profitability and IP strength.
3. Calculate avoided royalty payments.
4. Deduct relevant taxes and discount after-tax savings using an appropriate rate.
5. Assess the remaining useful life, obsolescence and any terminal value only where supportable.

**With-and-without method**

Often appropriate for non-compete agreements and certain contractual rights. Estimate the difference between the market-participant cash flows with the right in place and the cash flows without it, taking account of enforceability, duration, geography and probability of competitive entry. Do not value a covenant as if it eliminates all competition unless the evidence supports that assumption.

**Replacement cost**

Estimate the current cost to recreate the asset's service capacity, including direct and indirect costs, developer profit and obsolescence. It can be useful for software, databases or certain technology assets. Replacement cost is not a substitute for analysing whether the asset produces economic benefits or is separately identifiable.

### Discount rates and assumptions

Store discount rates by asset and valuation method, not as one blanket deal WACC. Document:

- Risk-free rate and currency consistency.
- Market risk and asset-specific risk premiums.
- Forecast currency, inflation and nominal/real consistency.
- Asset-specific risk relative to the overall business.
- Tax assumptions and whether cash flows are pre-tax or post-tax.
- Useful life, attrition, growth and terminal assumptions.
- Observable input sources and fair-value hierarchy classification.

The model should flag inconsistent combinations such as nominal cash flows with real discount rates, pre-tax cash flows with post-tax rates, or risk already embedded in probability-weighted cash flows and again in the discount rate.

## 5. Deferred tax and tax-basis analysis

Deferred tax can materially affect goodwill. The model must compare each recognised asset and liability's acquisition-date carrying amount with its tax base under the relevant tax law and accounting framework.

For example, where an acquired intangible is recognised at fair value for book purposes but receives no corresponding tax-basis step-up, a taxable temporary difference will generally create a deferred tax liability. Under IAS 12, the resulting deferred tax liability affects goodwill. The model must not simply apply a headline tax rate to all purchase consideration.

Required inputs by asset and liability:

- Tax jurisdiction and applicable enacted/substantively enacted tax rate.
- Acquisition-date tax base.
- Book fair value and carrying amount.
- Expected manner of recovery or settlement where relevant.
- Tax deductibility, tax amortisation and available tax basis step-up.
- Loss carryforwards, tax credits and recognition evidence for deferred tax assets.
- Any applicable initial-recognition, goodwill or other standard-specific exceptions.

For a US transaction, include a transaction-structure selector (for example, taxable asset acquisition versus stock acquisition with or without a tax election) and do not assume that book fair value equals tax basis. Section 197 generally provides a 15-year tax amortisation period for acquired goodwill and specified intangibles where the statutory conditions apply; exclusions, anti-churning provisions and transaction-specific rules must be reviewed. This is a tax rule, not an accounting useful-life assumption.

For IFRS, the model should apply IAS 12's business-combination requirements and exceptions, including the specific treatment of goodwill and initial recognition. For US GAAP, apply ASC 740 and relevant ASC 805 requirements. Tax calculations should be independently reviewable and should never be presented as tax advice.

## 6. Goodwill, reconciliation and illustrative example

Goodwill is the residual after measuring consideration, NCI, any previously held interest and identifiable net assets. It may reflect expected synergies, assembled workforce, going-concern value and other benefits that do not qualify for separate recognition. It is not a plug used to hide missing assets or unsupported assumptions.

### Illustrative allocation

Assume a hypothetical business acquisition with consideration transferred of **$100.0 million**, no NCI and no previously held interest. All values below are illustrative and in USD millions.

| Allocation line | Fair value |
|---|---:|
| Identifiable tangible and other net assets (before new intangibles) | 55.0 |
| Customer relationships | 18.0 |
| Developed technology | 8.0 |
| Brand | 6.0 |
| Non-compete agreement | 2.0 |
| Deferred tax liability (25% × $34.0m, assuming nil tax basis) | (8.5) |
| **Identifiable net assets acquired** | **80.5** |
| Goodwill (residual) | 19.5 |
| **Total consideration reconciled** | **100.0** |

The reconciliation is:

**$55.0m + $34.0m − $8.5m + $19.5m = $100.0m**

This simplified illustration assumes the $55.0m is already net of other recognised liabilities, that all four intangible assets qualify for separate recognition, that the relevant tax basis for those intangibles is nil, and that a 25% tax rate applies. Real transactions require asset-by-asset tax-base analysis and framework-specific exceptions.

### Illustrative amortisation schedule

Assume the following finite useful lives and straight-line amortisation for illustration:

| Intangible | Fair value | Illustrative useful life | Annual amortisation |
|---|---:|---:|---:|
| Customer relationships | $18.0m | 9 years | $2.0m |
| Developed technology | $8.0m | 5 years | $1.6m |
| Brand | $6.0m | Indefinite, if supported | Not amortised |
| Non-compete agreement | $2.0m | 4 years | $0.5m |
| **Total finite-life amortisation** | | | **$4.1m** |

An indefinite useful life must be supported by evidence and reassessed; it is not a default for brands. Indefinite-lived intangible assets are not amortised under IFRS but are subject to impairment testing under IAS 36. Finite-life assets are amortised over their useful economic lives and assessed for impairment when required. The US GAAP subsequent-accounting path must be separately configured.

## 7. Required model inputs and outputs

### Inputs

**Transaction**
- Transaction name, acquirer, acquiree, acquisition date, transaction structure and reporting currency.
- Accounting framework (IFRS or US GAAP), reporting period and jurisdictions.
- Cash, equity, deferred and contingent consideration; NCI; previously held interests.
- Transaction costs and separate-transaction adjustments.

**Target balance sheet**
- Trial balance and chart-of-accounts mapping.
- Asset and liability registers, contracts, leases, debt, working capital and provisions.
- Historical financial statements and supporting schedules.
- Tax bases, tax elections, tax attributes and jurisdictional rates.

**Valuation**
- Asset inventory and recognition conclusions.
- Forecasts, revenue segmentation, attrition, margins and contributory asset charges.
- Comparable transactions and royalty evidence.
- Discount rates, useful lives, obsolescence and scenario probabilities.
- Source references, valuation date, preparer and reviewer.

### Outputs

1. Acquisition-date consideration bridge.
2. Recognition matrix for tangible assets, intangible assets and assumed liabilities.
3. Fair-value workpapers by asset, including valuation approach, assumptions and evidence.
4. Deferred tax schedule by temporary difference and jurisdiction.
5. Goodwill or bargain-purchase calculation, including NCI and previously held interests.
6. Reconciliation strip proving that the allocation ties to the consideration bridge.
7. Per-asset useful-life, depreciation and amortisation schedule.
8. Deferred-tax reversal schedule and projected post-close earnings impact.
9. Sensitivity analysis for material valuation assumptions.
10. Audit-ready export with sources, version history, assumptions, reviewer approvals and unresolved issues.

## 8. Controls, review and quality assurance

The model should enforce the following controls before an allocation can be marked complete:

- **Scope gate:** business-versus-asset acquisition, control and acquisition-date conclusions are documented.
- **Completeness:** target trial balance reconciles to source financial statements; material asset and liability classes are screened.
- **Recognition:** each separate intangible passes the contractual-legal or separability test and is not double-counted.
- **Valuation:** every material value has a method, evidence, assumptions, source date, owner and reviewer.
- **Tax:** every material fair-value adjustment has a documented tax base, jurisdiction and tax treatment.
- **Arithmetic:** consideration, NCI, previously held interest, identifiable net assets, deferred tax and goodwill reconcile with no unexplained difference.
- **Useful lives:** finite/indefinite classification, amortisation method, residual value and commencement date are documented.
- **Sensitivity:** key assumptions are flexed and material goodwill / amortisation sensitivities are reported.
- **Governance:** preparer, reviewer, approval date, model version and source-document hashes are retained.

The model should distinguish hard errors from warnings. A reconciliation difference, missing acquisition date or unsupported tax base should block finalisation. A high Level 3 input concentration, unusually long useful life or material unobservable assumption should trigger enhanced review rather than an automatic failure.

### Suggested sensitivity cases

- Discount rate ±100–200 bps.
- Revenue growth ±1–2 percentage points.
- Customer attrition ±1–3 percentage points.
- Royalty rate ±25–50 bps.
- Useful life ±1–2 years.
- Tax rate and tax-basis scenarios.
- Contingent consideration probability and payout timing.

The model should show the effect on each intangible value, deferred taxes, goodwill, annual amortisation and post-close earnings, not only on the total allocation.

## 9. Intended GeFi product behaviour

The customer experience should use a guided, auditable workflow rather than a single black-box output:

1. **Deal setup:** select framework, transaction structure, currency, acquisition date and ownership.
2. **Consideration:** enter closing consideration, earn-outs, equity, NCI and prior interests.
3. **Target balance sheet:** import or map the target trial balance and record proposed fair-value adjustments.
4. **Intangible identification:** screen candidate assets and document recognition conclusions.
5. **Valuation workbench:** choose the applicable method for each asset and enter supporting assumptions and evidence.
6. **Tax workbench:** enter tax bases and jurisdictional rates and calculate temporary differences.
7. **Allocation review:** display the complete allocation, goodwill bridge, reconciliation and outstanding exceptions.
8. **Amortisation and reporting:** generate per-asset schedules, post-close earnings impacts and audit-ready exports.

The right-hand summary should show consideration, identifiable net assets, deferred tax, goodwill, reconciliation status and review status. Editable assumptions must be visually distinct from calculated outputs. Every figure must show currency, units and period. Empty, loading and error states must be explicit. All sample figures must be labelled as illustrative.

### Operational / reviewer console

The internal reviewer console should provide:

- An intangible useful-life benchmark library by asset type, industry and jurisdiction, with source date and provenance.
- An auditor-review checklist linked to each asset, liability, valuation assumption and tax adjustment.
- A post-close earnings monitor comparing forecast depreciation/amortisation with actual results each quarter.
- A change log showing who changed each input, prior and new values, reason, timestamp and reviewer status.
- Exception queues for unsupported useful lives, missing tax bases, stale comparables and unreconciled balances.

Benchmarks should inform review, not auto-assign useful lives or replace management judgement and independent valuation evidence.

## 10. Limitations and professional review

PPA is a judgement-intensive accounting and valuation exercise. The output depends on the transaction perimeter, quality of the acquired-company data, contractual rights, market evidence, tax structure, forecasts and specialist assumptions. A model can organise calculations and controls; it cannot independently establish legal enforceability, tax deductibility, market-participant assumptions or audit sufficiency.

GeFi should label results as management estimates or draft workpapers until reviewed by appropriately qualified valuation, accounting and tax professionals. No accuracy percentage should be published without a defined benchmark dataset, independent ground truth, repeatable test protocol and disclosed limitations.

## References and source hierarchy

The following primary and professional sources inform this specification. Users should confirm the current issued text and local adoption/effective dates before relying on it.

1. [IFRS 3 — Business Combinations (IFRS Foundation)](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-3-business-combinations/) — acquisition method, recognition, goodwill, measurement period and disclosures.
2. [IFRS 13 — Fair Value Measurement (IFRS Foundation)](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-13-fair-value-measurement/) — fair-value objective, valuation approaches and input hierarchy.
3. [IAS 38 — Intangible Assets (IFRS Foundation)](https://www.ifrs.org/issued-standards/list-of-standards/ias-38-intangible-assets/) — identifiability, useful lives and amortisation.
4. [IAS 12 — Income Taxes (IFRS Foundation)](https://www.ifrs.org/issued-standards/list-of-standards/ias-12-income-taxes/) — deferred tax on acquisition-date fair-value adjustments.
5. [International Valuation Standards, effective 31 January 2025 — IVS 210 Intangible Assets (IVSC)](https://www.ivsc.org/wp-content/uploads/2024/01/IVS-effective-31-January-2025.pdf) — intangible asset valuation methods, MPEEM and contributory asset charges.
6. [SEC Division of Corporation Finance — Financial Reporting Manual, Topic 3](https://www.sec.gov/about/divisions-offices/division-corporation-finance/financial-reporting-manual/frm-topic-3) — purchase accounting and pro forma reporting considerations for registrants.
7. [26 U.S.C. §197 — Amortization of Goodwill and Certain Other Intangibles](https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title26-section197&num=0&edition=prelim) — US tax amortisation rules and statutory scope.
8. [FASB — June 2025 FASAC handout](https://storage.fasb.org/FASAC-Combined%20Files-20250605.pdf) — business combinations compared with asset acquisitions.

**Product status:** research specification only. No live calculation engine, validated output dataset, independent valuation validation or model-performance claim is implied by this page.
