# GF-M10 point-in-time fraud graph features and rule baseline (issue #123)

`gefi_quant.fraud_graph.build_graph_features` and `evaluate_time_split`, version `fraud-graph-1.0.0`. This is a deterministic, model-local temporal-graph feature builder with a declared rule-score baseline, for the Fraud Graph catalogue item. It does not train a graph model, does not produce a calibrated risk estimate, and does not escalate or block anything. Every result carries `riskEstimate: not_supported_uncalibrated_rule_points_only` and `escalation: not_supported_research_only`. GF-M10 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `tenantId`, `currency`, `minorDigits`, and `ruleBaseline`: integer `weights` (0–1000) and `thresholds` (>= 1) for `sharedDevice`, `sharedAccount`, `fanOut`, `fanIn` and `componentSize`.
- `edges` (<= 50000): `{id, tenantId, at (UTC YYYY-MM-DDTHH:MM:SSZ), kind, from, to, amountMinor}`. Entities are typed `account:`, `device:` or `merchant:` ids. The edge kinds are:
  - `payment`: account -> account|merchant, amount > 0 in minor units;
  - `uses_device`: account -> device, amount null;
  - `account_link`: account <-> account, amount null.
  Self-loops are rejected.
- `labels`: `{transactionId (a payment edge), tenantId, label fraud|legit, labelledAt >= event time}`, at most one per transaction.
- `build_graph_features` takes `decisionCutoff`. `evaluate_time_split` takes `splitAt < evaluationEnd` and an integer `alertBudget`.

## Decision rules (also returned in `rules`)
- Tenant isolation: any edge or label whose `tenantId` differs from the request raises `CROSS_TENANT_ACCESS`. Nothing from another tenant is read.
- Admission: an edge is admitted iff `at < decisionCutoff`, so an edge exactly at the cutoff is withheld. A label is admitted iff `labelledAt < cutoff`. Withheld edges and labels are counted.
- Features over admitted edges:
  - `degree`: distinct undirected neighbours;
  - `sharedDeviceLinks`: distinct other accounts on any device the account uses;
  - `sharedAccountLinks`: distinct `account_link` partners;
  - `fanOut` / `fanIn`: distinct payees / payers;
  - `componentSize`: union-find connected component, 1 for an unseen entity;
  - `paymentsOut` and `outflowMinor`.
- Rule score (accounts): `sum_k weights[k] * [feature_k >= thresholds[k]]`, with reason codes `rule:<k>` for each rule that fired.
- Transaction scoring (time split): each test payment (`splitAt <= at < evaluationEnd`) is scored from its payer's features over edges strictly before its timestamp. Edges that share the timestamp, including the payment itself, are added only after all payments at that timestamp are scored. The payer is reported as `new` (no prior edges) or `established`.
- Alert budget: rank by (-ruleScore, at, id); the first `alertBudget` payments are alerted.
- Precision = alerted fraud / alerted labelled. Unlabelled alerts are reported separately. Recall = alerted fraud / labelled fraud. Fraud-value capture = alerted fraud amount / labelled fraud amount. Also reported: false-positive review volume and per-payer-history (new/established) counts and recall. Delayed labels (`labelledAt >= evaluationEnd`) are withheld and leave the transaction unlabelled.
- Component leakage: on the graph of all edges before `evaluationEnd`, a component is reported as leaking if it contains both a training-period entity (an endpoint of an edge with at < splitAt) and a test-period entity. The report gives the component size, train/test entity counts, shared entities, and the number of test transactions in leaking components. Status is `component_leakage_detected` or `components_disjoint`.
- The baseline uses no labels, so no label enters scoring.

## Units and exactness
Amounts are minor units as integer strings. Rates are exact `{numerator, denominator}` ratios. Counts and rule points are integers. A top-level `units` dict declares each unit. Inputs are never mutated. Edges are processed in (at, id) order, so the result does not depend on input order (tested by reversing the inputs).

## Failure states
`INPUT_FIELDS`, `EDGE_COUNT`, `LABEL_COUNT`, `INVALID_ID`, `INVALID_ENTITY`, `INVALID_TIMESTAMP`, `INVALID_EDGE_KIND`, `EDGE_ENDPOINT_TYPE`, `SELF_LOOP`, `INVALID_AMOUNT`, `AMOUNT_RANGE`, `NONPOSITIVE_AMOUNT`, `AMOUNT_NOT_ALLOWED`, `DUPLICATE_EDGE_ID`, `CROSS_TENANT_ACCESS`, `UNKNOWN_TRANSACTION`, `DUPLICATE_LABEL`, `INVALID_LABEL`, `LABEL_BEFORE_EVENT`, `INVALID_INTEGER`, `INVALID_CURRENCY`, `SPLIT_ORDER`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_fraud_graph.py` has 11 methods:
- hand-computed degree, shared-device, shared-account, fan-in/out and component size (5);
- hand-computed rule scores (4 / 7 / 3) with reason codes;
- an edge at the cutoff and a later edge are withheld, and labels after the cutoff are withheld;
- hand-computed time split: scores 4/3/0/0, precision 1/2, recall 1/2, value capture 2/7, a delayed label left unlabelled, new vs established payers;
- the budget changes only the cut point (2/3, 1, 1);
- no future-edge leakage: edges one second later or at the same timestamp do not change a payment's score;
- the component leakage check (size-8 leaking component sharing `account:a6` and `device:d1`) and a disconnected holdout that comes out disjoint;
- cross-tenant edges and labels are rejected;
- specific error codes;
- `proof_required` blocked;
- immutability and input-order independence.

Observed results: 11/11 for the module. The full quant suite ran 304 tests, all OK (this includes concurrently added modules).

## Not claimed
These are arithmetic conformance tests on synthetic fixtures. They are not evidence of fraud-detection utility, and nothing shows that the graph features beat a tabular baseline. The rule weights, thresholds and alert budget are declared by the caller. Not included:
- entity-link confidence, stale-update handling beyond strict time admission, and evidence subgraphs;
- precision-recall curves over budgets, latency measurement (no p95 is claimed) and graph-size claims;
- adversarial duplicate-device fixtures beyond shared-device counting, and class-imbalance studies.

No data split, cutoff registration or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.

## Review escalation (`fraud-graph-escalation-1.0.0`)

`gefi_quant.fraud_graph_escalation.review_escalation` takes the `score_transaction` input plus two fields, and says whether a declared policy sends that payment to a person. It calls the unchanged `fraud-graph-transaction-1.0.0` entry for the score.

- `reviewPolicy`: `policyId`, `reviewAtOrAbovePoints` (at most the sum of the weights, else `UNREACHABLE_THRESHOLD`), `newPayer` (`review` or `score_only`) and `maxGraphAgeSeconds`. Nothing has a default.
- `graphUpdatedThrough`: the time up to which the caller says the graph is complete.

| Outcome | When |
|---|---|
| `escalate_to_review` | The score reaches the threshold; or the graph is current, the payer is new and the policy reviews new payers |
| `undetermined_stale_graph` | The graph is older than the policy allows and the score is below the threshold |
| `do_not_escalate` | The graph is current and no policy reason applies. This does not clear the payment |

A missing edge can only raise a feature, and weights are never negative. A score on a stale graph is therefore a lower bound: it can support an escalation, but never a "no".

`evidence` lists the admitted edges behind each rule that fired. Rescoring the payment on those edges alone gives the same score.

**Limits.** The points are uncalibrated and the registered GF-M10 study failed, so no threshold is recommended. The model never blocks a payment. `graphUpdatedThrough` is the caller's statement and is not checked. Edge confidence is not an input. `experimentStatus` is `not_run`.
