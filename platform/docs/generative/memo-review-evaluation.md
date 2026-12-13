# GF-M77 independent memo review evaluation

Issue [#189](https://github.com/GenerativeFinance/gefi/issues/189) · Four public synthetic cases · Deterministic component status **passed**

The [frozen protocol](../../evaluation/protocols/gfm77-memo-review-v1.json) was committed at `700d99da` before scoring. It fixes the reporting periods, amounts, expected references and review behavior, and requires zero failures in each scoring category. The tested revision is `57dbc742f17b345647c87e646c8f1acd82c924d8`. The first local development run passed 90 checks. The retained run adds four checks of the explicit language execution status and uses the same frozen case data.

This evaluation calls the existing project-bound memo service from [#702](https://github.com/GenerativeFinance/gefi/pull/702). It uses admitted synthetic bundles, a citation-only fixture planner, in-process storage and separately identified synthetic author and reviewer actors. Project binding runs before source reads. The checks exercise this component boundary and leave live authorization, storage recovery, provider quality and professional review to their own evidence.

## Source-linked cases

| Case | Observed |
| --- | --- |
| Mixed reporting periods | A prior-quarter valuation in a current-quarter request returned `source_period_mismatch`. The planner received zero calls and no draft or attempt was stored. |
| Missing source page | Quoting the absent valuation page produced a blocked attempt without a draft. The retry retained an explicit null citation and missing-page reason, listed valuation as missing and kept the draft watermarked. Approval was refused and no review event was created. |
| Contradictory documents | The financials and lender schedule retained the distinct USD 400 and USD 480 debt claims. The contradiction linked both immutable source identities. The test exercised conflict disclosure. |
| Covenant breach and corrected financials | The favorable citation plan omitted the risk source. The draft still retained historical leverage 4, requirement 3.5 and headroom −0.5. Integer cross-products agreed. A citation revision acquired a new digest and started as a draft while its original approval remained attached to the parent. Replacing the financial source with debt 300, leverage 3 and headroom 0.5 made the old read, review and approved export stale. The retry retained attempt ancestry and a distinct source revision and digest. The corrected draft required its own approval, author self-approval was refused, and the two original review chains remained attributable. |

The threshold reference was read at the exact [#582 head](https://github.com/GenerativeFinance/gefi/tree/29eead8ca96d27d85d2b87a5b860f6d5800244ab/platform/evaluation/results/document-workflows/189-thresholds). The 529,704-byte artifact matched the frozen SHA-256 and identified its executed source as `53d7b50f`. The risk projection held 4 and −0.5 on a historical basis and 3.5 on a requirement basis, all critical. The new fixtures use that distinction. #582 merged into the scenario workflow branch, so this evaluation does not attest that its `credit-memo-facts-1.1.0` producer is available on main. The earlier eight-case GF-M77 study, its protocol and its receipts keep their original identities.

## Observed metrics and reproduction

| Metric | Mismatches / checks |
| --- | --- |
| Numerical agreement, units and basis | 0 / 30 |
| Citation resolution, ambiguity and explicit refusal | 0 / 26 |
| Critical risk coverage | 0 / 10 |
| Draft, approval, project and source lineage | 0 / 28 |

The [retained scorecard](../../evaluation/results/gfm77-memo-review/deterministic-review-v1.json) includes expected and observed values and the synthetic draft and approval identities. Its SHA-256 is `318367abe8ff760ec8515d669df20746978d9e68b4b44ebbc0e6352bdd99d504`. Service-issued IDs and timestamps vary on replay. Counts and expected state transitions reproduce. No sampling uncertainty was measured on this fixed population.

Node 24.22.3, Vitest 4.1.12, Python 3.12.14. From `platform/`, using installed lockfile-matched dependencies:

```sh
GEFI_MEMO_REVIEW_SOURCE_REVISION=$(git rev-parse HEAD) \
  GEFI_MEMO_REVIEW_RESULT=/tmp/gfm77-memo-review.json pnpm --filter @gefi/api test src/generative
pnpm --filter @gefi/api typecheck
(cd services/quant-engine && python -m unittest discover -s tests -p 'test_credit_memo*.py' -v)
```

The result path must be new so a retry cannot overwrite evidence. The API suite passed **52/52** including the four new cases. The API typecheck passed, and the original credit-memo Python suite passed **6/6** including its registered reference replay.

## Remaining #189 gates

- Adopt and activate the versioned threshold producer from the separate stack on main, bind an authorized memo source/run to the owning project, and verify durable retrieval and the workspace result/export path.
- S01 needs the approved `GroundedOptions.planner` setup with a pinned provider/model and a permitted corpus, plus an evaluated language-generation path. The current service records a blocked language attempt. The fixture planner returns references and has no provider execution.
- Complete independent permitted document-quality and professional-review measurement, including reviewer correction rate, then admit the intended experiment and retained attempts through the shared evidence and scheduled tier. Provider and human-review outcomes remain `not_run`.

The synthetic approvals exercise exact record binding. They carry no investment, credit, production or professional approval authority.
