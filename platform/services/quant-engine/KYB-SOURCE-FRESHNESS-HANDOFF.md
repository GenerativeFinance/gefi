# GF-M15 slice 3: registry source freshness and stale-record exclusion (issue #128)

`gefi_quant.kyb_source_freshness` provides `assess_source_freshness` and `evaluate_freshness_cases`, version `kyb-source-freshness-1.0.0`. This is a deterministic, model-local freshness layer for the KYB Graph catalogue item:
- every registry record is aged at a declared as-of date against a declared per-registry maximum;
- stale records are excluded from ownership and reported, never treated as current;
- the unresolved-exposure share is recomputed with them excluded;
- freshness and coverage are reported by registry.

GF-M15 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`kyb-graph-1.0.0`, `gefi_quant/kyb_graph.py`) and slice 2 (`kyb-review-metrics-1.0.0`) are unchanged. `analyse_kyb_graph` from slice 1 is reused as-is twice: a baseline run on every record, and a fresh run on fresh records only. The module also reuses `fields`, `identity`, `ratio`, `metadata`, `blocked`, `integer` and `day`.

## Scope and inputs
- `assess_source_freshness`:
  - The slice-1 graph fields: `informationCutoff`, `matchRules`, `records`, `ownershipEdges`, `subject` and `beneficialOwnerPolicy`.
  - `asOfDate`, which must be >= `informationCutoff`.
  - `freshnessPolicy` (1–100): `{registry, maxAgeDays}`, where `maxAgeDays` is 0..36,600 and `registry: null` covers records without a registry. Every registry present among the records must have a policy.
- `evaluate_freshness_cases`: `cases` (1–200) `{caseId, analysis, label: {cleanCoverage, labelledDate, reviewerId}}`. `analysis` is the config above with `requestedAssurance: none`.

## Decision rules (also returned in `rules`)
- Record status:
  - `withheld_after_cutoff` when observedDate > informationCutoff (the slice-1 point-in-time rule; no age is given);
  - otherwise `ageDays = asOfDate - observedDate`, and the record is `stale` when ageDays > maxAgeDays, else `fresh`. An age equal to the maximum is fresh.
- Stale exclusion:
  - Stale records are removed from the fresh run.
  - Every ownership or control edge with a stale owner or owned record is excluded and listed with the reason `references_stale_record`.
  - Slice 1 is rerun on the fresh evidence. Its owners, unresolved nodes, cycles, beneficial owners and control indicators are returned under `freshAnalysis`.
- Recomputed exposure: `unresolvedExposure` reports `freshOnly`, `baselineIgnoringFreshness` and `freshMinusBaseline` (the difference only when both are computed).
- Stale guard (unknown evidence never becomes a clean result):
  - An excluded shareholding edge is relevant when its owned record maps, under baseline resolution, to the subject or to a baseline owner of the subject.
  - If any relevant edge was excluded:
    - `complete` coverage becomes `incomplete_stale_evidence_excluded`;
    - `none_at_threshold_coverage_complete` becomes `undetermined`;
    - `identified` becomes `identified_coverage_incomplete`.
  - Irrelevant exclusions are reported but do not change the subject's coverage.
- Stale subject: there is no fresh analysis. Coverage is `undetermined_subject_stale`, exposure is null and the outcome is `undetermined`.
- By registry, for each declared registry:
  - record counts by status, and the fresh share = fresh / (fresh + stale), with withheld records outside the denominator;
  - the oldest and newest age, the stale record ids, and the excluded edges touching that registry's stale records;
  - coverage: the subject-chain records (baseline subject and owners) and their fresh share.
- Evaluation:
  - The clean call is coverageStatus `complete` after the stale guard. The declared baseline clean call is the slice-1 coverage ignoring freshness.
  - A label with labelledDate after its case asOfDate is withheld and counted.
  - Reported for model and baseline: agreement count and rate, `falseClean` (predicted clean while labelled not clean) and its rate on labelled-not-clean cases. The fresh, stale and withheld record counts are pooled by registry across all cases.
- Ordering: records and edges by id; registries with null first, then by id; cases by id.

## Units and exactness
Ages and maxima are integer calendar days. Shares, exposure and rates are exact `{numerator, denominator}` ratios; a share is null when its denominator is 0. A top-level `units` dict declares each unit. Inputs are never mutated, and the output does not depend on the order of records, edges or policies.

## Failure states
- Freshness inputs: `INPUT_FIELDS`, `INVALID_DATE`, `INVALID_ID`, `INVALID_INTEGER`, `AS_OF_BEFORE_CUTOFF`, `FRESHNESS_POLICY_COUNT`, `DUPLICATE_FRESHNESS_POLICY`, `MISSING_FRESHNESS_POLICY`.
- Evaluation cases: `CASE_COUNT`, `DUPLICATE_CASE_ID`, `INVALID_FLAG`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.
- Every slice-1 validation code, for example `UNKNOWN_RECORD`, `SUBJECT_NOT_CURRENT` and `NO_CURRENT_RECORDS`.

Stale records and a stale subject are statuses, not errors.

## Tests
`tests/test_kyb_source_freshness.py` has 11 methods:
- hand-computed ages and status:
  - S 60, H1 180 (= max, fresh) and H2 545 > 365 are stale; P2 121 > 90 is stale;
  - P3 is withheld after the cutoff;
- stale exclusion and recomputed exposure:
  - baseline P1 0.7 / P2 0.3 gives exposure 0, complete;
  - fresh-only P1 0.3 gives exposure 7/10, `incomplete_unattributed` and `identified_coverage_incomplete`;
- freshness and coverage by registry: REG1 1, REG2 0, unregistered 1/2 with the withheld record outside the denominator, and subject-chain fresh shares;
- the stale guard: fresh-only arithmetic says complete with exposure 0 (baseline over-allocated), but a stale O -> S edge forces `incomplete_stale_evidence_excluded`;
- an irrelevant stale exclusion (Q -> U outside the chain) keeps complete coverage;
- a stale subject gives undetermined coverage and no exposure;
- a later as-of date ages H1 past its maximum, so exposure becomes 1;
- error codes;
- evaluation vs labels:
  - the model agrees 3/3 with no false clean;
  - the baseline agrees 2/3 with false-clean rate 1/2;
  - one label is withheld, and REG2 has 0 fresh / 3 stale pooled;
- `proof_required` blocked;
- immutability and order independence.

Observed results: 11/11 for the module. The full quant suite ran 1206 tests, all OK; that count includes other concurrently added slices.

## Not claimed
- No registry is queried and no record is authenticated.
- Maximum ages are caller-declared synthetic policy, not any registry's or jurisdiction's requirement.
- Freshness is judged per registry record. Edges have no separate age policy beyond their slice-1 cutoff; an edge is excluded only through a stale endpoint record.
- Exclusion is conservative: an edge on a stale record is dropped even when a fresh duplicate of that record exists. Its share becomes unattributed exposure.
- Agreement statistics describe the caller's synthetic labels only.
- No acceptance threshold is invented.
- No data split, information-cutoff registration, baseline registration or acceptance thresholds exist yet; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations

Two entries share the version `kyb-source-freshness-1.0.0`, so each declaration has its own name:

- `declarations/kyb-source-freshness-assessment-1.0.0.json` declares `assess_source_freshness`.
- `declarations/kyb-source-freshness-cases-1.0.0.json` declares `evaluate_freshness_cases`.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M15 stays `not_run`.

The declarations record one exception to the rule that exclusion only adds unknown exposure. A stale record with a conflicting registry id can block a name match. When it is removed, two fresh records can merge, and coverage can change from incomplete to `complete` with `staleGuardApplied` false. The test file has a worked case. The producer is unchanged.

### Corrected version 1.1.0

`gefi_quant/kyb_source_freshness_110.py` calls 1.0.0 unchanged. A stale record can be the only reason two records are kept apart, because it holds a conflicting registry number. When 1.0.0 drops it, the two records merge and incomplete coverage can become complete. Version 1.1.0 lists such merges in `mergesAfterStaleRemoval`. If one is on the subject's ownership chain, coverage stays incomplete. All other input gives the 1.0.0 result.
