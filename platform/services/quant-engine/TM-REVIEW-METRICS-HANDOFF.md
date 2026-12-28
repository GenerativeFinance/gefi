# GF-M11 slice 2: analyst review metrics, typology-mapping evaluation and checker robustness (issue #124)

`gefi_quant.tm_review_metrics.evaluate_review_log`, `evaluate_typology` and `evaluate_checker_robustness`, version `tm-review-metrics-1.0.0`. This is a new, evaluation-only module for the Transaction Monitoring Explainer catalogue item. Slice 1 (`tm-explainer-1.0.0`, `gefi_quant/tm_explainer.py`) is unchanged. This slice reuses slice 1's public `explain_alert` (it supplies the checker findings, rule recompute and `conditionReproduced`) and the `FINDINGS` and `EVIDENCE_PATTERNS` constants.

No language model, typology model or analyst is simulated. Analyst actions, review timestamps and typology labels are caller-supplied, versioned evaluation labels (`labelPolicy`), not retraining inputs. GF-M11 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY` from all three functions.

## Scope and inputs
- `evaluate_review_log`:
  - `cases`: 1–500 entries `{id, input}`. `input` is a slice-1 config with a non-null `draft` and `requestedAssurance: none`.
  - `reviews`: entries `{id, caseId, sentenceId (a draft sentence of that case), action (accepted | edited | rejected), analystId, recordedAt}`.
  - `sessions`: entries `{id, caseId, analystId, startedAt, endedAt}`.
  - `labelVersion` (id) and `labelCutoff`. All timestamps are UTC `YYYY-MM-DDTHH:MM:SSZ`.
- `evaluate_typology`:
  - `typologies`: the declared vocabulary (1–100 unique ids).
  - `mapping`: `[{ruleId, typology | null}]`. This is the declared rule-based mapping.
  - `cases`: `[{id, input (slice-1 config; draft may be null), analystTypologies (subset of the vocabulary, may be empty), labelledAt}]`.
  - `labelCutoff`.
- `evaluate_checker_robustness`:
  - `baseInput`: a slice-1 config with `draft: null`.
  - `includeDeclaredProbes` (bool): adds the 20 module-declared probes `DP01`–`DP20`, all citing `case:admission`.
  - `probes`: caller probes `{id, text, citations, expectedKinds, variant (canonical | paraphrase | control)}`. A control probe must have no expected kinds.

## Decision rules (also returned in `rules`)
- Label admission: a review is admitted iff `recordedAt <= labelCutoff`, and a session iff `endedAt <= labelCutoff`. A typology label is admitted iff `labelledAt <= labelCutoff`. Withheld ids are listed and excluded from every metric.
- Review unit: one action per draft sentence per `labelVersion` (a repeat is `DUPLICATE_REVIEW`). Edited or rejected means corrected. Correction rate = (edited + rejected) / reviewed. Unreviewed sentences are counted and never assumed accepted.
- By finding kind: findings come from slice 1's checker. A sentence counts once under each distinct kind it has; sentences with no finding form `checker_accepted`. Results are also given by case.
- Checker agreement: the positive class is "analyst corrected". The checker predicts positive iff the sentence has >= 1 slice-1 finding. The baseline `citation_presence_baseline` predicts positive iff it has `missing_citation` or `invalid_citation`. Both report TP/FP/FN/TN, precision, recall and false-reject rate.
- Review time: integer seconds `endedAt - startedAt` per admitted session. Summaries (count, total, min, max, exact median, exact mean) are given per session, per case (the sum of its sessions) and per analyst. An even count's median is the mean of the middle two.
- Typology firing: a rule fires iff slice 1 reproduces its condition from admitted evidence (`conditionReproduced`). A reported value alone never fires a rule.
- Typology prediction: the predicted set is `{mapping[ruleId]}` over fired rules with a non-null mapping. Every rule in every case must be mapped (`MAPPING_COVERAGE`). A non-null slice-1 rule `typology` that differs from the mapping is `MAPPING_CONFLICT`.
- Typology metrics: per typology TP/FP/FN/support, precision, recall and F1 = 2TP/(2TP+FP+FN). Micro F1 sums the counts. Macro F1 is the mean of the defined per-typology F1 values; the typologies with undefined F1 are listed. The exact-set-match rate is also given. The baseline `all_typologies_baseline` predicts every declared typology for every case.
- Probe outcome: if all expected kinds are found, the outcome is `detected`; if none are, `missed`; if some, `partial`. A control probe with any finding is a `false_flag`, otherwise `clean`. Detection is summarised by variant and kind, with the missed probe ids. A declared absent-evidence probe whose evidence kind is in the base `availableEvidence` is listed as `not_applicable_evidence_supplied`, never dropped. Every outcome is reported; misses and false flags are never filtered.

## Units and exactness
Times are integer seconds between caller timestamps. Counts are integers. Rates, medians, means and F1 are exact `{numerator, denominator}` ratios, or null when the denominator is 0. A `units` dict is returned with each result. Inputs are never mutated, and output order does not depend on input order (cases, reviews, sessions, mapping and vocabulary are sorted).

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_TIMESTAMP`, `CASE_COUNT`, `DUPLICATE_CASE_ID`, `DRAFT_REQUIRED`, `ASSURANCE_POLICY`, `REVIEW_COUNT`, `DUPLICATE_REVIEW_ID`, `UNKNOWN_CASE`, `UNKNOWN_SENTENCE`, `DUPLICATE_REVIEW`, `INVALID_ACTION`, `SESSION_COUNT`, `DUPLICATE_SESSION_ID`, `REVIEW_TIME_ORDER`, `TYPOLOGY_COUNT`, `DUPLICATE_TYPOLOGY`, `MAPPING_COUNT`, `DUPLICATE_RULE_ID`, `UNKNOWN_TYPOLOGY`, `INVALID_LABEL`, `MAPPING_COVERAGE`, `MAPPING_CONFLICT`, `BASE_DRAFT_NOT_NULL`, `INVALID_BOOLEAN`, `INVALID_EVIDENCE_KIND`, `PROBE_COUNT`, `DUPLICATE_PROBE_ID`, `INVALID_VARIANT`, `CONTROL_LABEL`, `INVALID_JSON_INPUT`. Every slice-1 input error is also raised unchanged.

## Tests
`tests/test_tm_review_metrics.py` has 12 methods:
- hand-computed action counts and correction rates: overall 4/5, `checker_accepted` 1/2, by kind, and by case (CA 3/4);
- exact review-time medians: per session 225 s (even count) with mean 575/2, per case 575, per analyst 450 and 125;
- label-cutoff withholding (V6, S4), with unreviewed sentences kept out of the rate;
- checker agreement (precision 1, recall 3/4) vs the citation baseline (recall 1/4);
- review-log error codes;
- typology F1 by hand: structuring 1, rapid_movement 1/2, funnel 0 with undefined precision; micro 2/3, macro 1/2, exact match 1/4. The baseline gives macro 26/45 and micro 10/17;
- typology firing that needs a reproduced condition, a null mapping, and label-cutoff withholding;
- typology error codes;
- robustness: canonical probes detected (legal 2/2, absent evidence 6/6), and paraphrases missed (0/3 and 0/6) with every miss listed. The control "does not prove intent" is a reported false flag (1/3);
- not-applicable declared probes, caller probes, and probe error codes;
- `proof_required` blocked for all three functions;
- immutability, order-independence and the declared units, rules, limitations and not-claimed text.

Observed results: 12/12 for the module. The full quant suite ran 667 tests (including other concurrently added slices), all OK.

Observed checker robustness on the declared probes: slice 1's pattern checker detects every canonical wording. It misses all 9 paraphrased legal conclusions and evidence claims, and it false-flags 1 of 3 controls. These are reported as findings about slice 1's limitation; slice 1 was not changed by this slice. **Update:** the checker was later revised to `tm-explainer-1.1.0` (see `TM-CHECKER-REVISION-HANDOFF.md`), and the robustness test now asserts 1.1.0 development results; the 1.0.0 figures above remain the recorded slice-2 observation.

## Not claimed
These are deterministic conformance tests of evaluation arithmetic on synthetic fixtures. They are not evidence of analyst productivity, typology-model accuracy, language-generation quality, AML reasoning or predictive utility.

Review time is wall-clock between declared timestamps; idle time and overlapping sessions are not detected. The typology "classifier" is a declared lookup, so its F1 measures that mapping on the supplied cases only. The robustness probes are a small declared set, so their detection rates describe those probes, not the space of paraphrases.

Unsupported-claim rate on real drafts, sensitive-data exposure on real cases, analyst-label versioning across label versions, inter-analyst agreement, the data split, information-cutoff registration and acceptance thresholds are not established here. These must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Declarations (#124)

Version `tm-review-metrics-1.0.0` has one declaration per entry, and the producer is unchanged:
- `declarations/tm-review-metrics-review-log-1.0.0.json` declares `evaluate_review_log`.
- `declarations/tm-review-metrics-typology-1.0.0.json` declares `evaluate_typology`.
- `declarations/tm-review-metrics-checker-robustness-1.0.0.json` declares `evaluate_checker_robustness`.

`evaluation/tests/test_evaluator_declarations_a.py` replays the examples, checks the hand-worked values and every refusal code, and sends seeded random inputs through the schemas. The examples are synthetic, and no registered study covers these entries. The version string `tm-explainer-1.2.0` has covered more than one set of bytes, so compare results only under the checker digest pinned in the declaration.
