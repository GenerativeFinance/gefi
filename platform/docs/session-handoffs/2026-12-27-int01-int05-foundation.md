# INT-01 to INT-05: what exists, how it was checked, what is missing

- **Date:** 27 December 2026. **Base:** `main` at `fcb0d52dc`.
- **Scope:** #92, the epics #1593 to #1597 and their 23 child issues.
- Written by the author of part of this work. It is not an independent review.

## Result

**Every child issue has working code in `main`, and none can be closed.** Each needs a review by a person who did not write the
work. The 22 pull requests that brought or last changed this code have no GitHub review at all. The epics close after their
children.

Nothing was provisioned, deployed or bought, and no research was admitted.

## Evidence

| Evidence | Source | What it shows |
|---|---|---|
| Hosted | [run 51991045656](https://github.com/GenerativeFinance/gefi/actions/runs/51991045656) on `main` at `75c3761e9` | `Platform / Required` passed. It contains every commit in the table below, and this code did not change between it and `fcb0d52dc` |
| Hosted | the same run | The Python, Rust, TypeScript, financial and contract lanes each published an intelligence record (#1610, #1611). GitHub deletes them on 2 January 2027 |
| Local | `platform/ci/tests` on `main` plus the six open pull requests | 166 modules, 2,368 tests passed. `test_services` did not run: `fastapi` was not installed |
| Local | the foundation receipt on the same tree | 658 of 658 tests, 23 issues and 7 threats passed |
| Local | `infrastructure/cloudflare/intelligence/workers/local_check.mjs` | `wrangler` built the three rendered configs without deploying, and the Workers passed 10 checks in the local runtime |

To repeat the receipt on the head of [#2171](https://github.com/GenerativeFinance/gefi/pull/2171), which needs Node 22.18 or later and OpenSSL:

```sh
git fetch origin pull/2171/head && git switch --detach FETCH_HEAD
PYTHONPATH=platform/ci python3 -m intelligence.knowledge.foundation --source-sha "$(git rev-parse HEAD)"
```

## Each issue

"First" and "latest" are merge commits on `main`. "Open" is what no test here can show; every row also needs the review.

| Issue | Part | First | Latest | Open pull requests | Open |
|---|---|---|---|---|---|
| [#1605](https://github.com/GenerativeFinance/gefi/issues/1605) | Isolation and bindings | `2f36dc3e5` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | nothing is provisioned, so no live Cloudflare setting is tested |
| [#1606](https://github.com/GenerativeFinance/gefi/issues/1606) | Identities and Access | `29a196cf2` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | nothing is provisioned, so no live Cloudflare setting is tested; identity provider and role holders are not chosen |
| [#1607](https://github.com/GenerativeFinance/gefi/issues/1607) | Dry-run plan | `d73f3e385` | `24039ebc7` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | no deployment was rehearsed against an account |
| [#1608](https://github.com/GenerativeFinance/gefi/issues/1608) | Limits and shutdown | `b4866907f` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | no budget, cap or retention age is approved; nothing reports usage yet |
| [#1610](https://github.com/GenerativeFinance/gefi/issues/1610) | Assertion IDs | `d35c1f8cd` | `27dc855b5` | – | only the review |
| [#1611](https://github.com/GenerativeFinance/gefi/issues/1611) | Evidence adapters | `d35c1f8cd` | `5cebc0f0f` | – | no CI job writes browser journey evidence |
| [#1612](https://github.com/GenerativeFinance/gefi/issues/1612) | Fingerprints and coverage | `68843b636` | `5cebc0f0f` | – | only the review |
| [#1613](https://github.com/GenerativeFinance/gefi/issues/1613) | Backfill checkpoints | `e53819046` | `5cebc0f0f` | – | the owner has not said whether the read-only run over 85 real records (BACKFILL.md) is enough |
| [#1614](https://github.com/GenerativeFinance/gefi/issues/1614) | Trusted collector | `ece91aaac` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | no artifact was collected through the Worker |
| [#1616](https://github.com/GenerativeFinance/gefi/issues/1616) | Archive and JSONL parser | `dcd505d8e` | `8c30c9e32` | – | where the parser runs is not decided |
| [#1617](https://github.com/GenerativeFinance/gefi/issues/1617) | Redaction | `6ad1ce351` | `5cebc0f0f` | – | where redaction runs is not decided |
| [#1618](https://github.com/GenerativeFinance/gefi/issues/1618) | Authenticated ingestion | `b13fde771` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | who holds the ingestion key is not decided |
| [#1619](https://github.com/GenerativeFinance/gefi/issues/1619) | Queue and dead letters | `ae030e9f9` | `5cebc0f0f` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | nothing is provisioned, so no live Cloudflare setting is tested |
| [#1620](https://github.com/GenerativeFinance/gefi/issues/1620) | D1 metadata | `2de24844c` | `79610c360` | [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | nothing is provisioned, so no live Cloudflare setting is tested |
| [#1621](https://github.com/GenerativeFinance/gefi/issues/1621) | R2 storage | `2de24844c` | `d8ad73add` | – | nothing is provisioned, so no live Cloudflare setting is tested |
| [#1622](https://github.com/GenerativeFinance/gefi/issues/1622) | Register import | `a4eb495f0` | `79610c360` | [#2168](https://github.com/GenerativeFinance/gefi/pull/2168) | the live register was not imported |
| [#1623](https://github.com/GenerativeFinance/gefi/issues/1623) | Rights and deduplication | `a4eb495f0` | `79610c360` | [#2121](https://github.com/GenerativeFinance/gefi/pull/2121), [#2168](https://github.com/GenerativeFinance/gefi/pull/2168) | no person has decided rights for real material |
| [#1624](https://github.com/GenerativeFinance/gefi/issues/1624) | Backup and restore | `a4eb495f0` | `79610c360` | [#2121](https://github.com/GenerativeFinance/gefi/pull/2121), [#2166](https://github.com/GenerativeFinance/gefi/pull/2166) | recovery targets and where restore records live are not approved |
| [#1625](https://github.com/GenerativeFinance/gefi/issues/1625) | Admission | `8a095ab36` | `79610c360` | [#2121](https://github.com/GenerativeFinance/gefi/pull/2121), [#2168](https://github.com/GenerativeFinance/gefi/pull/2168) | only the review |
| [#1626](https://github.com/GenerativeFinance/gefi/issues/1626) | Separation of duties | `8a095ab36` | `79610c360` | – | no real reviewer is named |
| [#1627](https://github.com/GenerativeFinance/gefi/issues/1627) | Signed generations | `f0ad7477e` | `79610c360` | – | no production signing key exists |
| [#1628](https://github.com/GenerativeFinance/gefi/issues/1628) | Synchronization and revocation | `f0ad7477e` | `79610c360` | [#2121](https://github.com/GenerativeFinance/gefi/pull/2121) | no other machine was synchronized |
| [#1629](https://github.com/GenerativeFinance/gefi/issues/1629) | CI24 | `f0ad7477e` | `79610c360` | [#2171](https://github.com/GenerativeFinance/gefi/pull/2171) | the independent review is not done |

## #92 Licences, notices and rights

Its code is in `main`: the inventory of vendored code and data files (`test_third_party_code_inventory.py`), container and image
inventories, notices, and the release gate that refuses missing notices, unknown rights and restricted files
(`services/zk-verifier/distribution/test_package.py`). A code licence is never accepted as permission for data or models. The
issue stays open: all 224 rights decisions are blocked by the owner's decision of 11 December, and no reviewer is named.

## Decisions for the owner

1. **Reviewer.** Who reviews this, and who may sign.
2. **Ingestion key (#1618).** Who creates, holds and rotates it. The contracts name no such secret yet.
3. **Access keys (#1606).** Who updates the reader's copy of the signing keys. The reader may not call out to fetch them.
4. **Processing (#1616, #1617).** Where the Python parser and redaction run.
5. **Collector trigger (#1605).** The contract has no schedule or route, so nothing starts it.
6. **Usage and spend (#1608).** What reports them, and the budget. Until then every Worker halts.
7. **Tests before admission (#1625).** Test results are recorded and shown. Should a pass be required?

The [packet of 25 December](2026-12-25-s05-int01-int12.md) has the review steps and the other blockers.
