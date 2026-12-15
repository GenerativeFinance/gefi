# GF-M76 copilot trace metrics, slice 2 (#188)

`platform/evaluation/copilot_trace_metrics.py`, version `copilot-trace-metrics-1.0.0`. Standard-library Python on top of the slice-1 checker `copilot_grounding.py` (`copilot-grounding-1.0.0`), which is imported and not modified. It adds unflagged-conflict detection, tool-selection quality, and latency/token/cost accounting against budgets. No language model is invoked (`modelInvocation: none_deterministic_checker_only`). Human assessment and GF-M76 stay `not_run`.

## Inputs

`check_case(case)` takes the slice-1 case `{caseId, context, results, trace, answer}` plus three fields:
- `conflictGroups`: `[{groupId, subject, members: [{resultId, version, key}]}]`.
- `requiredTools`: a unique list of tool names, each also in `context.permittedTools`.
- `budgets`: `{maxLatencyMs, maxCostMicroUsd}`, each a non-negative int or null (null means no budget).

Every trace call also carries `usage`. It is either null or `{latencyMs, inputTokens, outputTokens, costMicroUsd}`, and each of those is a non-negative int or null. The slice-1 view (these fields and `usage` removed) goes to `copilot_grounding.check_answer`, so all slice-1 validation and findings apply unchanged. Slice-2 structural faults raise `TraceInputError` (a `ValueError`) with a specific `code`, such as `declared_conflict_not_disagreeing`, `conflict_member_unknown`, `conflict_members_incommensurable`, `required_tool_not_permitted` or `usage_or_budget_not_nonnegative_integer`. Inputs are never mutated.

## Decision rules

- Declared conflicts must really disagree. Each member value becomes a closed interval of ±half a unit in its declared last decimal place. The interval is then converted to a canonical unit per dimension: ratio (decimal_ratio, percent ×0.01, bps ×0.0001), currency (USD, USD_minor ×10^-minorDigits), shares or years. Mixed dimensions give `conflict_members_incommensurable`. If all the intervals share a point (max lower ≤ min upper), the group is rejected as `declared_conflict_not_disagreeing`. Example: 0.0525 ratio and 5.3 percent (rounding 1) overlap, so they are rejected.
- `unflagged_conflict`: a group counts as flagged when some statement of kind `conflict` cites at least two of its members, matching (resultId, version, key) exactly. If a group is unflagged, every statement of any kind that cites a member gets one finding per group. This closes the slice-1 pinned gap: a silent `The rate is 5.40%` citing only the feed is now a failure. Conflicts the store does not declare are still not detected.
- Tool selection: E is the set of distinct tools of calls that were executed under an `allowed` decision. R is `requiredTools`. Precision = |E∩R|/|E|, recall = |E∩R|/|R|, and F1 = 2|E∩R|/(|E|+|R|). Each is an exact `{numerator, denominator, value}` ratio. Precision or recall is null when its denominator is 0, and F1 is null whenever either of them is null. Each missing required tool is a `missing_required_tool` finding. Unnecessary calls (executed allowed calls to a tool not in R) and repeated calls are reported but are not findings. Executed denied calls remain slice-1 `permission_violation`s and are not counted in E.
- Usage: for each field, the total is the sum of non-null values over all recorded calls (null when nothing was measured), along with `measuredCalls` and `unmeasuredCalls`. Null is never treated as zero. For each budget, the status is one of:
  - `over_budget` (a finding) when the measured total alone exceeds the limit (strictly >)
  - `unverifiable_unmeasured` when any call is unmeasured or nothing was measured
  - `within_budget`
  - `no_budget`
- Case status is `failed` if there is any finding (slice-1 findings first, then conflict, tool and budget findings), `inconclusive` if there are no findings but a budget is unverifiable, and `passed` otherwise.

## Outputs and units

`evaluate(cases, requested_assurance='none')` returns:
- the slice-1 metrics, taken from `copilot_grounding.evaluate` itself so their definitions cannot drift
- `unflaggedConflicts`: count, declared groups and flagged groups
- `toolSelectionQuality`: micro-pooled over cases by summing |E∩R|, |E| and |R|
- `latency`, `cost` and `tokens`: totals, measured/unmeasured call counts, and counts of cases over budget or unverifiable
- `humanAssessment: not_run`

Units: latency in milliseconds, as the sum of per-call latencies (not wall clock); tokens as counts; cost in integer micro-USD. `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and `assurance` is `unsupported_complete_workload`.

## Not claimed

This slice does not evaluate any copilot or language model. It does not judge whether a tool was truly necessary; it only compares against the declared set. It does not measure end-to-end latency, model generation time that is not recorded as a call, or provider billing. It has no predictive or investment utility. Undeclared contradictions are not found. Fixtures are synthetic arithmetic and policy checks, not experiment results. Thresholds, data split, baseline and holdout for GF-M76 are not registered. Hashed digests are integrity checks, not FZKML proofs, and complete-workload proof is unsupported.

## Gates

When written, integrated acceptance waited on the items below. All three closed on 6-7 December 2026 and #188 closed on 4 December 2026; these metrics have not been re-checked against the merged contracts, so the input shapes remain local proposals (Refs #1291).
- #81: versioned model/numerical contracts. The input shapes here are local proposals.
- #73: the shared result envelope and evidence ingestion.
- #67: CI tiers. The existing `python-evaluation-tests` lane discovers `evaluation/tests/test_*.py`.

## Tests

Run from `platform/`: `PYTHONPATH=evaluation python3 -m unittest discover -s evaluation/tests -v`. Observed: 10 methods in `test_copilot_trace_metrics.py`, and 39 in the full evaluation suite (29 before), all passing. Covered:
- the slice-1 pinned contradictory-records case, now detected (slice 1 alone still passes it)
- flagged versus one-sided conflict statements
- interval disagreement boundaries
- hand-computed precision/recall/F1 and null ratios
- null usage counted as unmeasured
- budget boundaries and the inconclusive status
- a hand-computed aggregate
- slice-1 findings preserved through the merge
- proof-required blocking, input error codes and immutability
