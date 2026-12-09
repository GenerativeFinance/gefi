# GF-M09 supplier-identity candidate review inventory — Refs #122

This completes an independent bounded gap identified by the existing identity handoff: its labelled-pair precision/recall cannot measure the complete unlabelled candidate queue. It does not complete #122, create review cases, resolve supplier identity or change its incident-study result.

Base `048be1cfd372c2ad1f2b9ff2775baff564b7b87c`. Tested implementation `fd78bebf`. Python3.12.14 on macOS26.5.2 ARM64. Existing `vendor_risk.py`, `vendor_identity_eval.py`, `vendor_dependencies.py`, protocols, incident populations and historical archives remain unchanged. Open #682's research/public-page paths are untouched.

## Supported operation

`vendor-identity-review-1.0.0`, entry `gefi_quant.vendor_identity_review.build_identity_review`:

- Strict input with a caller-supplied vendor snapshot, optional caller-labelled pairs and a declared review-pair limit. Maximum200 vendors/19,900 unordered pairs and2MiB serialized input. Existing vendor validation and transitive label-consistency checks are reused.
- Enumerates/deduplicates every proposed pair from the existing tax/name-country groups and the fixed exact-name baseline. A pair matching both tax and name counts once, with both reasons retained.
- Shows total proposed pairs, labelled/unlabelled candidates and exact label coverage separately from precision/recall/false-merge proposal metrics **on labelled pairs only**. Unlabelled pairs have null labels and are explicitly not adjudicated.
- Flags empty/missing normalized identity and conflicting tax/country evidence. Nothing becomes a positive identity/certification assurance statement.
- When a policy exceeds the declared review limit, the whole suggestion list is withheld with `queueState:over_declared_limit`, exact actual count and withheld count. No partial list is presented as complete.
- Keeps every suggestion unreviewed, with zero merges applied, zero cases recorded and reviewer time unavailable. No model fitting, incident replay, approval, private document retrieval or operational mutation occurs.

This is a model-local private research operation. An authorized source-snapshot binding, current rights and durable case/review adoption are service-owner requirements. The declaration remains planned; no browser/tool/API activation was added. Its six-file import closure, schemas and worked example use the existing model-declaration format.

## Executed evidence

43 vendor quant tests passed (9new plus34existing), zero failures/skips. One new evaluation declaration test passed, including exact example replay, full source/import pins and the unchanged historical incident-result hash. The new tests include:

-3 vendors all sharing two matching keys→3 unique proposals, not6;
-1 labelled candidate and2 unlabelled candidates→coverage1/3; conditional precision1/1 does not describe the other2;
-no labels→null precision/recall and all candidates unknown;
-no candidates→null coverage denominator;
-limit2 with3 proposals→all3 withheld; limit3→all3 suggestions;
-conflicting taxes, missing identity and unchanged labelled metrics;
-transitive contradictions→existing `INCONSISTENT_LABELS` rejection;
-order invariance and200 vendors→19,900 proposals;201 vendors refused;
-no caller `approved` field or invalid/Boolean limit accepted.

`evidence/gfm09-identity-review-2026-12-07/worked-observation.json` retains the actual three-record result/environment and measured composition wall time. The authored fixture measures mechanics only; no representative supplier-identity accuracy or actual reviewer workload/time is claimed.

## Historical study preserved

The registered #623 final experiment remains **inconclusive**:68/147 material incidents detected versus69/147 for the incident-history baseline, with912 reviewed vendor-checkpoints per policy and95% cluster interval[−0.082,+0.068]. This operation never rescored the final holdout or changed weights/thresholds. The old final receipt remains SHA-256 `a119a084e5f63d697537654e20057cfdc73564e739b41a05a75edd19864c0356`, pinned by the new declaration and tested. Pair-review counts are not incident-alert counts or spend exposure.

## Remaining #122 gates

Original full acceptance remains open: permitted point-in-time vendor/cyber/incident records and independent supplier-identity labels; actual reviewer outcomes/time and material-change case workflow; approved current rights and activation; durable model/config/snapshot/environment/attempt/result artifact adoption; shared UI and deployment evidence. Calibrated incident probabilities remain unevaluated. No regulatory or certification claim is supplied by a calculated score.

Reproduce from repository root:

```sh
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_vendor*.py'
python -m unittest discover -s platform/evaluation/tests -p test_gfm09_identity_review_declaration.py
```

Existing nonempty quant/evaluation CI discovery collects these tests without a workflow change. Check hosted same-head collection before calling that gate passed. No model issue is closed by this partial PR.
