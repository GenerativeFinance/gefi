# GF-M15 KYB graph: entity resolution and exact ownership traversal (issue #128)

`gefi_quant.kyb_graph.analyse_kyb_graph` and `evaluate_entity_matching`, version `kyb-graph-1.0.0`. This is a deterministic, model-local reference for the KYB Graph catalogue item. It covers:
- name and identifier normalisation;
- declared match scoring;
- merge decisions that keep their evidence;
- exact effective ownership through multi-layer chains;
- beneficial-owner threshold flags;
- pairwise match precision/recall on labelled synthetic fixtures.

Records, identifiers and edges are caller-declared evidence (`sourceIdentityStatus: caller_declared_not_registry_verified`). No registry lookup, screening or identity authentication is performed, and no generative explanation layer is included. GF-M15 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `informationCutoff` (ISO date).
- `matchRules`: `mergeThreshold` and `reviewThreshold`, decimals with 0 < review <= merge <= 1. `legalFormTokens`: a caller-declared list of lowercase tokens, unique.
- `records` (1–300): `{id, type organisation|person, name, jurisdiction, registry|null, registryId|null, sourceId, observedDate}`. `registry` and `registryId` must both be present or both be null.
- `ownershipEdges` (0–1000): `{id, owner, owned, kind shareholding|control, share, sourceId, observedDate}`. Every edge references record ids, and a person can never be owned. A shareholding `share` is in (0,1]; a control edge has `share: null`.
- `subject`: a current organisation record.
- `beneficialOwnerPolicy`: `{policyId, jurisdiction, threshold in (0,1], effectiveFrom <= cutoff}`. The threshold is a policy input, e.g. a synthetic 25%.
- `evaluate_entity_matching`: cutoff, matchRules, records, and `labels` `[{recordId, entityLabel, labelledDate}]`.

## Decision rules (also returned in `rules`)
- **Name normalisation.** NFKD, combining marks dropped, casefolded. `&` becomes ` and `, `.` and `'` are deleted, and other non-alphanumerics become spaces. Declared legal-form tokens are dropped, unless every token is a legal form.
- **Identifier normalisation.** Whitespace, `.`, `-` and `/` are deleted, and the result is uppercased.
- **Score.** Exact token-set Jaccard.
- **Pair decision.** Evaluated in this order:
  - different type -> `no_match`;
  - same registry and equal id -> `merge` (score 1);
  - same registry and different id -> `refused` (`registry_identifier_conflict`), whatever the name score;
  - score >= mergeThreshold and same jurisdiction -> `merge`;
  - score >= mergeThreshold but a different jurisdiction -> `review` (`jurisdiction_mismatch`);
  - score >= reviewThreshold -> `review` (a competing match that is preserved, not merged);
  - otherwise `no_match`.
- **Merge order.** Identifier merges come first, then name merges by descending score, with ties broken by record ids. A merge is refused when the two clusters would hold different ids in one registry (`refused_transitive_identifier_conflict`). The `entityId` is the smallest member record id. Each entity lists its members, sources, identifiers and `mergeEvidence` (rule and score).
- **Point in time.** Records, edges and labels observed after the cutoff are withheld and listed. An edge that touches a withheld record is withheld (`references_withheld_record`).
- **Edge consolidation.** Shareholding edges between the same resolved entities with equal shares become one edge that keeps every evidence id. Edges with different shares are marked `conflicting_evidence`, and no value is used.
- **Traversal.** The ancestor subgraph of the subject is decomposed into strongly connected components (Tarjan). Any non-trivial component or self-loop is reported in `cycles`; a merge-induced self-loop counts. Traversal visits each node once, so it always terminates.
- **Per-owner status.** Priority is `cycle_detected` > `conflicting_evidence` > `unsupported_ownership_total` > `computed`. The first three statuses are judged over everything reachable from the owner. `unsupported_ownership_total` means some reachable entity has consistent incoming shares summing to more than 1. Only a `computed` owner gets `effectiveOwnership`, which is the exact sum over simple paths of the share products, and every path is listed with its evidence. `directShare` (legal ownership of the subject) is reported separately from effective (indirect) interest.
- **Unresolved exposure.** `1 - sum of effective ownership of persons`. It is emitted only when every owner is computed and there is no cycle, conflict or over-allocation. It is checked to equal `sum over organisations of (1 - incoming) * effective` (otherwise `OWNERSHIP_CONSERVATION`). `unresolvedNodes` lists organisations with no or partial declared owners.
- **Coverage status.** One of `cycle_detected`, `conflicting_evidence`, `unsupported_ownership_total`, `incomplete_unattributed` or `complete`.
- **Beneficial owners.** A person is flagged `meets_threshold` when effective ownership >= threshold, `below_threshold` otherwise, and `undetermined` when the owner is not computed. The outcome is one of:
  - `identified` (only with complete coverage);
  - `identified_coverage_incomplete`;
  - `none_at_threshold_coverage_complete`;
  - `undetermined`.

  Unknown evidence is never turned into a clean result.
- **Control.** Control edges appear in `controlIndicators` only and never enter percentages.
- **Source freshness.** For each source: the oldest and newest observed dates, and their ages in days at the cutoff.
- **Evaluation.**
  - The labelled pair set is every same-label pair among current, current-labelled records.
  - Model pairs come from the resolver clusters.
  - The declared baseline clusters records with the same type and an identical normalised token sequence, ignoring identifiers and jurisdiction.
  - Reported: TP/FP/FN, precision and recall (null on a zero denominator), the FP/FN pair lists, and model minus baseline.
  - No thresholds are declared, and no pass/fail is inferred.

## Units and exactness
Shares, effective ownership, scores, exposure, precision and recall are exact `{numerator, denominator}` ratios. Dates are ISO, and ages are integer days. A top-level `units` dict declares each unit. Inputs are never mutated, and output ordering is deterministic: reversing the order of input records and edges gives identical results.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_NAME`, `INVALID_IDENTIFIER`, `IDENTIFIER_PAIR`, `INVALID_ENTITY_TYPE`, `DUPLICATE_RECORD_ID`, `RECORD_COUNT`, `NO_CURRENT_RECORDS`, `INVALID_DATE`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `THRESHOLD_ORDER`, `INVALID_LEGAL_FORM_TOKENS`, `DUPLICATE_LEGAL_FORM_TOKEN`, `THRESHOLD_RANGE`, `POLICY_NOT_EFFECTIVE`, `EDGE_COUNT`, `DUPLICATE_EDGE_ID`, `UNKNOWN_RECORD`, `SELF_EDGE`, `PERSON_OWNED`, `INVALID_EDGE_KIND`, `SHARE_RANGE`, `CONTROL_SHARE_NOT_NULL`, `SUBJECT_NOT_CURRENT`, `SUBJECT_TYPE`, `PATH_LIMIT` (more than 10000 paths), `OWNERSHIP_CONSERVATION`, `LABEL_COUNT`, `DUPLICATE_LABEL`, `EVALUATION_TOO_SMALL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_kyb_graph.py` has 13 methods:
- normalisation rules;
- hand-computed multi-layer ownership with duplicate evidence merged by identifier (P1 = 0.5*0.6 + 1*0.3 = 0.6, P2 = 0.3, exposure 0.1);
- a three-layer exact 25% boundary (0.8*0.5*0.625), complete coverage and 0.24999 below the threshold;
- a cycle detected and reported, with the off-cycle owner still computed, a subject-in-cycle and a merge-induced self-loop;
- a direct identifier conflict and a transitive one, refused;
- a review band, jurisdiction mismatch and person/org separation;
- conflicting registry shares and over-allocation (1.2) giving no percentages;
- point-in-time withholding, control indicators and source freshness;
- pairwise precision/recall against labels versus the baseline (model 1 and 1/3, baseline 3/4 and 1);
- specific error codes;
- `proof_required` blocked;
- immutability and order independence;
- a dense 40-node cyclic graph (1000 edges) that terminates.

Observed results: 13/13 for the module. Full-suite results are given in the session report.

## Not claimed
These are arithmetic and rule-conformance tests on synthetic fixtures, not evidence of production match quality or of any KYB decision utility. Match scores are declared token rules, not calibrated probabilities. Nothing here confirms identity authenticity, verifies a registry, screens sanctions or PEP lists, or draws a legal ownership or control conclusion. Cyclic holdings are reported, not solved. Reviewer disagreement and path-completeness metrics against expert labels are not implemented. No data split, information cutoff for a real dataset, or acceptance thresholds are registered; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
