# Privacy evidence crosswalk (#64)

This is a read-only map from the privacy evidence that Required counts to the
privacy labels the runtime shows on main `7a6ce559`. It changes no service,
CI or API file. It activates no policy, mechanism, sampler or release. Those
decisions stay with the owner.

`crosswalk.json` holds the rows. `crosswalk.mts` exports `verify(root, crosswalk)`,
which returns every problem it finds. `crosswalk.test.mts` runs it on the tree
and on synthetic copies of the cited files. Run it from `platform`:

```bash
pnpm --filter @gefi/api exec tsx --test ../../research/privacy-evidence-crosswalk/crosswalk.test.mts
```

For each row, the checker confirms four things:
- the label's literal is in its source file;
- the cited check is a Required check that `ci/aggregate.py` measures;
- `ci/run.py` collects the cited test file;
- the test file contains the cited assertion;
- the file still defines the recorded number of tests (`definedTests`, a
  static count of `def test_*` or top-level `it(`/`test(` calls).

It also confirms that no label on main claims an established guarantee outside
the recorded gap, and that each pending PR's change is not yet on main. When a
pending PR merges, the checker fails and names it, so the table cannot go stale
silently.

The staleness controls copy only the cited files into a temporary directory,
change them, and require the exact problem list. They cover:
- a test removed from or added to a cited file;
- a deleted evidence file;
- a removed assertion;
- a check renamed in `ci/aggregate.py`;
- a label changed to claim DP;
- a missing-backend row with no evidence;
- each pending PR's change landing;
- runtime-label drift at each row's source, reported against exactly that row (or the rows sharing that line);
- landing #1080 and #1106 in either order, which gives the same report.

On a local merge of main with #1058, #1062, #1064, #1069, #1080 and the other
Session 05 heads, `verify` reports L10 and names #1058, #1062 and #1080 as
landed. The CI edits from #1064 and #1069 produce no false report.

## Runtime labels

| Row | Label (source on main) | Value | Counted by (Required check: file) | State |
| --- | --- | --- | --- | --- |
| L1 | API `privacyClaim`, `apps/api/src/index.ts:34` | unavailable | `typescript-api`: `index.test.ts` | counted |
| L2 | API `accounting`, `index.ts:36-40` | `legacy_reservation_counter` / `not_established` | `typescript-api`: `index.test.ts` | counted |
| L3 | `require_production_release()`, `gefi_privacy_accountant/__init__.py:170` | always raises | `python-privacy-accountant-tests`: `test_accountant.py` | counted |
| L4 | Ledger `accountCurrent`, `apps/api/src/privacy-ledger.ts:44` | `blocked_sampler_unavailable` / `conditional_accounting_only` | `postgres-privacy`: `packages/db/tests/privacy-ledger.test.ts` | counted |
| L5 | Mechanism output, `mechanism/mechanism.py:117` | `blocked_*` | `python-privacy-mechanism-tests`: `test_mechanism.py` | counted |
| L6 | Projection review, `mechanism/projection_review.py:156` | `blocked_sampler_unavailable` / `requires_owner_review` | `python-privacy-mechanism-tests`: `test_projection_review.py` | partial: the assurance is asserted, the two literals are not |
| L7 | Handoff corpus, `gefi_privacy_accountant/handoff.py:128` | `blocked_sampler_unavailable` | `python-privacy-accountant-tests`: `test_handoff.py` | partial: the corpus is asserted, the literal is not |
| L8 | FL round, `services/fl-coordinator/coordinator.py:34` | DP `unavailable`, private aggregation `false`, release blocked | `python-fl-mechanism-tests`, `python-simulation-boundary-tests`, `synthetic-fedavg-seeds` | counted |
| L9 | CI contribution assurance, `ci/run.py:76` | `privacy: not_run` | `python-ci-tests`: `test_runner.py` | counted |
| L10 | `PUBLIC_PRIVACY_CLAIM`, `packages/schemas/src/index.ts:20` | claims secure aggregation and a tracked (ε,δ) guarantee | none | **gap**: overclaims; fixed by #1080 (another session's PR) |
| L11 | Contribution `assurance`, `apps/api/src/index.ts:42-46` (landed with #1062, `44027bea`) | `clipping: not_verified` / `dpApplied: participant_declared` | `typescript-api`: `contribution-assurance.test.ts` (2 tests: contribution 201 and round read) | counted; the replay-200 path is labelled in source but no test asserts it |

## Missing backends stay visibly unavailable

| Row | Missing backend | What is visible | Counted by |
| --- | --- | --- | --- |
| M1 | Pinned accountant or mechanism interpreter | check `blocked` with 0/0 counts, so Required fails (`ci/run.py:454`) | `python-ci-tests`: `test_pinned_privacy_suites_run_under_their_own_interpreter_or_are_blocked` |
| M2 | OpenDP package or approved version | `CapabilityUnavailable` `sampler_backend_unavailable` / `sampler_version_unapproved` (`mechanism.py:73-76`) | `python-privacy-mechanism-tests`: `test_contrib_and_version_are_explicit` |
| M3 | Production sampler and protected participant boundary | `require_production_release` always raises | `python-privacy-accountant-tests`: `test_production_release_remains_unavailable` |
| M4 | Secure-aggregation v2 native candidate | exit 2, "required exact native candidate unavailable", no success evidence | `python-secure-aggregation-packet-tests`: `test_actual_missing_backend_fails_before_creating_success_evidence` |
| M5 | Executed mechanism on the ordinary API round path | every round response carries `legacy_reservation_counter` / `not_established` | `typescript-api`: `index.test.ts` |

One more case was observed locally: with no `CI_ACCOUNTANT_PYTHON`, the
projection review fails with an error in `setUpClass`. It does not skip.

## Pending, not on main

| PR | Head | Adds |
| --- | --- | --- |
| #1058 | `549e87dd` | `postgres-privacy-mechanism`: six counted mechanism-with-ledger cases. A missing `TEST_MECHANISM_PYTHON` fails the check. |
| #1080 | `dea34d1c` | `PUBLIC_PRIVACY_CLAIM` matches L1, with a counted test. This closes L10. |
| #1106 | `48add8a2` | `ci/tests/test_public_privacy_copy.py` (`python-ci-tests`) checks the legacy public pages and the federation email against the API's `LEGACY_ACCOUNTING` labels. This is new counted evidence for L2. |

On a local merge of main with all three, the checker fails on L10 and on
"#1058 has landed", as intended. When they merge, move each one into the
tables above.

## Local evidence on main `7a6ce559`

| Suite | Result |
| --- | --- |
| crosswalk checker | 7/7 (1 tree check, 6 staleness-control groups) |
| `typescript-api` `index.test.ts` | 7/7 |
| `python-privacy-accountant-tests` (CPython 3.11, pinned) | 18/18 |
| `python-privacy-mechanism-tests` (pinned, with `CI_ACCOUNTANT_PYTHON`) | 13/13 |
| `python-fl-mechanism-tests` + `python-simulation-boundary-tests` | 12/12 |
| `test_v2_gate.py` | 4/4 |
| `test_runner.py` pinned-interpreter test | 1/1 |
| `postgres-privacy` on disposable local PostgreSQL 16 | 18 passed, 1 skipped (the restart read-back is a separate `-t` run) |

Five checker mutations were all caught:
- weakening an assertion literal;
- renaming a check;
- moving a collector folder;
- relabelling the gap as counted;
- setting the API `differentialPrivacy` to `established`.

Three `verify` mutations were also caught:
- dropping the test-count comparison;
- skipping missing evidence files silently;
- disabling the source-literal check, which fails 4 tests.

On real merges of main + this branch with #1080 and #1106, in either order, the
report is identical: L10, plus #1080 landed. With #1106 alone, it was empty
before #1106 was added as a pending row.

## Owner decisions (not made here)

- Privacy policy activation, mechanism and sampler approval, and release.
- Whether L6 and L7 should assert their literals. Either is a small test
  addition in the owning suites, and not part of this read-only map.
- #1080's wording and merge.
