# Release assessment: candidate `90e4ea4` (#92 packaging, #93 recovery)

**Result: blocked.** The candidate is not eligible for release. Packaging integrity and the recovery drill passed, but
the release gate and the release CLI both refused it, for the reasons below. Nothing was published or deployed, and no
financial use was approved.

## Candidate

| Item | Value |
|---|---|
| Source revision | `90e4ea4ca6376f1aac498c5f449143651a9a1133` (main `8531268` + #92 notice recovery + #93 drill) |
| Distributable | Normal native verifier/resident-worker inspection tar (`gefi-bundle-tar-v1`) |
| Package SHA-256 | `03dc887220c787164826b62f422075fb2a41e4d291bf6ccd81886024447ebe73`, 27,965,440 bytes |
| Normal binary SHA-256 | `1525f7c0f59d4e4ecfcc9baa02446b4ff0a92543b153d74024221c3e25ee7fb9` |
| Cargo.lock SHA-256 | `a82fee7fef9814a4f2420b3c8e1cae5f0543bfc95832670887d7b994287545a3` |
| Build inputs | Rust 1.91.1, x86_64-unknown-linux-gnu, `cargo build --release --locked --bin gefi-zk-verifier`, no features |
| Shared scanner / schema | Session 02 `4e29ade` (unchanged); upstream FZKML `1a8192fb` |
| Database migrations | 22, through `0021_transport_dispatch_grants`; prior release `75e59a6` has 20, through `0019` |
| Packaged files | 415; every path, digest and size is in [`package/scan.json`](package/scan.json) |

**Follow-up commit `7e8e11f`.** This commit only renames the drill test to `*.integration.ts` and gives it its own
vitest config, so the default `@gefi/db` lane no longer collects it as 4 skipped tests. The packaged tree and the
migrations are unchanged. The drill was re-run at `7e8e11f`: 15/15 passed.

The package is byte-reproducible. Building `e679ec2`, which differs only outside the packaged tree, produced the same
SHA-256.

## Checks run on this candidate

| Check | Command | Result |
|---|---|---|
| Build + inventory | `python3 platform/services/zk-verifier/distribution/package.py --contracts <4e29ade> --upstream <fzkml 1a8192fb> --toolchain 1.91.1 --out OUT` | 224 components, 415 files, integrity passed |
| Owner assessment | `node --import tsx platform/services/zk-verifier/distribution/assess.mts <4e29ade> OUT python3` | `blocked`, 228 failures |
| Tamper tests | `GEFI_SERVICE_DISTRIBUTION_EVIDENCE=OUT GEFI_COMPONENTS_CHECKOUT=<4e29ade> python3 -m unittest discover -s platform/services/zk-verifier/distribution -p test_package.py` | 16/16 passed |
| Required release gate | `python3 platform/services/zk-verifier/distribution/release_gate.py --contracts <4e29ade> --out OUT` | `blocked`, exit 2 (expected) |
| Findings by cause | `python3 platform/services/zk-verifier/distribution/findings.py --candidate OUT --before BASE` | [`package/findings.json`](package/findings.json) |
| Recovery drill | `TEST_CASH_PYTHON=/usr/bin/python3 platform/scripts/test-release-recovery-drill.sh` | 15 tests in 7 suites passed, 28.7 s |
| Release CLI | `node --import tsx platform/ci/assess-release.mts --report release-cli.json` | `blocked`: approved immutable release broker/plan is unavailable (exit 1) |

## Inventory difference from main (`8531268`)

| | main `8531268` | candidate `90e4ea4` |
|---|---|---|
| Package SHA-256 | `3a5b1274…ce55e` | `03dc8872…7ebe73` |
| Components | 224 | 224 |
| Packaged files | 413 | 415: added `notices/crate-c7b030a4dcb53c48/LICENSE` (uuid-simd) and `notices/crate-d050924b1f91c784/LICENSE` (vsimd) |
| Owner-assessment failures | 230 | 228 |
| Producer blocking findings | 9 | 7 |
| Files removed or changed | n/a | none; binary unchanged |

**Fixed defect class.** Some crate archives declare a license but omit its text. uuid-simd and vsimd 0.8.0 both declare
MIT, and their crates.io archives contain no license file. The text is recovered from the crate's own VCS commit
(`Nugine/simd@d74c030`, recorded in each crate's `.cargo_vcs_info.json`).
- The recovered text is pinned to the locked crate checksum, that commit, and the text's SHA-256 in
  `platform/compliance/recovered-crate-notices.json`.
- Any mismatch refuses packaging.

**Findings that remain, grouped by cause** ([`package/findings.json`](package/findings.json)):

| Cause | Count | Components | Action that would resolve it | Owner |
|---|---|---|---|---|
| No trusted, candidate-bound rights decision | 224 | every component | An approved rights authority issues decisions bound to this package digest, uses and expiry | release/rights owner |
| First-party license not declared | 3 | verifier, gefi-zk-verifier, gefi-service-contracts | Choose and declare a GeFi license and ship its text. It cannot be inferred from FZKML's Apache-2.0 | GeFi maintainers |
| First-party notice text not shipped | 3 | same three | Follows from that license decision | GeFi maintainers |
| Toolchain notice selection | 1 + 1 | Rust std/runtime notices (`NOASSERTION`) | Review which Rust std/runtime notices apply to the linked binary | release reviewer |

The owner assessment's 228 failures are those 224 rights failures plus 4 `software_license_unresolved` (the 3
first-party crates and the toolchain). The producer's 7 findings are 3 + 3 + 1 from the rows above.

**Declared license, shipped evidence and unresolved interpretation are recorded separately** for each component in
[`package/license-evidence.json`](package/license-evidence.json).

| Record | Count |
|---|---|
| Components with a declared license | 221 |
| Components with shipped text | 221 |
| Components with unresolved interpretation | 4 |

Shipped texts by origin:

| Origin | Texts |
|---|---|
| Crate archive | 231 |
| Pinned upstream notice inventory | 165 |
| Rust sysroot | 14 |
| Pinned FZKML checkout | 2 |
| Recovered upstream VCS | 2 |

A declared license is never treated as permission. Dataset and model rights are separate, and no dataset or model is
packaged.

**Exercised defect cases** (`package/package-tests.txt`):
- **Missing notice:** vsimd's recovered text is removed from both the archive and its file list. Rejected with
  `required_notice_missing_or_changed`.
- **Tampered recovered notice:** a changed text, a wrong crate checksum and a wrong VCS commit are each refused.
- **Prohibited fixtures:** a dataset fixture listed in the inventory with a correct digest, and a model checkpoint
  fixture. Both are rejected with `restricted_payload_path`.
- **Earlier cases still rejected:** the 10 existing cases, including witness, restricted input, private key, unknown
  file and changed binary.
- **Guard:** first-party components cannot pick up a recovered third-party text. An earlier layout did exactly that,
  and this test catches it.

## Recovery drill outcome (#93)

The drill ran in a disposable PostgreSQL 16.15 cluster, created with `initdb` and removed on exit, and in a
`release-validation-drill` database. The evidence is in [`recovery/`](recovery/), with every phase recorded in
[`recovery/drill.json`](recovery/drill.json).

1. **Seed at the prior release `75e59a6`.**
   - The prior release's own cash suite (5/5) wrote an accepted cash result, `durable-main`, with:
     - receipt `aff96114…`;
     - artifact SHA-256 `62d0f808ea7fc3b232dcea514214a1a2459be2a9d2c530c8ec9b1f67d5a18c8e`;
     - a review approved by both reviewers;
     - 16 audit events.
   - The prior startup gate (its own `assertPostgresMigrations`) passed.
2. **Pre-rollout snapshot.**
   - `pg_dump` snapshot `pgdump-1946a550…`, covering 60 tables and 20 migrations.
   - State digest `12891c18…`, audit digest `c42c2a12…`.
   - This snapshot is pinned as the prior release's rollback target.
3. **Rollout: failed, as intended.**
   - The candidate's startup gate refused the unmigrated database (`database_migration_history_mismatch`).
   - The candidate migrations committed (22 applied).
   - Controlled fault: the rollout configuration omitted `GEFI_CASH_PYTHON`. The smoke read of the accepted result
     returned **503**.
   - The prior release's migration history no longer matched, so rolling back the code alone could not recover.
   - The rollout is recorded as `failed`. Recovery does not change that record.
4. **Recovery by the documented procedure.**
   - `rollback(prior-release)` restored the pinned snapshot. The reconciled state and audit digests equal the
     pre-rollout ones, with 20 migrations.
   - `exerciseRecovery` (backup → restore → reconcile → rollback → reconcile) then returned `passed` with
     `actual_persistence`.
5. **Prior release reads its result back.**
   - The prior startup gate passed, and the prior service read the result (3/3).
   - Reads changed no table. They appended 1 audit event; all 16 earlier events are unchanged and in order.
6. **Roll forward with the approved configuration.**
   - 22 migrations, matching the candidate journal. No row of the 60 pre-existing tables changed.
   - The candidate service read the original result:

     | Read | Outcome |
     |---|---|
     | Run | 200 |
     | Artifact bytes | SHA-256 equals the receipt's and the `X-Content-SHA256` header |
     | Approved review export | Same SHA-256 |
     | Unauthenticated | 401 |
     | Other organization | 403 |
     | Read-only project member | 200 |

   - The candidate's restored suite also passed (3/3).
7. **Audit continuity.**
   - After every read, the 16 original audit events are retained unchanged and in order; 3 events were appended by
     reads.
   - The accepted run's receipt, review artifact digest and the decisions [approve, approve] are unchanged.

**Limits.**
- One host and one disposable cluster; not a staging or production environment.
- The accepted state was produced by the prior release's fixture suite, so it is synthetic.
- Snapshot rollback discards anything written to the database during the failed rollout window, including audit
  events. The drill did not measure whether the failed smoke read wrote any. The rollout outcome is kept outside the
  database, in `drill.json`.
- The drill does not satisfy the review gate. `assessRelease` still needs authenticated release evidence from the
  approved broker.

## Remaining owner decisions

1. **GeFi license:** choose and declare one for the verifier and service-contracts crates, and add its text.
   Owners: GeFi maintainers.
2. **Rights authority:** a trusted rights authority and candidate-bound decisions for all 224 components, covering
   execute and redistribute_code. Owners: release/rights owner.
3. **Toolchain notices:** select the Rust toolchain notices for the linked binary. Owner: release reviewer.
4. **Release broker and plan:** an approved release broker (`GEFI_RELEASE_BROKER_MODULE`) and an immutable plan for
   this candidate, from Session 01 or Session 02.
5. **Shared pipeline:** whether the drill becomes a required release check. Owner: Session 02.

## Retrieving the receipts

Everything is in this directory at the evidence commit.

| What | Where |
|---|---|
| Build inputs and file list | `package/build-inputs.json`, `package/scan.json` |
| Assessment and gate | `package/report.json`, `package/owner-assessment.json`, `package/release-gate.json` |
| Findings, license evidence, tests | `package/findings.json`, `package/license-evidence.json`, `package/package-tests.txt` |
| Recovery drill | `recovery/drill.json`; `recovery/drill-*.json` (vitest JSON per phase); `recovery/execution.txt` |
| Release CLI | `release-cli.json` (blocked result) |
| Before/after evidence for main | `platform/services/zk-verifier/distribution/evidence/` on the #92 branch |

The 27 MB inspection tar and the database dumps are not committed. Rebuilding reproduces the tar digest above. The
dump digest is recorded in `drill.json`.
