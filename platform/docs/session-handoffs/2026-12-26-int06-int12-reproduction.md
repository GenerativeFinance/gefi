# INT-06 to INT-12: reproduction on main

- **Date:** 26 December 2026
- **Pinned revision:** main at `fcb0d52dc502f48e149997e24c197848da9d2448`
- **Scope:** epics #1598 to #1604, issues #1630 to #1663, and the closure report in #2160

## This is a reproduction, not the independent review

On 23 December the owner decided to do the independent human review of this programme personally. #2160 records that an
AI session cannot supply it. This document re-runs the existing suites on the pinned revision and records the results. It
does not review the work and closes nothing. Every issue in #2160's matrix stays in its stated state (A or B).

## Reproduction results

Python 3.13.18, numpy 2.5.3, OpenSSL 3.0.13. Each pattern ran from `platform/ci` with:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=.:../evaluation:../services/quant-engine python3 -m unittest discover -s tests -p '<pattern>'
```

| Epic | Issues | Pattern | Tests | Result | #2160 count |
| --- | --- | --- | --- | --- | --- |
| 06 Repository intelligence (#1598) | #1630-#1634 | `test_intelligence_repo_index*.py` | 77 | OK | 77 |
| 07 Repair intelligence (#1599) | #1635-#1638 | `test_intelligence_repair*.py` | 42 | OK | 17 |
| 08 Financial oracles (#1600) | #1639-#1646 | `test_financial_oracle*.py` | 36 | OK | 36 |
| 08 Financial oracles (#1600) | #1639-#1646 | `test_oracle*.py` | 50 | OK | 50 |
| 09 Local runtime (#1601) | #1647-#1650 | `test_intelligence_local_runtime*.py` | 70 | OK | 70 |
| 10 Specialists (#1602) | #1651-#1655 | `test_intelligence_specialists*.py` | 29 | OK | 77 together |
| 10 Specialists (#1602) | #1651-#1655 | `test_specialist_methods*.py` | 48 | OK | (see above) |
| 11 Independent evaluation (#1603) | #1656-#1659 | `test_intelligence_engineering_evaluation*.py` | 78 | OK | 73 |
| 12 Continual improvement (#1604) | #1660-#1663 | `test_intelligence_continual_adaptation*.py` | 78 | OK | 78 |

The INT-08 independent references in `platform/evaluation/tests` need the tests folder itself on the path, because it has
no `__init__.py`. They ran from `platform/evaluation` with:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=.:tests:../services/quant-engine python3 -m unittest discover -s tests -p 'test_int08*.py'
```

That gave 144 tests, OK, in 44 seconds.

Two counts are higher than in #2160. Repair has 42 tests, not 17; engineering evaluation has 78, not 73. The extra tests
reached main after the report was written. The owner's review should cover them too.

## What still blocks closure

Nothing in this run changes #2160's "What is missing" column. The owner's open decisions are:

1. The independent review of every State A issue.
2. The L0-L5 thresholds (#1659) and the 50% text-overlap limit (#1662).
3. An independent judge for retrieval relevance labels (#1633). The recorded recall is still low: lexical 0.500,
   hybrid 0.250, semantic 0.125 and graph 0.000.
4. A model and hardware approval for real qualification (#1647-#1650). Until then no model is routed.
5. Where isolated execution and held-out custody will run (#1656, #1657).

## No new page contract

An earlier version of this PR also added a Python page-assistance contract under `platform/ci/intelligence/`. It was
withdrawn, on the owner's instruction, because the application already has the real path:

- `platform/apps/api/src/generative/inference-gate.ts` (#1574) gates every assistant answer. It covers approval, data
  class, purpose, release evidence, cost cap, permission and consent, exact citations, figures only through
  `{{sourceId/factId}}` placeholders, abstention, and a DRAFT watermark with review required. Its 30-case suite covers
  altered figures, invented citations, units, periods, injection, other projects' data and false approval claims.
- #2140 shows each model page's "Ask about this model" section, off, with the model's recorded evidence and limits.
- #2124 (open) defines how the application requests a specialist for one exact model version.

A third contract beside these would have been a parallel path that nothing uses. This PR is now only the reproduction
receipt above.

## Not done here

- **Federation #63, #64, #78 and #90:** covered separately by #2195. The owner deferred federation on 25 December
  (1257-6), and #2195 shows that main refuses and labels itself as decided. Proxy scores are not presented as measured
  value.
- **Not authorized and not done:** model acquisition, paid inference, training, adaptation experiments, provisioning and
  deployment.
