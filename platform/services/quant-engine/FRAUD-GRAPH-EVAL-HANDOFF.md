# GF-M10 slice 2: budget PR curves, evidence subgraphs and adversarial edge handling (issue #123)

`gefi_quant.fraud_graph_eval.evaluate_alert_curves`, version `fraud-graph-eval-1.0.0`. This is a deterministic, model-local evaluation layer for the Fraud Graph catalogue item. It adds entity-link confidence, edge-replay handling and a device-sharing cap ahead of the slice-1 rule baseline. It then reports exact precision-recall points over declared alert budgets, average precision, and per-alert evidence subgraphs with reason codes. It trains no graph model, produces no calibrated risk estimate, measures no latency (`latency: not_measured`), and escalates or blocks nothing (`riskEstimate: not_supported_uncalibrated_rule_points_only`, `escalation: not_supported_research_only`). GF-M10 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

Slice 1 (`fraud-graph-1.0.0`, `gefi_quant/fraud_graph.py`) is unchanged. This slice reuses `_edges` for edge validation (tenant isolation, ids, timestamps, kinds, endpoints, amounts). It reuses `evaluate_time_split` unchanged for point-in-time scoring, ranking, delayed labels and component leakage. Slice 1's result is passed through under `sliceOne`.

## Scope and inputs
- Same as slice-1 `evaluate_time_split`: `tenantId`, `splitAt < evaluationEnd`, `currency`, `minorDigits`, `labels` and `ruleBaseline`.
- `edges` add `confidence`: a decimal in [0,1] for `uses_device` and `account_link`, and null for `payment`.
- `alertBudgets`: 1–50 strictly increasing integers.
- `minLinkConfidence` in [0,1].
- `replayPolicy`: `reject`, `collapse` or `report_only`.
- `deviceAccountCap`: an integer, or null for no cap.
- `evidenceHops`: 1–3.
- `evidenceTopN`: 0–1000, and no more than the largest budget.

## Decision rules (also returned in `rules`)
- Filter order: replay handling, then confidence, then the device cap. The remaining edges go to slice 1, with `alertBudget` = the largest budget.
- Replay: edges with identical (kind, from, to, at, amountMinor) and distinct ids form a replay group. Under the policies:
  - `reject` raises `EDGE_REPLAY`;
  - `collapse` keeps the smallest id. Labels on dropped replay payments are withheld and counted;
  - `report_only` keeps everything, and the inflated counts are visible in the result.
- Link confidence: a link is admitted iff its confidence >= `minLinkConfidence`. Excluded links are counted by kind and listed.
- Device cap: `uses_device` edges are processed in (at, id) order. An edge that would add an (n+1)-th distinct account to a device is excluded. Repeat edges from accounts already admitted stay. Each decision uses only edges ordered before it, so no future information enters. Saturated devices are reported with their first exclusion time and the excluded accounts.
- Curve: for each budget b, the alerts are the transactions at rank <= b of slice 1's (-ruleScore, at, id) ranking.
  - Precision = alerted fraud / alerted labelled. Unlabelled alerts are counted separately.
  - Recall = alerted fraud / labelled fraud. Fraud-value capture and false-positive review volume are also reported.
  - Recall by new/established payer is reported.
  - `cutSplitsTie` is set when ranks b and b+1 have equal scores.
  - A budget above the number of test transactions gives `effectiveAlerts` = that number.
- Average precision: computed over labelled transactions in rank order as `(1/F) * sum over fraud positions k of fraud-in-top-k / k`. Exact tie bounds re-order each equal-score group fraud-first (upper) or fraud-last (lower). Prevalence is reported as a reference only.
- Evidence subgraph, for the top `evidenceTopN` ranked transactions: admitted edges strictly before the payment that are incident to an entity within `evidenceHops - 1` hops of the payer (undirected BFS). Edges are sorted by (hop, at, id) and truncated at 200, with `totalEdges` and `truncated` reported. Nodes carry their hop distance. The minimum link confidence among the edges is reported.
- Reason codes: each slice-1 reason maps to its supporting admitted edges before the payment, truncated at 200:
  - `sharedDevice`: the payer's device edges and those of co-users;
  - `sharedAccount`: account links;
  - `fanOut` / `fanIn`: payments out of and into the payer.
  
  `componentSize` is component-wide and has no bounded set.

## Units and exactness
Amounts are minor-unit integer strings. Precision, recall, capture, average precision, prevalence and confidence are exact `{numerator, denominator}` ratios. Counts and rule points are integers. A top-level `units` dict declares each unit. Inputs are never mutated. The result does not depend on input order (tested by reversing edges and labels).

## Failure states
`INPUT_FIELDS`, `EDGE_COUNT`, `LABEL_COUNT`, `CONFIDENCE_RANGE`, `CONFIDENCE_NOT_ALLOWED`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `BUDGET_COUNT`, `BUDGET_ORDER`, `EVIDENCE_TOPN_RANGE`, `INVALID_REPLAY_POLICY`, `EDGE_REPLAY`, `INVALID_INTEGER`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`, plus every slice-1 code (e.g. `CROSS_TENANT_ACCESS`, `DUPLICATE_EDGE_ID`, `INVALID_TIMESTAMP`, `UNKNOWN_TRANSACTION`, `SPLIT_ORDER`).

## Tests
`tests/test_fraud_graph_eval.py` has 11 methods:
- the hand-computed curve over budgets 1/2/3/4/6: precision 0, 0, 1/3, 1/3, 3/5; recall 0 to 1; capture 1/25 and 1; tie flags; and a delayed label left unlabelled;
- exact average precision 43/90, and the tie bounds 37/90 and 23/60 on a mixed-label tie group;
- mule-ring and household evidence subgraphs, hop distances and reason-code edges. The declared baseline ranks household payments (5) above mule payments (3), so it does not separate them;
- the subgraph excludes low-confidence links, edges at the payment timestamp and later edges; hop bound 1; truncation at 200 of 252;
- the confidence threshold excludes and counts links (inclusive at equality; 7 device links and 2 account links excluded at 0.96);
- edge replay: `collapse` reproduces the clean curve exactly; `report_only` inflates labelled fraud to 4; `reject` raises;
- duplicated-device injection: uncapped, the injected device gives score 3. Cap 3 excludes `md4`, `xd4` and `xd5` point-in-time, keeps the repeat edge, and turns the victim payer into `new` with score 0. The cap also trims the 4-account mule ring;
- every curve point equals slice-1 `evaluate_time_split` at that budget;
- specific error codes, including cross-tenant edges and labels;
- `proof_required` blocked;
- immutability and input-order independence.

Observed results: 11/11 for the module. The full quant suite ran 701 tests, all OK (this includes concurrently added modules).

## Not claimed
These are arithmetic conformance tests on synthetic fixtures. They are not evidence of fraud-detection utility, of household-versus-mule separation, or that graph features beat a tabular baseline. The rule weights, thresholds, budgets, confidence threshold and device cap are declared by the caller; none was chosen from outcomes. Link confidences are taken as supplied and not estimated. A device cap below a ring's size also hides part of that ring. Rule points produce many ties, so the cut-point and average precision depend on the declared tie-break; the bounds are reported for this reason.

No p95 latency, graph-size, calibration or class-imbalance study is included. No data split, cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
