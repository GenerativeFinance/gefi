# GF-M09 rule-based vendor risk assessment and incident replay (issue #122)

`gefi_quant.vendor_risk.assess_vendors` and `replay_incidents`, version `vendor-risk-1.0.0`. This is a deterministic, model-local rule engine for the Vendor Risk AIOps catalogue item. It applies versioned scoring rules supplied by the caller to approved vendor records with dated evidence. It does not train a predictive model, extract contract clauses, use NLP, or generate assurance statements. Every result carries `assuranceStatements: none_generated...`. GF-M09 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `asOf` date (the information cutoff), `currency`, `minorDigits`.
- `ruleSet`: `version` id; non-negative decimal `weights` for `financial`, `operational`, `cyber` and `concentration` (sum > 0); integer `evidenceMaxAgeDays` for `financial` and `cyber`; `incidentLookbackDays`; `incidentPoints` for `material` and `minor` in [0,1]; `reviewThreshold` in [0,1]; `materialChangeDelta` in (0,1].
- `vendors` (1–2000): `{id, legalName, taxId (string or null), country (ISO-2), category, approvalStatus approved|pending|rejected, annualSpendMinor (integer >= 0)}`.
- `evidence` (<= 20000): `{id, vendorId, component financial|cyber, observedOn, riskScore in [0,1], source}`.
- `incidents` (<= 20000): `{id, vendorId, occurredOn, reportedOn >= occurredOn, severity material|minor}`.
- `assess_vendors` also takes `priorAssessments`: `{vendorId, ruleVersion, asOf < asOf, compositeScore}`, at most one per vendor.
- `replay_incidents` takes the same records plus strictly increasing `checkpoints` (1–366 dates) and `horizonDays`.

## Decision rules (also returned in `rules`)
- Only `approved` vendors are scored or included in the spend denominator. Unapproved vendors are listed in `excludedNotApprovedVendors`, and they still take part in identity-merge checks.
- Point in time: evidence with `observedOn > asOf` and incidents with `reportedOn > asOf` are withheld. They are counted in `withheld`.
- Evidence selection: the latest admitted evidence per (vendor, component). Two items on the same date are rejected (`EVIDENCE_DATE_CONFLICT`).
- Freshness: evidence is `current` iff `(asOf - observedOn).days <= evidenceMaxAgeDays[component]`. Otherwise it is `expired`. No admitted evidence gives `missing`. An expired score is kept only as `lastObservedRiskScore`. Its component score and contribution are `null`. It never enters the composite and is never imputed. A favourable expired value therefore cannot improve the score.
- Operational: `min(1, material*points.material + minor*points.minor)`, counting incidents with `occurredOn` in (asOf - lookback, asOf] and `reportedOn <= asOf`. An empty feed scores 0, and this holds for the supplied feed only.
- Concentration: vendor spend / approved total spend, as an exact ratio. It is `missing` when the total is 0. The result also returns `spendConcentrationHhi = sum share^2`.
- Composite: `sum(w_i*s_i, current) / sum(w_i, current)`. It is `null` if no component is current. Decomposition: `contribution_i = w_i*s_i / sum(w_current)`, and the contributions sum exactly to the composite. `weightCoverage = sum(w_current)/sum(w)`. `compositeBounds` give lower (non-current components = 0) and upper (= 1) over all weights, which keeps missing evidence explicit.
- Actions: `risk_review` iff composite >= `reviewThreshold`. `evidence_refresh:<component>` for each expired or missing component. `identity_review` iff the vendor is in a merge-candidate group. `monitor` only when there is no other action. `reviewQueue` lists vendors whose actions are not just monitor.
- Material change: when a prior exists, a case opens iff the composite is null, |proposed - prior| >= `materialChangeDelta`, or the rule version differs. The case has a deterministic `caseId` (`VR-` + sha256(vendor|asOf|ruleVersion)[:16]), status `open`, its reasons, the prior and proposed scores, the delta and a component snapshot. `publishedScore` stays at the prior (`scoreState: held_pending_case`). Otherwise `scoreState` is `updated` or `initial`.
- Identity merge: vendors are grouped by normalized taxId (uppercase alphanumeric). They are also grouped by normalized legal name (lowercase alphanumeric, trailing corporate suffixes dropped) together with country. A group can be flagged `conflicting_tax_ids` or `conflicting_countries`. Each group reports `approvedSpendShareIfMerged`. The action is always `manual_review_no_auto_merge`, and spend is never combined in scoring.

## Replay (`replay_incidents`)
- Each checkpoint `t` is scored with `asOf = t` (point in time; future evidence and incidents are withheld and counted per checkpoint). The model alerts when the vendor gets a `risk_review` action.
- Declared baseline `incident_history_baseline`: alert iff the vendor has at least one incident (any severity) with `reportedOn <= t` and `occurredOn` in (t - lookback, t].
- An alert (v, t) is a true positive iff v has a material incident with `occurredOn` in (t, t + horizonDays]. The evaluated incidents are the material incidents of approved vendors with `occurredOn` in (first checkpoint, last checkpoint + horizon].
- A material incident is missed iff v has no alert at any t in [occurredOn - horizon, occurredOn). `leadDays` = occurredOn - earliest qualifying alert. For missed incidents, `reactiveDetectionDelayDays` = first alert checkpoint >= occurredOn, minus occurredOn (`null` if v is never alerted).
- Each policy reports: alert precision, missed material incidents (with their ids), reviewer workload (total alerts, per checkpoint, and mean per checkpoint), mean lead days, mean reactive delay and per-category breakdowns. `sourceCoverageByCategory` gives current/expired/missing rates over (vendor, financial|cyber, checkpoint) slots.
- Material-change case holding is not applied in replay; the proposed scores are evaluated.

## Units and exactness
Scores, shares, rates and means are exact `{numerator, denominator}` ratios. Spend is in minor units as integer strings. Ages and delays are calendar days. A top-level `units` dict declares each unit. Inputs are never mutated, and outputs are sorted by vendor id, category and checkpoint.

## Failure states
`INPUT_FIELDS`, `RECORD_COUNT`, `INVALID_ID`, `INVALID_NAME`, `INVALID_TAX_ID`, `INVALID_COUNTRY`, `INVALID_APPROVAL_STATUS`, `INVALID_AMOUNT`, `NEGATIVE_DOMAIN`, `INVALID_CURRENCY`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `INVALID_DATE`, `SCORE_RANGE`, `WEIGHT_RANGE`, `WEIGHTS_ZERO`, `CHANGE_DELTA_RANGE`, `DUPLICATE_VENDOR_ID`, `DUPLICATE_EVIDENCE_ID`, `DUPLICATE_INCIDENT_ID`, `DUPLICATE_PRIOR`, `UNKNOWN_VENDOR`, `INVALID_COMPONENT`, `INVALID_SEVERITY`, `EVIDENCE_DATE_CONFLICT`, `REPORTED_BEFORE_OCCURRED`, `PRIOR_NOT_BEFORE_ASOF`, `CHECKPOINT_ORDER`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_vendor_risk.py` has 12 methods:
- hand-computed component scores and composites (.5 / .3 / .05), with exact decomposition sums;
- expired evidence is never current: an expired score of 0 does not change the composite, and the 180/181-day boundary is checked; no assurance is generated;
- future evidence and incidents are withheld and counted, and become admissible at a later asOf (.625);
- exact spend shares and HHI (.46, 1/3), with unapproved vendors excluded;
- missing evidence stays explicit, with weight coverage 1/2 and bounds 1/40..21/40;
- a material change opens a deterministic case and holds the published score; a rule-version change also opens a case;
- supplier-identity merge candidates on taxId and on name+country, plus a conflicting-tax-id case;
- a hand-computed three-checkpoint replay against the baseline: precision 1/3 vs 0, missed 1 vs 2, lead 19 days, reactive delay mean 13, workload [1,1,1] vs [0,2,3], and coverage 3/4 (cloud) and 1/2 expired / 1/2 missing (logistics);
- the decomposition invariant over 60 deterministic weight sets;
- specific error codes;
- `proof_required` blocked;
- immutability and determinism.

Observed results: 12/12 for the module. The full quant suite ran 304 tests, all OK (this includes concurrently added modules).

## Not claimed
These are arithmetic conformance tests on synthetic fixtures, not evidence of predictive or operational utility. The rule weights, thresholds, evidence ages and incident points are declared by the caller; none was chosen from replay outcomes. Risk scores in evidence are taken as supplied. Source authenticity, questionnaire content and certification validity are not verified. There is no contract-clause extraction, NLP summary or service-dependency graph; concentration is spend-based only. Identity merging is a candidate check, not entity resolution. No data split, information-cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## `vendor-risk-1.1.0`: incident coverage, receipt dates and exact priors (#122)

`gefi_quant.vendor_risk_coverage.assess_vendors_with_coverage` keeps the 1.0.0 scoring rules and changes three input meanings:

- Operational risk is current only when a declared incident feed covers the lookback window and is recent enough. Otherwise it is a gap, and incidents already known still raise the lower bound. When the mean of the remaining components would fall below that bound, `compositeScore` is null: the prior is held with a `composite_not_computable` case, or nothing is published when there is no prior.
- Evidence is admitted by `receivedOn`, not `observedOn`. A row received after `asOf` is counted and cannot change the assessment through the same-date conflict check.
- A prior score may be the exact ratio an earlier assessment published.
- Vendors are paired only on a usable identity. In 1.0.0 the tax ids `-` and `.` match each other, and names written in a non-Latin script all match within a country. Here a tax id needs a letter or digit, and names keep the letters of every script. One company written in two scripts is not paired by name.

With full coverage and same-day receipt every score equals 1.0.0. The version is declared, not dispatched. The retained GF-M09 outcomes (replay inconclusive, reviewer case failed) are unchanged, and 1.1.0 was not studied.
