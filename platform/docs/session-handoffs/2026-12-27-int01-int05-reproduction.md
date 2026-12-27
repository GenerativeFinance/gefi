# INT-01 to INT-05: reproduction on main

Refs #1593, #1594, #1595, #1596, #1597. Reproduced on `main` at `096bc9ba1a46547cedf7288efea3dc38d97255e2`, 27 December 2026, with Python 3.13.18. It follows the 23 December acceptance ledger and the 24 December matrix, which stay as written. **No issue here can close yet.** Every child still needs the independent review that the owner does in person (#2160), and an AI session cannot supply it.

## What changed since 24 December

All the code those documents listed as unmerged is now in `main`. That covers the five integration PRs #1978, #1979, #1994, #1997 and #2000, and the six earlier PRs they contain (#1740, #1851, #1852, #1853, #1857, #1866). Session 06 has since merged three more: #2166 (Worker source and `wrangler deploy --dry-run` on the rendered configs), #2168 (seven separate knowledge statuses) and #2171 (one receipt command for INT-01 to INT-05). So the "Open PR" column of 24 December no longer applies: nothing in this workstream waits on a merge.

## Receipts

- **Foundation receipt (#2171):** `PYTHONPATH=platform/ci python3 -m intelligence.knowledge.foundation --source-sha "$(git rev-parse HEAD)"`. 658 of 658 tests, 23 of 23 issues and 7 of 7 threats passed, with `independent_review: pending`. Receipt `1b404708db0e8524ab43ac0bb02708244c64f07c9c10253ec7fec6ed88052c4a`. Two runs gave identical output.
- **CI24:** `PYTHONPATH=. python3 -m intelligence.knowledge.ci24 --source-sha "$(git rev-parse HEAD)"`, from `platform/ci`. 12 of 12 controls and 24 of 24 test cases passed, again with `independent_review: pending`.
- **Every INT-01 to INT-05 module on its own:** 38 `test_intelligence_*` modules and 725 tests, all OK. Four of them (`knowledge_foundation`, `knowledge_lifecycle`, `manifest`, `publish`) are not counted by the foundation receipt. `workers` runs the Worker tests with `node --test` and fails if any is skipped. Run from `platform/ci` with `PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=.:tests python3 -m unittest <module>`.

| Module | Tests | Module | Tests | Module | Tests |
|---|---:|---|---:|---|---:|
| `adapters` | 17 | `assertion_streams` | 11 | `assertions` | 26 |
| `backfill` | 32 | `bounded_archive` | 29 | `built_commit` | 2 |
| `collector` | 63 | `fingerprints` | 25 | `infra_identities` | 15 |
| `infra_isolation` | 43 | `infra_limits` | 23 | `infra_plan` | 22 |
| `ingest_auth` | 24 | `ingest_queue` | 19 | `intake` | 16 |
| `intake_hardening` | 22 | `integration` | 24 | `knowledge_admission` | 14 |
| `knowledge_ci24` | 5 | `knowledge_ci24_removal` | 3 | `knowledge_foundation` | 8 |
| `knowledge_lifecycle` | 19 | `knowledge_release` | 8 | `knowledge_rotation` | 5 |
| `knowledge_status` | 17 | `knowledge_transitions` | 9 | `lane_assertions` | 19 |
| `manifest` | 31 | `pipeline` | 4 | `publish` | 9 |
| `redaction` | 14 | `store_backup` | 17 | `store_blobs` | 22 |
| `store_local_engine` | 3 | `store_register` | 49 | `store_rights` | 23 |
| `store_schema` | 30 | `workers` | 3 |  |  |

Threats in the foundation receipt: bad signatures (6), compromised collector (7), duplicate delivery (5), malformed artifacts (6), poisoned metadata (6), revoked material (5), unauthorized access (6).

## Matrix

"Tests" is the foundation receipt's count for that issue. "Open" is the receipt's own text. No row has a code gap that a session can close without an approval.

### INT-01 isolation (#1593)

| Issue | Tests | Open | Who decides |
|---|---:|---|---|
| #1605 | 46 | nothing is provisioned, so no live Cloudflare setting is tested | Owner: authorization to provision |
| #1606 | 18 | nothing is provisioned, so no live Cloudflare setting is tested; identity provider and role holders are not chosen | Owner: authorization to provision; Owner |
| #1607 | 25 | no deployment was rehearsed against an account | Owner: authorization to provision |
| #1608 | 26 | no budget, cap or retention age is approved; nothing reports usage yet | Owner; Owner: source of usage evidence |

### INT-02 CI evidence (#1594)

| Issue | Tests | Open | Who decides |
|---|---:|---|---|
| #1609 | – | Closed on 19 December with no recorded review (see the 23 December ledger, section 4) | Owner: record a review or reopen |
| #1610 | 56 | nothing beyond the review | Owner: review (#2160) |
| #1611 | 41 | no CI job writes browser journey evidence | CI owner: `platform-ci.yml` is cross-owned |
| #1612 | 29 | nothing beyond the review | Owner: review (#2160) |
| #1613 | 56 | the owner has not said whether the read-only run over 85 real records (BACKFILL.md) is enough | Owner |

### INT-03 collector and ingestion (#1595)

| Issue | Tests | Open | Who decides |
|---|---:|---|---|
| #1614 | 72 | no artifact was collected through the Worker | Owner: authorization to provision |
| #1615 | – | Closed on 19 December with no recorded review (see the 23 December ledger, section 4) | Owner: record a review or reopen |
| #1616 | 53 | where the parser runs is not decided | Owner |
| #1617 | 30 | where redaction runs is not decided | Owner |
| #1618 | 65 | who holds the ingestion key is not decided | Owner: key custody |
| #1619 | 22 | nothing is provisioned, so no live Cloudflare setting is tested | Owner: authorization to provision |

### INT-04 metadata and register (#1596)

| Issue | Tests | Open | Who decides |
|---|---:|---|---|
| #1620 | 33 | nothing is provisioned, so no live Cloudflare setting is tested | Owner: authorization to provision |
| #1621 | 25 | nothing is provisioned, so no live Cloudflare setting is tested | Owner: authorization to provision |
| #1622 | 49 | the live register was not imported | Owner: confirm live headers and authorize the import |
| #1623 | 40 | no person has decided rights for real material | Owner or rights holder |
| #1624 | 17 | recovery targets and where restore records live are not approved | Owner: RPO, RTO, key custody |

### INT-05 admission and release (#1597)

| Issue | Tests | Open | Who decides |
|---|---:|---|---|
| #1625 | 40 | nothing beyond the review | Owner: review (#2160) |
| #1626 | 23 | no real reviewer is named | Owner |
| #1627 | 13 | no production signing key exists | Owner: signing-key custody |
| #1628 | 13 | no other machine was synchronized | Owner: a second machine |
| #1629 | 8 | the independent review is not done | Owner (#2160) |

## For the reviewer

1. Check out the commit above and run the three receipts. The foundation receipt names each issue's modules and threats.
2. Use the "Check by hand" column of the 24 December matrix for each child. Its state A or B still holds, apart from the PRs it lists, which are all merged.
3. Close a child when its review is recorded and its acceptance text holds. Close a parent only after all of its children.

Nothing was provisioned, deployed or signed with a real key. No real register, rights decision or customer data was used.
