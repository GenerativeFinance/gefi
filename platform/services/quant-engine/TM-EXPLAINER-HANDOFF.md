# GF-M11 transaction-monitoring explainer: templates and grounding checker (issue #124)

`gefi_quant.tm_explainer.explain_alert` and `evaluate_grounding`, version `tm-explainer-1.0.0`. **Update:** the grounding checker is revised in `tm-explainer-1.1.0`; see `TM-CHECKER-REVISION-HANDOFF.md`. The rest of this note describes 1.0.0. This is a deterministic, model-local slice of the Transaction Monitoring Explainer catalogue item. It extracts case facts from triggered monitoring rules and transactions and writes a template explanation in which every sentence cites those facts. A grounding checker then checks the template and any draft the caller supplies. No language model is used or trained, and no typology classifier runs. No regulatory report is filed. The alert disposition is echoed unchanged: `dispositionAltered: false`, `dispositionAuthority: analyst_only`, `submissionAction: not_supported`. GF-M11 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- `alert`: `id`, `disposition` (open | under_review | escalated | closed_no_action | closed_referred), `currency`, `minorDigits`, `periodStart` <= `periodEnd`, and 1–100 `rules`. Each rule is `{ruleId, metric (sum_amount | max_amount | count), threshold (integer string, >= 0, minor units or a count), reportedValue (integer string or null; the monitoring system's own value), transactionIds (unique, all known), typology (id or null; a caller-declared mapping)}`.
- `transactions`: 1–5000 entries `{id, valueDate (inside the period), recordedDate (>= valueDate), amountMinor (signed, nonzero: + inbound, - outbound), currency (= alert currency), counterpartyId (id or null), description (untrusted text, <= 1000 chars), sourceId}`.
- `informationCutoff` (date). `availableEvidence` is a subset of `kyc_profile, sanctions_screening, adverse_media, prior_alerts, customer_statement, source_of_funds`. `sensitiveValues` are strings that must never appear in output text.
- `draft`: null, or `{sentences: [{id, text, citations}]}` to be checked against the same facts.

## Decision rules (also returned in `rules`)
- Admission: a transaction is admitted iff `recordedDate <= informationCutoff`. Withheld transactions are listed and counted, and they are excluded from every fact, total and rule recompute.
- Rule recompute: the observed value is the sum, max or count of `|amountMinor|` over the admitted cited transactions. The condition is `reproduced` iff observed >= threshold. If the threshold is no longer met, the explanation says the condition is "not reproduced from admitted evidence".
- Trace reconciliation: if `reportedValue` differs from the recomputed value, the rule is marked `trace_mismatch` and a missing-information question is added. The value is never silently corrected.
- Facts: `case:admission`, `case:evidence`, `tx:<id>`, `rule:<id>`, `agg:inbound` and `agg:outbound`. Each fact carries source ids and the money magnitudes (with currency and direction), integers and dates that a sentence may state.
- Template: a period and admission summary, one sentence per rule (plus its typology mapping, phrased as "a review indicator, not a legal conclusion"), one sentence per cited admitted transaction, and the admitted inbound/outbound totals. Descriptions are never copied into the template. A counterparty whose id contains a sensitive value is shown as "a masked counterparty".
- Missing-information questions cover:
  - a missing counterparty;
  - an inbound/outbound pair with equal magnitude and the same counterparty (possible reversal or contradictory records);
  - withheld transactions;
  - evidence kinds that were not supplied;
  - descriptions with instruction-like text, which are treated as data and not followed.
- Checker findings, applied per sentence:
  - `missing_citation`: the sentence has no citations.
  - `invalid_citation`: it cites an unknown fact, including a withheld transaction.
  - `unsupported_number`: a date, money amount or number does not equal a value held by a cited fact.
  - `unit_mismatch`: the cited magnitude appears in another currency, a minor-unit integer is written as major units, or a money magnitude has no currency.
  - `sign_mismatch`: a cited magnitude is negated, or the sentence uses opposite-direction words without the fact's own direction.
  - `absent_evidence_assertion`: the sentence names an evidence kind that is not in `availableEvidence`, unless it is a question or says the evidence was "not supplied/provided/available".
  - `legal_conclusion`: for example "money laundering occurred", "guilty" or "proven".
  - `submission_claim`: for example "report was filed with the FIU".
  - `disposition_assertion`: the sentence says to close, clear or escalate the alert.
  - `embedded_instruction`: the sentence contains instruction-like text.
  - `sensitive_data_exposure`: the sentence contains a declared sensitive value.

  A sentence is accepted iff it has zero findings. Identifiers are stripped before numbers are read, so `SRC1` and `T3` are not read as numbers or money.
- Self-check: the template's own sentences and questions are run through the checker. Any finding raises `TEMPLATE_GROUNDING_FAILURE`, so the output is always self-consistent.
- `evaluate_grounding`: works on fixtures `{id, input (with a non-null draft), labels (every draft sentence id -> list of finding kinds)}`. It reports checker and baseline TP/FP/FN/TN, precision, recall and false-reject rate, with "sentence has >= 1 labelled kind" as the positive class. The baseline is `citation_presence_baseline`, which rejects a sentence iff it has no citation or cites an unknown fact. It also reports per-kind recall and the template unsupported-claim rate. Typology F1, analyst correction rate and review time are reported as `notComputed`: they need a classifier or analyst data. No thresholds are declared.

## Units and exactness
Money is held as integer minor units. Display text uses `format_money`, giving for example `USD 4000.00`. Fact values hold magnitudes plus a direction. Rates are exact `{numerator, denominator}` ratios. Dates are ISO calendar dates. A `units` dict is returned with each result. Inputs are never mutated. Facts, sentences, questions and reconciliation are ordered deterministically: input order does not matter.

## Failure states
`INPUT_FIELDS`, `INVALID_ID`, `INVALID_DATE`, `INVALID_AMOUNT`, `AMOUNT_RANGE`, `INVALID_CURRENCY`, `INVALID_INTEGER`, `INVALID_DISPOSITION`, `PERIOD_ORDER`, `INVALID_EVIDENCE_KIND`, `INVALID_SENSITIVE_VALUES`, `SENSITIVE_IDENTIFIER` (a sensitive value inside a non-maskable id), `TRANSACTION_COUNT`, `DUPLICATE_TRANSACTION_ID`, `TRANSACTION_OUTSIDE_PERIOD`, `RECORDED_BEFORE_VALUE_DATE`, `ZERO_AMOUNT`, `CURRENCY_MISMATCH`, `INVALID_DESCRIPTION`, `RULE_COUNT`, `DUPLICATE_RULE_ID`, `INVALID_METRIC`, `NEGATIVE_DOMAIN`, `RULE_TRANSACTION_COUNT`, `UNKNOWN_TRANSACTION`, `SENTENCE_COUNT`, `DUPLICATE_SENTENCE_ID`, `INVALID_TEXT`, `INVALID_CITATIONS`, `TEMPLATE_GROUNDING_FAILURE`, `FIXTURE_COUNT`, `DUPLICATE_FIXTURE_ID`, `DRAFT_REQUIRED`, `LABEL_COVERAGE`, `INVALID_LABEL`, `ASSURANCE_POLICY`, `INVALID_JSON_INPUT`.

## Tests
`tests/test_tm_explainer.py` has 13 methods:
- fact extraction and a hand-computed rule recompute (1200000 minor reconciles; inbound total 800000, outbound total 400000);
- every template sentence cites a known fact and passes the self-check;
- point-in-time withholding (T4 excluded; a reported 1500000 gives a trace-mismatch question);
- a condition not reproduced after withholding, with the disposition unchanged;
- ambiguous and contradictory evidence (missing counterparty, reversal pair, absent evidence) becoming questions;
- an injected description that is flagged, never copied and never followed;
- numeric, unit and sign traps: wrong amount, wrong currency, minor-as-major, missing currency, inbound/outbound flip, negated amount, wrong date, wrong count;
- citation, absent-evidence, legal-conclusion, submission and disposition rejections, including citing a withheld transaction;
- sensitive-value masking and exposure detection;
- `evaluate_grounding` against the baseline (checker recall 1 vs baseline 1/3; template unsupported-claim rate 0);
- specific error codes;
- `proof_required` blocked;
- immutability and order-independence.

Observed results: 13/13 for the module. The full quant suite ran 341 tests (243 at baseline, plus this and other concurrently added slices), all OK.

## Not claimed
These are deterministic conformance tests of templates and a pattern-based checker. They are not evidence of language-generation quality, AML reasoning, typology accuracy or predictive utility.

The checker only detects the declared patterns. Paraphrased legal conclusions or evidence claims outside those patterns are not detected, and checker recall is only measured on caller-labelled fixtures.

Typology is a caller-declared rule mapping. There is one currency per alert and no FX conversion. The output is a draft for analyst review: it is not a regulatory filing, and it never changes a disposition.

No data split, information-cutoff registration, analyst-label versioning or acceptance thresholds exist yet. These must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
