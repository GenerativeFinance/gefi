# Cap Table Manager (GF-M34) — research and implementation specification

**Research date:** 2026-12-07  
**Status:** Research / implementation design; **not a live cap-table service or legal securities register**  
**Public entry:** https://gefi.io/explore/models/cap-table-manager  
**Catalogue model:** model-cap-table-manager (GF-M34)  
**Related models:** GF-M35 Waterfall Distribution; GF-M36 SAFE & Note Conversion; GF-M37 Follow-On Advisor  
**Reproducible cases:** [GF-M34 reference cases](cap-table-manager-reference-cases.md)

## 1. Executive findings

A useful cap table is not one table of percentages. It is an **as-of-dated, evidence-backed securities event ledger** capable of returning several explicitly defined views: legally issued/outstanding holdings, economically as-converted holdings, fully diluted *scenario* ownership, voting control, and liquidation proceeds. These quantities can differ materially. A SAFE may be an outstanding *contract* without being issued shares; an unallocated option pool can affect the fundraising pricing denominator without conferring votes or present ownership on anybody. Share percentages cannot substitute for preferred rights or side-letter entitlements.

This is fundamentally a **deterministic accounting and legal-document interpretation problem**, not a task for an ML ownership predictor. A generative interface can help structure documents, explain alternatives and draft diligence summaries, but it must not decide undocumented conversion or security terms, silently alter an approved ledger, or assert legal title. For every hypothetical financing, display an isolated pro-forma scenario and its differences from an approved historical snapshot.

The 2026 source review exposes five especially material product requirements:

1. **Multiple denominator definitions, not a generic “fully diluted” percentage.** Post-money SAFE company capitalization, priced-round capitalization, outstanding common, and cash-exit liquidation capitalization may exclude different instruments or pools. YC's post-money SAFE guide and calculator explicitly distinguish these definitions [S1, S2].
2. **A round simulator with exact sequencing.** Pre-money and post-money employee pool top-ups transfer dilution differently; a $25.2m pre-money / $6.3m raise with the same 10% post-closing pool yields 20% versus 18% new-investor ownership under the two simplified policies in the reference cases. Equal headline valuations do not mean equal allocations.
3. **Terms before arithmetic.** Preferred class seniority, conversion ratios, dividends, participating/nonparticipating preference, option exercise terms, warrant rights, SAFE form and side letters must have approved sources. NVCA model financing documents were updated in **November 2026** and are templates, not substitutes for a company's executed agreements [S3].
4. **Lifecycle control.** Option grants, vesting, exercise, cancellation, repurchase, secondary transfer, splits, convertible settlement and class amendments have different share-count, cash and authorization effects. “Converting” debt or a SAFE is not the receipt of new round cash.
5. **Jurisdiction-specific compliance, never implied certification.** Delaware authority, US compensatory equity and tax, UK allotments, EMI and persons-with-significant-control rules, and data-protection duties require source-specific workflows and legal review [S4–S12].

**GeFi baseline, verified from the repository:** the public canonical page presents GF-M34 as “Research specification / Not runnable / Not evaluated.” Partial Python modules already exist at:

- ../../services/quant-engine/gefi_quant/cap_table.py — whole-share, single-common-class event replay with exact fractions;
- ../../services/quant-engine/gefi_quant/cap_table_ledger.py — preview/commit with explicit approval payload and event-digest checks;
- ../../services/quant-engine/gefi_quant/cap_table_retirement.py — retirement of unresolved instruments coupled with externally calculated common-share issuances;
- ../../services/quant-engine/CAP-TABLE-HANDOFF.md, ../../services/quant-engine/CAP-TABLE-LEDGER-HANDOFF.md and ../../services/quant-engine/CAP-TABLE-RETIREMENT-HANDOFF.md — limitations and partial evidence.

The existing modules **do not establish** a legally authoritative register, preferred-stock rights, automatic jurisdiction-specific compliance, authenticated approvers, persisted audit access logs or complete-model production availability. A full model must not be advertised as run-ready merely because numerical slices or synthetic reference tests exist. This research does not change that availability state.

## 2. Purpose, users and outputs

**Primary users:** CFO/finance operator maintaining the approved register; legal/company secretary confirming instruments and authority; founder modeling dilution; VC/investor reviewing an authorized, scoped snapshot; equity-plan administrator tracking grants and exercises; auditor tracing an as-of report to documents and event IDs.

**Required tasks:** establish the opening holdings and source documents; import and reconcile security holders; preview a round, pool top-up or conversion; compare alternative legal interpretations; obtain dual review; commit only authorized real transactions; reconstitute historical states; generate a pro-forma ownership table, financing bridge, exercise-cost summary and class-based exit-waterfall input.

**Outputs must distinguish:** (a) approved register snapshot; (b) provisional computation; (c) hypothetical scenario; (d) unresolved/unsupported interpretation; (e) evidence status. For each percentage output record denominator policy ID, as-of date, share class and conversion assumptions. “Not available” is better than an invented total.

### Instrument/claim taxonomy

| Item | Issued equity today? | Potential economic denominator | Additional authoritative information |
|---|---|---|---|
| Common/ordinary share | Yes if issued and outstanding | Outstanding; fully diluted | Register, charter/articles, holder, consideration, voting rights, vesting/restriction |
| Preferred share | Yes if issued and outstanding | As-converted quantity where relevant | Series, conversion ratio, liquidation priority/multiple, participation cap, dividends, anti-dilution, consent rights |
| Granted option | No until exercised | Often fully diluted; not outstanding | Plan reserve, grant/approval, strike, vesting, expiry, exercisability, exercise/tax events |
| Unallocated option pool | No holder of shares | Frequently included in round pricing/FD | Adopted plan ceiling, authorized reserve, promised-but-ungranted policy, available shares |
| Warrant | No until exercise | Scenario-specific | Underlying class, strike, expiry, cashless exercise, anti-dilution |
| SAFE | Contract, not issued equity | Conditional as-converted or company-capitalization view | Signed form/version, cap type, cap/discount/MFN, liquidity provisions, side letters |
| Convertible note | Debt prior to settlement (subject to terms) | Conditional conversion view | Principal, accrued interest, conversion event, caps/discounts, maturity/priority |
| RSU, restricted stock, phantom/profits interest | Depends on award and legal form | Policy- and jurisdiction-specific | Settlement trigger, issued status, forfeiture, cash-vs-equity treatment |
| Treasury/repurchased/cancelled shares | Generally excluded from outstanding | Class- and legal-status dependent | Buyback approval, cancellation/treasury treatment, charter and local law |

Never count a granted option **and** its underlying reserved share twice. Never count an unissued SAFE as present issued equity. “Promised options” may be relevant to a SAFE contractual denominator even where the employee has not received a completed grant [S1, S2].

## 3. Denominator policies and core equations

Use exact rational quantities internally for percentages and issuance prices, integer share units under the currently supported policy, and minor-unit currency integers. An extension that admits fractional securities must declare a different share-unit policy and settlement rule; do not silently round shares.

For a named population and snapshot:

$$
C_{\mathrm{out}}=\sum_h \mathrm{outstandingShares}_h
$$

$$
FD_{\mathrm{known}}=C_{\mathrm{out,asConverted}}+\mathrm{grantedOptions}+\mathrm{eligibleWarrants}+\mathrm{unallocatedPool}
$$

The second expression is **only an illustration of a configured policy**; eligibility, as-conversion ratios, inclusion of promised/unallocated awards, and treatment of unsettled convertibles must come from a versioned definition. If material instrument terms remain unknown, report *known supported capitalization* and a separate *complete fully diluted ownership: unavailable*. Never relabel the former as complete.

$$
\mathrm{ownership}_{h,D} = \frac{\mathrm{eligibleShares}_{h,D}}{D},\qquad
\sum_h \mathrm{ownership}_{h,D}+\mathrm{unallocatedShare}_{D}=1
$$

The last equality applies only when every included position has been allocated exactly once and the denominator is nonzero. Zero denominators yield a null percentage with a reason, not 0%. Present rounded percentages as display only; perform reconciliation on exact shares/fractions.

**Four views should be separately selectable:** outstanding share ownership; issued/as-converted economic ownership; *contract-defined* fully diluted capitalization for a named event; and voting power based on actual class voting rights. For liquidation, the relevant denominator may differ again and the entitlement depends on the waterfall. The current single-common-class engine is an explicitly partial subset.

### Priced issuance (simple single-price policy)

Given pre-money valuation $V>0$, new cash $I>0$, and eligible pre-round pricing shares $S>0$:

$$
P_{\mathrm{round}}=\frac{V}{S},\quad
N_{\mathrm{new}}=\frac{I}{P_{\mathrm{round}}}=\frac{IS}{V},\quad
V_{\mathrm{post}}=V+I.
$$

With no other adjustments, $N_{\mathrm{new}}/(S+N_{\mathrm{new}})=I/(V+I)$. These equalities **do not** authorize rounding a fractional issuance without explicit settlement terms, nor do they override a term-sheet definition of pre-money capitalization. An investor's transaction can also involve multiple closings, secondary share sales, conversions and pro-rata allocations.

### Option-pool shuffle: solving a target, not guessing a top-up

Let $p$ be the **target unallocated pool as a fraction of fully diluted post-round shares**, $S$ the complete pre-financing denominator excluding the *new* top-up, and $r=I/V$. Assume no convertible securities, no other share changes, all new shares issued at one price, and the pool itself issues no consideration.

For a **pre-money pool top-up** $X_{\mathrm{pre}}$, price uses $S+X_{\mathrm{pre}}$ and investor shares are $r(S+X_{\mathrm{pre}})$:

$$
X_{\mathrm{pre}} =
\frac{p(1+r)S}{1-p(1+r)},
\quad \text{valid when }p(1+r)<1.
$$

For a **post-money pool top-up** $X_{\mathrm{post}}$, new investor issuance is $rS$ before pool creation:

$$
X_{\mathrm{post}} =
\frac{p(1+r)S}{1-p}, \qquad
\mathrm{newInvestorFraction}=\frac{r(1-p)}{1+r}.
$$

These policies are scenario assumptions, **not** universal deal mechanics. If existing unallocated pool shares already exist, solve for the *incremental* top-up using an explicit available-pool target; if promised grants, SAFEs, anti-dilution adjustments, or a negotiated “investor must own X%” clause intervene, solve the coupled capitalization equations from the executed documents. If the solution is fractional under a whole-share policy, flag it for documented settlement/repricing; do not force the target by hidden rounding. Full hand-calculated comparison: [reference case CT-03](cap-table-manager-reference-cases.md#ct-03-pre-money-versus-post-money-pool).

### SAFE and note conversion

The well-known headline post-money SAFE estimate, for a **cap-binding** post-money-cap instrument under the YC-style definition, is:

$$
\mathrm{impliedPostSAFEFraction}\simeq\frac{\mathrm{purchaseAmount}}{\mathrm{postMoneyValuationCap}}.
$$

It is **not a present issued-share percentage**, and it is **not universally the final priced-round ownership**. YC states that the converting security's company capitalization includes certain outstanding equity, options and other converting securities but excludes round new money and most financing-linked option-pool increases; a low-priced qualified financing can instead yield a larger conversion under new-money pricing [S1, S2]. Multiple post-money SAFEs add their implied cap-binding fractions before the priced financing; the subsequent round and specified pool top-up then dilute them. Pre-money SAFEs have different interactions and must not be handled by substituting a “pre” label on a post-money formula.

For a simplified instrument **whose executed terms explicitly permit the better of cap and discount**:

$$
P_{\mathrm{conv}}=\min\left(P_{\mathrm{cap,contract}},\;P_{\mathrm{round}}(1-d)\right),\qquad
N_{\mathrm{conv}}=\frac{\mathrm{conversionAmount}}{P_{\mathrm{conv}}}.
$$

The cap denominator can depend on conversion shares themselves, so a multi-security conversion may require a deterministic simultaneous solve. Some SAFEs have only a cap, only an MFN, or special liquidity terms; do **not** inject a discount or blanket “min” into such contracts. For notes, first calculate contractual principal plus accrued interest using the documented day count/compounding and convert only if the applicable trigger and seniority allow it. Record cash settlement of fractions separately. Preserve original debt claims until the settlement is formally approved; a conversion notional is **not** new investment cash.

### Exit waterfall and control

Raw ownership does not tell founders or employees their exit proceeds. Model seniority, invested capital eligible for preference, participation, caps, dividends, as-converted shares, exercise costs, liabilities ahead of equity, fees, escrow and class-specific exceptions. With **one** nonparticipating preferred class, a 1× preference claim $L$, as-converted fraction $s$ and equity proceeds available $E$, a simplified preferred recovery is:

$$
P_{\mathrm{pref}}(E)=\max\{\min(E,L),\,sE\},\quad
P_{\mathrm{common}}(E)=E-P_{\mathrm{pref}}(E).
$$

This toy equation does **not** generalize to stacked participating, pari-passu, or capped preferences. Use GF-M35 for the separately reviewed full class-rights waterfall. Voting power, board designation, information and pro-rata rights must appear separately from percentage ownership.

## 4. Event-sourced domain model and non-negotiable invariants

### Proposed versioned records

- **Entity:** company ID, legal entity and country/subnational law, currency/minor digits, charter version, effective dates, authorized/issued/treasury constraints, tenant and project.
- **Holder:** stable internal ID, legal name and beneficial ownership where permitted, holder type, transfer restrictions and scoped visibility; sensitive identity fields stored separately.
- **Security class:** immutable class ID, legal document IDs, voting power, conversion ratio, preference ranking and participation, dividend and anti-dilution clauses, applicable amendment/version.
- **Instrument:** class, plan/reserve and grant, award/SAFE/note/warrant terms, issue and effective dates, amounts, restrictions, evidence and state transitions; no guessed defaults.
- **Event:** event ID, type, effective date and recorded-at timestamp, before/after snapshot, resulting share/cash deltas, author, approval, documentary basis, stable payload digest and correction link.
- **Scenario:** immutable base snapshot ID/digest, explicitly declared financing assumptions, calculations, warnings and source policy, separate from approved events.
- **Result:** model/config/engine version, denominator definitions, exact quantities, displayed rounding, residuals, unresolved terms, provenance, test/assurance and authorization status.

Do not model all instruments by a single common-share count. A per-class register can feed common-unit equivalents **only after** approved conversion ratios and economic/voting entitlements have been applied. Maintain effective-date history and record-date snapshots, including late corrections with supersession, not silent history edits.

### Required event operations

Issue/allot; secondary transfer; surrender/repurchase; cancel/retire; reserve or amend pool; grant; vest; exercise (cash and cashless under documented plan terms); lapse; split/consolidation; convert security or note; priced-round close; rights/class amendment; dividend/preference accrual when contractually applicable; holder identity/capacity change; authorized-capital amendment. Distinguish effective date from data-entry/approval date.

**Conservation and controls** (subject to explicit instrument-specific policies):

1. Share transfers are zero-sum across holders; grants transfer quantity from unallocated pool to outstanding awards without changing *known fully diluted* totals under the usual fully counted award view; exercise moves vested award units into issued shares without duplicating units.
2. An issuance creates precisely the approved number of shares; a cancellation, retirement or split has its declared mechanical impact. Count treasury and authorized shares independently of outstanding.
3. On each event, exact residuals for share classes, holder totals, cash proceeds and pool must reconcile; display residuals in units, never a hidden floating tolerance.
4. Reject overselling, exercising more vested shares than available, duplicate-but-conflicting IDs, negative balances, unsupported class rights, stale approvals, round events with unresolved terms, and unknown split/fraction treatment.
5. Authorized-outstanding checks are by actual class/authorization and any applicable reserved/issuable-claims constraint; if legal documents are missing, show an exception, not “compliant.”
6. Approval uses optimistic ledger version/expected digest, separation of duties where configured, identity-backed authorization, immutable audit evidence and transactional storage; the preview cannot mutate official ownership.
7. Conversion settlement must retire or supersede the original obligation exactly once; do not count its face amount as new cash, and do not double-count the obligation and replacement shares.

**Technical correctness:** use rational/decimal exact arithmetic (not IEEE floating point for shares or cash), int64/BigInt bounds, explicit money precision and FX basis if cross-currency, an as-of ordering strategy, deterministic replay and cryptographic content digests. For a given approved snapshot and input set, output must be byte/reconciliation equivalent on repeat; amendments are new versions. Use canonical sorted serialization before hashing and store external evidence attachments separately.

## 5. Workflow and user experience specification

The canonical GeFi detail page currently promises no runnable model; keep **Not runnable / Not evaluated** until genuine activation and evidence. A future shared-workspace tool should show:

| Stage | User sees | Safety boundary |
|---|---|---|
| Import and reconcile | Holders, class counts, unresolved instrument list, source-document coverage | Imported draft is not the approved register |
| Current-state explorer | Outstanding / supported FD / convertible scenario / voting tabs, explicit “as of”, source version | Never silently combine denominators |
| Financing simulator | Before/after stakeholders; investor %, pool increment, price per share, each dilution bridge | Every toggle is named as a counterfactual |
| Convertible settlement | Per-instrument contractual price, cap/discount choice, interest, source clause and rounding | “Unknown terms” blocks complete allocation |
| Approval and commit | Digest, change diff, validations, approver and supporting consents | No scenario can auto-commit |
| History and diligence | Historical snapshot, approved event list, provenance, CSV/JSON export with policy labels | Redaction and scoped access; full exports logged |

Suggested visuals: stacked pre/post ownership bars with an exact accessible table; a **dilution bridge** breaking effects into new money, pool, SAFE/note conversion, exercise/vesting and pro-rata; an instrument/rights matrix; a chart of exit proceeds versus exit value with class breakpoints. Every chart needs equivalent numerical/accessible table output and an explicit denominator tooltip. On small screens, prioritize holdings and warnings over decorative charts.

Use **result-first privacy**: allow local synthetic scenarios, role-filtered holder views, encrypted private attachments, narrow API scope, approval-only mutations and identifiable data minimization. Do not send raw holder IDs, agreements or personal tax details to external generative services without specific authorization and compatible data-handling terms. LLM-extracted document terms require citations to the specific executed clause and human validation before use.

## 6. Regulatory and accounting research: 7 December 2026 snapshot

This is a **requirements checklist, not legal or tax advice**; applicability depends on corporation type, governing law, facts and the instrument actually signed. Do not automate a filing decision based on a template alone.

| Scope | Primary-source finding | Modeling/product consequence |
|---|---|---|
| US / Delaware corporation | 8 Del. C. §§151, 152, 155, 157 govern class rights, share issuance, fractional shares and stock rights/options [S4]. | Record charter, board authority, class terms, consideration and lawful fractions. Do not assume equal votes or authorized unlimited equity. |
| US / private company equity compensation | SEC Rule 701 compensatory exemption is conditional; SEC guidance reviewed **17 Mar 2026** describes added disclosure when sales exceed $10m in a 12-month period [S5]. | Track per-period relevant grants/sales and evidence; surface review trigger, not an automated securities-law determination. |
| US / restricted stock | IRS Form 15620 (rev. Apr 2025) says an 83(b) election is generally due within **30 days after property transfer**, subject to weekend/holiday rules [S6]. | If applicable, show a dated user-owned filing reminder and evidence of filing; do not treat ordinary option *grant* as automatically an 83(b) transfer. |
| US / option strike | 26 CFR §1.409A-1 has conditions for stock-right treatment, including grant-date fair-market-value tests [S7]. | Attach appropriate valuation evidence; do not generate or certify a “409A valuation” from cap-table math alone. |
| UK / shares | Companies House guidance updated **1 Feb 2026** requires return of allotment on **SH01 within one month** of allotment [S8]. | Record allotment and statement-of-capital context; distinguish an allotment from a later transfer. |
| UK / EMI options | HMRC guidance as of 2026: grants before 6 Apr 2024 generally had **92 days**; from 6 Apr 2024 the notification deadline is **6 July after the tax year** [S9]. | Version deadlines by grant date. Separately track scheme registration and annual return. |
| UK / future change, **not yet in force** | HMRC's **28 Oct 2026** policy describes proposed removal of a *separate* EMI grant notification for grants on/after **6 Apr 2027**, replacing it with annual-return disclosure and requiring legislation [S10]. | Store an effective-date rule proposal, pending legislative verification; never apply it to a Dec 2026 grant. |
| UK / beneficial control | 2026 PSC guidance includes over 25% shares or votes, board control and other influence, which can differ from economic ownership [S11]. | Treat beneficial/control calculation as a separate compliance view and protect personal data. |
| IFRS | IFRS 2 covers equity- and cash-settled share-based payments and associated financial-statement effects [S12]. | Cap table provides grant/exercise data but is **not** an IFRS 2 or ASC 718 expense engine without valuation, forfeiture and classification/accounting policies. |
| EU/UK personal data | GDPR Art. 5 requires purpose limitation, minimization, accuracy, appropriate retention/integrity/confidentiality where applicable [S13]. | Access control, field minimization, audit rights and lawful retention; do not imply jurisdiction-neutral “GDPR certified.” |

For non-US entities, **do not infer a uniform EU share or employment-incentive template**. Local corporation form and employee-equity taxation vary. The first supported jurisdictional template should be a named entity type and law with counsel-reviewed rules, not a country flag with silent defaults.

Market comparison: contemporary cap-table offerings combine a source register with issuance, grants/exercises, priced-round modeling, 409A-related workflow and waterfall/export support, but feature lists do **not** independently validate calculation correctness or legal compliance [S14]. GeFi's defensible difference should be transparent formulas, explicit unknown/unsupported states, versioned provenance, and replayable independent reference studies, rather than AI-generated “correct ownership.”

## 7. Validation and research experiment plan

This is a deterministic model: **accuracy** means documented economic/legal policy conformance, not AUC or forecasting performance. A computed fraction is not independently confirmed legal ownership. The [reference cases](cap-table-manager-reference-cases.md) contain synthetic exact-arithmetic fixtures for unit-level comparison and several intentional rejection cases.

### Evaluation populations

- **Tier A: hand-derived** — synthetic cases CT-01…CT-14, each with specified denominators, equations, source term assumptions, expected outputs and invariant checks. An independent calculation must not reuse the producer implementation.
- **Tier B: legal-standard examples** — compare post-money SAFE results against YC's published worked examples and calculator under matching definitions; separately check alternative forms and financing price versus cap. Obtain current NVCA preferred terms as a *contract template*, not a numeric oracle.
- **Tier C: property/metamorphic** — randomly generated valid ledgers: holder transfers conserve total; same-event replay idempotent; exact round price/issue identity; option grant/exercise conservation; splits preserve fractions if whole-share settlement feasible; changed ordering and changed approval digests fail when required.
- **Tier D: counsel-approved, rights-cleared real ledgers** — after contracts, privacy and permissions are established, perform blinded reconciliation against authorized stock register/transfer agent and legal counsel-confirmed cap tables. Do **not** create or publish unconsented real-holder data.

### Pre-register acceptance criteria

| Gate | Exact criterion | Must fail/block when |
|---|---|---|
| Arithmetic | Zero unexplained share/currency-minor-unit residual at **every** event in supported policy | Residual nonzero, overflow, fractional issuance without declared settlement |
| Ownership | Exact holder + explicit unallocated fractions sum to 1 for every complete nonzero denominator | Undefined denominator, double-counted pool, unclassified security |
| Ordering | Replaying a frozen event history reproduces exact output and event trace | Conflict ID, back-dating violation, mutable approval basis |
| Contract coverage | All material rights and converting-security fields have executed source + version + reviewer | Missing cap type, conversion priority, participation, anti-dilution or side letter |
| Simulation segregation | Hypothetical scenarios never alter approved ledger; authorizations are checked at commit | No signed approval, digest mismatch, stale ledger version |
| Privacy | Tenant- and role-scoped access, export/download logging, encryption and minimization are verified with tests | Cross-tenant disclosure, unlogged bulk export, unapproved AI transfer |
| Reporting | As-of date, exact units, denominator label, uncertainty/unsupported status and provenance shown | Unlabeled “ownership” or unsupported-complete claim |
| Evidence | Predeclared GF-M34 protocol, recorded version/digests, bounded CI suite, admitted receipts and exact replay | Missing evidence/registry activation; no claim of complete-workload proof |

Document acceptable rounding at the boundary: money in native minor units; legal shares in a declared authorized precision; percentages exact internally and e.g. four decimal places for display, with **reported residual** rather than forcing the last holder to make the rounded total read 100%. “Unresolved” and “not evaluated” are legitimate outcomes.

### Adversarial edge cases

Two convertible caps with circular denominators; down round where new-money price beats SAFE cap; discount plus cap with MFN update; pre-/post-money pool including promised grants; reverse split yielding partial units; cashless warrant exercise; class seniority ties; pro-rata exercised by one of several investors; interest with irregular accrual basis; changes to FX unit; same instrument converted twice; unauthorized preferred issuance; 83(b) reminder computed from grant rather than transfer date; UK EMI rules crossing 2024 and proposed 2027 dates; stale approval after concurrent edit; hostile cross-tenant read.

### Research-to-product milestones

**P0: semantics and evidence.** Freeze denominator definitions, security schema, document authority hierarchy and conversion-policy registry. Add independent golden vectors and turn incomplete terms into machine-readable blocking codes.

**P1: supported exact cap table.** Integrate the existing whole-share engine with tenant/project-scoped API persistence, authenticated approval, immutable source linkage, proper access logs and isolated scenario versioning. Publish only the supported single-common-class capability, still not a universal cap-table ledger.

**P2: financing and instrument rights.** Add licensed/approved instrument terms and multi-class preferred shares; integrate GF-M36 for conversion with a neutral issuance/cash bridge and GF-M35 for waterfalls; add full round allocation, option-pool target solve and pro-rata/cashless exercises.

**P3: operational and legal readiness.** Counsel-reviewed legal entity/jurisdiction templates; 83(b), Rule 701, UK SH01 and EMI dated workflow prompts; import/diligence reconciliation and authorized export; accessibility and security tests; versioned evidence and release-approval gates.

**P4: validated generative assistance.** Source-grounded clause extraction and scenario explanations with human review and no autonomous share issuance, filing or investment recommendations. Evaluate hallucination rate, clause-citation accuracy and abstention on missing terms **separately** from deterministic financial correctness.

Integration owners should coordinate with [project capability/activation rules](model-capabilities.md) and the existing GF-M34 numeric handoffs. A valid partial component is not full catalogue activation.

## 8. Evidence and primary-source register

Reviewed on **2026-12-07**. Prioritize executed company agreements and law effective for the event date over generic guides. Source content can change, so pin retrieval/edition/version for production implementation and have counsel interpret operative terms. Link date is not a guarantee that a standard or law is current for a future event.

| Ref | Source | Why it matters |
|---|---|---|
| S1 | [Y Combinator, SAFE and official forms](https://www.ycombinator.com/safe); [SAFE conversion calculator](https://www.ycombinator.com/safe/calculator) | Post-money SAFE structure, multiple SAFEs, option-pool inclusion/exclusion, price-versus-cap conversions |
| S2 | [Y Combinator, Post-Money SAFE User Guide v1.1](https://www.ycombinator.com/assets/ycdc/Primer%20for%20post-money%20safe%20v1.1-2af8129e12effd9638eeab383b7309142c8f415e5cdb0bc210d573f779177a1c.pdf), especially pp. 1, 12–13, 19–26 | Definitions of company/liquidity capitalization and worked conversion/financing cases |
| S3 | [NVCA model legal documents](https://nvca.org/model-legal-documents/), financing documents updated **Nov 2026** | Preferred, charter, investor rights, voting, ROFR/co-sale and financing contract design |
| S4 | [Delaware Code, Title 8, Chapter 1, Subchapter V](https://www.delcode.delaware.gov/title8/c001/sc05/index.html), §§151, 152, 155, 157 | Rights, board-authorized issuance, fractional shares, stock options |
| S5 | [SEC, Employee Benefit Plans—Rule 701](https://www.sec.gov/resources-small-businesses/exempt-offerings/employee-benefit-plans-rule-701-0), reviewed **Mar 2026** | US private-issuer compensatory securities exemption and disclosure conditions |
| S6 | [IRS Form 15620, §83(b) election](https://www.irs.gov/pub/irs-pdf/f15620.pdf), revision **Apr 2025**, instructions p. 2 | Filing trigger and 30-day window for qualifying restricted property transfers |
| S7 | [26 CFR §1.409A-1](https://www.govinfo.gov/content/pkg/CFR-2025-title26-vol6/xhtml/CFR-2025-title26-vol6-sec1-409A-1.html), 2025 codification | Certain stock-right/fair-value valuation conditions; not a cap-table-generated certificate |
| S8 | [Companies House, Life of a company: event-driven filings](https://www.gov.uk/government/publications/life-of-a-company-event-driven-filings/life-of-a-company-part-2-event-driven-filings), updated **Feb 2026**, §7.9 | SH01 return of allotment and statement of capital |
| S9 | [HMRC, EMI option notification](https://www.gov.uk/guidance/submit-an-enterprise-management-incentives-emi-notification); [EMI manual](https://www.gov.uk/hmrc-internal-manuals/employee-tax-advantaged-share-scheme-user-manual/etassum50100), updated **Jul 2026** | 92-day historical versus 6 July after tax-year grant notification rules |
| S10 | [HMRC, proposed removal of separate EMI notification](https://www.gov.uk/government/publications/enterprise-management-incentives-emi-simplification-of-the-process-to-grant-options/enterprise-management-incentives-emi-removal-of-the-requirement-to-submit-a-notification-of-a-grant-of-options), updated **Oct 2026** | **Future/proposed** change for grants from Apr 2027; do not misapply to 2026 |
| S11 | [GOV.UK, 2026 PSC statutory guidance](https://www.gov.uk/government/publications/people-with-significant-control-2026-company-statutory-guidance/statutory-guidance-on-the-meaning-of-significant-influence-or-control-over-companies-in-the-context-of-the-register-of-people-with-significant-contr) | Voting/control differs from cash-flow ownership |
| S12 | [IFRS Foundation, IFRS 2 Share-based Payment](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-2-share-based-payment/) | Accounting data boundary: equity- and cash-settled awards |
| S13 | [EU General Data Protection Regulation, Art. 5](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/) | Data minimization, accuracy, confidentiality and retention principles |
| S14 | [Carta, cap-table product capability overview](https://carta.com/equity-management/cap-table/); [equity management plans](https://carta.com/plans/equity-management/) | Competitor capability benchmark only, not legal or numerical authority |
| S15 | [NIST SP 800-92, Guide to Computer Security Log Management](https://csrc.nist.gov/pubs/sp/800/92/final) | Technical audit logging practices, not proof of legal stock title |

### Assumptions, exclusions and limitations

All monetary and ownership examples in this research are **fictional, deterministic** worked examples, with no forecast, no investment recommendation and no assurance of legal compliance. They cannot validate the current GeFi production UI or unimplemented preferred rights. Statutory descriptions are snapshots and require local counsel confirmation. The current GF-M34 proof status is unsupported for the complete workload, not “cryptographically verified.” Do not infer precision from the number of digits printed: exact calculations still depend entirely on authorized event and contract data.
