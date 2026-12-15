# Secure aggregation readiness and refusal states (#78)

Documentation only. It records what each aggregation path returns today and what distributed
acceptance still needs. Nothing here changes transport, runtime or proof status.

- **Source revision:** main `7a6ce559`. Every response below was captured offline from that revision
  on 10 December 2026, using public synthetic inputs on a loopback address or in process.
- **Hosted fixture run:** [48424250114](https://github.com/GenerativeFinance/gefi/actions/runs/48424250114)
  on `6d20b17e`, from #1069, which merged to main at `01161834` on 10 December 2026.

## Three kinds of result

| Kind | Meaning | Where it occurs |
|---|---|---|
| **Service unavailable** | The request is well formed, but no authorised implementation exists. The answer is an explicit refusal with `cohort_size: 0` and no aggregate. | Rust service `/v1/secagg/aggregate` (HTTP 503). API round aggregation outside demo mode (HTTP 503 `approved_context_unavailable`). |
| **Disabled** | The path exists only as a public simulation and refuses unless the caller opts in explicitly. With the opt-in, the output is labelled a simulation. | Python coordinator, client and Flower wrapper without `--simulation`. API demo mode returns a labelled simulation receipt. |
| **Research fixture only** | A numerical aggregate that matches an independent reference, produced only by an opt-in research profile with fixed public inputs. | `research/run_fixture.py` (single native process). The Packet transport pilot (retained evidence from one trusted host). |

None of the three is accepted secure aggregation.

### Service unavailable: Rust service

The service was built with `cargo build --release --locked` and run as `SECAGG_BIND=127.0.0.1:18091 target/release/gefi-secagg`.
`cargo test --locked` passed 4 of 4.

| Request | HTTP | Body |
|---|---|---|
| `GET /health` | 200 | `ok` |
| `POST /v1/secagg/mask` with a raw update and seed | 410 | `{"ok":false,"error":"participant_local_masking_required","aggregate_commitment":null,"cohort_size":0}` |
| `POST /v1/secagg/aggregate`, well formed, 2 of 2 updates | 503 | `{"ok":false,"error":"authorized_numerical_aggregation_unavailable","aggregate_commitment":null,"cohort_size":0}` |
| Same request, dimension mismatch | 422 | `"error":"dimension_mismatch"`, `cohort_size: 0` |
| Same request, cohort below minimum | 422 | `"error":"cohort_too_small"`, `cohort_size: 0` |
| Unknown field | 422 | `"error":"invalid_payload"`, `cohort_size: 0` |
| Body exceeds 64 KiB | 413 | `"error":"payload_too_large"`, `cohort_size: 0` |

Source: `src/main.rs:92-107`. The mask handler has no JSON extractor, so it never reads the body.
Validation never counts or combines the bytes.

### Service unavailable: API outside demo mode

Without an approved context, round aggregation fails the operation with `approved_context_unavailable`
and HTTP 503 (`apps/api/src/acceptance.ts:241-242`). The default driver reports
`policyId: 'unconfigured'` and `backend: 'unavailable'` (`acceptance.ts:52-56`). The normal entry point
passes no acceptance driver and no transport options (`apps/api/src/serve.ts:13-15`, `runtime.ts`
parameters 3 and 9). The PostgreSQL case `packages/db/tests/authorization.test.ts:131` asserts this
failure. It needs a database and was not rerun for this document.

### Disabled: Python simulation entry points

| Command (from `platform/services`) | Exit | Output |
|---|---|---|
| `python3 fl-coordinator/coordinator.py` | 2 | `error: participant-local federation unavailable; use --simulation for public fixtures` |
| `python3 fl-client/client.py --participant-id p1` | 2 | `error: participant-local protected adapter unavailable; use --simulation for public fixtures` |
| `python3 flower_app.py` (in `fl-coordinator/`) | 2 | `error: protected federation unavailable; explicit --simulation required` |
| `coordinator.run_round()` with default arguments | raises | `RuntimeError: participant_local_federation_unavailable; explicit public simulation required` |
| `python3 fl-coordinator/coordinator.py --simulation` | 0 | `"simulation": true`; mechanism `public-seeded-participant-gradient-simulation-v1`, `accountant_profile_executed: false`, `epsilon_spent: null`, `production_release: blocked_sampler_unavailable` |

`test_simulation_boundary.py` passed 4 of 4.

### Disabled: API demo mode

In demo mode with an in-memory store, a synthetic round with two contributions and `minCohortSize: 2`
aggregates with HTTP 200. The response:

- `"simulation": true`, a publication `receiptId` of `simulation:<operation id>:publish`, and
  `privacyClaim` `"Simulation receipt; no genuine proof or production privacy guarantee."`
  (`acceptance.ts:330`);
- an `aggregateCommitment` that is a SHA-256 over the sorted update commitment strings
  (`acceptance.ts:217`). It is not an aggregate of any update values;
- a proof record with `prover: "deterministic_stub"` and `verified: true`. That flag comes from the
  simulation driver (`acceptance.ts:52-65`). It is not a verified proof.

### Research fixture only

| Profile | Result | Scope |
|---|---|---|
| `research/run_fixture.py` (FZKML `1a8192fb`) | Model 9 = 36/4, three accepted clients, three recipients, threshold 2, `reference_match: true`. The hosted run above counted it 1 of 1 passed with no mismatches. | All roles in one native process; `transport: not exercised`; `productionAcceptance: unavailable`. Its refusal states are in [`research/ACCEPTANCE-MATRIX.md`](research/ACCEPTANCE-MATRIX.md). |
| Packet transport pilot (`packet-transport/`) | 19 native cases and seven release receipts at 36/4 = 9, as retained evidence | Separate Unix users and namespaces on one trusted host whose operator held the bootstrap keys. No CI lane collects it (`packet-transport/CI-HANDOFF.md:7`). |

### Reading the counts

Both research profiles release one scalar, model **9**. They have **three** client inputs, the updates `[10, 10, 6]`.
**36** is the weighted sum `10·1 + 10·2 + 6·1` (weights `[1, 2, 1]` in `research/run_fixture.py`), and **4** is the
denominator. So 36 is not a count of inputs or participants. The Packet pilot's "nine frames" are its 3 × 3
client-to-recipient edges, not nine outputs. Neither profile ran on more than one host.

## Prerequisites for distributed acceptance

These are owner decisions or work items. None is met on `7a6ce559`, and this document changes none of them.

1. **An authorised aggregation implementation** behind the service boundary, replacing the 503. Owner: Proof and privacy.
2. **Separated roles on separate hosts:** the isolated-role pilot (#79). The fixture runs in one process, and the Packet pilot ran on one host.
3. **An approved transport profile and its CI lane:** owner approval of `gefi.upstream-hpke-preflight-candidate.v1` (upstream `90c4bc94`). Then the opt-in lane in `packet-transport/CI-HANDOFF.md`, which must report 32 component methods, 19 native cases and seven receipt verifications.
4. **Independent cryptographic review** of the local randomized Groth16 setup, the custom Pedersen generator derivation and their composition.
5. **Project-authorised participants:** enrolment (#63). Today `participants` has no project column (`packages/db/src/schema.ts:113`), and the signed contribution has no project field (`apps/api/src/contributions.ts:10-11`).
6. **An approved acceptance driver** wired through the normal entry point. It must compose the admitted cohort, release and exposure with the application ledger, in place of the commitment-string hash.
7. **Privacy accounting** for released aggregates (#64). No differential privacy was run in any profile above.
8. **A deployment decision.** The service is not in `platform/infra/docker/docker-compose.yml`.

## Evidence index (pinned)

Line references above are to main `7a6ce559`. These links keep them exact if the files move later.

| Evidence | Pinned location |
|---|---|
| Rust refusals | [`src/main.rs:92-107`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/services/secure-aggregation/src/main.rs#L92-L107) |
| API 503 outside demo mode | [`acceptance.ts:241-242`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/acceptance.ts#L241-L242) · default driver [`:52-65`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/acceptance.ts#L52-L65) · entry point [`serve.ts:13-15`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/serve.ts#L13-L15) · PostgreSQL case [`authorization.test.ts:131`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/packages/db/tests/authorization.test.ts#L131) |
| Demo receipt and commitment | [`acceptance.ts:330`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/acceptance.ts#L330) · [`acceptance.ts:217`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/acceptance.ts#L217) |
| Packet lane status | [`CI-HANDOFF.md:7`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/services/secure-aggregation/packet-transport/CI-HANDOFF.md#L7) |
| Enrolment gaps | [`schema.ts:113`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/packages/db/src/schema.ts#L113) · [`contributions.ts:10-11`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/apps/api/src/contributions.ts#L10-L11) |
| Hosted fixture run | [run 48424250114](https://github.com/GenerativeFinance/gefi/actions/runs/48424250114), [job 148733475747](https://github.com/GenerativeFinance/gefi/actions/runs/48424250114/job/148733475747), head `6d20b17e`. Artifact 16343922455 (`aggregate-fixture-6d20b17e…`, zip `sha256:3b7c15eb…`) expires 2026-12-16T22:51:36Z and was not downloaded here. |
| Retained run excerpt (#1069, commit `49d5f46f`) | [`evidence/ci-genuine-48424250114/README.md`](https://github.com/GenerativeFinance/gefi/blob/49d5f46fddd93fe41704b8588b5f18396ea463bd/platform/services/secure-aggregation/research/evidence/ci-genuine-48424250114/README.md) · [`genuine-steps-9-11.txt`](https://github.com/GenerativeFinance/gefi/blob/49d5f46fddd93fe41704b8588b5f18396ea463bd/platform/services/secure-aggregation/research/evidence/ci-genuine-48424250114/genuine-steps-9-11.txt) (`sha256:49477eb4…`; identical at `7d6df87a`, where it was added) |
| Fixture refusal states (#1069) | [`research/ACCEPTANCE-MATRIX.md`](https://github.com/GenerativeFinance/gefi/blob/49d5f46fddd93fe41704b8588b5f18396ea463bd/platform/services/secure-aggregation/research/ACCEPTANCE-MATRIX.md) |

### What is retained and what is not

I checked the hosted run's figures above against the retained excerpt `genuine-steps-9-11.txt`. Each one appears there verbatim:
- the reference: 36/4 = 9, three clients, three recipients, threshold 2;
- gate counts `collected 1, passed 1, failed 0, skipped 0`, `mismatches: []`;
- `transport: not exercised` and `productionAcceptance: unavailable`;
- artifact id 16343922455, 886 bytes, zip `sha256:3b7c15eb…`;
- `retention-days: 7` on the upload at 2026-12-09T22:51:36Z.

| Evidence | Status |
|---|---|
| Gate result and runner measurements | **Retained** as text in the excerpt (`sha256:49477eb4…`), on main since #1069 merged (`01161834`), at [`research/evidence/ci-genuine-48424250114/`](research/evidence/ci-genuine-48424250114/). |
| Uploaded artifact zip (`aggregate-fixture.json`) | **Not retained.** It was never downloaded because its host is outside this session's network policy. The zip digest above is the uploader's own log line, not a local check. It expires 2026-12-16T22:51:36Z; after that, the excerpt is the only copy. |
| Full job log | **Not retained.** Only its SHA-256 (`bd00f20e…`) is recorded in #1069's evidence README. |
| CI binary `66006ae9…` | **Not reproduced.** A local build of the same upstream revision gave `116020e5…`. The build is not claimed reproducible. |
| `reportSha256` `64a008d9…` | **Not comparable** across runs: the report carries timings and fresh setup randomness. |
| Timings (`prove` 1.29 s, wall 1.86 s, 23.5 MB peak RSS) | **One hosted measurement.** It is not a performance study. |
| Distributed, separated-host or network run | **None exists.** See the prerequisites above. |

The pinned links above use #1069's head `49d5f46f`. The same files are on main since #1069 merged at `01161834`;
the excerpt on main still has SHA-256 `49477eb4…`.

## Unverified operational claims and owners

These are public statements, on main `7a6ce559`, that no code or retained evidence in this repository supports.
This document does not edit them; each row names the owner who decides.

| Claim | Where | What the repository shows | Owner |
|---|---|---|---|
| "Aggregation runs on Cloudflare Workers + Durable Objects." | `features.md:25` | No Durable Objects code or config under `platform/`. Aggregation is refused (503) as recorded above. | #78 (runtime); #328 (page wording) |
| Participants can revoke at any time, with an automatic re-train without their gradients. | `features.md:27`, `partnerships.md:89` | No participation-revocation or re-train path in the API or `fl-coordinator`. API revocation covers model activations and cash identities only. | #63 (enrolled participants); #328 (wording) |
| Contributors earn revenue whenever their data improves a model. Dashboard Shapley shares and earnings. | `features.md:23`; `dashboard.md` participant view | The contribution study is a synthetic fixed-predictor game. Durable reward approval and payment are S01's ([`REWARD-APPROVAL-HANDOFF.md`](https://github.com/GenerativeFinance/gefi/blob/7a6ce5594f791e05617acfd673f31625609403cd/platform/services/fl-coordinator/contribution-evaluation/REWARD-APPROVAL-HANDOFF.md)). | #90 |
| 14 partner lenders, AUC 0.84, FedProx rounds with a differential-privacy budget. | `_models/credit-oracle.md:11-22, 65, 81-82` | No validated GF-M06 result or federation run on main. | #119 (left to its owner) |
| "ε spent" per training round. | `dashboard.md:59` | Sample values. The API labels epsilon `legacy_reservation_counter`, and differential privacy is `not_established`. #857 (closed) was titled for the Cloudflare dashboard, not this legacy page. | #64 (label); #328 (page) |
| "Round #148, 5 of 5 lenders, Shapley share 27%". | `assets/email/federation-notice.{html,txt}` | An illustrative email preview. No round or cohort backs it. | #328 |

The internal prerequisites above (transport approval, cryptographic review, deployment) are owner decisions, not claims,
and are not repeated here.

## Reproduce

From `platform/services/secure-aggregation`:

```sh
cargo test --locked
cargo build --release --locked
SECAGG_BIND=127.0.0.1:18091 target/release/gefi-secagg
```

From `platform/`:

```sh
python3 -m unittest discover -s services/fl-coordinator -p 'test_simulation_boundary.py'
```
