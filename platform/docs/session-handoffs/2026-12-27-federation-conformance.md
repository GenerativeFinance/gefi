# Federation issues #63, #64, #78 and #90: conformance with the owner's decisions

- **Date:** 27 December 2026
- **Pinned revision:** main at `61d787a315a1883012273075efe56de12951be94`
- **Scope:** #63, #64, #78 and #90, read against the owner decisions recorded in
  `platform/docs/architecture/decisions.md`

## What the owner decided

| Row | Decision | Effect on these issues |
| --- | --- | --- |
| 1257-6 | Answered 25 Dec 2026. Federation is "deferred behind a buyer-backed consortium gate; #63, #64, #78 keep refusing". There is to be "no differential-privacy claim until a pilot names a protected unit". **Counsel review is outstanding.** | The work is to keep these paths refusing and their labels accurate, not to open them. |
| 90-2 | Answered 24 Dec 2026, with 1255-2b: no creator rewards in the first pilot. | No reward is paid. |
| 90-1 | Open. The payment operation, its approver, dispute handling and rail are undecided. No reward cap or payout amount is decided. | Reward distribution stays refused. |
| D-06 | Open and deferred by 1257-6. It covers participant administration, transport and non-collusion. | Project enrolment (#63) and the authorized aggregate (#78) stay with the owner. |

## What main does now

Every claim below was checked against the source and by a test run on the pinned revision.

| Issue | Path | Behaviour on main | Evidence run here |
| --- | --- | --- | --- |
| #63 | `POST /v1/federation/rounds`, `…/updates` | Outside demo mode, a round needs 3 to 100 approved participants and freezes the roster and policy. A contribution needs an Ed25519 signature from an enrolled key over the round context. Duplicates, altered context, revoked enrolment and completed-round replay are refused. | `postgres-contribution`, 10 of 10 on PostgreSQL 16.15 |
| #64 | Round, read and budget responses | Every response carries `accounting.differentialPrivacy: "not_established"` and the claim that private aggregation and enforced differential privacy are unavailable. Each stored update says `clipping: "not_verified"` and `dpApplied: "participant_declared"`. | API: `acceptance`, `contribution-assurance`, `privacy-budget`, `privacy-mechanism-ledger-crosswalk` and `public-privacy-claim`, 12 of 12 |
| #64 | Conditional accountant and durable ledger | The ledger runs only an accountant from a clean checkout at the stated revision. | Accountant: 18 of 18 on CPython 3.11.15 with the hash-locked `dp-accounting` 0.6.0. Mechanism: 13 of 13 with the hash-locked OpenDP lock. Privacy ledger durable phase: 20 of 20 on PostgreSQL. Restart readback and restore: 1 and 1. |
| #64 | Accountant source check | A wrong revision, or a copy that is not a clean checkout, is refused with `accountant_source_unapproved`. | Observed twice while setting up this run: once with no `.git`, and once with a mistyped revision |
| #78 | Rust `/v1/secagg/*` | Masking answers 410 without reading a body. Malformed, mismatched and oversized inputs are refused without panic. Authorized numerical aggregation is unavailable. | `cargo test --locked`, 4 of 4 |
| #78 | API aggregate and proof verification | Outside demo mode they answer 503: `approved_context_unavailable` and `verification_failed`. | Covered by the API run above |
| #78 | Python coordinator, client and Flower entry points | They exit without `--simulation`. | `test_simulation_boundary`, 8 of 8 |
| #90 | Worker `POST /v1/federation/rewards/distribute` | Answers 503 `reward_approval_unavailable`. Each row carries `payoutEligible: false` and `causalModelValue: "not_established"`. Scores are named as legacy proxies, and a proxy is refused as measured evidence. | Worker and federation packages, 102 of 102. The real `workerd` run returned 503 `reward_approval_unavailable` with 0 rows and 0 external calls. |
| #90 | Contribution evaluation | The method review, the retained allocation-stability study and the experiment checks all pass. | `review` 8 of 8, `allocation-stability` 60 of 60, Python experiment 12 of 12 |

The PostgreSQL suites ran on a local `initdb` server, because Docker is not available here. The script mirrors
`scripts/test-persistence.sh` and `scripts/test-privacy-ledger.sh`. The restart is a `pg_ctl` stop and start, and the
restore is `pg_dump` and `pg_restore` into a new database.

## One stale claim, corrected in this PR

The design reference for #1578 (`/issue-designs/1578`) had a card that read "Privacy budget remaining: ε 0.6 of 1.0 …
bound to the aggregate mechanism, reviewed 1 Dec". That contradicts 1257-6, and it contradicts the implemented #1578
screen. The screen says PB-03 was reviewed on 20 November for added noise, that nothing adds that noise, and that it is a
counter only.

The card now says "Privacy budget counter (not in force)". Its note says it is a counter only and cites 1257-6. The change
is three lines of design-reference data. It changes no implemented screen and no API. **Frontend session:** please confirm
or reword it.

## Found, not fixed: two web tests fail on main

`platform/apps/web/src/lib/site/model-run-state.test.mjs` fails 2 of 15 on main without this PR. The cause is
`3fae524ea` (26 December), which changed `apps/api/src/valuation-producer.ts` without rebuilding the recorded model-run
facts. The test asks for the sentences in `model-run-state.ts` to be re-read before `scripts/build-model-run-facts.mjs` is
run again. That review belongs to the author of that change, so this PR does not regenerate the facts.

## What remains, and who decides

| Issue | Remaining | Decides |
| --- | --- | --- |
| #63 | Project-scoped enrolment (the D1 to D6 proposal of 9 Dec, with its reference matrix on main) | Owner, after the consortium gate (D-06) |
| #64 | A named protected unit and an approved mechanism, before any differential-privacy claim | Owner with counsel (1257-6) |
| #78 | The authorized numerical aggregate, transport and non-collusion | Owner (D-06) |
| #90 | The payment operation, approver, disputes and rail (90-1). Creator rewards are already ruled out for the first pilot (90-2). | Owner, with legal for any payout |

No issue is closed. None of the four meets its acceptance criteria while the owner has deferred it. This receipt shows
only that main refuses, and labels itself, as decided.
