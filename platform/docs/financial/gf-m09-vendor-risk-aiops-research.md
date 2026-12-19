# GF-M09 — Vendor Risk AIOps: research, mathematical specification and validation plan

**Research date:** 7 December 2026  
**Status:** Research and design specification; not a production model, not a validated predictive model, not a conformity assessment.  
**Catalogue:** [Vendor Risk AIOps](https://gefi.io/explore/models/vendor-risk-aiops) · [Issue #122](https://github.com/GenerativeFinance/gefi/issues/122)  
**Related experiments:** GF-M09. No empirical GF-M09 acceptance result is asserted by this document.

## Executive finding

Third-party risk in financial institutions is an **arrangement and dependency problem**, not merely a ranking of supplier companies. A vendor may be financially strong yet indispensable to a payments process, while two nominally independent vendors may share a cloud region or fourth-party provider. A useful GeFi system must distinguish:

1. **Inherent risk:** characteristics of the service and information processed, including criticality, cyber attack surface, jurisdiction, regulatory obligations and exit complexity.
2. **Control evidence:** what has actually been observed about financial condition, cyber control effectiveness, resilience, incidents and contractual protections; with validity periods, provenance and gaps.
3. **Exposure:** how a specific financial entity depends on the provider, services, contractual arrangements and nth-party chain.
4. **Prospective risk:** a *validated* probability or hazard for a precisely defined future event and horizon, where labelled, permitted historical data exist.
5. **Decision and workflow:** recommendation, review, remediation, reassessment, approval, contingency or exit, with a named accountable human.

A composite from arbitrary input scores is useful as an explainable **rules-based triage index**, not as a probability of vendor failure or evidence of legal compliance. GeFi should show component scores, coverage, interval/bounds, dependencies, source freshness and decision rationale **before** it shows any headline number. The existing deterministic Python slices provide a credible conformance baseline but do not demonstrate operational forecasting skill or a running public service.

### Proposed delivery boundary

The first publishable research capability is an **evidence-linked review recommendation and stress-test specification**: a versioned rule engine, a dependency-graph impact calculator, human-reviewed entity linking, and tightly grounded extraction of contract terms. Predictive vendor disruption or insolvency modelling and generated narratives must remain labelled experimental until independently evaluated. Human owners retain procurement, compliance, contract and termination decisions.

The public site currently says “Research specification / Not runnable / Not evaluated”. This is the correct availability state. The old Jekyll source in _models/vendor-risk-aiops.md includes an illustrative “Alert precision 0.86” but no evaluative source: **do not present 0.86 as measured predictive performance**.

## 1. Scope, taxonomy and target users

**Users:** bank/vendor risk and operational-resilience officers, procurement, information security, contract/legal teams, model risk, audit, and board reporting. Tenant- and role-specific access is necessary; no cross-tenant supplier or incident sharing without explicit rights.

**Objects:** legal entity; corporate group; vendor; business arrangement/contract; ICT or non-ICT service; internal business process; important business service; geography and data location; subcontractor and fourth/nth party; piece of evidence; incident; issue; control; mitigation; approval; versioned assessment.

Do not assume that “vendor”, “legal entity”, “outsourcing arrangement”, “ICT service” and “critical third-party provider” are interchangeable legal categories. One vendor may serve several contracts; one contract may cover many services; one service may use multiple subprocessors.

**Event taxonomy** (labels need an auditable adjudication manual):

| Event | Operational definition to register | Primary evidence | Outcome timing |
| --- | --- | --- | --- |
| Critical service disruption | Vendor-caused disruption crossing an institution-defined service impact tolerance | Incident management, uptime/SLA and owner confirmation | occurrence, discovery, report, recovery |
| Vendor financial distress | Verified insolvency, missed payment, restructuring or another *specified* event | Legal filings, vetted financial feed, owner records | legal effective date and report date |
| Material cyber event | Adjudicated cyber incident affecting the supplied service, data or institution | Security incident report and impact map | occurrence/discovery/notice |
| Contract/control gap | Missing, expired or ineffective required clause/control; not the same as a realized incident | Signed agreement, amendments, audit reports | effective and reviewed date |
| Concentration shock | Scenario loss of a shared provider, data centre or subprocessor | Versioned dependency graph and stress assumptions | scenario only, not an observed failure |

For supervised entities, “material” and “critical or important function” should follow the entity's applicable rulebook and internal policy, **not** a universal GeFi classifier.

## 2. Regulatory and standards research, with applicability cautions

This is a mapping of design requirements to published authorities, **not legal advice or an automated compliance determination**. Jurisdiction, regulated entity type, contract type and supervisory regime must be recorded per arrangement.

| Source and status as at 7 Dec 2026 | Implications for GF-M09 | Scope caution |
| --- | --- | --- |
| Basel Committee, **Principles for the sound management of third-party risk**, 10 Dec 2025 [R1] | Cover whole third-party lifecycle; board oversight, due diligence, contracting, continuous monitoring, resilience and stressed exit, with nth-party and concentration risk | International supervisory principles; not a substitute for local enforceable rules |
| US Federal Reserve, FDIC and OCC, **Interagency Guidance on Third-Party Relationships**, 6 Jun 2023 [R2] | Risk-tier due diligence, contracts, ongoing monitoring and termination; keep accountability with banking organization | Supervisory guidance, not a universal statutory checklist; replaces older general guidance |
| EU **DORA**, Regulation (EU) 2022/2554, applicable from 17 Jan 2025 [R3], EBA register templates [R4] | Map ICT contracts/services and critical functions; assess substitutability/concentration, subcontracting, resilience, contractual clauses and exit; preserve register-of-information fields | DORA ICT third-party rules depend on entity/service applicability; designation as a critical ICT provider is a distinct oversight mechanism |
| ECB **Guide on outsourcing cloud services**, 16 Jul 2025 [R5] | Evidence for cloud outsourcing controls, monitoring, concentration, contractual exit and responsibility mapping | Guide clarifies supervisory expectations; it does not itself introduce additional legally binding requirements |
| UK PRA **SS2/21** [R6] and FCA outsourcing/operational resilience [R7] | Outsourcing materiality, important-business-service mapping, impact tolerances, cloud resilience, ongoing oversight and stressed exit | PRA November 2024 version is current; a March 2026 update is **future-effective 18 Mar 2027**, not effective in December 2026 |
| UK critical-third-party regime [R8] | Track designated CTPs and cross-firm dependencies without assuming designation means endorsement or compliance | First four cloud/technology providers designated with oversight commencing **13 Jul 2026**; the regime complements firms' existing obligations |
| UAE CBUAE Outsourcing Regulation and Standards for Banks, 2021 [R9] | Include board responsibility, outsourced-activity register, subcontractor concentration, lock-in, continuity and required approval/non-objection workflows | Apply by bank/arrangement; do not stamp another regulated sector as compliant |
| Singapore MAS outsourcing resources / Notice 658 [R10] | Material outsourced relevant services, customer-information considerations, register, due diligence and change monitoring | Bank notice/guidelines effective **11 Dec 2024**; separate non-bank provisions apply |
| Singapore MAS AI Risk Management Guidelines, published **7 Oct 2026** [R11] | Third-party AI inventory, suitability tests, assurance gaps, human oversight, change management | **Future-effective 7 Oct 2027**; distinguish published future guidance from presently effective duties |
| NIST SP 800-161 Rev. 1 update 1 (2024) [R12]; NIST CSF 2.0 GV.SC / SP 1305 [R13] | Cyber supply-chain governance, supplier requirements, provenance, assessments and continuous control monitoring | US voluntary/contractual frameworks unless adopted by specific rule or policy |
| NIST AI RMF / Generative AI Profile [R14] | Bound any AI/LLM components, measure hallucinations and security, document third-party models and human controls | Voluntary cross-sector risk framework, not a certification |
| GDPR processor/subprocessor responsibilities [R15] | Track processor chain, written authorization, data processing terms, audit, deletion/return and transfer constraints | Only when personal-data processing relationship and applicable data-protection rules invoke these duties |

**Key DORA distinction:** an internal multi-tier dependency graph is broader than the **regulatory register of information**. Do not populate a mandatory register simply by exporting every inferred or possible subcontractor. The register must follow the adopted templates and ICT-service scope (see EBA final Q&A [R16]).

**Concentration caution:** substitutability and resilience are not monotonically improved by adding a second provider. Multiple providers can create coordination, migration and security complexity; verify *operationally independent* alternatives and test the failure scenario rather than rewarding supplier count.

## 3. Source and evidence architecture

### Canonical data contract (proposed, not yet a published API)

Every input row should carry:

- tenantId; arrangementId; serviceId; legalEntityId and verified identity basis (e.g., LEI where available);
- sourceId and source type; source terms/rights; source document URI or immutable digest; collection and extraction method;
- **eventAt**, **observedAt**, **availableAt**, **ingestedAt**, **effectiveFrom**, **effectiveUntil**, as relevant. A record may be true for a period but unknown at the assessment cutoff;
- assessor identity and role; approval state; confidence and data quality status; revision/supersession relation;
- reason code and evidence citation for every derived conclusion.

**Point-in-time admissibility:** an observation is admissible at decision time *t* only if its **availableAt ≤ t**, and its applicable validity period includes *t*. Event date alone is insufficient for retrospectively scoring vendor failures; late reporting creates severe look-ahead bias. The existing reference module's observedOn/reportedOn controls are a first step, not a complete data-availability ledger.

**Critical connectors, ordered by value:**

1. Approved vendor master and procurement contracts; service ownership, criticality and spend; versioned payment/AP/GL data with currency and FX as-of.
2. Signed contracts and amendments, SLA history, service inventories and continuity/exit plans.
3. Internal incidents/tickets with occurrence, report, closure, impact, root-cause and vendor attribution; no breach assertions inferred from headlines alone.
4. Permissioned financial statements/filings and corporate actions, with publication lag.
5. Cyber evidence (SOC 2 reports with scope/period/exceptions, ISO certificate with current validity and scope, vetted questionnaire, vulnerability/incident feeds) and expiry.
6. Legal identity and parent/subsidiary relations; GLEIF LEI Level 1 and Level 2 where available [R17]. LEI ownership is accounting-consolidation information, not a complete subcontractor graph.
7. A declared service ↔ supplier ↔ subprocessor ↔ region graph with sourced edges, start/end dates and uncertainty.

**Rights/privacy:** prohibit public release of contract text, tax identifiers, breach details or cross-client supplier exposures. Support tenant isolation, least-privilege role grants, data minimization, lawful retention/deletion and purpose/use restrictions. Cross-tenant network statistics require explicit licensing, privacy review and sufficient aggregation; no default federated or privacy guarantee.

**Missingness:** distinguish not collected, inaccessible, stale, contradictory, not applicable, and verified absent. Unavailable SOC 2 evidence is **unknown**, not “SOC 2 compliant” nor “SOC 2 failed.” Count the denominator of covered vendor-periods, not just retrieved rows.

## 4. Quantitative modelling: three separate layers

### 4.1 Explainable rule score (reference, *not* a probability)

At time *t*, let the normalized risk components be financial *f*, operational *o*, cyber *c*, concentration *k*, each in [0,1], where 1 is higher risk. For current components **C(t)** and nonnegative, versioned weights *w*:

$$
S_v(t)=\frac{\sum_{j\in C(t)} w_j\,s_{v,j}(t)}{\sum_{j\in C(t)}w_j},
\quad
a_{v,j}(t)=\frac{w_j\,s_{v,j}(t)}{\sum_{\ell\in C(t)}w_\ell},
\quad
S_v(t)=\sum_{j\in C(t)}a_{v,j}(t).
$$

When no positive current weight exists, the score is **null**, not zero. The value *S* must be called a *rule score*; do not relabel 0.7 as “70% probability of failure.” The existing GF-M09 reference correctly emits exact ratios, decomposition, missing components and weight coverage.

A key caveat: renormalizing weights across present components can produce counterintuitive jumps when evidence expires. Display coverage

$$
q_v(t)=\frac{\sum_{j\in C(t)}w_j}{\sum_j w_j}
$$

and ignorance bounds, holding weights fixed:

$$
S^-_v(t)=\frac{\sum_{j\in C(t)}w_j s_{v,j}(t)}{\sum_jw_j},
\quad
S^+_v(t)=S^-_v(t)+\frac{\sum_{j\notin C(t)} w_j}{\sum_jw_j}.
$$

These are **logical bounds under missing-component values in [0,1]**, not statistical confidence intervals. Suggested product policy: if coverage falls below a policy-selected cutoff, show “insufficient evidence” and request review regardless of a low present-component score; **do not fabricate a cutoff before acceptance criteria are registered**.

A particularly important source assumption in the current Python slice: with no reported incidents in the supplied feed, operational risk scores zero. This is only valid if the feed has known completeness; otherwise distinguish “zero observed under complete feed” from “unknown feed coverage.”

### 4.2 Financial exposure and dependency concentration

For approved vendors with comparable, FX-normalized spend *x_v ≥ 0*, define *s_v = x_v / Σ_u x_u* and the spend concentration Herfindahl index:

$$
HHI_{\mathrm{spend}}=\sum_v s_v^2,\quad
N_{\mathrm{effective}}=1/HHI_{\mathrm{spend}}\;\text{when HHI}>0.
$$

The HHI is sensitive to procurement scope, classification, legal entity grouping, currency, and whether zero-spend critical suppliers are represented. **Spend share is not failure probability nor impact.** Report exposure by service/process/criticality alongside spend and compute an impact-weighted concentration as a separate descriptive measure, with documented weights.

For service dependency graphs, define a business process as an AND of requirements and each requirement as an OR of interchangeable service options. Service availability requires every party in its vendor/nth-party dependency closure. A process is disrupted if any requirement loses all alternatives. Let *D_p(A)* denote whether process *p* is disrupted under failed-party set *A*, and *b_p* its declared business-value or impact weight:

$$
I(A)=\sum_p b_p\,\mathbf{1}[D_p(A)].
$$

This is a **scenario impact index** unless the weights are validated monetary losses. For one-party stress *A={u}*, a provider is a single point of failure if *D_p({u})=1* for at least one critical process. Shared subprocessor exposure can be summarized with Jaccard overlap:

$$
J(v_1,v_2)=\frac{|N(v_1)\cap N(v_2)|}{|N(v_1)\cup N(v_2)|}.
$$

Do not equate Jaccard overlap with default correlation. In a graph with independent suppliers that both use the same underlying cloud provider, the apparent redundancy can disappear. The existing **vendor_dependencies** module implements exact transitive closure and one-party stress; it does **not** estimate joint failures, recovery times or scenario probabilities.

**Recommended resilience scenarios:** shared-cloud region outage, subprocessor cyber incident, degraded payment processor, contract termination without portability, financial distress of an essential supplier, cross-border data-residency interruption. Every scenario records failed nodes, assumed duration, substitution capacity, recovery time, impact tolerance and provenance; no synthetic probability without empirical support.

### 4.3 Forward-looking probability, only after empirical admission

Define a measurable endpoint: *Y_v(t,H)=1* if an independently adjudicated **material disruption affecting the client** first occurs in *(t,t+H]* and vendor *v* is still under observation at *t*. Define prediction horizons separately (for example 30/90 days only if preregistered); handle termination and observation end as censoring, not a negative event.

Candidate starting models:

- Transparent regularized **discrete-time hazard/logistic model** with lagged, time-varying covariates, category effects and event-age terms. It is the preferred baseline for operational deployment because it supports reproducible probability calibration.
- Cox proportional hazards as a benchmark when assumptions are testable; do not assume proportional hazards holds across cloud, payments and logistics vendors.
- Gradient-boosted survival or tree models as challengers only with sufficient events and strict out-of-time evaluation; more parameters do not prove improved early warning.
- Graph-conditioned hazards only if service/nth-party edges can be verified point in time; evaluate whether graph features improve decisions over a simple non-graph baseline.

For discrete conditional hazards *h_v(k|t)*, the conditional H-period event risk is:

$$
P(T_v\le t+H\mid T_v>t,\mathcal{F}_t)
=1-\prod_{k=1}^{H}[1-h_v(t+k\mid\mathcal{F}_t)].
$$

**Math constraint:** future forecasts use features in information set **𝔽_t** only. If daily conditional hazards have future time-varying features, those inputs must be scenario assumptions or separate forecasts, not realized post-cutoff values.

No model parameters, fitted coefficients, prior prevalence, calibrated probabilities or achieved performance are supplied in this research. **Do not report a forecast until a registered experiment actually runs.**

## 5. Generative components and appropriate safeguards

“Generative” is defensible here for **scenario generation and grounded document analysis** rather than for inventing vendor risk:

| Function | Candidate method | Admissible output | Non-negotiable gate |
| --- | --- | --- | --- |
| Clause extraction | Layout-aware text/OCR + constrained schema extraction + citation retrieval | Clause span, document/version/page, obligation, party, effective date, confidence, “unverified” | Preserve original clause; human legal reviewer approves material interpretation |
| Clause gap analysis | Rules and retrieved contractual obligations | Missing or ambiguous obligation flag against **applicable** template | Abstain if document/access incomplete; no blanket legal compliance label |
| Assurance summarization | Retrieval-grounded structured generation | Summary where every positive assertion links to current signed/dated evidence | Contradiction/entailment test, scope/validity check, explicit unknowns |
| Resilience scenario builder | Bounded generation of hypotheses; deterministic graph stress evaluator | Clearly marked **hypothetical** outage scenario + assumption list | No invented vendors, edges, impact estimates or event probabilities |
| Reviewer memo | Structured templates + cited evidence and deterministic calculations | Draft with counterevidence, uncertainty, actions and owner | Human approval, retained prompt/model/version and citations |
| Alert triage | Rule engine or calibrated hazard + event grouping | Alert episode, why now, contributing facts, owner and clock | Human review before procurement restrictions or contract termination |

Model attacks include prompt injection in contracts and supplier questionnaires, crafted adverse-news feeds, misleading PDFs, document substitution and data poisoning. Treat source documents as untrusted data, never instructions; do not allow an LLM to call privileged contract/approval tools on the strength of retrieved text. Mask sensitive data in prompts and logs, enforce tenant boundaries, and record the prompt/template/model version and citation spans. A grounded summary is **not** assurance certification.

## 6. GF-M09 experiment: preregistration protocol

The reference Python tests are **synthetic arithmetic conformance**, not a prospective-risk validation. A future empirical study must be registered before final holdout access and preserved via GeFi's existing research admission/manifest pipeline (ENG-28, #73, #81, #67).

### 6.1 Unit and cohort definition

- **Unit:** (canonical vendor legal entity, client business service, prediction origin *t*) for predictive evaluation. Group alerts into stable vendor-service episodes to prevent repeated daily alerts artificially inflating counts.
- **Study population:** approved, in-scope arrangements with known service mapping at origin, including zero-spend critical suppliers. Exclusion, contract termination, data-rights, coverage and missingness rules are frozen with counts.
- **Outcomes:** separately adjudicated material disruptions, financial distress and cyber incidents, with event/knowledge/report timestamps, impact and attribution.
- **Data split:** time-forward train → validation → one final holdout; group connected vendor corporate families and client institutions to prevent same incident or vendor aliases crossing partitions. Evaluate temporal and entity out-of-distribution generalization separately.
- **Snapshot:** immutable rows, schema, source rights, versioned graph edges and evaluation protocol SHA-256. Register reporting lag and vendor merger corrections as-of each origin.
- **Selection:** weights/thresholds, event definition, horizon, alert suppression and remediation value assumptions fixed on train/validation only; never tuned on final holdout.

### 6.2 Baselines

1. **Reference:** current rules engine versus its documented “incident-history baseline”, but keep that comparison labelled synthetic until real evaluation.
2. **Operational baseline:** current procurement tier + stale-evidence escalations + incident history, without any machine learning.
3. **Statistical baseline:** simple penalized discrete-time hazard model with category, age and exposure; compare any boosted/graph model against it.
4. **Null workload baseline:** fixed weekly review capacity or random stratified selection (for triage metrics only), preserving category mix.

### 6.3 Required endpoints and independent evaluation

| Metric | Definition and risk | Required presentation |
| --- | --- | --- |
| Incident recall | Material incidents with a qualifying alert **before occurrence** / all eligible material incidents; missed count distinct | Counts, horizon, censoring, category/service breakdown |
| Episode precision | Alert episodes preceding a material incident within the frozen horizon / all alert episodes; avoid duplicate daily-alert inflation | TP, FP, confidence interval and review cost |
| Reviewer workload | Unique alerts/100 monitored vendor-service-months, queue depth, review minutes and overdue cases | Distribution; not only mean |
| Detection lead | Days between first qualifying prior alert and incident | Median, IQR, distribution and missed fraction; no fabricated improvement |
| Reactive detection delay | First post-incident alert minus occurrence (for missed events) | Missing if never detected; do not censor as zero |
| Coverage / freshness | Eligible current source slots / required slots, plus missing/expired/rejected/permission denied | By vendor category, criticality and feed |
| Identity matching | Pairwise precision/recall, false merge rate and candidate review burden on independently labelled entity pairs | Include hard negatives, name changes, cross-border families |
| Calibration | Brier score and reliability curves for real probabilistic models | Horizon, prevalence and time-to-event/censoring treatment |
| Ranking | PR-AUC / precision@review-budget; time-dependent AUC as secondary | Report prevalence; PR curves informative for rare events [R18] |
| Operational utility | Avoided disruption impact / time-to-remediation vs added review expense | Prospective or shadow deployment; financial impact not inferred from synthetic scores |
| LLM extraction | Span-level clause F1, citation accuracy, unsupported positive assurance rate, abstention recall | Held-out contracts, OCR/scans, languages, amendments, injection tests |
| Graph resilience | Verified recall of known nth-party edges, sensitivity to missing edges, shocked critical-process share | Correlated-failure and recovery assumptions explicit |

**Acceptance thresholds:** **not yet registered**. Do not insert invented targets such as precision ≥ 0.86. Before looking at the holdout, responsible owners must specify minimum recall, maximum false alert burden, coverage floor, subgroup non-degradation, legal false-assurance tolerance, latency and compute budgets. Any subgroup too small for a reliable estimate is “insufficient sample”, not a pass.

**Uncertainty:** clustered bootstrap by vendor group and incident cluster or another predeclared dependency-respecting method; 95% intervals for rates, calibration and workload. Define how to handle zero-positive categories, right-censoring, delayed labels, multiple testing and selection-driven drift. Never claim a confidence interval from the rule score's logical missingness bounds.

### 6.4 Adversarial and failure tests

- Reported-after-cutoff incidents are unavailable at earlier checkpoints; late SEC/financial filings and retrospective press corrections must be withheld too.
- Vendor alias change during a crisis, ambiguous names, conflicting tax identifiers, parent-subsidiary changes and malicious near-matches are not auto-merged.
- A positive assurance sentence over an expired SOC 2 report, incomplete questionnaire, wrong control scope or not-yet-effective contract fails closed.
- An incident-free **incomplete** connector must not be interpreted as proven operational health.
- Loss of a fourth party can knock out two supposedly redundant vendor paths.
- Different FX as-of dates, zero total spend, disputed invoices and non-spend-critical providers must not silently disappear from concentration reporting.
- Continuous monitoring must expose source outage, delayed feed, repeated alerts, stale model/graph version and reviewer queue saturation.
- Force test “proof required” with unsupported workload: return **blocked**, not an implied proof or trusted certification.
- Cross-tenant identity, sensitive contract data and large shared-supplier analytics must enforce authorization and rights.

## 7. Audited fit to existing GeFi code (main branch, 7 Dec 2026)

| Existing asset | Verified capability | Research gap |
| --- | --- | --- |
| services/quant-engine/gefi_quant/vendor_risk.py; **vendor-risk-1.0.0** | Versioned 4-component rule score, exact fractions, freshness, spend HHI, proposed human review cases, point-in-time incident replay | No fitted hazard, no verified financial/cyber source scores, incident-feed completeness unproven, no cross-client data rights or production API |
| services/quant-engine/gefi_quant/vendor_dependencies.py; **vendor-dependencies-1.0.0** | Service/nth-party graph, one-party failure reach, hidden common-subprocessor dependency, sentence-level assurance grounding against declared facts | No live service discovery, contract extraction, correlated failures, recovery modelling or real-world validation |
| services/quant-engine/gefi_quant/vendor_identity_eval.py; **vendor-identity-eval-1.0.0** | Synthetic labelled-pair comparison, false merge/missed merge review, counterfactual alias-to-incident replay | No independent entity-labelled sample, no measured false-merge harm or deployed identity resolution |
| services/quant-engine/VENDOR-*-HANDOFF.md and vendor tests | Methods, hard-failure states and deterministic synthetic fixture results documented | Do **not** convert unit test pass counts into predictive accuracy or mark GF-M09 empirically passed |
| platform/apps/web/src/app/(public)/explore/models/[slug]/page.tsx | Clearly displays “research specification”, “not runnable” and “not evaluated” | Public methodology and current primary references were too thin |
| platform/docs/financial/research-admission.md | Immutable snapshot, time/entity split, predeclared plan, evidence digests and result status machinery | GF-M09 real data, registered thresholds, authorized execution and admission are outstanding |

**Important separation:** the root _models/ Jekyll page is deprecated for new product work. The canonical public product is platform/apps/web. Do not “activate” the catalogue entry by editing legacy maturity/price/precision claims, changing a flag, or adding a demo that fabricates predictive results.

## 8. Product and engineering sequence

**Stage A — defensible data and rule index (requires no invented AI).** Introduce an arrangement/service/party evidence contract, tenant permissions, as-of dates, feed completeness, reason-coded unknowns, reproducible rule versions and manual identity case approval. Display risk by component with evidence coverage and bounds. Keep public status “research” until the authorized runtime exists.

**Stage B — dependency resilience and workflow.** Record graph edges with provenance and revisions; model critical services, subprocessors and single points of failure. Provide declared, deterministic stress runs, ownership and incident-driven reassessment, versioned action queue, policy-specific clause checklists, and contract/exit-plan review. Reconcile DORA register fields using applicability rules rather than inference.

**Stage C — guarded generative reviewer assistance.** Build citation/span-level extraction and grounded summaries, with text/fact contradiction tests, verified policy mapping, prompt-injection protection, user-controlled privacy and human signoff. Audit source bytes and output digests.

**Stage D — validated predictive warning.** Preregister incidents, horizons, cohort, split, baselines, thresholds and review costs; acquire permitted labelled data; evaluate and calibrate the simple hazard baseline before challengers. Use GeFi's evidence/result envelope and activation review. Monitoring must include realized precision/recall, alert burden, lead time, calibration, shifts and source health.

**Stage E — production governance.** Approved contract, monitoring/incident SLAs, model risk review, drift triggers, rollback and retirement, human decision log, report/export controls and reproducible board/LP risk reporting. Prohibit automatic vendor rejection, contract termination or unverifiable assurance.

### Definition of done for a subsequent implementation PR

- Schemas distinguish legal entity, arrangement, service, subprocessor and business process; units and currency are explicit.
- Point-in-time replay uses **availability timestamps** and a documented right-censoring protocol.
- Evidence provenance, scope, freshness and feed health are visible, and missing assurance never becomes a favourable claim.
- Composite decomposition and uncertainty/bounds are testable; risk scores are not called probabilities.
- Graph impact and identity decisions have adversarial fixtures; no automatic merge or unreviewed denial.
- Contract outputs contain exact supporting spans and status/abstention reasons.
- Experiment registration, snapshots, tests-collected assertion, baselines, acceptance thresholds and artifact digests are in CI/evidence records.
- Authorized capability/version adoption was gated by #81, #73 and #67 when this was written; those issues closed on 6-7 December 2026, and adoption for GF-M09 has not been re-checked against their merged contracts. Readiness is still not inferred from a passing synthetic test.
- Public availability and measured performance come from actual admitted, approved outcomes; until then remain “not runnable / not evaluated”.

## 9. Open research questions and evidence required

1. **How prevalent are client-impacting vendor incidents in a legally usable cohort?** The answer determines feasible predictive horizons and whether a hazard model is statistically supportable.
2. **Can fourth-party dependencies be observed with adequate recall?** Contracted providers' subprocessor disclosures may be partial or stale; derive completeness audits, not estimated edges treated as facts.
3. **Are financial signals actionable before an event?** Respect disclosure/reporting lags and evaluate within each vendor type; financial fragility may be irrelevant to a robustly redundant service.
4. **What is the real intervention utility?** A timely alert matters only if an action can reduce client impact within a real procurement/transition lead time.
5. **Does a single composite improve decisions?** Compare multidimensional review queues and impact-driven allocation with headline ranking, including missed high-impact low-spend suppliers.
6. **How does entity linkage affect event attribution?** Confirmed aliases can improve history but false merges can contaminate evidence and create unfair vendor outcomes.
7. **What are the legal and contractual rights for cross-tenant shared-risk signals?** Do not assume public cyber/news data may be repackaged or that confidential contracts can be pooled.
8. **Do NLP summaries remain grounded across scanned amendments, multiple languages and active adversarial content?** Require independent legal/assurance signoff.

## 10. Primary and research sources

Checked against original institutional/regulatory or peer-reviewed pages on **7 December 2026**. Dates below indicate document issuance, not that every provision is legally effective for every institution.

- **[R1]** Basel Committee on Banking Supervision (BCBS), *Principles for the sound management of third-party risk* (10 Dec 2025): https://www.bis.org/publications/202512-guidelines-principles-sound-management-third-party-risk
- **[R2]** Federal Reserve / FDIC / OCC, *Interagency Guidance on Third-Party Relationships: Risk Management* (6 Jun 2023): https://www.federalreserve.gov/frrs/guidance/interagency-guidance-on-third-party-relationships.htm
- **[R3]** EU, *Digital Operational Resilience Act*, Regulation (EU) 2022/2554, especially Arts. 28–30: https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32022R2554
- **[R4]** EBA, *Implementing Technical Standards for the DORA register of information* (adopted): https://www.eba.europa.eu/activities/single-rulebook/regulatory-activities/operational-resilience/implementing-technical-standards-establish-templates-register-information?version=2024
- **[R5]** ECB Banking Supervision, *Guide on outsourcing cloud services* (16 Jul 2025): https://www.bankingsupervision.europa.eu/press/pr/date/2025/html/ssm.pr250716~c0401b1b6b.en.html
- **[R6]** Bank of England/PRA, *SS2/21 Outsourcing and third party risk management*; page distinguishes the Nov 2024 current and Mar 2026 future versions: https://www.bankofengland.co.uk/prudential-regulation/publication/2021/march/outsourcing-and-third-party-risk-management-ss
- **[R7]** FCA, *Outsourcing and operational resilience* (updated 23 Nov 2026): https://www.fca.org.uk/firms/outsourcing-and-operational-resilience
- **[R8]** Bank of England, UK critical third-party designation and start of oversight (13 Jul 2026): https://www.bankofengland.co.uk/news/2026/july/uk-financial-regulators-to-begin-overseeing-critical-third-parties-announced-by-hmt
- **[R9]** CBUAE, *Outsourcing Standards for Banks* (Circular 14/2021): https://rulebook.centralbank.ae/en/rulebook/outsourcing-standards-banks
- **[R10]** MAS, *Third-Party Risk Management* resources, banking Notices and guidelines: https://www.mas.gov.sg/regulation/third-party-risk-management
- **[R11]** MAS, *Guidelines on Artificial Intelligence Risk Management for Financial Institutions* (published 7 Oct 2026, effective 7 Oct 2027): https://www.mas.gov.sg/regulation/guidelines/guidelines-on-artificial-intelligence-risk-management-for-financial-institutions
- **[R12]** NIST, *SP 800-161 Rev. 1 Update 1: Cybersecurity Supply Chain Risk Management* (updated 1 Nov 2024): https://csrc.nist.gov/pubs/sp/800/161/r1/upd1/final
- **[R13]** NIST, *SP 1305: CSF 2.0 Quick-Start Guide for Cybersecurity Supply Chain Risk Management* (21 Oct 2024): https://csrc.nist.gov/pubs/sp/1305/final
- **[R14]** NIST AI RMF Playbook: third-party AI risks, contingency and governance: https://airc.nist.gov/airmf-resources/playbook/govern/ ; NIST AI 600-1 GAI Profile (26 Jul 2024): https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence
- **[R15]** European Data Protection Board, processor and subprocessor responsibilities: https://www.edpb.europa.eu/sme/learn-the-basics/data-controller-or-data-processor_en
- **[R16]** EBA, final Q&A 2024_7089, scope of ICT providers in the DORA register (8 Aug 2025): https://www.eba.europa.eu/single-rule-book-qa/qna/view/publicId/2024_7089
- **[R17]** GLEIF, *Level 2 Data: Who Owns Whom*: https://www.gleif.org/en/lei-data/access-and-use-lei-data/level-2-data-who-owns-whom
- **[R18]** Saito & Rehmsmeier (2015), *The Precision-Recall Plot Is More Informative than the ROC Plot When Evaluating Binary Classifiers on Imbalanced Datasets*, PLOS ONE: https://doi.org/10.1371/journal.pone.0118432
- **[R19]** Lu & He (2026), *Predictive Performance of Statistical and Machine Learning Survival Models with Time-Dependent Covariates: An Evaluation*, New England Journal of Statistics in Data Science: https://doi.org/10.51387/26-NEJSDS98

**Maintenance rule:** recheck regulatory version/effective dates, source terms and the state of GF-M09 evidence before treating this note as current. A link to a standard is not evidence that GeFi's system implements or conforms to it.
