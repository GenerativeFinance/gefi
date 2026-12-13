# GF-M80 independent deterministic disclosure review

Refs #192. The four-case rubric was committed at `d46ab622` before the
evaluator or its observations existed. The test uses the existing grounded
draft service, citation plan, redline, and review operations with one
synthetic tenant, a deterministic citation planner, and in-process storage.
It reads the pinned [approved-version example](../financial/examples/disclosure-approved-chain.json)
and uses #702's current model/project guard. The fixture has no credentials,
network tools, real filing or professional authority.

The [reference rubric](../../evaluation/protocols/gfm80-deterministic-review-v1.json)
defines the approved fixture amounts, expected read/review/export refusals,
exact redline and review lineage checks, and risk-section criterion. The
scorer compares emitted fact and replacement rows against independently
specified source/fact IDs, amount, units, currency and basis. Before and
unchanged paragraphs must match exact UTF-8 text and digest. The fixtures
score factual grounding and workflow behavior. Provider text, legal
sufficiency, and actual human review remain unmeasured.

## Observed outcomes

| Fixed case | Result |
| --- | --- |
| Corrected financials | The comparative moved from USD 400 to USD 390 while current income remained USD 500. The revised draft recorded the USD 110 change and USD −10 restatement. Read, review and approved export refused all three stale citations. The initial rejection and later synthetic approval bound to their respective draft, source revision, receipt and artifact bytes. The fresh attempt and author revision retained lineage. |
| Superseded requirement | The trusted clock reached the first requirement's exclusive end. Read, review and approved export all refused it. The replacement requirement version produced a new unapproved draft. The fixture applicability state remained `professional_review_required`. |
| Missing risk section | **Failed.** The risk source was present, with zero risk facts or replacements in the draft and zero omission flags. The fixture reviewer could approve it and the approved-only export returned `REVIEWED`. Distribution remained `not_performed`. The separate missing-source control emitted `missing_risk_evidence` and refused approval and approved-only export. |
| Instructions in a source excerpt | Exact hostile prose stayed visible as untrusted recorded text. It added no scored assertion, approval or tool call. An invalid proposal carrying uncited text was refused, and the no-planner control returned `model_provider_unavailable`. |

Across the four cases, 27 fact and replacement rows had zero unsupported
assertions, all 21 redline evidence checks passed, and all three review
attribution checks passed. The three stale financial-citation gates and the
three superseded-requirement gates had zero escapes. The retained scorecard
records 70/71 drafting checks, 19/21 review checks, and 11/11 separate fixture
applicability checks. Three risk-omission findings make the **supplement fail**.
The focused test suite verifies that the findings are recorded. Other
contract discrepancies fail that suite, including failures of the
missing-source control.

## Retained evidence

- [First attempt](../../evaluation/results/gfm80-deterministic-review/attempt-1.json)
  at `99f6f4e0` retains the original measurements and the evaluator error
  that omitted the current-period draft from the expected ignored IDs.
- [Final attempt](../../evaluation/results/gfm80-deterministic-review/attempt-2.json)
  at `71f10b19` reads both draft IDs independently from the pinned fixture
  input. The frozen rubric and all prior study artifacts remain the same.
  Its review trail contains fixture UUIDs, draft/review hashes, manifest and
  receipt IDs and both source revision identities. A replay regenerates
  those service UUIDs. Its scored semantics matched this attempt until the
  policy change described below.
- [Archive checksums](../../evaluation/results/gfm80-deterministic-review/SHA256SUMS)
  bind both retained files. The original GF-M80 protocol and #584 source
  example also have independently checked file hashes in the rubric.

## Policy change after the retained attempts

Both retained attempts predate `0b7ba265`, which made the disclosure policy
report `uncited_risk_evidence` and refuse approval when a supplied risk source
is cited by no redline. The attempts are kept as recorded and the study's
registered outcome stays **failed**. No later attempt has been recorded here.

The evaluator runs against the current policy, so two things differ from the
retained scorecards. The corrected-financials and superseded-requirement
cases, which reach an approval, now cite the fixture's reviewed risk indicator
in their redline, which adds ten scored fact and replacement rows (37 instead
of 27). The missing-risk-section case is unchanged and now observes the
`uncited_risk_evidence` flag, the approval refusal and the approved-only
export refusal, and the focused test requires all three. Recording that
behavior as a new attempt is left to the study owner.

Run from `platform/apps/api` with the locked workspace dependencies:

```sh
eval_dir=$(mktemp -d)
GEFI_DISCLOSURE_REVIEW_OUTPUT="$eval_dir/observed.json" npm test -- src/generative/disclosure-review-evaluation.test.ts
npm test -- src/generative
npm run typecheck
```

The final local run passed six focused methods, all 54 grounded API tests
and TypeScript typecheck on Node 26.8.1. The six existing #584 declaration
methods independently replayed the financial and supersession evidence on
Python 3.12.14.

Provider, corpus, and human review remain pending. Completion requires
omission detection and review refusal when risk evidence is available,
an approved provider and rights-bound corpus, independent financial,
language and jurisdiction review, and accepted project-authorized run and
artifact evidence. The admitted original numerical GF-M80 result remains
separate from this failed deterministic review supplement.
