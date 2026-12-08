---
title: "Spin-off model — economics, execution and evidence"
type: Research
topic: Corporate finance
date: 2026-12-08
slug: spin-off-model-evidence
lead: "A research guide to the parent / SpinCo perimeter, standalone economics, allocation policy, separation costs, capital structure, shareholder distribution and the limits of value-creation evidence."
---

**Research note · 8 December 2026**  
**Related model:** [Spin-Off Model](/explore/models/spin-off-model) · **Experiment:** GF-M25 · **Definition:** `model-spin-off-model`

> **Research status.** This note is a financial-modelling and diligence framework, not a transaction recommendation, tax opinion, accounting opinion or legal opinion. The current GF-M25 numerical slice is deliberately narrower than a full spin-off transaction model. Its registered synthetic arithmetic experiment passed, but the model's catalogue availability remains `planned`, its per-call experiment status remains `not_run`, and complete-workload proof is unsupported. No real-world predictive accuracy, market-data validation, tax-free qualification or transaction approval is claimed here.

## What a spin-off is — and what it is not

A conventional spin-off occurs when a parent distributes shares in a subsidiary to its existing shareholders, usually pro rata, so that the subsidiary becomes an independent company. The parent is commonly referred to as **RemainCo** and the separated company as **SpinCo**. The shareholder receives shares rather than cash sale proceeds. The SEC's [Investor.gov explanation](https://www.investor.gov/introduction-investing/investing-basics/glossary/spin-offs) describes the distribution and notes that the applicable shareholder-approval, registration and disclosure requirements depend on the circumstances.

This should not be confused with adjacent transaction forms:

- **Trade sale:** the parent sells a business to a buyer, usually for cash, securities or other consideration.
- **Carve-out:** a business is separated for financial reporting, diligence or eventual disposal; it may remain inside the group pending a later sale or distribution.
- **Split-off:** shareholders exchange parent shares for shares in the subsidiary, rather than simply receiving subsidiary shares while retaining their parent shares.
- **Split-up:** the parent distributes interests in more than one successor and may cease to exist.
- **Asset transfer or internal reorganisation:** assets or legal entities move within a group without necessarily producing a shareholder-level distribution.

The legal form matters. It changes who receives value, whether parent shares are surrendered, which liabilities remain, what consents are required, what securities documents are needed and which tax rules may apply. A model should make the transaction form an explicit, versioned assumption rather than infer it from the word “separation”.

## The economic question: two independent companies versus one combined company

The starting point is not an arbitrary allocation of the parent's overhead. It is a reconciled view of the combined business followed by a transparent bridge to the two independent operating models.

At minimum, the analysis should show:

1. **Combined historical baseline:** reported group or segment revenue, direct costs, shared service pools, assets, liabilities, cash flow and intercompany balances for a clearly stated period.
2. **RemainCo perimeter:** what stays with the parent, including the assets, employees, contracts, systems, cash, debt, guarantees, contingencies and ongoing services required to operate.
3. **SpinCo perimeter:** what transfers, including the same categories and any assets or services that SpinCo must source independently.
4. **Standalone forecast:** the cost, investment, working-capital and financing needs of each entity once the transitional arrangements have ended.
5. **Distribution and valuation bridge:** how the separated equity is distributed and how the combined shareholder value compares with the pre-transaction parent value under explicitly stated assumptions.

A business unit's historical segment results are not automatically the same as standalone results. Group accounts often omit costs that the unit did not incur directly, include allocations that are not incremental cash costs, or reflect central purchasing and technology economics that will change after separation. The analysis should preserve distinct labels for **reported**, **allocated**, **pro forma** and **forecast** values. They should never be blended into one unexplained “standalone EBITDA”.

## Cost architecture: avoid the stranded-cost trap

The practical model should maintain separate schedules for at least five categories:

| Cost category | What it captures | Modelling treatment |
|---|---|---|
| Allocated shared costs | Historical share of services such as finance, HR, facilities, cyber, procurement, data centres and executive functions | Show the allocation basis and version; do not assume this amount is the future cash cost |
| Stranded costs | Parent costs that remain after SpinCo leaves but are no longer supported by the former revenue, scale or usage base | Keep as a RemainCo cost until a specific mitigation, removal or redeployment action is dated and evidenced |
| SpinCo standalone run-rate | New or expanded capabilities SpinCo must operate itself | Model by function, capacity, vendor, employee and service-level requirement |
| One-time separation costs | Legal-entity work, systems disentanglement, migration, advisory, severance, rebranding, facilities and other costs to achieve separation | Date by workstream and responsible entity; do not mix with recurring run-rate costs |
| TSA and transition costs | Services supplied by one entity to the other during a defined transition period | Model contract, provider, recipient, pricing, start/end dates, service scope, extensions and exit criteria |

This taxonomy is consistent with practitioner guidance. PwC's [Guide to Successful Spin-offs](https://www.pwc.com/us/en/services/consulting/deals/assets/pwc-guide-to-successful-spin-offs.pdf) separates one-time costs, stranded costs, transition-services costs, dis-synergies and ongoing run-rate costs. It also stresses that an allocation based on a unit's revenue share can misstate costs when the cost driver is different. The guide describes separation as a complex process that may take six months to more than a year, which makes dated milestones and scenario-based delay assumptions important.

BCG's [research on separation costs](https://www.bcg.com/publications/2021/beware-of-separation-costs-compromise-value-creation) reports a wide distribution in its sample of more than 50 divestitures. The figures are contextual benchmarks, not a parameter to hard-code into every transaction: industry, scale, systems entanglement, legal-entity count and deal perimeter change the cost base materially.

### Allocate pools using a driver, then challenge the driver

Revenue, headcount and usage are useful allocation bases, but none is universally correct.

- Revenue can be a reasonable proxy for selected corporate functions, but it is often a poor proxy for IT infrastructure, transaction processing, regulatory reporting or facilities.
- Headcount may be useful for employee services, but it does not necessarily measure the effort required to support contractors, complex payrolls or regulated operations.
- Usage can be closer to the underlying economics for cloud, data, procurement and operational services, but it needs reliable usage data and a defined measurement period.

For every pool, record its owner, historical total, inclusion boundary, cost centre, driver, driver values by entity, allocation formula, exclusions, allocation date, source and methodology version. Separate directly attributable costs from allocations; direct assignment should take precedence where evidence supports it. Preserve alternative allocation cases so reviewers can see how the result changes.

The core control is conservation: each eligible historical pool is allocated exactly once, and the allocations reconcile to the original pool. A balancing plug is not an acceptable substitute for an unexplained or missing pool.

### Stranded cost is not a second charge

A stranded-cost estimate should identify the portion of retained parent cost that is no longer supported by the separated business. It is a tagged subset of RemainCo cost, not an additional expense stacked on top of the same parent cost line. If a pool is partly removed, partly retained and partly transferred, each portion should have a distinct treatment and a named action owner.

The mitigation plan should distinguish:
- removable spend with an approved exit date;
- avoidable spend that depends on a vendor, property or workforce decision;
- reusable capacity that can be redeployed but is not an immediate cash saving;
- fixed commitments that remain until expiry or renegotiation; and
- one-off costs required to realise the saving.

A forecast should not turn a planned mitigation into a saving until its dependencies, approval, cost to achieve and timing are explicit.

### TSA economics require a calendar, not a single line

A transition services agreement (TSA) is a temporary service arrangement intended to maintain operating continuity while SpinCo or RemainCo establishes its own capability. The model should include service-specific prices, minimum commitments, volume assumptions, service levels, escalation clauses, provider and recipient, renewal rights, exit tests and any extension or stranded-service consequences.

For each service, a dated overlap calculation should identify the actual service days in each forecast period. Parent receipt and SpinCo payment should reconcile and cancel on a combined basis. The model must not treat a TSA payment as new group revenue or as value creation. A TSA extension should move the exit date and change the relevant standalone and provider costs; it should not silently create cash or capacity.

## The financial statements and the perimeter

The present GF-M25 kernel is a narrow operating-cash producer, not a full set of pro forma financial statements. A complete transaction analysis needs additional models and reviewed source data for:

**Income statement.** Revenue, direct costs, allocations, standalone expenses, one-time costs, TSA charges, dis-synergies, depreciation, financing costs, taxes and non-controlling interests.

**Balance sheet.** Transferred and retained cash, receivables, inventory, property, plant and equipment, leases, intangibles, goodwill, provisions, pensions, deferred tax, trade payables, debt, guarantees, litigation and contingent liabilities.

**Cash flow.** Opening cash, operating cash, capex, working-capital movements, separation payments, financing flows, TSA settlement, restricted cash and closing cash. Cash deficits must be retained as funding gaps, not hidden by manufacturing financing.

**Intercompany and perimeter.** Intercompany receivables/payables, guarantees, shared contracts, IP rights, licenses, employee arrangements and tax attributes require explicit ownership and elimination rules. Aggregate balance does not prove that the correct source line was mapped to the correct legal entity. The source-to-perimeter mapping requires independent diligence and sign-off.

**Working capital and capital expenditure.** Model seasonality, collections, inventory, supplier terms, stranded commitments, maintenance and growth capex, deferred investment and transitional service dependencies. A business that appears EBITDA-positive can still require substantial standalone liquidity.

### Required reconciliation controls

At a minimum, an implementation should independently recompute:

- historical reported revenue and cost from direct entity lines plus shared pools;
- each pool allocation and its exact remainder treatment;
- entity-level forecast pool outcomes, including retained, transferred and eliminated portions;
- the two-entity combined operating-cash bridge back to the unseparated base plus documented adjustments;
- opening-to-closing cash for each entity;
- balance-sheet assets = liabilities + equity for each pro forma entity;
- debt and cash transferred or retained, plus intercompany elimination;
- shareholder entitlement and shares distributed under the chosen distribution ratio; and
- distribution-date and share-register totals, including fractional-share or cash-in-lieu treatment where relevant.

A correct total with the wrong legal-entity or line-item mapping is still a wrong transaction model. Store the source mapping, evidence and reviewer approval.

## Capital structure and debt allocation

Debt cannot be allocated solely as a percentage of revenue or EBITDA. The proposed perimeter must be tested against the debt documents and the standalone funding requirements of both entities.

The financing workstream should cover:
- debt retained by RemainCo and debt assumed, refinanced or newly raised by SpinCo;
- permitted guarantees, security packages, liens, restricted subsidiaries and release conditions;
- covenant calculations before and after separation, including leverage, interest coverage, liquidity and minimum-cash requirements;
- maturities, amortisation, interest-rate exposure, refinancing risk, ratings and access to capital markets;
- pension, lease, environmental and other debt-like obligations; and
- intercompany loans, cash pooling, cash-pool termination and trapped or restricted cash.

The model should show sources and uses, the closing debt schedule, interest expense by period, repayment capacity, covenant headroom and downside liquidity. Include a funding-gap state when sources are insufficient. Do not treat a proposed financing plan, lender consent or rating outcome as obtained until documented.

## Shareholder distribution and value bridge

The distribution schedule should identify the parent shares outstanding at the relevant record and distribution dates, the distribution ratio, shares issued by SpinCo, fractional entitlements, withholding or cash-in-lieu policies, classes of securities, restrictions, depositary arrangements and any due-bill mechanics.

The US SEC's [Investor.gov guide to ex-dividend dates](https://www.investor.gov/introduction-investing/investing-basics/glossary/ex-dividend-dates-when-are-you-entitled-stock-and) notes that a subsidiary-share distribution can use a different ex-date convention from an ordinary cash dividend. A sale before the applicable ex-date may carry an obligation to deliver the distributed shares through a due bill. For a live transaction, the operative exchange, broker and corporate-action notices must be checked; a generic date formula is not enough.

A robust valuation view should compare like with like:

- pre-transaction parent **equity value** at a stated reference date;
- post-separation RemainCo equity value;
- SpinCo equity value distributed to shareholders;
- debt, cash, pension, lease, minority interest and other equity-bridge items in each entity;
- separation, one-time, TSA, stranded-cost and dis-synergy effects; and
- any value that is conditional on later milestones rather than achieved at distribution.

Enterprise value must not be added directly to equity value. Use explicit EV-to-equity bridges for both businesses and avoid double-counting the value of distributed SpinCo shares in RemainCo. A comparison of post-separation combined value with the pre-separation parent is useful as a scenario analysis, not a guaranteed “value unlocked” output. Where a market-price event study is shown, make it separate from intrinsic valuation and label it as an observed market response, not causal proof.

## Execution timeline and governance

A practical separation plan is a dependency network, not just a number of months. It should have workstreams, named owners, gates, status, source evidence, predecessor dependencies and a critical-path view. Typical workstreams include:

1. strategic perimeter and board decision;
2. legal-entity structure, asset transfer, contract and regulatory consents;
3. audited historical carve-out or segment information and pro forma disclosure;
4. tax structuring, tax attributes and tax sharing arrangements;
5. debt allocation, financing, ratings, guarantees and lender consents;
6. people, pensions, works councils and employment transfers;
7. technology, data, cybersecurity, software licences and vendor separation;
8. SpinCo governance, management, controls, policies, insurance and support functions;
9. shareholder disclosure, distribution mechanics and market readiness; and
10. Day-1 readiness, TSA exit plan and post-separation stabilisation.

The model page's Finance / Legal / Tax sign-off concept is appropriate but should be operationalised as separate gates. A financial model owner should not certify legal perimeter, tax qualification or securities compliance. Each sign-off should be tied to the exact input snapshot, model version, assumptions, issue list and approval record. A changed perimeter or transaction date should invalidate any dependent approval.

## Tax, securities and accounting are jurisdiction-specific

### United States

Internal Revenue Code Section 355 can permit a qualifying distribution of controlled-corporation shares without recognition of gain or loss, but qualification depends on numerous statutory and regulatory requirements and the facts of the transaction. It is not a checkbox in a spreadsheet. Specialist tax counsel should assess the distributing and controlled corporations, business purpose, device prohibition, active trade or business, ownership, control, acquisitions, distributions, liabilities and relevant anti-abuse rules.

**Current-law watch:** IRS Internal Revenue Bulletin 2026-47 records a partial withdrawal, effective 21 October 2026, of parts of the 2016 proposed regulations concerning the device prohibition and active-trade-or-business requirement. The withdrawn portions included the proposed per-se device test and the proposed minimum active-business anti-abuse rule. The IRS states that this withdrawal does not displace other statutory, regulatory or judicial doctrines and that it continues to study the issues. Do not treat the withdrawn proposals as current final requirements or assume the rest of Section 355 is relaxed. See the [2026-47 Bulletin](https://www.irs.gov/irb/2026-47_IRB) and obtain transaction-specific advice.

The securities workstream should determine whether registration or an exemption is available, which information statement or registration document is required, whether shareholder approval is needed and what stock-exchange, state-law and ongoing reporting requirements apply. The [SEC's spin-off overview](https://www.investor.gov/introduction-investing/investing-basics/glossary/spin-offs) explains that the SEC's review, where applicable, concerns disclosure compliance; it is not an endorsement of the transaction or its investment merits.

### United Kingdom and European Union

The model's advertised UK and EU jurisdictions should not imply a single tax or securities regime. UK demerger provisions, EU member-state tax rules, withholding, transfer taxes, employee-transfer requirements, merger-control/sector regulation and listing rules can differ by entity domicile, shareholder base, asset location and transaction form. EU company law and securities rules are not a single substitute for local legal analysis. The model should require an explicitly selected jurisdictional rule pack and a source/date for each approval, tax treatment and disclosure assumption.

### Accounting

Support separate US GAAP and IFRS policies rather than a single generic “spin-off accounting” toggle. Under IFRS, [IFRS 5](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-5-non-current-assets-held-for-sale-and-discontinued-operations/) specifies criteria for held-for-sale classification and discontinued-operation presentation. A spin-off does not automatically meet those criteria merely because a business is being separated. Classification, measurement, discontinued-operation disclosure, carve-out financial statements, pro forma presentation, tax accounting and consolidation/deconsolidation should be determined by the applicable accounting policy and the facts.

## What the empirical evidence says about value creation

The research does not support a universal positive spin-off premium.

- **Meta-analysis (26 event studies).** Veld and Veld-Merkoulova's 2009 review reports a mean announcement-window abnormal return of 3.02% across 26 earlier event studies. It finds stronger announcement effects for larger separations, tax/regulatory-friendly structures and improved industrial focus. Its review of long-run work says early outperformance is not retained in later studies using more refined statistical tests. This is useful context, but much of the underlying sample predates the current market and regulatory environment. [Paper, International Journal of Management Reviews (2009)](https://doi.org/10.1111/j.1468-2370.2008.00243.x).
- **Classic US sample.** Hite and Owers (1983) studied 123 voluntary spin-offs by 116 firms from 1963–1981. They report a 7.0% abnormal return over a long event period from 50 days before announcement through completion, with positive gains in cases aimed at facilitating mergers or separating diverse businesses, and negative returns when firms responded to legal or regulatory difficulties. This is an old US sample and a long event window, not a current expected return. [Journal of Financial Economics (1983)](https://doi.org/10.1016/0304-405X(83)90042-9).
- **Telecommunications, 20 countries.** Fauzi and Anas (published 11 June 2024) examine 50 telecommunications spin-off events across 20 countries. They report mixed abnormal returns, a majority of negative event-level average abnormal returns and a negative cumulative average abnormal return in the 20 trading days after announcement. The sector and event window narrow generalisation. [JEFAS (2024)](https://doi.org/10.32996/jefas.2024.6.3.12).
- **India, 2000–2023.** Nazir and Chisti (first published online 4 March 2025) analyse 163 BSE spin-off announcements and report positive cumulative abnormal returns of 3.32% around the announcement window using a market model. This is a market- and method-specific event study, not a universal global forecast. [SAGE (2025)](https://doi.org/10.1177/09721509251321613).
- **Large multi-country study.** A 2026 Borsa Istanbul Review study examines 1,032 completed spin-offs, 921 parent companies and 1,101 new entities across 47 countries; it reports that parent market-capitalisation and transaction value significantly influence return measures and argues that transaction size should fit the parent business model. Its sample covers announcements between March 2001 and June 2020, so “2026” is the publication year, not the event period. [Borsa Istanbul Review (July 2026)](https://doi.org/10.1016/j.bir.2026.100836).

These studies differ in market, sector, period, definition of an event, benchmark model, event window and sample-selection rules. Announcement returns do not prove that the transaction caused long-term operating improvement, nor do they measure the economic value received by each shareholder after costs and taxes. A credible empirical programme would separately analyse announcement returns, completion effects, long-run buy-and-hold abnormal returns and operating outcomes, with matched controls and explicit treatment of failed or delayed transactions. GeFi should not embed a positive abnormal-return assumption or present these published estimates as the Spin-Off Model's own performance.

## GeFi model scope and evidence: what exists today

The model is catalogued as a medium-risk, Beta M&A model with a Pro price of $199/month and an initial demo covering SpinCo revenue, shared-service cost, allocation method and separation timeline. Its page describes pro forma statements, stranded costs and Finance / Legal / Tax sign-off.

The existing numerical implementation is materially narrower:

- The `spin_off.spin_off` producer is version `spin-off-1.0.0` (GF-M25 / issue #138).
- It accepts explicit currency and minor units, one historical period, up to 100 shared-cost pools and up to 120 dated standalone periods.
- Historical reported revenue and costs must reconcile to parent and SpinCo direct lines plus shared pools. Each pool is allocated with a specified revenue, headcount or usage driver using deterministic largest-remainder posting.
- Each forecast period explicitly supplies outcomes for every pool: parent cost, SpinCo cost and eliminated cost must equal the unseparated pool amount. Parent stranded cost is a subset of parent cost, not a second charge.
- SpinCo new costs and each entity's one-time costs are separately stated. Dated TSA fees are prorated over actual overlap days, rounded half-even, and the parent receipt cancels the SpinCo payment on a combined basis.
- The producer preserves cash deficits as funding gaps rather than manufacturing financing. The scope is an explicitly narrow operating-cash basis, not complete accrual financial statements.

The independent worked example uses synthetic minor-unit values: parent / SpinCo historical revenue 600 / 400, direct cost 300 / 200 and a shared pool 100. Revenue allocation gives 60 / 40. The forecast assumes parent / SpinCo / eliminated pool outcomes of 70 / 20 / 10, parent stranded cost of 10, SpinCo new cost 30, one-time costs of 5 / 15 and a TSA fee of 20. Hand reconciliation yields parent operating cash 245 and SpinCo operating cash 115; combined cash 360 equals the unseparated base 400 less documented net separation adjustment 40. These are illustrative synthetic minor units, not USD 245 or USD 115 and not operating results of any issuer. [Worked input and independent expected output](../platform/docs/financial/examples/spin-off-worked-example.json).

### Registered experiment: passed arithmetic checks, not a full transaction validation

GF-M25's registered protocol is a deterministic synthetic reference study frozen on 4 December 2026. It has six hand-constructed cases and a declared perturbation grid; nothing is fitted, no real market or customer data is included and the train/validation populations are empty. The experiment's registered invariants passed: 24 reference checks; zero historical allocation residual across nine observations; zero acceptance of unreconciled inputs across 11 executions; zero two-entity reconciliation residual across nine observations; zero cash-rollforward residual across nine observations; and zero re-execution mismatches across 11 executions.

Descriptive observations in that constructed population include a maximum cash deficit of 155 minor units, stranded-cost exposure of 10 minor units, a separation-delay sensitivity of -15 minor units and a 42 minor-unit spread across allocation bases. They are outputs of the synthetic cases, not performance statistics or general benchmarks.

The code returns `experimentStatus: not_run` and `assurance: unsupported_complete_workload`; `requestedAssurance: proof_required` is blocked. The evidence documentation says the experiment has an admitted passing result while catalogue availability remains `planned`. Those statements describe distinct layers: the retained local synthetic arithmetic experiment passed, while a production release/availability decision and full-workload proof have not been made. See [Session 03 model evidence](../platform/docs/financial/session03-model-evidence.md), [registered experiments](../platform/evaluation/GFM-EXPERIMENTS-S03.md), [GF-M25 protocol](../platform/evaluation/gfm_protocols/GF-M25.json) and [spin-off handoff](../platform/services/quant-engine/SPIN-OFF-HANDOFF.md).

### Remaining model acceptance gaps

The repository's own separation contract identifies further work: transferred balance-sheet and debt perimeter, distribution ownership, accrual statements, and tax/legal/finance approvals. It also notes that broader statements and debt allocation were part of the original issue's requested scope. The current output must therefore not be described as a complete transaction model or a pro forma balance sheet.

Priority extensions for a full model are:

1. **Perimeter and ownership:** versioned asset/liability/contract/employee/guarantee mapping; share classes, distribution ratio, record/ex dates, fractional entitlements and ownership reconciliation.
2. **Debt and funding:** transferred/retained debt, security and covenant constraints, lender consents, interest schedules, ratings and liquidity headroom; never infer debt allocation from revenue.
3. **Accrual statements:** linked income statements, balance sheets and cash flows for both entities, including capex, depreciation, working capital, leases, pension, deferred tax and intercompany eliminations.
4. **Valuation:** standalone DCF and trading/transaction comparables, EV-to-equity bridges, distribution value and sensitivities to cost, timing, debt, discount rates and multiples.
5. **Governance and approval:** source-backed, timestamped Finance / Legal / Tax workpapers, independent source-to-perimeter review, board and lender gates, and jurisdiction-specific securities/disclosure checks.
6. **Evidence and availability:** authorized production inputs, model registry activation, runtime/UI integration, retained run receipts and permissioned historical transaction datasets before making any predictive or decision-support claims.

## Recommended research and validation plan

A useful next empirical release should be split into separate studies, not one composite “spin-off accuracy” score:

**A. Deterministic financial-conformance suite.** Retain exact independent hand checks for historical allocations, two-entity pool conservation, TSA timing, cash roll-forward, funding deficits, balance-sheet integrity, debt transfer and share-distribution entitlements. Register the protocol before each measurement and keep unavailable/unsupported fields null rather than zero.

**B. Completed-transaction dataset.** Assemble rights-cleared source data for announced and completed spin-offs: announcement and completion dates, legal perimeter, distribution ratio, market prices, index/factor benchmarks, financial statements, debt, separation costs, TSA terms and operating outcomes. Preserve original publication dates and restated-vintage history. Separate cancelled, delayed and completed transactions to avoid survivorship and completion-selection bias.

**C. Event-study design.** Pre-register event windows, the expected-return model, market/industry factor set, leakage window, confounding-event rules, sample exclusions and treatment of overlapping announcements. Report number of usable cases, abnormal returns by event window, confidence intervals and cross-sectional heterogeneity. Do not turn an average announcement return into a transaction-specific value assumption.

**D. Operating-outcome design.** Compare RemainCo and SpinCo operating margin, return on assets, cash conversion, capex, productivity, working capital and investment over one-, two- and three-year windows. Use matched firms or carefully designed difference-in-differences where identification assumptions can be defended. Control for industry, pre-deal trend, firm size, business mix, macro regime and separation complexity. Report attrition and missingness; do not claim causation from a simple before/after comparison.

**E. Deployment gates.** Require the exact model and data version to be pinned, each jurisdictional rule pack reviewed, source permissions recorded, every accounting relationship reconciled, approval gates captured and UI states aligned with the actual availability and proof status. Human Finance / Legal / Tax review remains mandatory for transaction-specific conclusions.

## References and further reading

1. [SEC Investor.gov — Spin-Offs](https://www.investor.gov/introduction-investing/investing-basics/glossary/spin-offs): definition, distribution, approval and securities disclosure overview.
2. [SEC Investor.gov — Ex-Dividend Dates](https://www.investor.gov/introduction-investing/investing-basics/glossary/ex-dividend-dates-when-are-you-entitled-stock-and): record dates, ex-dates and due bills for subsidiary-share distributions.
3. [Internal Revenue Service — Internal Revenue Bulletin 2026-47](https://www.irs.gov/irb/2026-47_IRB): partial withdrawal of specified 2016 proposed Section 355 regulations, effective 21 October 2026.
4. [IFRS Foundation — IFRS 5](https://www.ifrs.org/issued-standards/list-of-standards/ifrs-5-non-current-assets-held-for-sale-and-discontinued-operations/): held-for-sale and discontinued-operations requirements.
5. [PwC — Guide to Successful Spin-offs](https://www.pwc.com/us/en/services/consulting/deals/assets/pwc-guide-to-successful-spin-offs.pdf): cost taxonomy, transition planning and operating separation.
6. [BCG — Don’t Let Carve-Out Costs Compromise Value Creation](https://www.bcg.com/publications/2021/beware-of-separation-costs-compromise-value-creation): separation-cost sample and complexity drivers.
7. Veld, C. & Veld-Merkoulova, Y. (2009), [“Value creation through spin-offs: A review of the empirical evidence”](https://doi.org/10.1111/j.1468-2370.2008.00243.x), *International Journal of Management Reviews*, 11(4), 407–420.
8. Hite, G.L. & Owers, J.E. (1983), [“Security price reactions around corporate spin-off announcements”](https://doi.org/10.1016/0304-405X(83)90042-9), *Journal of Financial Economics*, 12(4), 409–436.
9. Fauzi, H. & Anas, E.P. (2024), [“The Impact of Spin-Off Announcement Toward Stock Performance: Evidence from Global Telecommunication Companies”](https://doi.org/10.32996/jefas.2024.6.3.12), *Journal of Economics, Finance and Accounting Studies*, 6(3), 153–166.
10. Nazir, S. & Chisti, K.A. (2025), [“Corporate Spin-offs and the Wealth of Shareholders: Evidence from India”](https://doi.org/10.1177/09721509251321613), first published online 4 March 2025.
11. (2026), [“Do spin-offs signal an effective restructuring strategy to shareholders? A global study on the short- and long-term performance of parent companies”](https://doi.org/10.1016/j.bir.2026.100836), *Borsa Istanbul Review*, 26(4), 100836.

The standard for a credible spin-off model is not an attractive “value unlocked” chart. It is a defensible perimeter, two independently viable entities, explicit costs and financing, a reconciled shareholder distribution, dated execution dependencies and evidence whose limitations remain visible.
