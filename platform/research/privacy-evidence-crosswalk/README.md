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

It also confirms that no label on main claims an established guarantee, that no
gap row remains (L10 was the last, closed by #1080), that the exported public
claim does not regain the secure-aggregation or tracked (ε,δ) wording, and that each pending PR's change is not yet on main. When a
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
- the retired public-claim wording reintroduced into `packages/schemas/src/index.ts`.
- a row relabelled as a gap.

On main `ae0ee67f`, with #1058, #1062, #1064 and #1080 merged, `verify` reports
no problems.

## Runtime labels

| Row | Label (source on main) | Value | Counted by (Required check: file) | State |
| --- | --- | --- | --- | --- |
| L1 | API `privacyClaim`, `apps/api/src/index.ts:34` | unavailable | `typescript-api`: `index.test.ts` | counted |
| L2 | API `accounting`, `index.ts:36-40` | `legacy_reservation_counter` / `not_established` | `typescript-api`: `index.test.ts`; `python-ci-tests`: `test_public_privacy_copy.py` (#1106) | counted |
| L3 | `require_production_release()`, `gefi_privacy_accountant/__init__.py:170` | always raises | `python-privacy-accountant-tests`: `test_accountant.py` | counted |
| L4 | Ledger `accountCurrent`, `apps/api/src/privacy-ledger.ts:44` | `blocked_sampler_unavailable` / `conditional_accounting_only` | `postgres-privacy`: `packages/db/tests/privacy-ledger.test.ts` | counted |
| L5 | Mechanism output, `mechanism/mechanism.py:117` | `blocked_*` | `python-privacy-mechanism-tests`: `test_mechanism.py` | counted |
| L6 | Projection review, `mechanism/projection_review.py:156` | `blocked_sampler_unavailable` / `requires_owner_review` | `python-privacy-mechanism-tests`: `test_projection_review.py` | partial: the assurance is asserted, the two literals are not |
| L7 | Handoff corpus, `gefi_privacy_accountant/handoff.py:128` | `blocked_sampler_unavailable` | `python-privacy-accountant-tests`: `test_handoff.py` | partial: the corpus is asserted, the literal is not |
| L8 | FL round, `services/fl-coordinator/coordinator.py:34` | DP `unavailable`, private aggregation `false`, release blocked | `python-fl-mechanism-tests`, `python-simulation-boundary-tests`, `synthetic-fedavg-seeds` | counted |
| L9 | CI contribution assurance, `ci/run.py:76` | `privacy: not_run` | `python-ci-tests`: `test_runner.py` | counted |
| L10 | `PUBLIC_PRIVACY_CLAIM`, `packages/schemas/src/index.ts` | matches the API `privacyClaim` (unavailable) | `typescript-api`: `public-privacy-claim.test.ts` (2 tests) | counted; closed by #1080 (`b00792a6`). The checker also reports any return of the secure-aggregation or tracked (ε,δ) wording |
| L11 | Contribution `assurance`, `apps/api/src/index.ts:42-46` (landed with #1062, `44027bea`) | `clipping: not_verified` / `dpApplied: participant_declared` | `typescript-api`: `contribution-assurance.test.ts` (2 tests: contribution 201 and round read) | counted; the replay-200 path is labelled in source but no test asserts it |
| L12 | Declared mechanism parameters, `apps/api/src/privacy-ledger.ts:9` (`GaussianPolicyRecord`) | `gefi.central-gaussian.zero-out.v1` / `zero_out_one_participant_slot` / `sampling_rate` 1 | `typescript-api`: `privacy-mechanism-ledger-crosswalk.test.ts` (5 tests) | counted; a static crosswalk, not evidence that a mechanism ran |

## Missing backends stay visibly unavailable

| Row | Missing backend | What is visible | Counted by |
| --- | --- | --- | --- |
| M1 | Pinned accountant or mechanism interpreter | check `blocked` with 0/0 counts, so Required fails (`ci/run.py:454`) | `python-ci-tests`: `test_pinned_privacy_suites_run_under_their_own_interpreter_or_are_blocked` |
| M2 | OpenDP package or approved version | `CapabilityUnavailable` `sampler_backend_unavailable` / `sampler_version_unapproved` (`mechanism.py:73-76`) | `python-privacy-mechanism-tests`: `test_contrib_and_version_are_explicit` |
| M3 | Production sampler and protected participant boundary | `require_production_release` always raises | `python-privacy-accountant-tests`: `test_production_release_remains_unavailable` |
| M4 | Secure-aggregation v2 native candidate | exit 2, "required exact native candidate unavailable", no success evidence | `python-secure-aggregation-packet-tests`: `test_actual_missing_backend_fails_before_creating_success_evidence` |
| M5 | Executed mechanism on the ordinary API round path | every round response carries `legacy_reservation_counter` / `not_established` | `typescript-api`: `index.test.ts` |
| M6 | Mechanism or accountant interpreter for the mechanism-with-ledger cases | each of the six counted `postgres-privacy-mechanism` cases fails with "mechanism ledger backends absent"; none skips | `postgres-privacy-mechanism`: `packages/db/tests/privacy-mechanism-ledger.test.ts` (landed with #1058, `ae0ee67f`). The ledger restart phase is now counted too (`test_privacy_restart_phase_is_counted_and_cannot_be_skipped`) |

One more case was observed locally: with no `CI_ACCOUNTANT_PYTHON`, the
projection review fails with an error in `setUpClass`. It does not skip.

## 15 December 2026: participant-local input refusals (#78)

On main `49803a89`, `test_simulation_boundary.py` (`python-simulation-boundary-tests`,
cited by L8) went from 4 to 8 tests. The four new tests refuse malformed, non-finite,
out-of-bound and wrong-shape local updates in the public simulation's `fedavg`,
`run_round` and participant client, before any aggregate or commitment. They are
not privacy tests and change no L8 label; only the recorded count changes.

## Pending, not on main

None. #1106 merged (`06a07cf4`): `ci/tests/test_public_privacy_copy.py`
(`python-ci-tests`, 7 tests) checks the legacy public pages and the federation
email against the API's `LEGACY_ACCOUNTING` labels and is now a second counted
evidence row for L2. #1058, #1062 and #1080 are recorded above (M6, L11, L10).
There are no recorded gaps left. A new pending row is named by the checker once
its file appears on main.

## 15 December 2026: mechanism-to-ledger crosswalk and append-only refusal

Two #64 follow-ups, on main `49803a89`. They add tests only and claim no
guarantee: accounting stays `conditional_accounting_only` and production
release stays `blocked_sampler_unavailable`.

- **L12.** `apps/api/src/privacy-mechanism-ledger-crosswalk.test.ts` reads the
  accountant's `GaussianPolicy`, `Exposure` and `AccountingResult`, the
  stdin adapter and the discrete mechanism as text. It requires the ledger's
  frozen policy record to have the same fields, profile, adjacency, query set,
  `sampling_rate` 1, numeric bounds (each tested just inside and just
  outside) and accountant version. It also requires the exposure and result
  fields to match both ways, and the mechanism's own limits to sit inside the
  ledger's. Seven scratch mutations were each caught: a bound changed on
  either side, an added policy field, a widened `sampling_rate`, a dropped
  adapter key, an extra result field, and a mechanism limit above the ledger's.
- **L4.** `packages/db/tests/privacy-ledger.test.ts` gains one
  `postgres-privacy` case (17 -> 18 tests). It writes to PostgreSQL directly,
  bypassing the ledger, and requires check violation `23514` for a refund
  (possible or disclosed -> cancelled), a rewind (-> reserved or possible), a
  changed bound, digest or operation key, a deleted release or policy, a
  rewritten event, and a changed or rewound scope. The release, its three
  events and the ledger read-back are unchanged afterwards. With the
  possible -> cancelled transition allowed in the trigger, the case fails; with
  the release delete trigger removed, the delete fails with a foreign-key
  error instead of `23514`, and the case fails.

The five stale counts from L1, L2, L9, M1 and M5 are #1353's fix and are not
repeated here.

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

Before #1080 merged, real merges of main + this branch with #1080 and #1106, in
either order, gave the same report: L10, plus #1080 landed.

## Refresh on main `7ea8ec55` (14 December 2026)

On main, the checker had gone stale: it failed 8/8. Two cited files had gained tests that are not privacy tests:
- `apps/api/src/index.test.ts` went from 7 to 8 tests (calculation preview and readback tests, #82).
- `ci/tests/test_runner.py` went from 24 to 26 tests (`cf68fd84`, CI evidence counts).

Every cited assertion and runtime label was still present. This refresh changes only:
- the five recorded counts (L1, L2, M5: 7 to 8; L9, M1: 24 to 26);
- the added-test control in `crosswalk.test.mts`, which now expects 9 against 8.

| Suite | Result |
| --- | --- |
| crosswalk checker | 8/8 |
| `typescript-api` `index.test.ts` (vitest) | 8/8 |

The row states are unchanged: L1 to L5 and L8 to L11 are counted, and L6 and L7 are partial. No privacy label reads as verified or established. The checker is not collected by `ci/run.py`, so this kind of drift does not fail CI.

## Refresh on main `782227b2` (15 December 2026)

Merging main at `782227b2` into this branch made the checker fail again: `ci/tests/test_runner.py` went from 26 to 28 tests. Both tests come from #1320 (`319e38bb`, which records the run, attempt and job that produced each CI lane report). They are not privacy tests, and every cited assertion and runtime label is still present. This refresh changes only the two recorded counts for L9 and M1, from 26 to 28. The row states are unchanged.

## Owner decisions (not made here)

- Privacy policy activation, mechanism and sampler approval, and release.
- Whether L6 and L7 should assert their literals. Either is a small test
  addition in the owning suites, and not part of this read-only map.
- #1080's wording and merge.
