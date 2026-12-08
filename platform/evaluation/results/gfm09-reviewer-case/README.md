# GF-M09 synthetic reviewer case evidence

This pack exercises the existing `vendor-risk-1.0.0` result and exact [#774 identity-inventory candidate](https://github.com/GenerativeFinance/gefi/commit/d2c88a1754cb30c8439f6bb85be991a71f01eb5e). The [public synthetic fixture](../../fixtures/gfm09-reviewer-case-v1.json), [oracle, baselines and thresholds](../../protocols/gfm09-reviewer-case-v1.json) were committed at `f9e20149a1526e692686560766d17767b947ae4f` before scoring. The fixture uses invented vendors, incidents and source revisions.

## Observed evidence

| Case | Readback |
| --- | --- |
| Same supplier | The shared declared tax ID yielded one review proposal. The hypothetical attribution replay moved the alias incident to the approved record. Its as-recorded attribution stayed intact and the inventory applied zero merges. |
| Conflicting identity | The same-name group carried `conflicting_tax_ids` and the supplied `different_supplier` label. The case stayed unreviewed and the records stayed separate. |
| Stale evidence and material incident | The old cyber source was 111 days old with null current score and contribution. The current financial version and the admitted material incident retained their source versions, event and availability dates. The future observation and later-reported incident were withheld. |
| Score decomposition | Financial `1/15`, operational `3/10`, and concentration `1/12` summed to `9/20`. With 3/4 weight coverage, the exact bounds were `27/80` to `47/80`. The proposed score rose from `3/20` by `3/10` and opened a score-change case. The published score remained `3/20`. |
| Unscored case | Only cyber had positive weight, and its source had expired. The candidate score and delta were null, the reason was `composite_not_computable`, and the prior `3/10` remained published pending review. |

[Attempt 1](attempt-1.json) matched 35 of 36 checks and retains its **failed** disposition. The preregistered exact-name baseline expected a proposal for the fictional Harbor pair. Their supplied names end in different legal suffixes, and the exact-name policy preserved that distinction. It proposed neither the Harbor pair nor the different-name Aurora pair. The fixed-rule candidate inventory behaved as expected. The oracle and threshold are preserved.

The [reference-authorized readback](authorized-readback.json) bound the fixture snapshot and policy to the manifest, attempt, evidence and receipt using the shared reference repositories. It reopened the exact computed evidence for the fixture reviewer, denied a foreign tenant and missing dataset grant, and withheld the artifact after revocation while preserving the result metadata. This used in-memory reference authorization and a local Python worker. It provides fixture-path evidence for source binding and review-case provenance.

The original [final incident replay](../gfm09-vendor-incident-replay/final-attempt-1.json) retains digest `a119a084e5f63d697537654e20057cfdc73564e739b41a05a75edd19864c0356` and **inconclusive** status. It found 68 of 147 material incidents in advance versus 69 for the incident-history baseline at the same review workload. The reviewer fixture adds no incident-accuracy or reviewer-time result.

## Reproduction

```sh
python platform/evaluation/gfm09_reviewer_case_evidence.py
python -m unittest discover -s platform/evaluation/tests -p 'test_gfm09*.py'
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_vendor*.py'
cd platform/apps/api
GEFI_TEST_PYTHON=/absolute/python ./node_modules/.bin/vitest run src/model-results/vendor-review-evidence.test.ts
npm run typecheck
```

For a separate synthetic reference capture, set `TEST_VENDOR_REVIEW_EVIDENCE` to a new output path.

## Remaining acceptance

The incident study still needs permitted independent vendor histories with point-in-time report and event dates, independently adjudicated incident severity, aliases and conflicting entities, and a representative temporal holdout. Actual reviewer dispositions, escalation rationale and time per case are needed to measure workload and the cost of false merges. The runtime owner still needs provider authorization, registered dispatch, durable manifest/attempt/result and reviewer decision admission, and current-use enforcement on the artifact. The workspace still needs to exercise case availability, stale and unscored states, and authorized decision readback.
