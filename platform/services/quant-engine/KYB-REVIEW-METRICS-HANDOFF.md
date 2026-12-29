# GF-M15 slice 2: typed control links, path completeness and reviewer disagreement (issue #128)

`gefi_quant.kyb_review_metrics` provides `analyse_control_links`, `evaluate_path_completeness` and `evaluate_reviewer_disagreement`, version `kyb-review-metrics-1.0.0`. This is the second deterministic, model-local slice for the KYB Graph catalogue item. It covers:
- control links kept distinct from economic ownership: voting rights, board appointment rights and declared control agreements, judged against a caller-declared control policy;
- control-path reporting, ultimate controllers and an entity-level control-versus-ownership comparison;
- ownership path completeness against expert-labelled paths, with a direct-holdings baseline;
- reviewer-disagreement metrics: pairwise agreement, Cohen's kappa as an exact ratio, and the disagreement cases listed, on synthetic labelled fixtures.

Slice 1 (`kyb-graph-1.0.0`, `gefi_quant/kyb_graph.py`) is unchanged. This slice reuses `analyse_kyb_graph` for entity resolution, ownership-edge consolidation, exact effective ownership, owner statuses and paths, and the slice-1 helpers `_reach` and `_sccs` (traversal and Tarjan strongly connected components), `MAX_PATHS`, `UNITS` and `LIMITATIONS`. Evidence remains caller-declared (`sourceIdentityStatus: caller_declared_not_registry_verified`). GF-M15 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY` from all three functions.

## Scope and inputs
- `analyse_control_links`: the slice-1 graph inputs (`informationCutoff`, `matchRules`, `records`, `ownershipEdges`, `subject`, `beneficialOwnerPolicy`), plus:
  - `controlLinks` (0–1000): `{id, controller, controlled, kind, votingShare, seatsAppointed, seatsTotal, agreementId, sourceId, observedDate}`. `kind` is `voting_rights` (votingShare decimal in (0,1]), `board_appointment` (integers 1 <= seatsAppointed <= seatsTotal <= 100) or `control_agreement` (agreementId). The fields of the other kinds must be null. A person can never be controlled.
  - `controlPolicy`: `{policyId, jurisdiction, effectiveFrom <= cutoff, votingThreshold in (0,1], boardThreshold in (0,1], comparison '>' | '>='}`. These are synthetic policy inputs, for example a majority rule.
- `evaluate_path_completeness`: the slice-1 graph inputs plus `expertPaths` (1–1000) `{id, recordPath [record ids, owner..subject, 2–50], reviewerId, labelledDate}`.
- `evaluate_reviewer_disagreement`: `informationCutoff`, `categories` (2–20 unique ids), and `reviews` (1–5000) `{itemId, reviewerId, label, reviewedDate}`.

## Decision rules (also returned in `rules`)
- **Graph reuse.** Records, matching, ownership edges and the subject are analysed by `kyb-graph-1.0.0` unchanged. Control links are mapped to its resolved entities. Its untyped `control` ownership edges are passed through as `untypedControlIndicators` and are not interpreted.
- **Point in time.** Control links, expert paths and reviews dated after the cutoff are withheld and listed. A link or expert path that touches a withheld record is withheld (`references_withheld_record`).
- **Consolidation.** Links are grouped by (controller entity, controlled entity, kind):
  - equal values become one basis that keeps every evidence id;
  - different values give `conflicting_evidence`;
  - a link that becomes a self-link after entity resolution is listed in `selfLinksAfterResolution` and ignored.
- **Totals.**
  - Consistent voting shares into one entity that sum above 1 mark every voting basis into it `unsupported_total`.
  - Board links into one entity that declare different `seatsTotal` are `conflicting_evidence`.
  - Appointed seats that sum above the declared total are `unsupported_total`.
- **Basis test.**
  - Voting: met when votingShare `<comparison>` votingThreshold.
  - Board: met when seatsAppointed/seatsTotal `<comparison>` boardThreshold.
  - A declared control agreement is met.
- **Link status.** `controls` if any basis is met. Otherwise `undetermined` if any basis is conflicting or unsupported. Otherwise `not_controlling`. Conflicting or over-allocated evidence never yields control.
- **Control paths.** These are simple paths of `controls` links to the subject. Control is transitive along a chain and is never multiplied. Paths never revisit an entity, so traversal terminates on control cycles, which are reported in `controlCycles`. Each hop lists its met bases and evidence link ids. `PATH_LIMIT` applies above 10000 paths.
- **Ultimate controller.** A controller of the subject with no incoming `controls` link.
- **Control coverage.** `undetermined_links_present` when an undetermined link points at the subject or at an entity with a declared control-link path to it. Otherwise `determined`.
- **Control versus ownership.** Each entity that owns or controls the subject is classed as one of:
  - `ownership_and_control`;
  - `control_without_economic_ownership`;
  - `control_with_undetermined_ownership` (the slice-1 owner status is not computed);
  - `ownership_without_control`.

  The class comes with its slice-1 `directShare` and `effectiveOwnership`. Control never enters percentages, and ownership never implies control. The slice-1 economic result (coverage, exposure, beneficial owners, owners, cycles) is returned alongside under `economicOwnership`.
- **Path completeness.**
  - Expert record paths are mapped to resolved entities. A path must end at the subject (`EXPERT_PATH_SUBJECT`). A path that repeats an entity after mapping is excluded (`collapsed_by_resolution`). Identical mapped paths from several reviewers count once and keep every id and reviewer.
  - Completeness = expert paths returned by the model / distinct expert paths. Precision = matched / model paths, null when there are none. Hop recall is computed over the hop sets.
  - Only computed slice-1 owners return paths, so cycles, conflicts and over-allocation reduce completeness rather than producing a clean result.
  - Each missing path gets a reason: `hop_not_in_declared_edges` (with the hop) or `owner_status_<status>`.
- **Path baseline.** Direct holdings only: one-hop `[owner, subject]` paths for every consistent consolidated shareholding into the subject. The baseline ignores cycles by design, as a naive registry-listing comparator. Model minus baseline is reported.
- **Reviewer agreement.**
  - For each reviewer pair, over the items both reviewed: po = equal labels / shared items.
  - pe = sum over categories of pA(k) * pB(k), from each reviewer's own labels on the shared items. This is the declared chance-agreement baseline.
  - kappa = (po - pe) / (1 - pe), exact. It is null with `chance_agreement_is_1` when pe = 1, and the pair is null with `no_shared_items` when the reviewers share no items.
  - Also reported: a confusion list, pooled pairwise agreement, disagreement cases (items with two or more reviews and more than one distinct label, with every reviewer's label) and the disagreement rate.
- No thresholds are declared, and no pass/fail is inferred.

## Units and exactness
Voting shares, thresholds, ownership, completeness, precision, recall, agreement, chance agreement and kappa are exact `{numerator, denominator}` ratios; kappa may be negative. Seats and counts are integers, and dates are ISO. A top-level `units` dict declares each unit. Inputs are never mutated, and output ordering is deterministic: reversing the order of records, edges and links gives identical control results.

## Failure states
The slice-1 codes come from the reused graph analysis. This slice adds `LINK_COUNT`, `DUPLICATE_LINK_ID`, `INVALID_LINK_KIND`, `LINK_VALUE_FIELDS`, `SHARE_RANGE`, `SELF_EDGE`, `PERSON_CONTROLLED`, `UNKNOWN_RECORD`, `INVALID_COMPARISON`, `THRESHOLD_RANGE`, `POLICY_NOT_EFFECTIVE`, `PATH_LIMIT`, `EXPERT_PATH_COUNT`, `DUPLICATE_EXPERT_PATH_ID`, `EXPERT_PATH_LENGTH`, `EXPERT_PATH_SUBJECT`, `CATEGORY_COUNT`, `DUPLICATE_CATEGORY`, `REVIEW_COUNT`, `DUPLICATE_REVIEW`, `UNKNOWN_CATEGORY`, `EVALUATION_TOO_SMALL`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `INVALID_DATE`, `INVALID_ID`, `INPUT_FIELDS`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_kyb_review_metrics.py` has 11 methods:
- control paths distinct from ownership (P1 controls H by 3/5 board seats while owning 0.3 * 0.6 = 0.18; P4 controls through an agreement with no ownership; P3 owns 0.42 with no control);
- over-allocated votes (0.6 + 0.5 = 1.1) leaving control undetermined and removing the chain;
- the threshold boundary at 1/2 under `>` and `>=`;
- board evidence consolidation, conflicting seat counts, a board-size conflict and appointed seats over the total;
- a control cycle that terminates and is reported;
- point-in-time withholding and a merge-induced self-link;
- hand-computed path completeness: completeness 4/5, precision 4/5, hop recall 5/6, baseline 1/5 and 1/2. A cycle through the subject gives model completeness 0, with no paths converted into matches;
- hand-computed kappa: A–B po 4/5, pe 13/25, kappa 7/12; A–C kappa 0; A–D undefined at pe = 1; kappa -1; disagreement rate 3/10; pooled agreement 5/6;
- specific error codes across all three functions;
- `proof_required` blocked;
- immutability and order independence.

Observed results: 11/11 for the module, and the full quant suite ran 712 tests, all OK. Concurrent agents' new tests are included in that total.

## Not claimed
These are arithmetic and rule-conformance tests on synthetic fixtures, not evidence of production KYB quality, reviewer competence or decision utility. Control bases and thresholds are synthetic policy, not any jurisdiction's legal definition of control. No legal conclusion on control or ownership is drawn. Nothing here verifies identity, registry contents or screening. Expert paths and reviews are caller-supplied labels; the agreement statistics describe those labels only and carry no uncertainty intervals. No data split, real-dataset information cutoff or acceptance thresholds are registered; these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations

Three entries share the version `kyb-review-metrics-1.0.0`, so each declaration has its own name:

- `declarations/kyb-review-metrics-control-1.0.0.json` declares `analyse_control_links`.
- `declarations/kyb-review-metrics-paths-1.0.0.json` declares `evaluate_path_completeness`.
- `declarations/kyb-review-metrics-reviewers-1.0.0.json` declares `evaluate_reviewer_disagreement`.

`evaluation/tests/test_evaluator_declarations_b.py` replays each example, checks its values by hand arithmetic and runs seeded input changes. No accountable owner is recorded yet (#1255). GF-M15 stays `not_run`.

One limit is recorded for `analyse_control_links`. The path limit counts only control paths that reach the subject. A dense group of controlled entities that never reaches the subject can run for hours. The producer is unchanged.
