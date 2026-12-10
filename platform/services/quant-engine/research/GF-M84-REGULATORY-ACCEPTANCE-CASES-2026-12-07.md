# GF-M84 — Risk-weighted asset regulatory acceptance, counterexamples and test protocol

**Companion to:** [Basel RWA regulatory research](GF-M84-BASEL-RWA-REGULATORY-RESEARCH-2026-12-07.md)  
**As-of:** 7 December 2026. **Purpose:** Specify independent **future** tests; do not claim that these tests, domestic rule packs or bank data already exist. Current `basel_rwa.py` is a narrower, illustrative Python research core.  
**Baseline model version:** `basel-rwa-1.0.0`.  
**Primary reference:** BIS Basel CRE20/CRE22/CRE31 and RBC20/RBC30/RBC90; EU CRR3 Articles 92/465/495d; PRA PS1/26; Federal Reserve 2026 proposals. Exact URLs in companion document.

## A. Non-negotiable common acceptance rules

A regulatory-eligible run requires documented entity and level of consolidation, report date, governing legal text, binding rule-pack effective dates, publisher and legal approval, full exposure roster, reconciled full credit/CCR/CVA/market/operational RWA stacks, qualifying capital and additive/applicable buffers, rounding and signed receipt. A draft/proposed rule or a Basel *reference* regime cannot satisfy a binding country-pack request.

**Numerical convention** for the examples below: decimal percentages are converted to dimensionless factors before multiplication; monetary figures shown in EUR millions except where stated; arithmetic scenarios below assume all unmentioned regulatory eligibility conditions are satisfied; half-even minor-unit rounding must be performed at the legally prescribed stage. The specified expected results are independent hand calculations, **not** actual observed GeFi run outputs.

**Status convention:** `PASS_VALUE` for a prospective correct computed value, `REJECT` for malformed or legally invalid input, `INCOMPLETE` where insufficient population/stack data prevent a compliant ratio, `RESEARCH_ONLY` for exploratory calculations, and `PROPOSED_ONLY` for legally non-binding simulations. The current engine's return schema does not expose all these statuses; they are product requirements, not assertions that it does.

## B. Golden arithmetic scenarios

| ID | Given (illustrative unless explicitly a cited Basel table) | Independent expected result | Why the test matters |
| --- | --- | --- | --- |
| SA-01 | Eligible EUR100 drawn corporate; applicable RW 75%; no CRM | Credit RWA EUR75 | Basic exposure × weight identity; CRE20.42–44 |
| SA-02 | Same counterparty RW 75%; EUR100 drawn and EUR20 ordinary undrawn commitment, Basel CRE20.98 CCF 40% | EAD EUR108; RWA EUR81 | CCF precedes risk weight |
| SA-03 | Mortgage EUR75 / regulatory property value EUR100; general residential (not materially dependent), whole-loan | LTV 75%; CRE20.82 RW 30%; RWA EUR22.5 | Uses correct dependent/non-dependent table |
| SA-04 | Same but repayment materially dependent on property cash flow | LTV 75%; CRE20.84 RW 45%; RWA EUR33.75 | Classification dominates risk weight |
| SA-05 | Whole-loan **exact** LTV 80%, general residential, otherwise eligible | RW 30%, **not** 40% | Inclusive upper band boundary |
| SA-06 | Whole-loan LTV just **above** 80%, general residential | RW 40% | Noninclusive next-band lower boundary |
| SA-07 | Whole-loan LTV exactly 100%, income-dependent residential | RW 75%, **not** 105% | Upper boundary at 100% |
| SA-08 | Whole-loan LTV above 100%, income-dependent residential | RW 105% | Large-LTV risk-weight branch |
| SA-09 | Basel loan-splitting option; €70,000 loan, €100,000 property, no competing liens, 20% first €55,000 and 75% residual | RWA €22,250 | CRE20.83 paragraph/footnote; **different method from whole-loan** |
| SA-10 | EUR100 secured eligible, recognised eligible collateral EUR40; He0, Hc10%, Hfx8%, RW75% | E*=EUR67.2; RWA EUR50.4 | CRE22 comprehensive formula, conditionally |
| SA-11 | Same collateral amount as SA-10 but eligibility documentation missing | No collateral relief: **REJECT/INCOMPLETE**; if unprotected valid RW75%, RWA EUR75 as a *separately chosen* no-CRM scenario | Prevents automated unverified haircut relief |
| SA-12 | Beneficial guarantee over EUR30 of EUR100, obligor RW100%, verified guarantor RW20%, full legal eligibility | RWA 30×20% + 70×100% = **EUR76** | Correct partial guarantee substitution |
| SA-13 | Same guarantee but guarantor RW150%, obligor RW100% | No beneficial substitution; RWA EUR100 | No RWA increase from non-beneficial substitution |
| SA-14 | Counterparty qualifies as Basel CRE20.47 *corporate* SME; eligible unrated RW 85% and EUR40 EAD | RWA EUR34 | Do not confuse corporate SMEs with regulatory-retail SMEs |
| SA-15 | Retail exposure meeting CRE20.65 granularity/size and transactor qualification | RW 45%, not normal regulatory-retail 75% | Explicit product/transactor criteria |
| SA-16 | Off-balance eligible UCC notional EUR100, Basel reference CRE20.100 CCF10%, hypothetical counterparty RW100% | EAD EUR10; RWA EUR10 | Basel-only research baseline |
| SA-17 | Same UCC with **EU CRR3 binding 2026** Article495d(1)(a) conditions and eligible option | Transitional UCC rate 10%×0%=**0%**, EAD 0 | Legal divergence; must NOT reuse SA-16 for EU 2026 |
| SA-18 | Unrated/project-finance stage: qualifying non-rated pre-operational project, EUR100 EAD | Basel CRE20.51 RW130% => RWA EUR130 | Specialised lending not generic corporate |
| SA-19 | Qualifying non-rated high-quality *operational* project, EUR100 EAD | Basel CRE20.51–52 RW80% => EUR80 | Conditional eligibility documented |

**Clarification on SA-17:** the CRR3 Article 495d transitional **0% factor** is applied to its applicable UCC rate; this is an EU **specific, dated** exception, not a licence to ignore UCC classification or any other capital requirement.

## C. Full capital-stack and floor scenarios

| ID | Given | Independent expected result | Status |
| --- | --- | --- | --- |
| CAP-01 | Entire complete comparable portfolio: U=EUR90, S=EUR180; Basel reference **2026** RBC90 factor65%; no discretionary cap | Reference floored TREA=max(90,117)=**EUR117** | RESEARCH_ONLY |
| CAP-02 | Same U/S, EU **2026** Article465 factor55%; no other conditional variation | TREA=max(90,99)=**EUR99** before Article465(2) eligibility | PASS_VALUE conditional on approved pack |
| CAP-03 | EUR10 eligible CET1 / EUR99 validated TREA | CET1 ratio=**10.101010…%** | PASS_VALUE conditional |
| CAP-04 | EU 2026 same U90/S180, candidate Article465(2) optional increase cap 125%×U=112.5 | No numeric effect in this scenario because provisional floor99 is below112.5. Whether election applies still requires a legal test | PASS_VALUE conditional |
| CAP-05 | Basel reference 2028 factor72.5%, U90/S180, no other rules | Floored TREA=EUR130.5 | RESEARCH_ONLY |
| CAP-06 | U90 available, S missing market/operational SA stack | **INCOMPLETE**; no regulatory TREA, CET1 ratio or buffer headroom | INCOMPLETE |
| CAP-07 | Complete legally applicable TREA100, eligible CET1=9, applicable all-in CET1 threshold9%, no other binding capital metric | Headroom = 9/100-9%=**0 percentage points**, amount **0** | PASS_VALUE conditional |
| CAP-08 | Same but eligible CET1=8 | Headroom = **-1 percentage point**, amount **-EUR1** | PASS_VALUE conditional; cannot mark “compliant” |
| CAP-09 | Basel illustrative minimums CET1 4.5%, Tier1 6%, total8%; eligible capital CET1=5, AT1=0, T2=0, TREA100 | CET1 min **passes**, Tier1 **fails**, total **fails**; no overall compliance assertion | PASS_VALUE conditional |
| CAP-10 | CET1 12; RWA U100, S100, factor55%; buffers unresolved | Headline CET1 ratio arithmetic 12%, but **no regulatory buffer headroom** | INCOMPLETE |
| CAP-11 | EU actual report date 2026-12-31 with valid CRR3 pack, then change report date to 2027-01-01 using same unchanged pack | 2027 factor must be 60% if law applicable; old effective-dated factor must no longer apply | REJECT old-pack replay / PASS new pack |
| CAP-12 | Historical 2026 report replayed after 2027 law update, same original source/rule hashes | Historical output unchanged and same receipt hash | PASS_VALUE |

**Aggregate-output-floor consistency:** U and S must represent the *same consolidated perimeter, reporting date, currencies and applicable all-risk components*. If an input gives *credit-only* U/S the floor tests must report **INCOMPLETE**, not CAP-01/CAP-02 numerical capital.

## D. Rejection, governance, data-quality and security cases

| ID | Trigger | Required observable behaviour |
| --- | --- | --- |
| GOV-01 | Rule pack expired one day before reporting date | REJECT; no fallback to current law |
| GOV-02 | Requested date earlier than pack effectiveFrom | REJECT |
| GOV-03 | Two overlapping contradictory legal rules both claim precedence | REJECT ambiguous pack |
| GOV-04 | Rule has citation field but URL/paragraph invalid or not found in publisher text | REJECT as binding; research-only cannot be promoted |
| GOV-05 | Binding EU request supplied a Basel normative reference pack | REJECT wrong legal authority |
| GOV-06 | Binding US request supplied Mar 2026 proposed-rule values | REJECT / proposed-only simulation; never assert legally effective |
| GOV-07 | UK 2026 request supplied PRA 2027-effective Basel 3.1 pack | REJECT future rule; use correct current rulebook |
| GOV-08 | Use of IRB without matching valid approval covering exact corporate portfolio | REJECT `APPROACH_NOT_AUTHORISED` |
| GOV-09 | Advanced IRB or IRB mortgage submitted to current corporate-only research engine | REJECT unsupported scope |
| GOV-10 | No LTV or missing income-dependency classification for mortgage | INCOMPLETE; no guessed mortgage table |
| GOV-11 | Unresolved bank SCRA grade, stale ECAI, or sovereign national option | INCOMPLETE/reject; cannot default to corporate RW |
| GOV-12 | Ineligible collateral, no legal enforceability or missing valuation/re-margin dates | REJECT relief or explicitly model unprotected amount with evidence |
| GOV-13 | Partial guarantee lacks coverage amount or is expired | REJECT substitution |
| GOV-14 | Unknown CCF code / undrawn line contract type | INCOMPLETE with offending exposure IDs and exposure amount |
| GOV-15 | One unsupported securitisation/ADC/equity/derivative/CCR record inside portfolio | Report excluded amount + coverage; no “complete RWA” and no ratios |
| GOV-16 | Negative principal, negative collateral, NaN/infinity, duplicate exposure ID | REJECT input before arithmetic |
| GOV-17 | Regulatory deductions produce negative eligible CET1 or AT1/T2 ineligible instrument | Explicit capital qualification failure; no fabricated positive capital |
| GOV-18 | Full source reference coverage percentage is less than 100% for an otherwise complete run | Cannot label regulatory approved/compliant |
| GOV-19 | Mutation of pack content after signing while ID/version strings unchanged | Reject digest mismatch; immutable pack IDs |
| GOV-20 | External public audit receipt leaks personal borrower names, commercial exposures or account numbers | Privacy gate fails; publish redacted/pseudonymous evidence only |
| GOV-21 | Concurrent computation requests with different pack versions | Distinct receipts and nonintermixed calculations |
| GOV-22 | Floor factor typed “55” where schema requires dimensionless “0.55” | REJECT range/unit ambiguity; never interpret silently |
| GOV-23 | EUR report sums cents after independent round of thousands of rows | Explain rounding order; total = sum posted rows + explicit separately booked residual |
| GOV-24 | RWA missing due to incomplete bank portfolio but all computed rows happen to match expected | No computed regulatory ratios because denominator is incomplete |
| GOV-25 | Explicit proof/independent validation requested for unsupported computational workload | Return blocked/unsupported (preserve current assurance policy) |
| GOV-26 | Proposal becomes enacted later after publication date | New approved effective-dated pack required; original proposal remains frozen and historical results replay unchanged |

### Gating matrix

| Permitted output | Minimum gate |
| --- | --- |
| Local research arithmetic | Caller-supplied parameters accepted with `regulatoryStatus: rule_pack_supplied_not_reviewed` and published limitations |
| Basel reference scenario | Effective *Basel reference* parameters and source linkage; still **not** a domestic compliance decision |
| Domestic cohort pilot | Reviewed effective domestic pack, permitted exposure scope, reconciliation, and explicitly limited denominator coverage |
| Regulatory capital ratio | Complete all-risk capital denominator; approved legally effective pack; qualified capital; complete exposure roster; independent tests |
| Capital buffer headroom | All prior gates plus complete applicable institution-specific buffer/Pillar2 and group treatment, including transitional restrictions |
| Supervisory-compliant export | All prior gates plus owner attestations, regulator reporting template reconciliation, audited immutable receipts and versioned approvals |

## E. Independent execution and evidence checklist

1. Build a *separate* reference spreadsheet/implementation from official paragraph tables. **Do not** derive goldens from the exact production function under test.
2. Register deterministic fixture inputs with SHA-256, report date, currency policy, expected status and clearly specified tolerances before running.
3. Execute Python quantitative unit tests, boundary metamorphic tests and property tests (reconciliation, reclassification, replay, monotonicity where mathematically applicable).
4. Cross-check with an independently reviewed domestic supervisor return or regulator-provided sample portfolio. Record actual/expected deltas per rule, not a binary “passed”.
5. Include coverage statistics weighted by on-balance EAD, off-balance notional and RWA; a large unsupported row cannot disappear into a 99% row-count coverage claim.
6. Evaluate sensitivity of capital ratios and buffer headroom to CCF changes, RWA floor phase-in, rating migration, CRM ineligibility, real estate prices and IRB parameter shifts.
7. Verify permissions, jurisdiction, reporting date and transitional election at both input admission and receipt generation; stale data and revoked permissions should fail closed.
8. Record Python and TypeScript runtime versions, source commit, pack digests, independent validation reviewer, results, failures and any known limitations.
9. Display `not_run` for studies that were not actually executed and `unsupported_complete_workload` until an independent end-to-end calculation has genuinely been validated.
10. Open a **separate** implementation PR for parameter packs, logic, tests and actual observed evidence; do not amend archived 2026-12-04 fixtures under a documentation-only PR.

## F. Prioritised research questions for legal/risk owners

- **EU:** Which actual entity and consolidated floor/solo derogations apply under Article 92(3)? Does it elect conditional Article 465(2) cap? Which national options on mortgages/SMEs and CRR3 Articles 465/495 affect the book? Does EBA interpretation change the operational definition?
- **UK:** Is the entity subject to the pre-2027 CRR regime, new PRA 2027 rules, or SDDT simplified rules? Which approach permissions survive the 2027 transition? Are market FRTB-IMA transitional arrangements in scope?
- **US:** Which regulator and capital category govern the legal entity? How do the binding stress capital buffer, G-SIB surcharge, standardised versus advanced requirements, and any actually finalized rules interact?
- **Cross-border:** How do financial/parent guarantees, connected obligors, intragroup netting, FX translation and ring-fenced subsidiaries change the required entity-level versus group TREA?
- **Data:** Which ledger balances, loan origination collateral values, impairment/provision records, ECAI ratings and internal-model inputs are supervised and accessible at close, including auditable restatements?

**Safety summary:** The proper outcome of a missing/unsupported legal classification or a partial risk denominator is **a transparent absence of a capital-ratio claim**, not an appealing low RWA number.
