# INT-06 to INT-12: reproduction on main, and the page assistance contract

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

## New: the page assistance contract (#1602)

The assignment asks for an application-facing contract, so GeFi can later connect its general financial AI and the
specialists to each qualified financial model page. Main had no such contract. The specialist dispatcher, the model
registry, the budget and the knowledge generations each existed, but nothing joined them for a page.

`platform/ci/intelligence/page_assistance/` adds it. A page may show an answer only when all of these hold. Otherwise it
abstains and names every reason:

- the page is a qualified version the caller lists, and the answerer is allowed on it;
- the model is granted, and the registry routes it;
- the knowledge generation verifies against the trusted keys and has not been revoked;
- every claim cites an unrevoked candidate in that generation;
- every number comes from an unaltered, completed specialist receipt for that answerer's tools, under the granted policy
  and revision;
- usage keeps to the granted budget.

The response records the model ID, the knowledge generation ID, the citations, the policy digest, the receipt digests and
the usage. Its `authority` is always `advisory_synthetic`.

The test `platform/ci/tests/test_intelligence_page_assistance.py` uses real parts throughout:

- the knowledge generation is signed with ephemeral Ed25519 keys made by OpenSSL;
- the specialist receipts come from the real dispatcher;
- the route comes from the real registry.

The fixture expectation is worked by hand: -1,000 now and +1,210 after one period at 10% give a present value of exactly
100 minor units.

Eight tests pass. I made twelve mutants, each turning off one guard: the digit check, citation revocation, generation
revocation, receipt digest, role restriction, route, model grant, page answerer, budget limits, the spend bound, figure
value and receipt revision. The tests caught all twelve.

The contract runs nothing. There is no API route, no product page and no model, and no model has a measured qualification.
So today every real answer abstains with `route_refused`. This is the intended result. The contract decides only what a
page may show. It does not qualify a page or a model.

## Not done here

- **Federation #63, #64, #78 and #90:** not started.
  - Their remaining work needs real participant identity, a declared privacy mechanism, and contribution rewards. It
    belongs with the owner's federation decisions.
  - Proxy scores are not presented as measured value.
- **Not authorized and not done:** model acquisition, paid inference, training, adaptation experiments, provisioning and
  deployment.
