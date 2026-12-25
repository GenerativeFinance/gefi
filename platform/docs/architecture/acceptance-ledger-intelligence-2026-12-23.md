# Acceptance ledger: engineering intelligence, INT-01 to INT-05, 23 December 2026

Refs #1593, #1594, #1595, #1596, #1597. Snapshot by Session 08 against `main` at
`36c368edfcb953f20601a62da2d8d3f245a7936e`. It uses the classes of `acceptance-ledger-2026-12-15.md`. The next session
adds a new dated file and leaves this one as written.

**Result: no issue in this workstream is ready to close.** #1609 was closed before this snapshot; section 4 covers it.
Two things stand in the way of every child:

1. **No independent review.** Every child requires an independent reviewer to reproduce its fixtures. The 25 merged
   intelligence PRs checked on 23 December carry no GitHub review, and each was merged by the account that opened it.
2. **Unmerged work.** Six open PRs hold the rest of the code. Work in an open PR does not count as delivered.

Nothing has been provisioned or deployed. The test results below use synthetic data only.

## 1. Open pull requests

| PR | Issues | Tested head | Delivers |
|---|---|---|---|
| #1740 (Session 21) | #1612, #1613, #1614 | `69f74c34efce` | Collector receipts, retry identity, stricter JSON |
| #1853 | #1605, #1607, #1608 | `451f4469bd40` | Dry-run evidence tied to one commit; malformed limits halt the kill-switch gate |
| #1866 | #1594 | `8e9571d5faa4` | Manifest v2, which names the workflow file; v1 stays readable |
| #1857 | #1612, #1613, #1614, #1616 to #1619 | `e2e128fbce72` | One transaction for nonce and enqueue; download-to-record test |
| #1852 | #1620 to #1624 | `c8e296487ca5` | Register reconciliation, source identity, encrypted backup and restore |
| #1851 | #1627, #1628, #1629 | `bc7660d23f7d` | Signed generations, local sync, CI24 |

The six merge together without conflicts, so they can land in any order. After this snapshot, #1842 repaired
`Platform / TypeScript` on `main`, and `main` was merged into the five Session 08 branches. The tested heads above are
the ones before that merge, which brought in no intelligence files.

#1851 and #1852 carry work whose earlier PRs were merged into feature branches and never reached `main`: #1756, #1757,
#1824 and #1825 for INT-05, and #1747, #1749 and #1750 for INT-04.

**Test receipt.** On a local merge of all six heads onto the `main` commit above, all 58 `test_intelligence_*` modules
passed (886 tests), and CI24 reported 12 of 12 controls with `independent_review: pending`. This was a local run, not
hosted CI. Hosted checks were still queued or running on all six PRs. To repeat it, from `platform/ci`:

    PYTHONPATH=.:tests python3 -m unittest discover -s tests -p 'test_intelligence_*.py'
    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=. python3 -m intelligence.knowledge.ci24 --source-sha "$(git rev-parse HEAD)"

## 2. Matrix

"Review" in the last column means an independent reviewer reproduces the fixtures. Test modules are named without their
`test_intelligence_` prefix. PRs in the "On main" column are merged.

### INT-01, #1593: isolation and threat model

| Issue | Class | On main | Still missing | Tests | Needed to close |
|---|---|---|---|---|---|
| #1605 isolation | partial | #1667, #1821 | The live collector's exact egress hosts are unobserved | `infra_isolation` (43) | Owner: separate account and zone. Review |
| #1606 identities | partial | #1669 | #1853 fixes crashes on malformed input | `infra_identities` (15) | Merge #1853. Owner: identity provider, holders, live permission-group names. Review |
| #1607 dry run | partial | #1672 | Evidence tied to one commit | `infra_plan` (20) | Merge #1853. Review |
| #1608 limits | partial | #1670 | Fail-closed gate on malformed limits | `infra_limits` (23) | Merge #1853. Owner: budget, caps, retention and the source of usage evidence. Review |

### INT-02, #1594: CI evidence sidecar

| Issue | Class | On main | Still missing | Tests | Needed to close |
|---|---|---|---|---|---|
| #1609 manifest | partial (already closed) | #1665, #1705 | Workflow identity | `manifest` (31), `publish` (6) | See section 4 |
| #1610 assertion IDs | partial | #1705 | Per-assertion documents from hosted lanes; they publish counts only | `assertions` (26) | CI owner: emit raw reporter output. #1213: must titles be unique? Review |
| #1611 adapters | partial | #1705 | The adapters do not run in hosted CI | `adapters` (17), `integration` (24) | CI owner: wire the adapters. Review |
| #1612 fingerprints | partial | #1666, #1705, #1707 | Duplicate keys refused. Line and branch coverage is `not_measured`, by design | `fingerprints` (25) | Merge #1857. Review |
| #1613 backfill | partial | #1668, #1707 | Exact identifier matching; no run over real history | `backfill` (27) | Merge #1740 and #1857. Owner: allow a read-only historical run, or accept synthetic evidence. Review |

### INT-03, #1595: collector and ingestion

| Issue | Class | On main | Still missing | Tests | Needed to close |
|---|---|---|---|---|---|
| #1614 collector | partial | #1664, #1707, #1819, #1821 | Stricter receipts; hand-off of the verified bytes; no live transport | `collector` (63), `pipeline` (4) | Merge #1740 and #1857. Review |
| #1616 archive, JSONL | partial | #1676, #1743 | None known in code | `bounded_archive` (29), `pipeline` | Review |
| #1617 redaction | partial | #1683, #1745 | None known in code | `redaction` (14), `intake`, `pipeline` | Review |
| #1618 authentication | partial | #1686, #1745 | A crash after the nonce was used lost the delivery | `ingest_auth` (24), `intake` (16) | Merge #1857. Owner: signing-key custody. Review |
| #1619 queue, DLQ | partial | #1691, #1742 | The same crash window. No D1 batch adapter | `ingest_queue` (19), `intake` | Merge #1857. Review |

### INT-04, #1596: metadata and register

| Issue | Class | On main | Still missing | Tests | Needed to close |
|---|---|---|---|---|---|
| #1620 D1 schema | partial | #1674, #1706 | Qualified on SQLite only, not on D1 | `store_schema` (23) | Merge #1852. Owner: authorize a D1 test database, or accept SQLite evidence. Review |
| #1621 R2 storage | partial | #1674, #1751 | Tested with a local stand-in, not R2 | `store_blobs` (22) | Merge #1852. Owner: as #1620, for R2. Review |
| #1622 register import | partial | #1706, #1820 | Live headers are not confirmed, so the live register stays refused | `store_register` (37) | Merge #1852. Owner: confirm headers and authorize the import. Review |
| #1623 rights, dedup | partial | #1706 | Source identity by revision | `store_rights` (20) | Merge #1852. Review |
| #1624 backup | partial | #1706 | Encrypted snapshot format; no hosted drill | `store_backup` (17) | Merge #1852. Owner: approve RPO and RTO, and key custody. Review |

The epic also lists "Sheets export". The code reads an export of the register and never writes one. The owner should say
whether an outbound export is wanted. If so, it needs a specification, because staged rows keep formula text verbatim.

### INT-05, #1597: admission and release

| Issue | Class | On main | Still missing | Tests | Needed to close |
|---|---|---|---|---|---|
| #1625 admission | partial | #1754, #1823 | None known in code | `knowledge_admission` (6), `knowledge_transitions` (9) | Owner: does renewing a review withdraw admission? Review |
| #1626 separation | partial | #1754, #1823 | Roles are synthetic principals | `knowledge_admission`, `knowledge_transitions` | Owner: authenticated reviewer and signer roles. Review |
| #1627 signed generations | unverified | nothing | The whole component | `knowledge_release` (6), `knowledge_rotation` (5) | Merge #1851. Owner: production signing-key custody. Review |
| #1628 local sync | unverified | nothing | The whole component | `knowledge_release`, `knowledge_rotation` | Merge #1851. Review |
| #1629 CI24 | unverified | nothing | The whole component | `knowledge_ci24` (4), `knowledge_ci24_removal` (3) | Merge #1851, then an independent receipt for each of the 12 controls |

## 3. Owner decisions

None of these has a recorded answer. The provisioning plan lists the first group as `pending` and never reports
`ready_to_apply: true` while any remains.

1. **Provisioning plan (10):** authorization to provision; independent review; budget ceiling; caps and retention;
   separate account; separate zone; live permission-group names; identity provider and holders; the gate register
   (#1281); the source of usage evidence.
2. **Reviewer:** who reviews this workstream. It must not be the account that wrote or merged the work.
3. **Keys:** custody of the ingestion, generation-signing and backup keys.
4. **Live evidence:** whether D1, R2, the live register and real CI history may be used for qualification, or synthetic
   evidence is enough for these issues.
5. **Hosted CI:** whether lanes publish raw reporter output and run the evidence adapters.
6. **Admission:** whether renewing the review of an admitted record withdraws its admission (#1823).
7. **Sheets export:** wanted or not (#1596).

## 4. #1609

#1609 is closed, but its last session comment says that hosted runs, workflow wiring and an independent review were
still pending. The wiring has since landed in #1705. No review is recorded. This session has not reopened it: the owner
can either record a review there or reopen it.

## 5. Resuming

1. Fetch `main` and check which PRs in section 1 have merged. Test by ancestry (`git merge-base --is-ancestor`), because
   a PR merged into a feature branch also shows as merged.
2. Repeat the test receipt on `main` once they are in, and record the hosted run IDs.
3. Hand the reviewer the matrix rows. When a row has merged code, passing required checks and a recorded review, close
   that child. Close a parent only after all its children.
