# GF-M84 — Basel RWA & Capital Calculator: regulatory research and implementation specification

**Research cut-off:** 7 December 2026 (Europe/Istanbul)  
**Model:** GF-M84, `basel-rwa-capital-calculator`  
**Repository scope:** `_models/basel-rwa-capital-calculator.md`, `platform/services/quant-engine/gefi_quant/basel_rwa.py`  
**Status:** Research and validation specification; **not** an approved regulatory calculation, supervisory return, independently validated capital model, or production entitlement.  
**Primary authorities:** Basel Committee (BCBS/BIS), EU Official Journal / CRR3, Bank of England PRA, and US federal banking agencies.  
**Owner decision required:** The institution, legal entity/consolidation perimeter, reporting reference date, and competent authority must be supplied **before** a regulatory rule pack can be selected.

> Important distinction: the GeFi public model page currently describes a research specification that is not runnable/evaluated. The repository contains a limited numerical prototype that can calculate with caller-supplied **illustrative** rule parameters, but it does not make the page a regulatory calculator. Do not represent a caller-supplied citation string or rule-pack hash as regulatory validation.

## 1. Research conclusions

1. **RWA is a full prudential capital calculation, not just loan balance × risk weight.** Required primitives are entity and consolidation scope, eligible exposure classification, method permission, recognised credit-risk mitigation (CRM), exposure at default (EAD), and complete risk categories. Basel RBC20.4 imposes an **aggregate** output floor on total risk-weighted assets, not a per-loan minimum.
2. **“Basel” is a global standard, not automatically a domestic rule.** EU CRR3, UK PRA and US regulations have distinct effective dates, prudential discretions, phase-ins, exposure treatments, own-funds definitions and reporting requirements. A jurisdiction dropdown without a signed legal applicability matrix is misleading.
3. **The 2026 output floor factors materially diverge.** Basel RBC90.1 reference phase-in is **65% for 2026**. EU CRR3 Article 465(1) permits **55% for 2026** and its own transitional limitations. The UK final Basel 3.1 rules in PRA PS1/26 generally start **1 January 2027** (market-risk internal models 1 January 2028). US March 2026 revisions were published as **proposals**, not proof of an effective final rule.
4. **2026 EU unconditionally cancellable commitments illustrate why country packs matter.** Basel CRE20.100 describes a **10% CCF**; EU CRR3 Article 495d(1)(a) applies a transitional **0% factor** to the applicable 10% rate in 2025–29 for qualifying exposures, subject to the actual legal scope. Treating a generic “UCC = 10%” as EU 2026 is wrong.
5. **CET1 headroom must be conditional and multi-stack.** Report minimum, buffers, relevant Pillar 2 add-ons, applicable institutional surcharges, output floor and the resulting binding constraint separately. Avoid labelling a single 4.5% CET1 minimum as “capital headroom”.
6. **Traceability is necessary but insufficient.** Every selected parameter must have a valid, verified legal source, scope, effective date, amendment lineage, approval, pack digest and evidence of applicability; automatically generated citations do not prove compliance.

### Model scope versus current evidence

| Capability | Current Python `basel_rwa.py` | Evidence and safe interpretation | Required before compliance use |
| --- | --- | --- | --- |
| Standardised credit RWA | Selected sovereign, bank, corporate, regulatory retail and residential mortgage exposures; arbitrary supplied grade tables | Reproducible *conditional* arithmetic only | Legally validated rating mapping and full exposure-type classification |
| EAD for off-balance-sheet items | A supplied CCF per arbitrary off-balance type | No country/version admissibility check | Applicable CRE20.94–101/CRR3/PRA/US conversion factors, exemptions and contract terms |
| Collateral | Simplified comprehensive financial collateral, `He=0`; supplied collateral and FX haircuts | Does not independently establish enforceability, recognition or holding period | CRE22 due diligence, haircuts, maturity/currency mismatch and eligibility workflow |
| Guarantees | Substitutes guarantor RW where lower, subject to amount | Does not verify provider, legal protection, maturity or currency terms | Eligible guarantor/currency/coverage tests; partial coverage reconciliation |
| Real estate | One LTV lookup by generic class | Cannot determine owner-occupied vs income-dependent; excludes commercial property | CRE20.69–91 suitability, valuation lineage, lien priority, split/whole-loan rules |
| Defaults | One pack-provided defaulted RW | Not sufficient for provision-sensitive or IRB default handling | Default identification, provision and regulatory-adjustment logic |
| IRB | Foundation corporate only, approval ID declared; float-based ASRF | Conditional 2005 explanatory-note benchmarks, **not** current approval evidence | Approved methods/parameters, PD/LGD/EAD floors, specialised lending, SME adjustment, audit and backtesting |
| Own funds | CET1 gross minus arbitrary deductions, then AT1/T2 | Arithmetic bridge only | Full CAP10/CAP30 eligibility, deductions, filters, group consolidation and reconciliation |
| Full TREA and output floor | **Absent** | Credit-only totals are not aggregate capital RWA | SA and model-based credit/CCR/CVA/market/operational stacks and jurisdiction-specific floor |
| Capital buffers | **Absent** | Only arbitrary pack-provided minimum ratios | CCB, weighted CCyB, G/D-SIB, local Pillar 2, institutional stress and distribution triggers |
| Supervisory sign-off | **Absent** | Rule citations are unreviewed strings | Approved, source-linked domestic packs, independent testing, compliance-owner acceptance |

The original `BANKING-BOOK-HANDOFF.md` expressly labels GF-M84 fixtures illustrative; results declare `regulatoryStatus: rule_pack_supplied_not_reviewed`, `experimentStatus: not_run` and `assurance: unsupported_complete_workload`. This research does **not** alter those statuses.

## 2. Governing hierarchy, date control and legal scope

For every calculation, identify **(a)** legal entity, **(b)** home regulator and any host requirements, **(c)** consolidated versus solo perimeter, **(d)** institution type and materiality thresholds, **(e)** report reference date and (f) the actual adopted, effective rulebook. Preserve the legal basis and publication/commencement dates separately. A Basel paragraph is a conceptual reference; domestic law takes precedence for the report.

| Jurisdiction | Verified position on 7 December 2026 | Engineering decision |
| --- | --- | --- |
| Basel reference | Revised CRE20 in force as of **30 November 2026**; RBC90.1 reference output floor **65% in 2026, 70% in 2027, 72.5% in 2028** | Implement as *Basel analytical reference only*, not as a default country pack |
| European Union | CRR3 (EU) 2024/1623 mostly applies from **1 January 2025**; CRR Article 465(1) transitional output-floor factors **2025 50%, 2026 55%, 2027 60%, 2028 65%, 2029 70%**; Article 465(2) optional transitional increase cap subject to its exact eligibility and formula | Require CRR3 consolidated text, binding EBA technical standards, national options, transitional eligibility and validation by legal entity |
| United Kingdom | PRA **PS1/26** final rules (published 20 January 2026), **Basel 3.1 effective 1 January 2027**, FRTB market internal models effective **1 January 2028**; PRA output-floor design and disclosures updated in final package | For 2026 use the applicable pre-2027 UK regime; version the 2027 rulebook separately; **never** hardcode the Basel 2026 phase-in as a UK requirement |
| United States | Federal Reserve/OCC/FDIC **19 March 2026 proposal package** describes prospective changes; current binding requirements depend on firm type and current CFR agency capital rule (e.g. 12 CFR 217, 3, 324), plus buffers and stress capital rules | Keep proposals in a `proposed` simulation namespace. Only an independently verified final effective rule can be used for regulatory output |

**EU subtleties requiring applicability review:** CRR3 Article 92(3) scope and group/solo derogations; Article 465(1)–(2) floor transition; Article 465(3) conditional unrated corporates; Article 465(5)–(8) optional mortgage treatment; Article 495a equity transition; Article 495d unconditionally cancellable commitments transition; Article 495f property valuation transition. FRTB and subsequent EU Commission measures can have separately updated commencement dates. These are *conditional legal treatments*, not unconditional multipliers.

## 3. Standardised credit-risk methodology

### 3.1 Data and classification first (CRE20, CRE21, CRE22)

Each exposure needs unique immutable ID, obligor and connected-group identity, booking/legal entity, on/off-balance status, product, counterparty type, currency, gross exposure, eligible provisions, impairment/default status, rating provenance and rating use permission, risk-weight class, applicable CRM, exception status and reporting timestamp.

Eligibility gating precedes arithmetic: classify the exposure in the legally correct class, ensure it is not subject to a specialised approach (securitisation, SA-CCR, equity, ADC, project finance, covered bonds, etc.), verify rating approach in the jurisdiction, test maturity and credit-quality criteria, and only then determine a risk weight. Never silently use a corporate grade for retail, a generic bank grade for unrated-bank SCRA, or a mortgage LTV band for real estate with an inapplicable property value.

At a concept level, for a homogeneous permitted standardised exposure:

    EAD = eligible on-balance-sheet exposure + sum(undrawn commitment × applicable CCF)
    RWA_credit_i = recognised exposure amount_i × applicable RW_i
    RWA_credit_SA = sum(RWA_credit_i)

This simplification is insufficient when provisions/valuation, CRM, collateral, netting, exposure class and counterparty credit risk change the recognised exposure value. Cross-check CRE20.1–3 and CRE20.94–101; the actual sequence is governed by the jurisdictional rule.

### 3.2 Key Basel reference weights — not EU/UK/US defaults

| Regulatory classification | Illustrative Basel reference treatment | Rule |
| --- | --- | --- |
| Sovereign | External rating and domestic-currency national discretion can change outcome; AAA–AA **0%**, A **20%**, BBB **50%**, BB **100%**, below B **150%**, unrated **100%** | CRE20.7–8 |
| Corporate with eligible external rating | AAA–AA **20%**, A **50%**, BBB **75%**, BB **100%**, below BB **150%**; unrated default **100%** | CRE20.42–44 |
| Qualified unrated investment-grade corporate (jurisdiction not using ECRA) | **65%** with all required listed-security, credit-quality and review conditions; do not infer from score alone | CRE20.46 |
| Corporate SME | Qualified unrated SME **85%** if corporate (and if not qualifying as regulatory retail); group sales threshold generally €50m | CRE20.47 |
| Regulatory retail | **75%** if all product, size, and portfolio granularity conditions met | CRE20.63–68 |
| Qualifying regulatory-retail transactor | **45%** only if defined revolving transactor repayment criteria are met | CRE20.66–67 |
| Other retail | Generally **100%**, subject to scope/classification | CRE20.67–68 |
| Equity | Basel general equity often **250%**, certain speculative unlisted **400%**, with specific exceptions | CRE20.57–62 |
| Specialised lending | Issue rating or project stage/conditions; unrated project finance pre-operational **130%**, operational **100%**, qualifying high-quality operational **80%** | CRE20.48–52 |

**Do not** convert this summary into a live numerical lookup without checking the exact currently effective Basel paragraph and domestic implementation. There are exceptions, transitional measures, exposure exclusions, capital treatment differences and regulatory requirements outside the prototype.

### 3.3 Residential mortgage: dependency, LTV, valuation and liens

Under Basel CRE20.79–84, determine if the loan servicing is materially dependent on property cash flows **before** selecting the grid. A primary residence can qualify for the specified exception at CRE20.81. The whole-loan LTV ratio is **not** a client-entered number without documentary valuation, other liens, committed undrawn amounts and eligibility checks.

| Basel whole-loan LTV | ≤50% | >50–60% | >60–80% | >80–90% | >90–100% | >100% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Residential, repayment not materially dependent on property cash flow (CRE20.82) | 20% | 25% | 30% | 40% | 50% | 70% |
| Residential, repayment materially dependent on property cash flow (CRE20.84) | 30% | 35% | 45% | 60% | 75% | 105% |

CRE20.83 alternatively allows *loan splitting* in adopting jurisdictions. Example specified in CRE20.83 footnote: €70,000 loan, €100,000 property, eligible senior/no competing lien => €55,000 at 20% and residual €15,000 at 75%, resulting **€22,250 RWA**. This is **not** the same as whole-loan LTV: a €75,000 loan with a €100,000 eligible property has LTV 75%, so reference whole-loan general residential RW 30%, RWA **€22,500**; income-dependent whole-loan RW 45%, RWA **€33,750**. The assumption on borrower income and eligibility controls the result. Both figures presume clean property eligibility and no other adjustments.

### 3.4 Off-balance sheet (CRE20.94–101)

BCBS reference CCFs include direct credit substitutes **100%** (CRE20.95), note issuance/revolving underwriting facilities **50%** (CRE20.96), transaction-related contingent items **50%** (CRE20.97), ordinary commitments **40%** (CRE20.98), qualifying short-term self-liquidating trade letters **20%** (CRE20.99), and qualifying unconditionally cancellable commitments **10%** (CRE20.100). CRE20.101 deals with commitments to provide commitments. These categories must be supported by an auditable contractual classification and local legal exceptions.

**Critical EU 2026 counterexample:** CRR3 Article 495d(1)(a) explicitly phases the rate for UCCs with a 0% multiplier in 2025–2029, subject to correctly identifying the EU regime and UCC eligibility; later years phase it in. That cannot be represented accurately by one Basel-wide CCF table.

Worked Basel-reference example: an otherwise eligible corporate €100m drawn plus €20m undrawn *ordinary commitment* (40% CCF) yields EAD **€108m**; at an eligible 75% corporate RW, credit RWA **€81m**. This is a *single-exposure arithmetic example*, excluding CRM, provisions, derivatives, regulatory output floor and non-credit RWA.

### 3.5 Financial collateral, netting and guarantees (CRE22)

For the comprehensive approach, **subject to all legal, custody, valuation and eligibility conditions**:

    E* = max(0, E × (1 + He) - C × (1 - Hc - Hfx))

Here E = current exposure, C = eligible collateral market value, He = exposure haircut, Hc = collateral haircut, Hfx = currency-mismatch haircut. The actual holding-period / daily remargin / daily revaluation assumptions, haircut schedule and treatment of transaction type must be verified. The current prototype sets He=0 by design; this is a restrictive toy assumption, **not** a universal Basel simplification.

Illustration only: E = €100m, C = €40m, He=0, Hc=10%, Hfx=8% => E* = €67.2m; at RW 75% => RWA €50.4m. If the collateral fails eligibility or enforceability, it must provide **zero** regulatory benefit, not a guessed haircut.

Guarantee substitution must check eligible protection provider, explicit/irrevocable/unconditional and direct protection, scope, credit and maturity mismatches, currency and partial cover, legal enforceability, and whether protection actually reduces RWA. If data are unresolved, mark as **unresolved**, not certified “no protection”. Inappropriately applying lower guarantee RW can *understate capital*.

### 3.6 Default and impaired exposure treatment

Defaulted standardised exposures are not one invariant 150%/100% weight. Treatment depends on exposure class, delinquency/default indicator, provisioning and secured status under CRE20.102 onward and jurisdiction rules. IRB defaulted treatment differs further (CRE31.3, best estimate of expected loss and LGD). A single boolean `defaulted` plus a globally supplied RW is a research approximation.

## 4. IRB methods and model risk

**Permission first:** IRB is not a free-floating user toggle. Confirm the institution's supervisor permission by exact exposure class and approach, effective date, restrictions and withdrawal history; bind the authorisation to each exposure. For a portfolio without permission, reject IRB and do not provide a compliant IRB capital ratio.

For a non-defaulted corporate in the basic Basel IRB function (CRE31.4–7), where PD and LGD are decimals, G is inverse standard-normal CDF, N is normal CDF:

    x = (1 - exp(-50×PD)) / (1 - exp(-50))
    R = 0.12×x + 0.24×(1-x)
    b = (0.11852 - 0.05478×ln(PD))^2
    K0 = LGD×N[(G(PD) + sqrt(R)×G(0.999)) / sqrt(1-R)] - PD×LGD
    K = K0 × [1 + (M - 2.5)×b] / [1 - 1.5×b]
    RW = 12.5×K
    RWA = EAD×RW

This is a **base component**, not a complete approval-ready function. Confirm risk-component inputs and floors (CRE32), supervisory parameter restrictions, sovereign/bank distinctions, high-asset-size financial-institution correlation adjustment (CRE31.7), SME size adjustment (CRE31.8), specialised lending, retail models and expected-loss comparison (CRE35). All IRB PD, LGD, M and EAD values must be lineage- and approval-verified. Use robust normal-quantile numerical implementation; compare outputs against independent regulatory examples at small PDs, high PDs, boundaries, default conditions and rounding.

The prototype's unit tests cite 2005 BCBS explanatory-note corporate examples (PD 1% ≈ 92.32%; PD 0.1% ≈ 29.65%, LGD 45%, M 2.5, no 1.06 scale). **These are numerical reference points, not a validation of the 2026 jurisdictional capital rule**.

## 5. Total RWA, output floor and own-funds capital

### 5.1 Aggregate risk denominator (RBC20.4, jurisdiction version)

Separately construct and reconcile credit RWA (including CCR/CVA as prescribed), market RWA and operational RWA for **both** relevant internal/model-based approaches and full standardised approaches, including any other applicable adjustments. Never take the maximum of two *credit-only* figures and call it the Basel output floor.

    U = un-floored total risk exposure amount (all applicable risk classes)
    S = total standardised risk exposure amount (same perimeter, all applicable classes)
    F = applicable legally-effective jurisdictional floor factor
    TREA_floored_reference = max(U, F×S)

National legislation may provide transitional caps and special computational rules; resolve them from its legally operative text, **not** a hardcoded global post-processing option.

**Worked *reference* distinction**, U=€90m, S=€180m, no cap or exemption:
- Basel **reference** 2026 factor 65% => max(90,117) = **€117m** total RWA.
- EU CRR3 **2026** factor 55% => max(90,99) = **€99m** total RWA *before other CRR3 transitional/eligibility rules*. Article 465(2)'s optional cap must be separately modelled and evaluated for each institution; in this example, €99m is below 125% of U (€112.5m), so the optional cap would not change this illustrative answer.
- CET1 amount €10m over the illustrative EU denominator €99m => CET1 **10.1010…%**, **not** 10/90; add legally required other adjustments before making a binding compliance representation.

### 5.2 Qualifying capital (CAP10/CAP30 and domestic own-funds law)

At an arithmetic level:

    CET1_eligible = qualifying CET1 instruments and reserves - applicable prudential deductions/filters
    Tier1_eligible = CET1_eligible + eligible AT1
    TotalCapital_eligible = Tier1_eligible + eligible Tier2
    CET1Ratio = CET1_eligible / total applicable TREA
    Tier1Ratio = Tier1_eligible / total applicable TREA
    TotalCapitalRatio = TotalCapital_eligible / total applicable TREA

A gross CET1 field, a list of arbitrary deductions and two additive amounts are **not** a validated own-funds eligibility engine. Examples of material adjustment domains: goodwill/intangibles, deferred tax, significant financial investments, threshold deductions, expected loss vs eligible credit provisions, own instruments, minority interests, reserves, transitional grandfathering and consolidation. Do not count ineligible capital.

Basel RBC20 minimums are CET1 **4.5%**, Tier1 **6%**, total capital **8%**. Basel RBC30 conservation buffer is normally an additional **2.5% CET1**, plus jurisdiction-specific countercyclical buffers, systemically important bank buffers and other regulatory surcharges; Pillar 2 and bank-specific stress constraints are **not** safely flattened into one Basel “combined buffer”. The legal stack matters for distribution restrictions.

For a validated combined minimum and buffer stack, define *excess CET1 amount* as CET1 - required CET1 percentage × legally applicable total RWA; express both ratio headroom and amount, and also independently assess Tier1, total capital and other leverage/liquidity constraints. If the denominator, eligibility, combined buffer, Pillar2 allocation or institutional surcharge is missing, output **unavailable**, not a reassuring positive headroom number.

### 5.3 Disclosure and reconciliation

Add high-level reconciliation and regulatory disclosure mapping: credit exposure class totals, CCR/CVA/market/operational bridges, IRB vs SA split, CMS1/CMS2 output floor, CR4/CR5 standardised, CR6 IRB, jurisdiction-specific EBA COREP or PRA reports. Disclosure fields must derive from the **same immutable calculation receipt** as the capital ratios, not from separate presentation data.

## 6. Proposed rule-pack contract (design, not implemented)

One **immutable** country/rulebook pack per applicable entity, reporting date, and purpose:

| Field | Meaning and gating |
| --- | --- |
| `authority`, `jurisdiction`, `legalEntityType`, `consolidationScope` | Exact governing authority and institution/perimeter applicability |
| `rulebookId`, `legalInstrument`, `legalVersion`, `publishedAt`, `effectiveFrom`, `effectiveUntil` | Legislative provenance, inclusive/exclusive effective interval, future rules never auto-activate |
| `status` | `binding`, `proposed`, `analytical_reference`, `superseded` explicitly separated |
| `rules[]` | Key, scope predicate, value/formula, unit, legal paragraph, official source URL, exceptions and precedence |
| `irbPermissions[]` | Supervisor permission identifier, exact portfolio scope, effective interval and revocation history |
| `nationalOptions[]`, `transitions[]` | Legal conditions, applicability proof, phase-in, sunset and priority |
| `capitalRequirements[]` | CET1/Tier1/total, conservation/CCyB/systemic/Pillar2 requirements, triggering logic |
| `inputSchemas`, `currencyPolicy`, `roundingPolicy` | Valid contract, minor-unit precision, report currency, controlled conversions, rounding stage |
| `publisherEvidence`, `reviewApproval`, `immutableSha256` | Official legal snapshot, legal/risk review ownership, reproducible hash |

**Fail-closed pack resolution:** no pack or ambiguous country → no regulatory computation; gap in source reference → no regulatory computation; requested historical date outside pack interval → reject; draft rule applied to binding calculation → reject; ambiguous overlaps in higher-priority legal rules → reject; unauthorised IRB → reject; unsupported exposure category → incomplete/unavailable ratios, **never silently exclude**. Output must distinguish `unresolved_rwa`, `partial_illustration`, `independently_validated` and `regulatory_approved` capabilities; the latter two require actual governance evidence, not self-assertion.

**Suggested receipt:** legal-entity ID (minimised/redacted for external use), reference date, inputs digest, data schema revision, pack digest and signed reviewer identity, authority/source paragraph map, rule evaluation trace per exposure, exceptions and coverage amount, full two-stack TREA, output floor decision, capital bridge, floor/buffer-specific headroom, code revision, runtime version, rounding policy, independent checks and change ticket. Privacy-by-design: store stable pseudonymous exposure keys, do not leak confidential loan data into public evidence.

## 7. Experimental design and model-validation evidence

### Independent checks

- **Deterministic golden scenarios:** sole corporate SA, grade boundary, full mortgage LTV boundaries in both income-dependency classes, CCF categories and a recognised/invalid guarantee with dual-calculation.
- **IRB:** compare numerical function independently against authoritative reference tables across logarithmic PD grid and maturities; test precision, near-zero PD, PD floors, LGD floors, invalid PD, SME/financial-institution special cases and approvals.
- **RWA identities:** total RWA equals sum of eligible posted rows plus explicit allocation residual; no incomplete, out-of-scope or ineligible exposure can vanish into a supposedly complete denominator.
- **Counterfactuals:** same legal portfolio and period under separately pinned Basel-reference and EU binding packs; explain each change in exposure treatment, CCF, floor and buffers. Do not compare mismatched perimeters.
- **Stability:** rerun with inputs identical + same snapshot digest; same outputs; no unrecorded time/market/data lookups. Reproduce past quarters after rules change using old pack. Round monetary minor units with a declared half-even policy.
- **Governance:** false references, references to wrong paragraphs, future rules, stale approval, wrong jurisdiction, CRM documentary failure, duplicate or cancelled commitment, netting absence, missing market/operational stack and malformed capital instruments all lead to blocked/incomplete status.
- **Empirical tests needed before launch:** representative bank portfolios across legal entities, report-to-ledger reconciliation, observed classification false positives, IRB PD/LGD calibration and uncertainty, backtesting by time/out-of-sample entity, scenario/stress sensitivity, independent risk-model validation and documented regulator review.

### Explicitly out of scope for the current PR

No synthetic national rule pack is installed as though legally binding; no model entitlement or live calculation is switched on; no capital requirement is automatically certified; no user bank data are used; no evidence statuses, approval claims, historical fixtures or protected reference hashes are changed.

## 8. Implementation roadmap and prioritised requirements

**P0 — Correctness and representations:** align public product status with core reality; keep “not runnable/not evaluated”, explain partial numerical prototype and unreviewed legal assumptions. Add link to this research and acceptance matrix. Never use a jurisdiction-labelled pack with invented or uncited parameters.

**P1 — Audited SA credit-risk prototype:** country-versioned binding pack, source-lint, dated approval, exposures mapping and legal-eligibility gates; one or more narrowly supported exposure cohorts; human-reviewed Basel and EU 2026 goldens. Assert incomplete/unsupported for all other classes.

**P2 — Full credit-risk compliance:** CRE20/CRE21/CRE22 (including partial/ineligible CRM, defaulted, mortgage splits, specialised lending, multiple ratings and categories); counterparty-credit, CVA, securitisation; advance from illustrative CCF/weights to independently validated local parameters; full audit trail.

**P3 — Capital and floor engine:** standardised and un-floored **all-risk** totals, CRR3 Article 465 and PRA/US appropriate schedules, applicable own-funds deductions, buffers and applicable reporting templates; formal reconciliation signoff.

**P4 — IRB and assurance:** portfolio-specific supervisory authorisation, regulator-valid input floors, LGD/M/PD modelling, independent statistical and quantitative validation, challenger benchmarks, error attribution and lifecycle management. Advanced IRB must remain **unsupported** until independently implemented/approved.

### Release gates (required, not claimed as completed)

1. All mandatory domestic citations resolve to exact legal paragraphs, are human-reviewed and match reporting effective dates.
2. Unsupported exposures and missing legal packs fail closed; no “computed” ratio if denominator is partial.
3. Independent calculations match legally authoritative examples at all defined boundaries and country-specific transitions.
4. Public and API views disclose approach, calculation scope, source version, denominator completeness and approval status.
5. Historical outputs replay exactly, including capital buffers, book reclassifications, change logs and rounding; signed risk and compliance ownership recorded.
6. Regulator-facing exports trace every number to the locked input and rule snapshots without exposing sensitive borrower records.

## 9. Primary regulatory sources and reading map

These are **research citations**, not automatic authorisation for a domestic rule pack. Review official pages as of the calculation's reporting date, including later amendments, FAQs, Q&As and national implementing documents.

| # | Primary authority and direct source | Relevant paragraphs / why |
| --- | --- | --- |
| [S1] | [BCBS Basel Framework — CRE20 standardised approach, version in force 30 Nov 2026](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/20/inforce/2026-11-30/published/2026-11-30) | CRE20.1–3, .7–8 sovereign, .42–47 corporate, .48–52 specialised lending, .57–68 retail/equity, .69–91 real estate, .94–101 off-balance, default treatment |
| [S2] | [BCBS Basel Framework — CRE22 Credit risk mitigation](https://www.bis.org/committees/bcbs/basel-framework/standard/cre/22/inforce/2023-01-01/published/2020-11-26) | CRE22.10–14 legal eligibility, .46 comprehensive formula, haircut rules, .82 onward guarantees/mismatches |
| [S3] | [BCBS Basel Framework — Credit risk chapters including CRE30–36](https://www.bis.org/committees/bcbs/basel-framework/standard/cre?allChapters=true) | CRE30 permission and scope, CRE31.3–8 corporate/default functions, CRE31.13+ retail, CRE32 inputs and floors, CRE35 expected loss |
| [S4] | [BCBS Basel Framework — Risk-based capital requirements](https://www.bis.org/committees/bcbs/basel-framework/standard/rbc?allChapters=true) | RBC20.1 minimums, RBC20.4/20.13 full output floor, RBC30 buffers, RBC40 systemic capital, RBC90.1–2 transitions |
| [S5] | [BCBS Basel Framework — Capital definition](https://www.bis.org/committees/bcbs/basel-framework/standard/cap?allChapters=true) | CAP10–30 qualifying CET1/AT1/T2 and regulatory deductions |
| [S6] | [BCBS Basel Framework — Disclosure requirements](https://www.bis.org/committees/bcbs/basel-framework/standard/dis?allChapters=true) | Credit and output-floor transparency; CR4/5/6 and CMS templates |
| [S7] | [EU Regulation 2024/1623 (CRR3) — binding Official Journal text](https://eur-lex.europa.eu/eli/reg/2024/1623/oj) | CRR Articles 92 and 465, 495a, 495d, 495f and amendments to CRR No 575/2013; verify consolidated amended text and EU market-risk updates |
| [S8] | [PRA PS1/26 — Implementation of Basel 3.1: Final Rules](https://www.bankofengland.co.uk/prudential-regulation/publication/2026/january/implementation-of-the-basel-3-1-final-rules-policy-statement) | Official January 2026 final rules; implementation 2027 / market IMA 2028; revised output-floor rules and permissions |
| [S9] | [PRA PS3/26 — Restatement of CRR requirements](https://www.bankofengland.co.uk/prudential-regulation/publication/2026/january/restatement-of-crr-requirements-2027-implementation-final) | Relevant UK restatement; check actual active Rulebook sections per entity |
| [S10] | [Federal Reserve — 19 Mar 2026 joint proposals](https://www.federalreserve.gov/newsevents/pressreleases/bcreg20260319a.htm) | Proposals must be quarantined from binding US calculation until final effective rule verified |
| [S11] | [Federal Reserve — June 2026 regulatory developments report](https://www.federalreserve.gov/publications/2026-june-supervision-and-regulation-report-regulatory-developments.htm) | Three proposal families and covered institutional categories |
| [S12] | [US 12 CFR 217 (Federal Reserve capital rule)](https://www.ecfr.gov/current/title-12/chapter-II/subchapter-A/part-217) | Illustrative US current-rule entrypoint; verify matching OCC/FDIC provisions and institution-level applicability |
| [S13] | [US 12 CFR 3 (OCC capital rule)](https://www.ecfr.gov/current/title-12/chapter-I/part-3) | US national bank/federal savings association applicability where relevant |
| [S14] | [US 12 CFR 324 (FDIC capital rule)](https://www.ecfr.gov/current/title-12/chapter-III/subchapter-B/part-324) | FDIC-supervised institutions where relevant |

### Research quality and known limitations

Research verified against primary Basel, EU, UK and US regulatory publications current at **7 December 2026**. This is a technical scoping deliverable; it does **not** certify a domestic interpretation, exact scope of every national option or active US final changes after the cited 2026 proposal. Particular areas requiring a separate legal opinion include EU consolidated/solo floor derogations and transitional election, UK PRA institutional permissions, and US institution-specific capital and stress rules. All numerical examples are illustrative and assume qualified exposure/contract/CRM conditions. No investment or prudential decision should rely on them absent independent validation.

**Companion:** [GF-M84 acceptance-case matrix](GF-M84-REGULATORY-ACCEPTANCE-CASES-2026-12-07.md).
