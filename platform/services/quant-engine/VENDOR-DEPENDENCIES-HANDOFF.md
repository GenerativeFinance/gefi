# GF-M09 slice 2: vendor service-dependency graph and assurance-summary grounding check (issue #122)

`gefi_quant.vendor_dependencies.analyse_dependencies` and `check_assurance_summary`, version `vendor-dependencies-1.0.0`. This is a deterministic, model-local addition to the Vendor Risk AIOps catalogue item. It computes exact dependency-concentration measures over a dependency graph declared by the caller. It also accepts or rejects summary sentences supplied by the caller against dated certification, evidence and questionnaire facts. It discovers no dependencies, verifies no sub-processor lists, and never writes or rewrites text (`assuranceStatements: none_generated...`). GF-M09 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`vendor-risk-1.0.0`, `gefi_quant/vendor_risk.py`) is unchanged. `check_assurance_summary` reuses its `_rules`, `_vendors` and `_evidence` parsers unchanged. It also reuses `_assess`, with an empty incident feed, for point-in-time evidence freshness. Vendor, rule-set and evidence records therefore use exactly the slice-1 schema and failure codes. `analyse_dependencies` has its own minimal node schema.

## Scope and inputs
- `analyse_dependencies`:
  - `graphVersion` id;
  - `vendors` (1–5000): `{id}`;
  - `subProcessors`: `{id, subProcessorIds}`. Sub-processors may use further sub-processors (nth parties); cycles are rejected;
  - `services`: `{id, vendorId, subProcessorIds}`;
  - `processes` (>= 1): `{id, critical (bool), requirements: [{id, serviceIds (>= 1)}]}`.
  
  Ids are unique across all node types.
- `check_assurance_summary`:
  - `asOf`;
  - the slice-1 `ruleSet`, `vendors` and `evidence`;
  - `certifications`: `{id, vendorId, scheme, validFrom, validUntil >= validFrom, recordedOn}`;
  - `questionnaires`: `{id, vendorId, completedOn, recordedOn >= completedOn}`;
  - `assurancePolicy`: `{requiredCertifications (schemes), questionnaireMaxAgeDays}`;
  - `sentences` (1–2000): `{id, vendorId, text (1–1000 chars), assertions: [{subject, polarity positive|negative}]}`. The subject is `certification:<scheme>`, `evidence:financial`, `evidence:cyber` or `questionnaire`.
  
  Schemes are compared in compact form (lowercase alphanumerics, so `ISO 27001` = `iso27001`).

## Decision rules (also returned in `rules`)
- Service parties = its vendor plus the transitive closure of its sub-processors. A service is unavailable iff any of its parties is. A process is disrupted iff some requirement has every listed service unavailable; any one listed service satisfies a requirement.
- Reach: a party reaches a process iff it is a party of any service in any of the process's requirements. `criticalReachShare` = critical processes reached / all critical processes, and is null when there are none.
- Single points of failure: a party whose unavailability alone disrupts at least one critical process. For each requirement these are exactly the parties common to all listed services. This is cross-checked against brute-force failure evaluation over 40 graphs. `criticalDisruptionShare` = critical processes disrupted / all critical processes.
- Redundancy per requirement is `single_service`, `single_vendor` or `multi_vendor`. Hidden concentration is a `multi_vendor` requirement whose services still share a sub-processor: the vendor redundancy is defeated by a fourth or nth party.
- Tier: vendors are 3. Sub-processors get the minimum layer over paths (4 = fourth party, 5 = fifth...). A sub-processor that is never referenced gets null.
- Sub-processor overlap: each vendor's sub-processor set is the union over its services. For every vendor pair sharing at least one sub-processor the result reports shared, union and `jaccard = shared/union`. `bySubProcessor` lists the upstream vendors.
- Only single-party unavailability is modelled. Correlated or multi-party failures are not evaluated.
- Facts are point in time: certifications and questionnaires with `recordedOn > asOf`, and evidence with `observedOn > asOf`, are withheld and counted.
- Certification status per (vendor, scheme): `current` iff some admitted record has validFrom <= asOf <= validUntil. Otherwise `expired` iff some validUntil < asOf, otherwise `not_yet_valid`, otherwise `absent`.
- Evidence status is the slice-1 `evidenceFreshness` status (`current`/`expired`/`missing`). It is `not_assessed` for vendors that are not approved.
- Questionnaire status: from the latest admitted `completedOn`, `current` iff age <= `questionnaireMaxAgeDays`, else `stale`. With none admitted it is `missing`.
- Declared assertions: a positive assertion is grounded only on a `current` fact. A negative assertion on a `current` fact is also rejected as ungrounded.
- Text screen (lexical, fail closed):
  - Preprocessing: text is lowercased, `n't` becomes `not` and hyphens become spaces. It is split into clauses on punctuation and on but/while/whereas/although/though/however.
  - Subjects: certification schemes, `financial`, `cyber`, `questionnaire(s)`. Positive and negation terms are fixed lists, returned in the module. Positive phrases such as "no issues" are removed before negation is judged.
  - For a clause mentioning a subject whose fact is not current: a positive term without negation is rejected (`positive_language_on_<status>_<kind>`). A positive term with negation is rejected unless the sentence declares that subject negative (`ambiguous_language_on_...`).
  - A positive, unnegated clause with no subject is rejected (`unattributed_positive_assurance_language`).
  - Positive unnegated text on a subject the sentence declared negative is rejected (`text_contradicts_declared_negative`).
- Any positive claim, declared or textual, about a vendor that is not approved is rejected.
- Sentences are only accepted or rejected, each with its reason codes and clause analysis. `summary.status` is `grounding_rejected` if any sentence is rejected, else `grounding_passed`.

## Units and exactness
Shares and Jaccard values are exact `{numerator, denominator}` ratios. Counts are integers. Ages are calendar days. A top-level `units` dict declares each unit. Inputs are never mutated. Outputs are sorted by id, so the result does not depend on input order (tested by reversing every list).

## Failure states
- Graph: `INPUT_FIELDS`, `RECORD_COUNT`, `INVALID_ID`, `DUPLICATE_NODE_ID`, `UNKNOWN_VENDOR`, `UNKNOWN_SUBPROCESSOR`, `UNKNOWN_SERVICE`, `DUPLICATE_REFERENCE`, `DUPLICATE_REQUIREMENT_ID`, `INVALID_FLAG`, `DEPENDENCY_CYCLE`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.
- Summary: `INVALID_SCHEME`, `DUPLICATE_SCHEME`, `INVALID_SUBJECT`, `INVALID_POLARITY`, `DUPLICATE_ASSERTION`, `DUPLICATE_SENTENCE_ID`, `INVALID_TEXT`, `DUPLICATE_CERTIFICATION_ID`, `CERT_VALIDITY_ORDER`, `DUPLICATE_QUESTIONNAIRE_ID`, `RECORDED_BEFORE_COMPLETED`, `INVALID_DATE`, `INVALID_INTEGER`, plus the slice-1 vendor, rule-set and evidence codes (e.g. `SCORE_RANGE`, `WEIGHT_RANGE`, `EVIDENCE_DATE_CONFLICT`).

## Tests
`tests/test_vendor_dependencies.py` has 11 methods:
- hand-computed reach and disruption shares (2/3, 1/3, 0), tiers 3/4/5 and max-reach parties;
- single points of failure SX, SY (fourth/fifth party), VA and VC; hidden concentration on P1.r1, where vendors VA and VB both run on SX; and P4 without a single point of failure;
- exact sub-processor overlap (Jaccard 1, then 2/3 and 1/3 after a change);
- the intersection rule equals brute-force single-failure evaluation over 40 deterministic graphs;
- graph error codes, including two cycle cases;
- grounding rejects positive claims on an expired certification, expired cyber evidence, a stale questionnaire, an absent certification (withheld record), missing evidence, and a declared-only paraphrase; a current claim is accepted;
- the fact table is point in time, with slice-1 freshness ages 183/275 days, and the certification validity boundary (current on validUntil, expired the next day);
- negation handling: declared negatives accepted, mixed clauses need a declaration, unattributed language rejected, "no issues" not treated as a negation, negative claims on current facts rejected, text contradicting a declaration rejected, and a not-approved vendor rejected;
- summary error codes;
- `proof_required` blocked for both functions;
- immutability and input-order independence.

Observed results: 11/11 for the module. The full quant suite ran 701 tests, all OK (this includes concurrently added modules).

## Not claimed
These are arithmetic and rule conformance tests on synthetic fixtures. They are not evidence of operational resilience or of summary quality. The dependency graph is taken as declared: no discovery, no verification of sub-processor disclosures, no capacity, recovery-time or multi-party failure modelling.

The grounding check is a lexical screen with fixed term lists plus declared assertions. It is not NLP or a semantic proof. A paraphrase with no listed subject or term is caught only when its assertion is declared. The screen fails closed, so some true sentences are rejected. Certificate authenticity, scope and questionnaire content are not verified. No contract-clause extraction or summary generation is included.

No data split, information-cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Model-version declaration (2026-12-14, #122 criterion 1)
`declarations/vendor-dependencies-1.0.0.json` declares this version for GF-M09 (`model-vendor-risk-aiops`, `vendor-dependencies-1_0_0`). It follows the `vendor-risk-1.0.0` declaration (#1073). The producer and its import closure (`vendor_risk.py`, `reference_common.py`, `cash.py`, `__init__.py`) are pinned by SHA-256 exactly as they are on main; no producer byte changed.

- Entries: `analyse_dependencies` (`inputSchema`/`outputSchema`) and `check_assurance_summary` (`additionalEntries[0]`). The summary input reuses the slice-1 `ruleSet`, `vendors` and `evidence` schemas.
- Units come from the module's `UNITS`. Shares and Jaccard are exact ratios. Missing-value behaviour is declared: null shares with no critical process; absent, expired and not_yet_valid certifications; stale and missing questionnaires; expired and missing evidence; not_assessed for vendors that are not approved; point-in-time withholding by `recordedOn`/`observedOn`.
- Permitted use is private research triage only. `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY` from both entries. The limitations are listed: single-party failures only; a caller-declared graph; a lexical screen that fails closed and can reject true sentences; synthetic only; no utility claim.
- `declarations/vendor-dependencies-1.0.0-example.json` is hand-derived:
  - The graph has a fourth party SX, with fifth party SY, shared by vendors VA and VB. This creates hidden concentration on a multi-vendor requirement and makes SX and SY single points of failure. Critical shares are 1/3 and 2/3, and the VA-VB Jaccard is 2/3.
  - The summary has three sentences. One grounded positive sentence (current SOC2) is accepted. One positive sentence is rejected: it claims an expired ISO 27001 certification, whose renewal was recorded after asOf, and a stale questionnaire (548 days). One declared-negative sentence about expired cyber evidence is accepted.
- `evaluation/tests/test_vendor_dependencies_declaration.py` (8 tests, collected by the python-evaluation-tests lane) covers:
  - schema validity, and that each example output equals the producer output;
  - an independent brute-force recomputation of shares, single points of failure and Jaccard, plus a hand recomputation of the summary facts and verdicts;
  - missing, not-yet-valid and not-approved facts never grounding a positive claim;
  - typed refusals (cycle, unknown service or sub-processor, duplicate id, certification order, recorded-before-completed, invalid subject);
  - that the pins match the import closure;
  - that the retained GF-M09 attempts are unchanged: incident replay INCONCLUSIVE (`a119a084…`) and reviewer case FAILED 35/36 (`810528f0…`).

Still open for #122 (not delivered here; each needs its owner):
- `vendor-identity-eval-1.0.0` has no declaration yet. It is a research evaluation module.
- Authorized durable runs, the case and result/attempt/receipt reader, and persistence with current source-document rights are owned by S06 (#82) with S04 (route registration, migrations, authorization).
- Admitting a GF-M09 result into the shared result envelope and the scheduled statistical tier is owned by S09/S08 (admission, protocols) and S02 (CI lanes).
- Permitted, independently adjudicated vendor, incident, identity and reviewer data with recorded rights is the repository owner's decision (#85; DEC-04 #1257). Until then the empirical metrics stay not_run.
- Real reviewer dispositions need qualified human reviewers under the review-independence policy (DEC-05 #1258). A simulated disposition never counts.
- Moving the catalogue and model page beyond planned / not_run is owned by S13 (capability register) and S11 (status mapping).
