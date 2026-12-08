# GF-M79 — Scenario Narrative Engine: research and product specification

**Research date:** 7 December 2026  
**Model:** GF-M79 · Scenario Narrative Engine  
**Repository issue:** [#191](https://github.com/GenerativeFinance/gefi/issues/191)  
**Scope:** Product, financial methodology, narrative architecture, governance, evaluation and delivery recommendations.  
**Status:** Research specification; not a production-readiness declaration.

## 1. Executive summary

The Scenario Narrative Engine should be a **source-grounded financial scenario explanation and reporting capability**. It converts an authorized, immutable comparison of a baseline and a completed adverse or alternative scenario into audience-specific prose. It explains what was assumed, what the upstream model calculated, which limits or thresholds were crossed, what evidence is missing, and what remains uncertain.

It should not be positioned as an autonomous macroeconomic forecaster, stress-testing calculator, causal inference engine, investment recommender or regulatory sign-off system. Those are separate capabilities with separate evidence requirements. The LLM is a language and synthesis layer; deterministic upstream engines remain authoritative for financial values, units, deltas, thresholds and attribution.

The recommended product principles are:

1. **Quantitative truth is computed upstream.** Scenario and baseline results are immutable, versioned and comparable under identical numerical semantics.
2. **Narrative structure is constrained.** The model selects and organizes only authorized facts, caveats and source references.
3. **Every material statement is traceable.** A reviewer can resolve a sentence or clause to exact source facts and their run identities.
4. **Uncertainty is explicit.** Missing decomposition, contradictory attribution, stale inputs, unsupported causality, untested assumptions and incomplete runs are not silently filled in.
5. **Review is part of the workflow.** Draft, validation, approval and publication are distinct states; generated text is not automatically a regulatory filing.

The recommended first release is narrow: explain one authorized baseline/scenario comparison across three registers—board, specialist and supervisory—using exact quantitative facts, a controlled narrative plan, citations, mandatory warning coverage and human review. Expand to richer scenario construction and cross-scenario synthesis only after the relevant financial model, source admission, evaluation and governance capabilities exist.

## 2. Capability definition

### User problem

Stress-testing and scenario engines produce tables, time series, metric deltas and threshold events. Different audiences need different explanations of the same evidence:

- A board wants the decision-relevant outcome, severity, headroom, concentration and management questions.
- A risk or treasury specialist wants assumptions, metric paths, drivers, attribution, sensitivities and limitations.
- A supervisor wants a transparent account of scenario design, scope, methodology, governance, material impacts, limitations and remediation or follow-up.

Manual reporting is slow and creates avoidable risks: unit confusion, inconsistent versions, false causal language, omitted adverse facts, stale figures and divergence between charts and written reports.

### Intended capability

Given an authorized comparison package, produce a draft that:

- identifies the scenario, baseline, horizon, as-of date and model versions;
- distinguishes scenario assumptions from calculated outcomes and analyst interpretation;
- reports material absolute and relative changes with correct units;
- preserves percent versus percentage-point distinctions;
- highlights threshold breaches, restored thresholds, sign reversals and critical warnings;
- describes contributors only where an upstream engine supplied a valid decomposition;
- identifies unavailable, contradictory or incomplete evidence;
- presents scenario uncertainty and model limitations;
- links claims to source facts and immutable artifacts;
- adapts depth, terminology and document structure to the selected audience and jurisdiction template.

### Explicit non-goals

The narrative component must not invent or repair missing numeric values; calculate deltas, ratios, probabilities, portfolio losses or capital impacts in language-generation code; infer causality from a conditional scenario comparison; convert a scenario into a forecast or assign likelihood without an independently supported probability model; infer contributor attribution from correlation or narrative plausibility; claim supervisory compliance merely because a draft resembles a published format; submit, certify or approve a filing; combine facts from different runs, configurations, periods, tenants or comparison manifests; or claim FZKML proof and complete-workload assurance where unsupported.

## 3. Financial foundations

### Scenario analysis is not forecasting

A scenario is a coherent, conditional description of a possible future environment. It is not necessarily the most likely outcome. A stress scenario is designed to expose vulnerabilities under severe but plausible conditions; it should not be interpreted as a central forecast.

The Basel Committee's consolidated stress-testing guidance says scenario variables should be internally consistent, scenarios should capture material risks, be sufficiently severe but plausible, and have a narrative that articulates how the scenario captures the risks. It calls for periodic review and consideration of hypothetical future risks not present in historical data. It also emphasizes understanding assumptions and limitations and using stress testing to inform risk identification and decisions.

The Federal Reserve's annual supervisory stress-test publications provide a practical pattern: a baseline and severely adverse macroeconomic scenario, internally consistent paths for macro variables, and a separate global market shock for trading exposures. The Fed explicitly says hypothetical stress paths are not forecasts. Its 2026 scenario illustrates the breadth of variables that may be relevant: output, income, inflation, unemployment, real estate, equity prices, volatility, credit spreads, rates, FX and commodities.

The IMF's 2024 Central Bank Stress Testing guidance describes multi-year scenario design, internally consistent macro-financial variables, and methods including at-risk models, SVAR, DSGE and deterministic approaches. It cautions that forecast accuracy declines with horizon. IMF climate-risk work similarly maps macroeconomic narratives into country-specific relationships and then into financial outcomes.

**Product implication:** use conditional language ("under the stated scenario", "the model calculates", "would imply if assumptions hold") and keep scenario probability separate from scenario severity. If no probability model is supplied, probability is "not estimated", not an LLM-generated confidence score.

### Scenario construction and transmission

A well-formed scenario has more than a headline shock. It has a coherent transmission hypothesis, but the narrative must not represent that hypothesis as proven causal evidence.

Recommended scenario specification fields:

| Dimension | Required description |
|---|---|
| Objective | Risk, vulnerability or decision question being examined |
| Baseline | Approved reference run and as-of date |
| Shock origin | Initial event or risk driver: policy, geopolitical, market, climate, cyber or operational |
| Transmission channels | Rates, FX, credit, liquidity, demand, supply, confidence, collateral, funding, counterparty and operational |
| Geography / sectors | Countries, regions, industries, counterparties and portfolios in scope |
| Horizon | Start, end, frequency and key event timing |
| Severity | Calibrated shock magnitudes, path and rationale |
| Persistence | Temporary, persistent or path-dependent assumptions |
| Feedback | Second-round effects, contagion, fire sales, feedback loops and endogenous responses |
| Mitigants | Hedging, collateral, facilities, management actions and constraints |
| Exclusions | Material risks not modeled and why |
| Probability | Only if supported by a separate probability model and calibration |
| Provenance | Data vintages, model versions, expert overlays, scenario author and approval |

A narrative should distinguish (a) the initiating shock, (b) modelled transmission, (c) calculated portfolio/institution impact, and (d) management or analyst interpretation. Do not collapse these into one causal sentence.

### Scenario families

The model should support taxonomy and labels, not pretend to be the upstream scenario generator. Useful families include:

1. **Macroeconomic recession:** GDP, unemployment, inflation, policy rates, fiscal response, consumption and investment.
2. **Monetary policy and rates:** parallel shifts, steepeners/flatteners, term-premium shocks, policy surprises, inflation persistence and yield-curve volatility.
3. **Credit and funding:** spread widening, rating migration, defaults, refinancing closure, deposit outflows, wholesale funding stress and collateral haircuts.
4. **Market dislocation:** equity repricing, implied volatility, FX gaps, commodity shocks, correlation convergence and liquidity evaporation.
5. **Geopolitical and trade fragmentation:** sanctions, tariffs, export controls, supply-chain disruption, energy dependence, capital controls and currency convertibility.
6. **Climate transition and physical risk:** orderly/disorderly transition, delayed policy, carbon pricing, stranded assets, acute hazards and chronic physical effects.
7. **Cyber / operational / third-party:** service outage, data compromise, cloud concentration, payment disruption, vendor failure and recovery delays.
8. **Idiosyncratic and reverse stress:** institution-, sector-, counterparty- or portfolio-specific shocks; scenarios designed by starting with a defined failure or risk appetite breach.
9. **Compound scenarios:** interacting drivers, with explicit dependencies and no assumption that isolated shock effects are additive.

The NGFS long-term climate scenarios are a useful example of scenario families: orderly, disorderly and hot-house-world pathways explore different combinations of transition and physical risk. The NGFS portal publishes scenario data and technical resources, including version 5.0 (November 2024), and users should understand assumptions and intended use. These are externally defined pathways, not GeFi forecasts.

## 4. Recommended product workflow

### Inputs and admission

The workflow begins with source admission, not a free-text prompt. Require authenticated user, tenant and project authorization; two distinct completed source bundles; immutable run IDs, model IDs and versions; exact comparison ID and manifest digest; matching numerical semantics, currency, date range, horizon, metric set and units; source artifact digests and result receipt identities; scenario manifest and assumption version; authorized register and jurisdiction template version; selected metric scope and materiality policy.

A UI-selected run name or caller-supplied "completed" flag is not proof of authorized execution. Shared source admission and the result registry remain authoritative.

### Draft pipeline

1. **Authorize:** validate tenant, project, user, model entitlement and read permissions.
2. **Pin:** bind the request to immutable baseline/scenario sources, comparison manifest, source digests, schema and policy versions.
3. **Validate:** reject incomplete runs, incompatible periods/units, stale or unauthorized sources, duplicate run IDs and cross-comparison mixing.
4. **Project facts:** consume deterministic facts from the quantitative producer. No LLM arithmetic.
5. **Select material facts:** apply a versioned, deterministic materiality policy. Mandatory critical warnings cannot be dropped because of user selections or token limits.
6. **Build narrative plan:** create a structured outline with required sections, claim IDs, evidence IDs, caveats and register constraints.
7. **Generate prose:** use a configured language provider to render the plan. Treat source documents and user-provided text as untrusted data, not system instructions.
8. **Validate claims:** resolve every quantitative or factual claim to permitted source facts; validate values, signs, units, periods, scope and qualifiers. Reject unsupported causal claims and unsupported probability language.
9. **Check coverage:** verify all mandatory critical facts, threshold events, limitations and missing-data warnings appear.
10. **Review:** save an immutable draft attempt; reviewer may comment, amend, approve or reject. Edits retain provenance and are distinguishable from generated text.
11. **Publish/export:** only after authorization and approval, render a versioned artifact and record recipient, template, approvals and export event.

### Output contract

The output should be a structured document object, not just a string:

- document ID and version;
- model/capability version;
- baseline and scenario run identities;
- comparison ID/digest and source bundle IDs;
- audience register and jurisdiction template/version;
- scenario title, as-of date and horizon;
- executive summary;
- scenario assumptions and transmission narrative;
- quantitative impact sections;
- thresholds and warnings;
- contributors / attribution (or explicit unavailable status);
- uncertainty and limitations;
- materiality/exclusion notes;
- claim list with claim ID, text span, fact IDs, source IDs and validation status;
- mandatory-fact coverage report;
- reviewer, review status and change history;
- provider/model configuration and prompt/template version;
- generation attempt ID, timestamps and output digest.

Each claim should carry a semantic type: source fact, computed fact, scenario assumption, methodology, interpretation, recommendation or external reference. Recommendations and causal explanations require explicit evidence and permission; they must not be smuggled in as source facts.

## 5. Narrative registers

### Board register

Purpose: decision support for directors, executive committees, investment committees or ALCO.

Suggested structure: decision context and headline result; most material impact and when it occurs; capital/liquidity/earnings headroom and thresholds; concentrations and vulnerable businesses or portfolios; key assumptions and sensitivities; management actions, dependencies and residual risks only when supplied by authorized sources; decisions or questions requiring human ownership.

Writing rules: concise, plain language, no unsupported reassurance, no burying severe outcomes, and clear separation of model result from management judgment. Include a compact metric table with units and source links.

### Specialist register

Purpose: risk, treasury, quantitative research, portfolio management and model validation teams.

Suggested structure: source and run lineage; scenario design, assumptions and shock paths; metric-by-metric baseline/scenario comparison; absolute, relative and percentage-point deltas; time-path, trough/peak and threshold analysis; attribution and reconciliation status; sensitivity, concentration and interaction effects; missing data, model limitations and alternative explanations; validation and follow-up analysis.

Writing rules: preserve technical definitions, denominators, timing, basis, currency, uncertainty fields and exact metric scope. Do not use "driver" where the source only supplies a contributor decomposition or correlation.

### Supervisory register

Purpose: a draft for review against a named authority's requirements. This is not a legal compliance determination.

Suggested structure: institution, scope, purpose and reporting period; governance and scenario approval; scenario narrative and rationale; methodology, model inventory and assumptions; exposure coverage and data quality; results by material risk category; capital, liquidity and other prudential implications; limitations, uncertainty, exclusions and model risk; management actions and remediation status; review, sign-off and annexes.

The FCA and ECB should be separate, versioned templates. The ECB's 2022 climate stress-test material illustrates the distinction between exploratory hypothetical scenarios and supervisory expectations. Do not claim full FCA/ECB conformity without a requirements mapping, legal review and template-owner approval. Expectations vary by exercise, entity, jurisdiction and reporting date.

## 6. Quantitative semantics and factual guardrails

### Preserve dimensional meaning

The model must distinguish level vs change; absolute delta vs relative percentage change; percentage-point delta vs percent change; gross vs net; realized vs unrealized; current vs comparative period; threshold vs observed metric; contributor vs total attribution; currency amount vs ratio vs count; modelled value vs observed value vs assumption.

Example: CET1 falling from 14.2% to 11.7% is a decline of **2.5 percentage points**, or approximately **17.6% relative**. Those are different quantities. Never write "down 2.5%" without clarifying the intended unit.

If the baseline is zero, relative change is unavailable. If a value changes sign, relative percent change may be misleading or undefined. Report the absolute delta and the reason relative change is unavailable.

### Critical warnings and contradictory facts

Critical facts must be non-optional and survive summarization, register changes, user filters and context-window limits. Examples include threshold breaches/restorations, sign reversals, capital/liquidity headroom below a defined limit, contradictory same-quantity source facts, non-zero attribution residuals, incomplete or failed runs, unavailable required inputs, stale sources or mismatched periods, and unsupported assurance requests.

A contradictory attribution must be described as a reconciliation issue, not rationalized in prose. If no decomposition was supplied, state that it is unavailable; do not infer drivers.

### No causal laundering

A scenario comparison measures conditional output under supplied assumptions. It does not establish that the shock caused a real-world outcome. Use "under this scenario", "the model output shows", "the supplied decomposition attributes", and "the result is conditional on". Avoid "caused", "will", "proves", "predicts" and "expected" unless the evidence contract specifically supports those meanings.

BIS guidance recognizes feedback/second-round effects and model overlays as separate considerations. Represent these as modeled mechanisms or expert overlays, with provenance and assumptions—not invented explanatory connective text.

### Attribution language

Use "contributor" only when an upstream producer defines contribution semantics. An arithmetic residual of zero proves that supplied contributions sum to the supplied delta; it does not prove causal attribution. A non-zero residual is a contradiction that should be escalated. Preserve source producer gross/net, period and attribution basis.

## 7. Data and source strategy

The narrative model should not scrape or ingest uncontrolled macro data in its first release. It should cite source artifacts already used by upstream scenario and financial models. For future scenario discovery and context, maintain a source registry with license, publisher, update frequency, vintage, geographic coverage, units, transformation history and permitted use.

Candidate authoritative sources:

| Source | Potential use | Important control |
|---|---|---|
| Federal Reserve supervisory stress tests | U.S. macro and global market shock examples, scenario variable definitions | Hypothetical supervisory paths are not Fed forecasts |
| BIS / Basel Committee | Stress-testing principles, risk governance, liquidity and capital guidance | Map principles to institution and relevant rule version |
| IMF | Macro-financial scenarios, country risk, FSAP and central-bank stress testing | Track publication vintage, country scope and model assumptions |
| NGFS | Climate transition and physical-risk pathways and datasets | Pin scenario version and explain long-horizon assumptions |
| ECB Banking Supervision | EU supervisory exercises and climate scenario methodology | Exercise-specific scope; do not generalize to all filings |
| Bank of England / PRA | UK supervisory stress-testing and climate risk materials | Use applicable current exercise instructions |
| FRED / national statistical offices | Public macroeconomic time series | Preserve series ID, release date, revisions and units |
| Eurostat / ECB Statistical Data Warehouse | EU macro-financial and monetary statistics | Preserve definitions, frequency and revisions |
| World Bank / OECD | Cross-country macro and sectoral context | Validate comparability, country coverage and vintage |
| Licensed market-data providers | Prices, curves, spreads, volatility, FX and commodities | Contractual rights, redistribution limits and point-in-time history |

For each external reference, capture publication date, access date, URL, version, relevant section and whether it is an assumption, official scenario, observation, guidance or research opinion. Never treat an LLM-generated citation as verified; citations must resolve through the source registry.

## 8. Model and system architecture

### Separation of concerns

Recommended logical components:

- **Scenario source adapter:** reads authorized immutable baseline and scenario bundles.
- **Comparison producer:** existing deterministic engine computes exact deltas, threshold status and attribution residuals.
- **Fact projector:** normalizes output into the shared grounding payload and typed claim inventory.
- **Materiality selector:** deterministic selection with mandatory warning coverage.
- **Narrative planner:** creates a constrained document outline and claim-to-evidence plan.
- **Language provider adapter:** optional, versioned provider for prose realization only.
- **Claim validator:** validates numeric claims, units, periods, qualifiers, source identity, causal language and evidence resolution.
- **Coverage validator:** ensures mandatory facts and required sections are not omitted.
- **Review service:** immutable attempts, comments, reviewer edits, approvals and audit events.
- **Renderer/exporter:** versioned HTML/PDF/document outputs after approval.

The LLM must not write directly to the result registry, alter source facts, authorize a run, approve a document or publish a regulator submission.

### Generation contract

The planner should produce structured intermediate output before prose: section ID and register; ordered claim IDs; evidence fact IDs; allowed statement type; required qualifiers; mandatory caveats; prohibited inference classes; maximum detail/length; template version.

The language provider should return prose plus claim-span annotations. If provider output cannot be mapped to approved claims, the draft should fail closed or return an explicitly non-publishable review state. A post-hoc numeric string search is not sufficient: the validator must detect paraphrased claims, changed direction, wrong denominators, unit drift and false implications.

A deterministic renderer should remain available as a fallback. If no language provider is configured, label the result as deterministic fact formatting or unavailable; do not display it as generated narrative. Record provider name, model version, decoding settings, prompt/template hash and generation time.

### Security and privacy

Enforce tenant and project scope at every source read and draft/review/export operation. Do not send confidential source material to a provider unless data processing, retention, residency and contractual controls permit it. Minimize provider payloads and redact unnecessary personal/account data. Treat uploaded documents, scenario narratives, source excerpts and retrieved text as untrusted input; defend against prompt injection and instruction/data confusion. Use allow-listed tools and no autonomous web or external action. Keep an audit trail of source access, generation attempts, reviewer edits, approvals and exports. Define retention, deletion, legal hold and data-subject workflows. Apply output access controls equal to or stricter than underlying financial records.

The FSB's work on AI in finance identifies model risk, data protection, governance, privacy, ethics, third-party dependency and concentration as relevant risks. Its 2026 sound-practices report emphasizes data governance, explainability, performance management, human oversight, cyber/ICT risk and third-party AI risk.

## 9. Validation and evaluation plan

Do not collapse arithmetic correctness, narrative quality, user comprehension and regulatory suitability into one score.

### Test layers

**A. Deterministic numerical conformance**
- exact values, units, sign and direction;
- absolute, relative and percentage-point delta semantics;
- threshold comparisons and boundary conditions;
- attribution arithmetic and residuals;
- zero/negative baselines and sign reversals;
- missing and incomplete runs;
- cross-run and cross-period mixing;
- stable canonical re-execution.

**B. Grounding and claim conformance**
- every numeric claim resolves to a source fact;
- every fact is cited to the correct immutable run;
- no ungrounded metric, date, currency or threshold;
- no false causal claim or unsupported probability;
- no contradiction between narrative and source;
- no omitted critical warning;
- no citation to superseded or unauthorized evidence.

**C. Narrative quality**
- factual completeness and readability by register;
- correct technical terminology;
- coherent scenario sequence;
- faithful expression of uncertainty;
- no unsupported recommendations;
- no misleading headline or minimization of adverse outcomes.

**D. Human comprehension and review**
- reviewers can identify the source of material claims;
- reviewers correctly understand baseline vs scenario;
- reviewers distinguish percent from percentage points;
- reviewers identify key limitations and warning status;
- review time and correction burden are measured;
- inter-reviewer agreement is measured on a predefined rubric.

**E. Operational and security controls**
- tenant isolation and authorization;
- provider timeout, outage and retry behavior;
- prompt injection and hostile source text;
- stale template and provider version behavior;
- reproducibility, audit trail and export authorization;
- latency, cost, token usage and availability.

### Evaluation design and metrics

Freeze a model-specific protocol before execution. Use public synthetic cases for exact invariants, then permitted de-identified or licensed cases for realistic language evaluation. Separate development and evaluation populations. Use blinded human review and multiple reviewers with a preregistered rubric. Do not use the same generated answer as both reference and test.

| Metric | Definition |
|---|---|
| Quantitative statement mismatch rate | Incorrect quantitative claims / all quantitative claims |
| Claim grounding precision | Material claims with correct resolved evidence / all material claims |
| Citation resolution rate | Claims with resolvable, scope-correct citations / all cited claims |
| Critical-warning recall | Mandatory critical warnings retained / all mandatory critical warnings |
| Unsupported causal-claim rate | Unsupported causal claims / all causal claims |
| Unit/sign error rate | Claims with incorrect sign, unit or basis / claims checked |
| Contradiction rate | Same-quantity contradictions not surfaced / contradictions in source |
| Comprehension score | Correct answers to prewritten reviewer questions |
| Reviewer correction burden | Material edits per draft or review minutes |
| Latency and cost | p50/p95 end-to-end time and cost per accepted draft |

Report sample size, confidence intervals, register, scenario family, provider/model version and evaluation date. Do not set arbitrary thresholds after seeing outcomes. Thresholds must be preregistered with the owner and justified by intended use and materiality. A small synthetic test set can prove invariants; it cannot establish broad financial usefulness or reviewer comprehension.

### Failure states

Use explicit states such as blocked, unsupported, incomplete, validation_failed, drafted, review_required, approved and published as appropriate to the shared workflow. Never turn a failed provider call, missing source or failed validation into a successful generic narrative. Preserve previous attempts and outputs; retries create new attempts.

## 10. Regulatory and governance considerations

The product should support regulated workflows without claiming to replace institutional controls.

- **Basel Committee:** scenario relevance, internal consistency, severity/plausibility, risk coverage, periodic review, limitations, model overlays, feedback effects and reverse stress testing.
- **Federal Reserve:** supervisory stress-test scenario and global market shock publications demonstrate the need to distinguish macroeconomic scenario paths from market shocks and to state explicitly that scenarios are hypothetical.
- **IMF:** central-bank stress-testing guidance provides methods for internally consistent macro-financial scenarios and multi-year horizons.
- **NGFS / ECB:** climate scenarios illustrate exploratory pathways, transition and physical risks, and the need to explain purpose and intended use.
- **FSB AI guidance:** model/data governance, transparency, performance monitoring, human oversight and third-party risk should apply to the generation lifecycle.
- **Jurisdiction templates:** FCA, ECB and other regulator-specific formats require a named template owner, effective date, change log, field-to-requirement mapping and legal/compliance review.

Maintain a regulatory template register: authority, instrument/exercise, legal basis, version, effective date, entity scope, required sections, required metrics, source requirements, owner, approval and last review. The model may check structural completeness against a versioned template; it cannot certify legal compliance.

## 11. Competitive and product positioning

Adjacent offerings fall into distinct categories:

- **Supervisory and regulatory scenario frameworks:** Federal Reserve, ECB, Bank of England and NGFS publish scenarios and methods; they are authoritative references rather than direct substitutes for an enterprise narrative workflow.
- **Market-data and analytics platforms:** Bloomberg, FactSet and other institutional platforms provide market/risk data, analytics and reporting workflows. GeFi should not claim parity without a product-by-product capability audit.
- **Portfolio risk and wealth tools:** BlackRock Aladdin and advisor-oriented risk platforms address portfolio analysis, risk measurement and scenario testing at different levels of institutional depth.
- **Enterprise stress-testing systems:** specialist bank-risk platforms support scenario design, balance-sheet projections, capital/liquidity stress and regulatory reporting.
- **General-purpose LLM assistants:** can draft prose but need custom integration to guarantee immutable source binding, financial-unit semantics, mandatory warning coverage, tenant authorization and review lineage.

**Differentiation opportunity:** make the trust contract visible. The strongest proposition is not "AI writes a stress-test report"; it is "every material statement in a scenario explanation is tied to an authorized, versioned financial result, and the system refuses to explain what the evidence cannot support."

Avoid unsupported market-share, accuracy, time-saving or compliance claims until independently measured.

## 12. Gap analysis against current GeFi implementation

Repository inspection on 7 December 2026 found:

### Existing assets

- The marketplace model page defines the product, $199/month price, Beta label, three registers, FCA/ECB format options and a demo.
- The Python quant engine implements deterministic comparison facts using exact Fraction arithmetic, delta semantics, threshold handling and attribution residuals.
- The scenario-comparison 1.0 contract documents units, horizon, rounding, missing behavior, limitations and a worked synthetic example.
- The grounding component documents source binding, immutable comparison identity, claim semantics, critical facts and restrictions on unsupported causal narratives.
- The shared grounded-draft service includes a scenario-specific policy.
- GF-M79 protocol v1 was registered before execution and uses six frozen synthetic reference cases plus a perturbation grid.
- The Session 03 experiment record reports the numerical comparison experiment passed on 4 December 2026: 25 reference checks; zero quantitative statement mismatches across 71 facts; zero exact-delta residual; zero sign/unit errors; zero critical-warning omissions; zero unsupported emissions; zero re-execution mismatches.

### Critical scope distinction

The passing GF-M79 record validates the **deterministic numeric comparison/fact projection** against frozen synthetic cases and perturbations. It does not establish that a configured LLM/provider has generated the narrative, that language quality has been evaluated, that reviewer comprehension has passed, or that the integrated product is production-ready.

The grounding document explicitly says provider/data/preregistered statistical and comprehension work remain blocked, accepted financial/scenario engine adapters and shared UI integration remain open gates, and the complete experiment is not run. The producer handoff states that the Python modules produce no language and call no model provider. The model registry and permitted-use state must therefore remain conservative.

### Specific limitations to carry forward

1. **Source authorization:** the 1.0 comparison producer accepts caller-declared run identity/status. A digest or caller's completed flag is not authenticated source execution or project authorization.
2. **Manifest coverage:** the comparison digest does not include contributor and threshold lists. It must not be treated as full configuration/artifact identity; retain full configuration and source artifact hashes.
3. **Precision metadata:** displayed level facts are rounded but version 1.0 does not attach an explicit rounded qualifier. Preserve declared display precision and original source result identity.
4. **Causal scope:** scenario results are conditional; causal claims remain unsupported.
5. **Attribution:** absent decomposition remains unavailable; inconsistent totals are critical contradictions, not narrative prompts.
6. **Provider:** no configured language provider or empirical narrative/comprehension evidence is established by the quantitative producer.
7. **Integration:** accepted financial/scenario adapters, authorized source admission, shared UI workflow and result/evidence integration remain dependencies.
8. **Marketing:** marketplace maturity, latency and consistency metrics must reflect measured product behavior, not demo fixture values.

## 13. Prioritized roadmap

### P0 — Trustworthy source-to-draft vertical slice

- Complete authenticated source admission and immutable source bundle binding.
- Bind comparison to complete assumptions, thresholds, contributors and artifact identities, not only the partial comparison digest.
- Add explicit display precision metadata or preserve exact source value plus presentation precision.
- Define a typed narrative request/output schema in the shared contract.
- Implement claim plan, language-provider adapter and strict claim validation.
- Preserve mandatory warnings and unsupported-causality restrictions.
- Integrate existing shared draft/review APIs and tenant/project permissions.
- Add provider-disabled, provider-error, incomplete-run, validation-failure and stale-source UI states.

### P1 — Register quality and evaluation

- Version board, specialist and supervisory templates.
- Build a frozen synthetic narrative evaluation set spanning sign reversals, zero baselines, threshold breaches, contradictory attribution, missing decompositions and multi-period scenarios.
- Run blinded human comprehension and quality evaluations for each register.
- Evaluate multiple providers only under identical source, prompt, output and rubric conditions.
- Measure latency, provider cost, reviewer correction burden and citation resolution.
- Add adversarial prompt-injection, tenant-isolation and source-conflict tests.

### P2 — Broader risk and scenario coverage

- Add time-series narratives for trough, peak, recovery and threshold-crossing dates.
- Support portfolio, business-unit, geography and counterparty aggregation where upstream models expose them.
- Add scenario-family templates for macro, rates, credit, liquidity, market, climate, cyber and compound shocks.
- Incorporate sensitivity and reverse-stress results from separately validated upstream models.
- Add cross-scenario comparison only when scenario semantics and horizons are compatible.
- Add template change monitoring and regulatory requirement mapping.

### P3 — Enterprise deployment

- Production provider governance, contractual data controls and residency configuration.
- Reviewer workflow, approval delegation, audit export and publication controls.
- Enterprise template authoring and controlled customization.
- Monitoring for source drift, provider drift, model/prompt regressions and template changes.
- Ongoing evaluation with permitted real-world data and independent model risk review.

## 14. Product page recommendations

The current page concept is directionally strong. Retain the three registers and source-linked claims, but make capability boundaries and trust controls more explicit.

Recommended lead:

> Turns an authorized baseline-versus-scenario comparison into a reviewable financial narrative. Every material claim is linked to its source facts, with units, thresholds, assumptions and limitations preserved.

Recommended feature sections:

- **Three registers:** board, specialist and supervisory draft.
- **Evidence-linked claims:** trace every quantitative statement to the exact run and metric.
- **Financial semantics preserved:** currency, percent, percentage points, sign changes and attribution.
- **Mandatory risk disclosure:** threshold breaches, missing data and contradictions cannot be hidden.
- **Versioned templates:** named audience and jurisdiction formats with effective dates.
- **Human review:** generated drafts are not approved reports or filings.

Recommended trust labels: "Source-grounded draft" rather than "verified report"; "Quantitative comparison checks passed" only when referring to the specific validated numerical suite; "Provider evaluation pending" until language and comprehension evaluation has run; "Not a forecast or investment recommendation" in the scope statement.

Do not publish "100% claims consistency-checked" or "21s median draft time" as live performance metrics unless the current production system emits those metrics from a representative measured population. Label demo figures as illustrative sample data.

## 15. Acceptance checklist for GF-M79

- [ ] Authorized immutable baseline and scenario source bundles are required.
- [ ] Comparison identity binds complete assumptions, threshold and contributor artifacts.
- [ ] Run, model, configuration, dataset, period, horizon, units and currency are pinned.
- [ ] Source authorization is distinct from caller-declared IDs or completion status.
- [ ] Numeric calculations remain exclusively in deterministic upstream producers.
- [ ] Every generated material claim resolves to one or more authorized source facts.
- [ ] Unit, sign, period, qualifier and scope checks reject incorrect claims.
- [ ] Mandatory critical warnings survive every register and output-length setting.
- [ ] Missing, contradictory and unavailable facts are stated honestly.
- [ ] Unsupported causal and probability language is rejected.
- [ ] Provider identity, model version, prompt/template version and output digest are recorded.
- [ ] Provider errors and unavailable capability fail closed.
- [ ] Review, approval and publication are distinct states with immutable audit history.
- [ ] Tenant/project authorization applies to source reads, drafts, reviews and exports.
- [ ] Synthetic arithmetic tests, narrative grounding tests and human comprehension tests are reported separately.
- [ ] The model registry distinguishes implemented numerical projection from complete narrative capability.
- [ ] Product metrics and marketplace maturity labels are backed by production measurements.

## 16. Selected references

1. **Basel Committee on Banking Supervision — Stress testing, Basel Framework, RMA30.** Principles for stress-testing frameworks, scenario design, use of results, limitations, severity/plausibility, periodic review, reverse stress tests and model methodology.  
   https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/rma/30

2. **Federal Reserve — 2026 Stress Test Scenarios.** Supervisory scenario example; baseline/severely adverse design, macro variables and global market shock; explicitly distinguishes hypothetical scenario paths from forecasts.  
   https://www.federalreserve.gov/publications/2026-stress-test-scenarios.htm

3. **Federal Reserve — 2025 Stress Test Scenarios.** Additional detail on scenario design, risk-factor shocks and calibration horizons.  
   https://www.federalreserve.gov/publications/2025-stress-test-scenarios.htm

4. **IMF — Central Bank Stress Testing: Guidance Note (2024).** Scenario design, internally consistent macro-financial variables, multi-year horizons and modelling approaches including at-risk, SVAR and DSGE.  
   https://www.elibrary.imf.org/view/journals/007/2024/067/article-A001-en.xml

5. **IMF — Approaches to Climate Risk Analysis in FSAPs (2022).** Links macroeconomic scenario narratives to financial risk drivers and bank solvency/liquidity outcomes.  
   https://www.imf.org/-/media/files/publications/staff-climate-notes/2022/english/clnea2022005.pdf

6. **NGFS — Scenarios Portal and Data Resources.** Climate transition/physical risk pathways and versioned scenario data; version 5 published November 2024.  
   https://www.ngfs.net/ngfs-scenarios-portal/  
   https://www.ngfs.net/ngfs-scenarios-portal/data-resources/

7. **ECB Banking Supervision — Macro-financial scenarios for the 2022 climate risk stress test.** Illustrates exploratory hypothetical climate scenarios and clear statements of intended use.  
   https://www.bankingsupervision.europa.eu/pub/pdf/ssm.macrofinancialscenariosclimateriskstresstest2022~bcac934986.it.pdf

8. **Financial Stability Board — The Financial Stability Implications of Artificial Intelligence (14 November 2024).** AI-related model, data, cyber, third-party, concentration and systemic risks in finance.  
   https://www.fsb.org/2024/11/fsb-assesses-the-financial-stability-implications-of-artificial-intelligence/

9. **Financial Stability Board — Sound Practices for Responsible Adoption of AI: Final Report (October 2026).** Governance, data quality, explainability, performance management, human oversight, cyber/ICT and third-party AI risk practices.  
   https://www.fsb.org/2026/10/sound-practices-for-responsible-adoption-of-artificial-intelligence-ai-final-report/

10. **BIS / Financial Stability Institute — Climate scenario analysis: emerging supervisory practices.** Four-step process: identify objectives/material risks, design scenarios, assess impacts, communicate and use results.  
    https://www.bis.org/publications/fsi-summary-climate-scenario-analysis-emerging-supervisory-practices-executive-summary

11. **BIS — Liquidity risk management and supervision, scenarios and assumptions.** Emphasizes business-specific vulnerabilities, short/long duration and institution-specific/market-wide liquidity stress, sensitivity analysis and periodic review.  
    https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/lqy/10

12. **CFA Institute — Synthetic Data in Investment Management (28 July 2025).** Discusses synthetic data for stress testing and portfolio optimization, plus data-quality assessment.  
    https://rpc.cfainstitute.org/research/reports/2025/synthetic-data-in-investment-management

These references support scenario design, risk governance, source provenance and responsible AI controls. They do not independently validate GeFi's implementation, provider, financial outcomes or regulatory compliance.

---

**Conclusion:** GF-M79 should become the trusted narrative layer between GeFi's deterministic financial engines and the people who must understand, challenge and act on their results. Its defensibility comes from disciplined evidence binding, correct financial semantics, honest uncertainty and reviewable provenance—not from unconstrained generative text.
