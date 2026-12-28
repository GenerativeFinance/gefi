# Transaction Monitoring Explainer — research and product implementation brief

**Research date:** 8 December 2026  
**Repository model page:** [`_models/transaction-monitoring-explainer.md`](https://github.com/GenerativeFinance/gefi/blob/main/archive/2026-jekyll-claims/_models/transaction-monitoring-explainer.md)  
**Existing implementation:** [`tm_explainer.py`](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/tm_explainer.py), `tm-explainer-1.2.0`  
**Scope:** research and implementation guidance. This document does not claim regulatory approval, predictive performance, production readiness, or jurisdiction-specific legal advice.

---

## 1. Executive summary

Transaction Monitoring Explainer (GF-M11) should be treated as an **analyst-assistance and evidence-explanation layer over an institution's existing transaction-monitoring system**. It should not be presented as a replacement for detection, a standalone AML decision engine, a sanctions-screening system, or an autonomous Suspicious Activity Report (SAR) filing system.

Its highest-value job is to reduce the work required to reconstruct why an existing monitoring rule or alert fired. It should expose the rule, the transactions and period considered, the customer or account context actually supplied, the arithmetic behind aggregate conditions, the source and time of each fact, the gaps in the evidence, and the questions that remain for an investigator. The output must distinguish:
- **Observed facts:** source-backed transactions, identifiers, timestamps and customer context.
- **Recomputed facts:** deterministic totals, counts and rule-threshold comparisons.
- **Rule mappings:** caller- or institution-configured typology labels and their versioned mapping.
- **Analytical hypotheses:** possible explanations that remain unconfirmed.
- **Human decisions:** alert disposition, escalation and filing decisions made by authorised personnel.

A rule hit or unusual pattern is not proof of money laundering, terrorist financing, fraud, or criminal intent. A model score is not an allegation. An AI-generated draft must not convert missing data into an adverse assertion.

## 2. Current GeFi implementation — verified baseline

The existing catalogue record identifies the product as **Transaction Monitoring Explainer**, category **AML**, medium risk, Beta, non-federated, and $199/month, with US, UK and EU jurisdiction labels. Its marketplace lead describes plain-language rationales, typology tags, SAR-draft support and feedback from analyst dispositions. The detail page says it explains alerts already emitted by a transaction-monitoring system rather than replacing that system.

The existing demo describes:
- Alert queues: Retail banking, Correspondent banking, Payments / EMI.
- Typology filter: All, Structuring, Layering, Smurfing, Trade-based.
- Lookback: 1–365 days, default 30.
- An optional checkbox labelled “Generate SAR drafts for confirmed alerts”.
- Five illustrative rows: cash deposit series, rapid pass-through, round-sum transfers, third-party funding and cross-border layering.

The catalogue metrics currently say “Alerts explained 100%”, “Median draft time 12s”, “Typologies tagged 9”, and “Rule mappings FinCEN, FCA, 6AMLD”. These are catalogue display claims, not demonstrated operational or independently validated measurements. They need methodology, population, measurement window, provenance and as-of dates before they are used as evidence of performance.

### 2.1 Quant-engine slice

The repository contains `platform/services/quant-engine/gefi_quant/tm_explainer.py`, version `tm-explainer-1.2.0`. It is a deterministic case explainer and grounding checker:
- It uses standard-library deterministic templates and exact rational arithmetic; it does not use or train a language model and does not run a typology classifier.
- It parses caller-declared triggered rules and transactions, applies an information cutoff, and withholds transactions recorded after that cutoff from all facts and recomputations.
- It recomputes `sum_amount`, `max_amount` and `count` over admitted cited transactions, compares the result with the declared threshold, and reports a trace mismatch rather than silently correcting a reported value.
- Every generated template sentence cites known facts. A checker detects declared classes of unsupported numbers, citation errors, currency/unit and sign mistakes, assertions about absent evidence, legal conclusions, claims that a report was submitted, disposition assertions, embedded instructions, sensitive-data exposure and transaction-identity mismatch.
- Transaction descriptions are treated as untrusted input and are not copied into the deterministic template. Instruction-like descriptions are flagged, not followed.
- The alert disposition is echoed unchanged. Submission action is not supported. Typology is a caller-declared mapping, not a model prediction.
- A `proof_required` assurance request is blocked as unsupported. The experiment is `not_run`.

The current code comments and handoff describe a pattern-based checker, so it cannot guarantee detection of paraphrases or every form of misleading language. The identity check is exact-ID based; natural-language references such as “the second transfer” and counterparty attribution not represented by exact IDs remain limitations. Single-currency alert input is assumed; FX conversion is not implemented.

The earlier GF-M11 handoff records 13 module test methods and a quant-engine suite result from that earlier revision. The current source is 1.2.0; do not carry forward an old test count as evidence that all current changes or the full integrated product have passed. The December 2026 merged claim-review work records 45 transaction-monitoring tests passing, but explicitly states that archived blinded holdout data was not rescored and fresh independent blinded evaluation and analyst review remain necessary.

### 2.2 Important product/implementation mismatch

The public-facing model page currently implies a “one-click SAR draft” and feedback-driven retraining. The current deterministic module does not implement natural-language generation, a regulatory filing action, disposition changes, an operational typology classifier, or a validated retraining loop. Its `draft` input is caller-supplied text that is checked; it is not a generated SAR narrative.

**Recommendation:** treat the current working scope as *explain existing alert evidence and validate analyst-authored or separately generated draft text*. Keep automated SAR narrative generation, filing and retraining as separately gated future capabilities. Any product copy or demo must accurately distinguish the current implementation from a roadmap capability.

## 3. Transaction monitoring in context

Transaction monitoring is the ongoing scrutiny of activity to determine whether it is consistent with the institution's knowledge of the customer, the purpose of the relationship and the customer's expected activity. It is one component of a wider AML/CFT control framework, not a complete programme by itself.

The EBA Guidelines on ML/TF Risk Factors state that monitoring includes comparing transactions with the customer's risk profile and the institution's wider knowledge, while keeping the underlying customer information current. They require the institution to determine what should be monitored in real time and what can be monitored ex post, and to calibrate intensity and frequency according to risk, size and complexity. The consolidated guideline also calls for effective review of flagged activity without undue delay.

The FFIEC BSA/AML Examination Manual describes five interdependent components: identification or alerting, alert management, SAR decision-making, SAR completion and filing, and monitoring/reporting of continuing activity. It emphasises that the sophistication of monitoring should correspond to institutional risk, product/service/customer/geographic exposure, transaction volume and staffing. It also expects institutions to periodically evaluate filtering criteria and thresholds and independently validate monitoring methodology and programming.

The FATF risk-based approach guidance describes ongoing monitoring as scrutiny of transactions against customer knowledge and the nature and purpose of the relationship, while identifying changes in customer behaviour, product use and transaction amounts. Monitoring can be continuous or event-triggered; peer comparison can be useful where appropriately designed.

**Implication for GF-M11:** explanations must be contextual. A transaction is not suspicious merely because it is large, international, cash-based, round-valued, frequent or associated with a particular country. The explanation should show which expectation or rule was used, why it is relevant to this customer/product/channel, what evidence supports the comparison, and which contextual facts are missing.

## 4. Analytical workflow and recommended capabilities

### 4.1 Intake and lineage

Accept an alert package from the institution's monitoring system, preserving the original alert and rule trace without mutation. Record:
- Institution/tenant and legal entity.
- Alert ID, source-system ID, source-system version and ingestion ID.
- Account/customer/beneficial-owner references using stable pseudonymous identifiers where possible.
- Triggered scenario, scenario version, parameter/threshold version and effective date.
- Original alert timestamp, event timestamps, processing timestamps and information cutoff.
- Original transaction references, source record IDs and immutable source hashes where available.
- Data lineage, ingestion status, deduplication status and correction/reversal metadata.

Reject ambiguous, malformed or incomplete identifiers with stable error codes. Preserve an explicit distinction between event time, value date, posting date, recorded/ingested time and model processing time. Late-arriving records must not silently contaminate a point-in-time explanation.

### 4.2 Evidence assembly

Build a bounded evidence bundle from sources authorised for the relevant institution, user, customer and case. Potential evidence classes include:
- Transaction and account records.
- Customer due diligence (CDD), KYC and beneficial-ownership data.
- Expected-activity and relationship-purpose profiles.
- Prior alerts and investigator dispositions, subject to retention, confidentiality and access controls.
- Customer explanations or statements, including who recorded them and when.
- Sanctions-screening results, with provider, list version, match confidence and human adjudication separated.
- Adverse-media results with publication date, retrieval date, source and entity-resolution confidence.
- Source-of-funds/source-of-wealth material.
- Counterparty and connected-account relationships.
- Relevant external advisories or institution risk assessments.

Every evidence item needs source, collection time, event time where applicable, jurisdiction, version, integrity status, access basis and freshness. The explainer must not state that a source was checked when it was unavailable, stale, out of scope or not supplied. “No match in the supplied screening data” is not equivalent to “not sanctioned”.

### 4.3 Explain the alert

A useful explanation should be concise first, inspectable second:
1. **Why it fired:** scenario/rule identifier, version, threshold, window and condition.
2. **What was observed:** exact transactions, dates, magnitudes, currency, direction, counterparties and relevant aggregate totals.
3. **What was expected:** the customer/account profile and its provenance, only when supplied and current.
4. **What changed:** differences from historical or peer expectations, with comparison window and population definition.
5. **Why it matters:** a cautious typology mapping and the observable indicators supporting it.
6. **What is unknown:** missing counterparties, unverified purpose, stale KYC, absent source-of-funds data, cutoff effects, incomplete linked-account coverage, reversals or contradictory evidence.
7. **What to investigate next:** targeted questions and evidence requests, never an automatic finding of guilt or an automated disposition.

Keep fact, computation, rule mapping and hypothesis in separate fields in the API response. Do not blend them in a free-form narrative.

### 4.4 Typology coverage

A controlled taxonomy may cover, among others:
- Structuring / threshold avoidance indicators.
- Rapid movement / pass-through activity.
- Layering indicators and circular flows.
- Third-party funding and unexplained incoming payments.
- Cash-intensive activity inconsistent with declared business profile.
- Cross-border flows inconsistent with expected geographies or counterparties.
- Trade-based money-laundering indicators.
- Mule-account and funnel-account indicators.
- Unusual dormant-account reactivation.
- Rapid account turnover or unexplained velocity.
- Unusual use of payment instruments, channels or intermediaries.
- Potential fraud-linked activity where the monitoring programme explicitly covers it.

These are **indicator categories**, not legal determinations. A typology label must come from a versioned scenario mapping or a separately evaluated classifier, and be labelled accordingly. Avoid treating “structuring” as a definitive conclusion from a pattern or as a simple threshold comparison. Scenario mappings should be institution-configurable and jurisdiction-aware.

### 4.5 Explainability and traceability

For each claim, expose a machine-readable citation to the evidence or deterministic fact that supports it. A robust schema could include:
`claim_id`, `claim_type`, `text`, `evidence_ids`, `source_ids`, `transaction_ids`, `rule_ids`, `calculation_id`, `as_of`, `confidence_or_status`, `limitations`.

Use exact deterministic arithmetic for amounts/counts wherever possible. Keep amounts in integer minor units and currency explicit. Use exact fractions or declared rounding rules for ratios. Never combine currencies without an explicit, timestamped FX source and policy. Keep signed flow direction explicit. Use event-time ordering and stable deterministic tie-breaks.

A statement that a rule fired historically must be sourced from the monitoring-system trace; recomputing a similar condition today does not prove that a particular historical rule fired. A relationship claim between two entities must cite evidence for the relationship itself; co-occurrence or shared geography is not proof of common control.

### 4.6 Analyst workflow

Suggested workflow:
- New alert enters an analyst queue with original priority and SLA.
- Explainer assembles an as-of evidence pack and generates a structured rationale.
- The analyst reviews citations, calculations, context, missing information and contradictions.
- The analyst records a disposition from institution-approved options, with reason codes and supporting notes.
- A supervisor reviews escalations and filing decisions according to policy.
- Any SAR/STR narrative is drafted, approved and filed only through the institution's authorised process.
- The institution records continuing-activity monitoring and follow-up, where required.

The model must not close, clear, escalate or file an alert. It may surface a suggested question or potential inconsistency, but it must not write the analyst's decision as if it had already happened.

## 5. SAR/STR drafting boundary

FinCEN's SAR narrative guidance is directly relevant to the quality of an explainer: narratives should be clear, concise, complete, factual and objective; identify who/what/when/where/why; state facts rather than conclusions; distinguish facts from suspicions; and avoid accusations. The FFIEC framework also separates the identification of unusual activity from SAR decision-making and completion/filing.

A future draft-assistance capability should:
- Populate only fields supported by the institution's evidence pack.
- Preserve exact dates, amounts, instrument/channel, account references and chronology.
- Explain why the activity departed from known or expected activity only when that expectation is documented.
- Separate the institution's actions from the activity itself.
- Explicitly label unverified customer explanations and third-party claims.
- Include source references and reviewer-visible omissions.
- Require human review and approval before export to a regulated filing channel.
- Keep SAR/STR content access-controlled and out of customer-visible surfaces.

SAR confidentiality is a hard control, not a UI preference. FinCEN describes the prohibition on notifying persons involved in a transaction that a SAR has been filed. SAR existence, filing status and protected content must not leak into customer communications, general account servicing views, broad analytics, public logs or unapproved third-party access. Jurisdictional rules for SARs, STRs, internal disclosures, retention and confidentiality differ; the institution must configure the correct legal entity and filing regime.

**Do not label the existing deterministic `draft` input as AI-generated SAR drafting.** A separately implemented text-generation component would require its own validation, access controls, prompt-injection defenses, factual citation checks, privacy review and human approval gate.

## 6. Regulatory and jurisdictional mapping

The current catalogue front matter lists US, UK and EU. That list should be treated as product scope metadata, not evidence of formal regulatory coverage or approval.

| Jurisdiction | Relevant regime / authority | Model implications |
|---|---|---|
| United States | Bank Secrecy Act (BSA), FinCEN SAR framework, FFIEC supervisory materials; institution-specific regulator requirements | Support the institution's BSA/AML policies, SAR review/filing roles, recordkeeping and confidentiality controls. Do not hard-code a single threshold as a universal suspiciousness rule. |
| United Kingdom | Proceeds of Crime Act 2002, Terrorism Act 2000, Money Laundering Regulations 2017, FCA financial-crime expectations and NCA SAR regime | Distinguish internal suspicious activity reports/escalations from external SAR submissions. Keep NCA submission authority and tipping-off restrictions with authorised staff. |
| European Union | Applicable national AML laws transposing AML directives; EBA ML/TF Risk Factors Guidelines; EU AML package and national FIU rules as they become applicable | Country-by-country legal entity, FIU, reporting and retention mappings are required. Do not present “6AMLD” as a single universal transaction-monitoring rulebook. |
| Cross-border | FATF Recommendations and national implementation | Use FATF standards as a reference baseline, not as directly enforceable legislation unless implemented in the relevant jurisdiction. |

Maintain a versioned regulatory mapping registry with: jurisdiction, legal entity type, obligation identifier, source URL, source publication/effective date, applicability decision, mapping owner, legal review date, model/scenario version, and review status. Every mapping must have a named institutional owner. Do not imply a scenario is compliant merely because a regulation name is displayed.

## 7. Model governance, validation and monitoring

The deterministic implementation itself is not a predictive model validation. Evaluate each layer separately.

### 7.1 Deterministic correctness
- Hand-calculated fixtures for aggregation, threshold comparisons, currencies, signs and time-window boundaries.
- Point-in-time tests proving late-arriving records are withheld.
- Reconciliation tests against the original monitoring-system trace.
- Source-ID and transaction-ID attribution tests.
- Duplicate, reversal, correction and cancelled-transaction tests.
- Input immutability, deterministic ordering, numeric overflow and malformed-input tests.
- Prompt/instruction injection in descriptions, customer statements and third-party text.
- Sensitive-value masking, role access and tenant isolation.
- Negative tests for legal conclusions, unsupported adverse claims, invented sources, unsupported numbers and incorrect historical claims.

### 7.2 Explanation quality
Create a blinded, independently labelled evaluation set at the case level, stratified by:
- Institution type and business line.
- Product, payment rail and transaction channel.
- Jurisdiction and relevant legal entity.
- Typology and scenario version.
- Alert disposition and outcome, where available.
- Data completeness and late-arriving evidence.
- Customer segment and legitimate activity patterns.

Measure:
- Claim-level factual precision and evidence-citation coverage.
- Unsupported-claim rate and omitted-material-fact rate.
- Numeric, currency, direction, date and entity-attribution accuracy.
- Rule-trace reconstruction accuracy.
- Correct treatment of absent/stale/contradictory evidence.
- Human correction rate and materiality of corrections.
- Analyst time-to-understanding and time-to-disposition, with controlled comparisons.
- Inter-analyst agreement and reviewer disagreement.
- Performance by typology, channel, customer segment and jurisdiction.

Do not report classifier precision/recall/F1 unless a defined classifier is actually present and evaluated against a labelled holdout set. Do not call a template checker’s recall “AML detection recall”.

### 7.3 Monitoring effectiveness

For the institution's underlying detection systems, track scenario/typology performance and outcomes rather than optimising to alert volume alone:
- Alerts, investigated alerts and escalations by scenario/typology.
- SAR/STR decision and filing rates by typology, with the limitations of those labels disclosed.
- Confirmed true-positive / false-positive categories where a defensible adjudication exists.
- Alert ageing, SLA breaches and backlog.
- Duplicate-alert rate and analyst re-open rate.
- Data quality, coverage, feed latency and missingness.
- Scenario threshold and rule-version changes.
- Drift in customer activity and in alert populations.
- Analyst capacity and workload by queue.
- Quality assurance findings and independent validation outcomes.

A falling SAR rate or rising alert close rate is not by itself proof that a monitoring system is better. Labels derived from SAR filing are selective and are not equivalent to ground truth for criminal activity. Use multiple measures and documented sampling.

### 7.4 Change control

Every scenario, taxonomy mapping, prompt/template, evidence connector, checker pattern and output schema change should be versioned and auditable. Require pre-release testing, approval by the designated financial-crime control owner, regression evaluation, effective dates and rollback. Maintain a clear separation between model feedback, analyst correction and a change to institution-controlled monitoring rules.

## 8. Security, privacy and resilience controls

Recommended minimum controls:
- Tenant isolation and purpose-limited access; least privilege and segregation of duties.
- Encryption in transit and at rest; managed keys and rotation.
- Access logging for case files and SAR/STR-related material.
- Redaction/tokenisation of personal data where possible.
- Data minimisation and configurable retention/deletion by legal entity and record class.
- No training on customer case data by default; no cross-tenant learning without a separately authorised lawful basis, governance and technical controls.
- Secrets management and authenticated service-to-service ingestion.
- Immutable audit trail of source evidence, explanation version, reviewer action and export.
- Prompt-injection controls: treat source text as data, not instructions; never let a description change policies, tools or case state.
- Availability/failure states that preserve the source alert and queue SLA; explainer failure must not suppress monitoring alerts.
- Graceful degradation when external data sources are unavailable or stale.
- Incident response, breach notification and backup/recovery procedures appropriate to the institution.

A “zero data retention” or “data never shared” claim must not be published unless the actual deployment, logs, observability, backups, providers and contractual subprocessors support it.

## 9. Proposed API/result contract

Keep the existing `explain_alert` deterministic contract stable. If richer narrative, LLM generation or integrations are added, expose them as separate, versioned components and never silently broaden the existing module's guarantees.

Suggested outer envelope:

```json
{
  "model": "transaction-monitoring-explainer",
  "version": "tm-explainer-1.2.0",
  "experimentStatus": "not_run",
  "caseId": "opaque-case-reference",
  "informationCutoff": "2026-12-01",
  "sourceAlert": {
    "system": "institution-monitor",
    "alertId": "opaque-alert-id",
    "scenarioId": "scenario-versioned-id",
    "scenarioVersion": "3.4.1",
    "triggeredAt": "2026-11-30T10:15:00Z"
  },
  "facts": [],
  "calculations": [],
  "ruleReconciliation": [],
  "typologyMappings": [],
  "explanation": [],
  "missingInformation": [],
  "limitations": [],
  "draftAssistance": {
    "status": "not_supported",
    "requiresHumanApproval": true
  },
  "disposition": {
    "sourceValue": "open",
    "outputValue": "open",
    "changed": false,
    "authority": "analyst_only"
  },
  "audit": {
    "evidenceManifestHash": "sha256:...",
    "generatorVersion": "..."
  }
}
```

This is an illustrative integration envelope, not a schema already implemented in the repository. Use the repository's shared result envelope and evidence-ingestion contracts when integrating; do not create a competing contract without coordinating with the owning issues.

## 10. Prioritised roadmap

| Priority | Workstream | Deliverable | Acceptance gate |
|---|---|---|---|
| P0 | Scope and copy accuracy | Align public page/demo with deterministic template and checker; mark SAR generation/retraining as not supported until implemented | Product copy review and automated page assertions |
| P0 | Evidence lineage | Bind each explanation claim to evidence/fact IDs, source IDs, event time, ingestion time and information cutoff | Point-in-time and attribution tests |
| P0 | Rule trace integrity | Preserve original monitoring-system trace and explicit recomputation reconciliation | Hand-calculated rule replay suite |
| P0 | Human control | Keep all disposition, escalation and filing actions analyst-only | Negative tests and authorisation tests |
| P1 | Contextual explanations | Add versioned customer expected-activity context and explicit comparison windows | Case-level analyst-reviewed evaluation |
| P1 | Typology taxonomy | Versioned, jurisdiction-aware mapping with source and owner | Mapping review and regression fixtures |
| P1 | SAR/STR draft assistance | Separate component; structured field population and evidence-cited narrative draft | Independent factuality/privacy validation and approval workflow |
| P1 | Performance and fairness | Blinded evaluation across typologies, channels, customer segments and jurisdictions | Preregistered metrics and acceptance thresholds |
| P2 | Feedback governance | Separate analyst dispositions from confirmed outcomes; controlled model/scenario feedback process | Label quality, leakage and drift controls |
| P2 | Monitoring operations | Queue SLA, drift, alert quality and scenario-level dashboards | Operational readiness and independent control testing |

## 11. Open research questions and gaps

1. **What does “typology tagged 9” mean?** Define the taxonomy, version, coverage and whether it is a rule mapping or an independently evaluated classifier.
2. **What is “100% alerts explained”?** Define denominator, exclusions, failed/partial explanations and period. A successful response envelope is not necessarily a useful explanation.
3. **How was “12s median draft time” measured?** Define whether this is explanation generation, analyst drafting, or full case handling, and report sample size and percentile distribution.
4. **Which data sources are actually integrated?** Current deterministic input explicitly declares evidence availability; it does not itself demonstrate working KYC, sanctions, adverse-media or source-of-funds connectors.
5. **What is the SAR draft boundary?** Current module checks caller-supplied draft sentences; generation and submission are not supported.
6. **What does retraining mean?** Current implementation does not train a typology model. Analyst feedback must not be described as training unless a controlled pipeline, labels, data lineage, evaluation and release governance exist.
7. **Which legal regimes are in scope?** US/UK/EU tags require entity-specific applicability and local legal review before they become claims of coverage.
8. **How is checker recall established?** Current pattern-based checking can miss paraphrases and context-dependent claims. The merged claim-review work added stricter evidence-claim controls but explicitly leaves fresh independent blinded evaluation open.
9. **How are legitimate customer behaviours represented?** Cash-intensive merchants, remittance, payroll, treasury and seasonal businesses require contextual calibration to prevent systematic over-alerting.
10. **How are linked accounts and counterparties attributed?** Avoid unsupported graph/relationship assertions; require direct evidence and exact source references.

## 12. Recommendations for the existing model page

Keep the existing $199/month and Beta metadata unchanged unless Product decides otherwise. The current record's US/UK/EU scope should remain clearly described as intended coverage, not regulatory certification.

Suggested revised lead:

> Explains alerts from an institution's existing transaction-monitoring system with evidence-linked rationales, deterministic rule reconciliation, typology mappings and explicit investigation gaps. Supports analyst review; it does not determine criminality, change alert dispositions or file regulatory reports.

Suggested “What it does” copy should explicitly state that the current engine uses deterministic templates and a pattern-based grounding checker. If draft checking is shown, name it accurately as **review of analyst-supplied draft text**, not generated SAR drafting. Keep “SAR/STR draft generation” as a roadmap capability until a separate component has passed validation and approval gates.

The interactive demo should:
- Label all rows and metrics as illustrative/synthetic.
- Show alert/rule ID, window, scenario version, evidence citations and reconciliation state.
- Show withheld late-arriving transactions and missing-information questions.
- Distinguish a configured typology mapping from a prediction.
- Show “Not supported” for SAR filing and any unsupported draft-generation action.
- Preserve the original disposition visibly and show that the explainer did not change it.
- Include accessible loading, error, stale-data and partial-evidence states.

## 13. Sources

### Regulatory and supervisory sources
1. **European Banking Authority**, *Guidelines on ML/TF risk factors* (EBA/GL/2021/02, consolidated with EBA/GL/2023/03). Relevant provisions include ongoing monitoring and transaction monitoring, including risk-sensitive frequency/intensity, real-time versus ex-post selection, current customer information and timely review of flagged activity. [EBA consolidated guideline PDF](https://eba.europa.eu/sites/default/files/document_library/Publications/Guidelines/2023/EBA-GL-2023-03/1061654/Guidelines%20ML%20TF%20Risk%20Factors_conslidated.pdf.pdf) · [EBA landing page](https://www.eba.europa.eu/legacy/regulation-and-policy/regulatory-activities/anti-money-laundering-and-countering-financing-1)
2. **FFIEC**, *BSA/AML Examination Manual — Suspicious Activity Reporting*. Describes the five interdependent components of monitoring/reporting, risk-profile-based monitoring, alert management, SAR decision-making and ongoing-activity monitoring. [Manual section](https://bsaaml.ffiec.gov/manual/AssessingComplianceWithBSARegulatoryRequirements/04) · [Examination procedures](https://bsaaml.ffiec.gov/manual/AssessingComplianceWithBSARegulatoryRequirements/04_ep)
3. **FATF**, *Risk-Based Approach Guidance for the Banking Sector*. Describes ongoing monitoring against customer knowledge, relationship purpose, changes in customer profiles and peer-group comparisons. [FATF guidance PDF](https://www.fatf-gafi.org/content/dam/fatf-gafi/guidance/Risk-Based-Approach-Banking-Sector.pdf)
4. **FinCEN**, *Comprehensive SAR Filing Guide for Financial Institutions*. Describes SAR narrative quality principles: clarity, completeness, factuality, objectivity, transaction-level detail and separation of facts from conclusions. [FinCEN SAR Filing Guide](https://www.fincen.gov/resources/sar/sar-filing-guide/)
5. **FinCEN**, *SAR Confidentiality Requirements and Information Sharing*. Describes confidentiality requirements and restrictions on notifying persons involved in a transaction that a SAR has been filed. [FinCEN SAR confidentiality](https://www.fincen.gov/resources/sar/sar-confidentiality/)
6. **Joint Money Laundering Steering Group**, *Guidance Part I* (June 2023, updated November 2024). Notes that transaction monitoring is dynamic and system rules/thresholds should be reviewed regularly, with changes documented. [JMLSG guidance PDF](https://www.jmlsg.org.uk/wp-content/uploads/2024/11/JMLSG-Guidance-Part-I_June-2023-updated-Nov-2024.pdf)
7. **Joint Money Laundering Steering Group**, *Guidance Part II* (June 2023, updated December 2025). Discusses ongoing monitoring of business relationships and risk-based intensity/frequency. [JMLSG guidance PDF](https://www.jmlsg.org.uk/wp-content/uploads/2026/04/JMLSG-Guidance-Part-II_June-2023_updated-Dec-2025.pdf)

### Repository sources
8. GeFi model page: [`_models/transaction-monitoring-explainer.md`](https://github.com/GenerativeFinance/gefi/blob/main/archive/2026-jekyll-claims/_models/transaction-monitoring-explainer.md)
9. GeFi deterministic engine: [`gefi_quant/tm_explainer.py`](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/tm_explainer.py)
10. GeFi tests: [`tests/test_tm_explainer.py`](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/test_tm_explainer.py)
11. GeFi implementation handoff: [`TM-EXPLAINER-HANDOFF.md`](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/TM-EXPLAINER-HANDOFF.md)
12. GeFi claim-review work: [PR #555](https://github.com/GenerativeFinance/gefi/pull/555), merged 6 December 2026. The PR body records 45 transaction-monitoring tests passing and notes that archived blinded holdout results were not rescored and fresh independent blinded evaluation and analyst review remain required.

---

## Research conclusion

The strongest defensible product is not “AI decides which customers are laundering money.” It is **a deterministic, auditable explanation and investigation-support layer that makes existing monitoring alerts easier to reconstruct, challenge and review**. Its credibility will depend less on a confident narrative or a headline accuracy percentage than on source lineage, point-in-time correctness, transparent unknowns, reproducible calculations, defensible typology mappings, human control and independent evaluation.
