# #78 aggregate reference fixture: acceptance matrix

Scope: the counted **single-process fixture** added for #78 (`research/run_fixture.py`, run in the
opt-in `genuine` CI tier through `ci/aggregate_fixture_gate.py`). Every role runs in one native process
on fixed public synthetic inputs. Nothing here is a network, separated-process, privacy or production
result. Main references are to `7a6ce559`.

## 1. Exact synthetic run

| Item | Reference | Hosted run 48424250114 (`6d20b17e`) | Local replay (this branch) |
|---|---|---|---|
| Upstream | FZKML `1a8192fb1552ae4e124ef305841e81f540079d43`, clean | same, via `ci/prepare_native.py` | same, detached clean worktree |
| Build | `cargo build --release --locked -p fzkml-core --bin fzkml-aggregate-demo`, Rust 1.85.1 | 27.13 s | 1 m 21 s cold |
| Inputs | (16,16), (-8,-16), (24,8); w = 8; weights 1, 2, 1 | fixed in the upstream binary | fixed in the upstream binary |
| Independent local updates | `[10, 10, 6]` (`independent_reference()`) | `[10, 10, 6]` | `[10, 10, 6]` |
| model / weighted_sum / denominator | 9 / 36 / 4 | equal (`mismatches: []`) | 9 / 36 / 4 |
| accepted_clients / recipients / threshold | 3 / 3 / 2 | equal | 3 / 3 / 2 |
| reference_match | `true` | equal | `true` |
| Native exit | 0 | 0 | 0 |
| Counted result | `collected 1, passed 1, failed 0, skipped 0` | as reference | as reference |
| binarySha256 | not fixed: not claimed reproducible across hosts | `66006ae9…d168d7a2` | `116020e5…eab276f9` |
| reportSha256 | differs on every run (timings, fresh setup randomness) | `64a008d9…` | differs on every run |
| transport / productionAcceptance | `not exercised` / `unavailable` | as reference | as reference |

The hosted job log for steps 9–11 is retained in `evidence/ci-genuine-48424250114/`.

## 2. Refusal states

Every row below ends in a failed or refused check, never a skip. *Test* means a counted case in
`ci/tests/test_aggregate_fixture_gate.py`, which the `python-ci-tests` group collects. *Exercised*
means it was run by hand against the real pinned upstream; that is recorded here, not counted in CI.

| Condition | Runner (`run_fixture.py`) | Gate (`aggregate_fixture_gate.py`) | Evidence |
|---|---|---|---|
| Upstream checkout at another revision | exit 2, `exact clean upstream revision required`, no output directory | failed (no native report) | Test `test_checkout_at_another_revision_is_refused_before_any_output` |
| Tracked file modified in the pinned checkout | exit 2, same message | failed, `no native report was retained` | Exercised: one tracked line appended, then restored |
| Release binary missing | exit 2, `build the pinned locked release binary first` | `blocked`, counted `failed 1`, nothing run | Test `test_missing_binary_is_blocked_and_counted_as_failed`; runner exercised |
| Output directory already exists | `FileExistsError` | failed, `fixture output must be fresh` | Test `test_reused_output_fails` |
| Native process exits non-zero | `RuntimeError` | failed, even when the report matches | Test `test_native_failure_with_a_matching_report_fails` |
| No native report retained | — | failed, `mismatches: null` | Test `test_absent_native_report_is_not_passed` |
| Any reference field differs, including a type substitution (`1` for `true`) | `ValueError` naming each field, expected and observed | failed, `mismatches` lists each field | Tests `test_reference_mismatch_fails_and_reports_values`, `test_type_substitution_is_a_mismatch`; exercised with the real binary |
| Exit 0 but no measurements written | — | failed | Test `test_exit_zero_without_retained_measurements_is_not_passed` |
| Measurements name another upstream revision | — | failed | Test `test_measurements_from_another_upstream_revision_fail` |
| Wall deadline exceeded | 300 s native timeout | failed, `fixture wall deadline exceeded` (360 s) | Test `test_wall_deadline_fails` |
| Exact synthetic run | exit 0 | passed, with scope `single-process fixture…` | Test `test_exact_synthetic_run_passes_with_scope_and_evidence`; hosted run and local replay above |

## 3. Still blocked for distributed operation

The fixture closes none of these. Each was checked on main `7a6ce559`. The owners are those named
in the 9 December reconciliation on #78.

| Gap | Current state on main | Needed |
|---|---|---|
| A service that aggregates | `services/secure-aggregation/src/main.rs`: masking answers 410 `participant_local_masking_required` (`:92-94`); every well-formed aggregate request answers 503 (`:96-104`) | An authorised implementation behind that boundary |
| Separated roles | The fixture runs every role in one native process (`README.md:73`). The Packet pilot ran separate Unix users and namespaces on one trusted host, whose operator held the bootstrap keys | The isolated-role pilot (#79) on separate hosts |
| Transport in CI | No accepted Packet qualification lane (`packet-transport/CI-HANDOFF.md:7`). The fixture reports `transport: not exercised` and `networkBytes: null` | Owner approval of profile `gefi.upstream-hpke-preflight-candidate.v1` and its opt-in lane |
| Cryptographic review | The fixture's own limitations: local randomized Groth16 setup, custom Pedersen generator derivation and composition need independent review; no production or 128-bit claim | Independent review |
| Project-authorised participants | `participants` has no project column (`packages/db/src/schema.ts:113`). The signed contribution has organization, model, round and participant, but no project (`apps/api/src/contributions.ts:10-11`) | Enrolment (#63) |
| Application acceptance | The API's aggregate commitment is SHA-256 over sorted commitment strings (`apps/api/src/acceptance.ts:217`). The entry point passes no acceptance driver and no transport options (`apps/api/src/serve.ts:13-15`; `runtime.ts` parameters 3 and 9). Without a driver the API answers `approved_context_unavailable` | An approved acceptance driver composing cohort, release and exposure with the ledger |
| Deployment | The service is not in `platform/infra/docker/docker-compose.yml` | Owner decision after the above |
| Privacy | No DP was run. Privacy assumes at most one colluding recipient plus an honest-but-curious coordinator, conditioned on the released clean aggregate | #64 owners |

Upstream changes, transport attack testing and policy rollout are out of scope for this matrix.
