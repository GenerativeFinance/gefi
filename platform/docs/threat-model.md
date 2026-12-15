# GeFi threat model

**Status:** research-grade prototype (v0)  
**Claim policy:** GeFi does **not** claim absolute or total privacy.

The table and invariants below describe the **design target**. Where the current
code falls short of a target, this document says so and names the source. As of
this revision there is no differential-privacy guarantee on any round
(see [Current state](#current-state-of-the-privacy-claims-64)).

## Distinctions (must not be conflated)

| Mechanism | What it provides | What it does **not** provide |
|-----------|------------------|------------------------------|
| Federated learning (data locality) | Raw training data stays at the institution | Privacy of gradients/updates; integrity of aggregation |
| Secure aggregation | Coordinator learns only the cohort aggregate | Protection against inference from the released aggregate |
| Differential privacy | Target: an (ε,δ) bound on one protected unit's influence, derived by an accountant from an executed mechanism under stated assumptions. **Not established on any round today** (see below). | Protocol integrity; protection if accountant is wrong; anything a participant-supplied flag asserts |
| Zero-knowledge proofs | Verifiable protocol compliance (clipping, aggregation math, commitments) | Secrecy of underlying data |
| Authentication / authorization | Who may join rounds and read results | Cryptographic privacy of updates |
| Auditability | Reconstructible history of rounds, commitments, budgets, proofs | Prevention of offline attacks on local data |

## Adversaries considered

1. **Honest-but-curious coordinator** — follows protocol but inspects all messages it receives.
2. **Malicious coordinator** — may drop updates, mis-aggregate, or publish a false global model.
3. **Malicious client** — may submit poisoned or replayed updates; may skip clipping/DP.
4. **Client dropout** — network failure mid-round (must not halt aggregation if threshold met).
5. **Replay** — reuse of prior-round updates or stale model versions.
6. **Model-update poisoning** — targeted corruption of the global model.
7. **Gradient inversion / membership inference** — against released aggregates or models.
8. **Coordinator ↔ subset collusion** — unmasking updates when SecAgg threshold assumptions fail.
9. **Metadata leakage** — timing, cohort membership, sizes.
10. **Compromised proof-generation worker** — forged proofs if verification keys or circuits are wrong.

## Trust boundaries

- **Participant enclave:** local data, local training, DP clipping/noise, masking, client proofs.
- **Rust crypto services:** SecAgg masks, commitments, signature checks, proof verification.
- **Python FL coordinator (Flower):** round orchestration — not the trusted crypto implementation.
- **Control plane (Node API and PostgreSQL per ADR-0001, `docs/architecture/ADR-0001-canonical-platform.md`):** tenancy, round metadata, privacy budgets, audit events — **no raw gradients**, no heavy proving.
- **PostgreSQL:** governance SoR for orgs, rounds, commitments, proofs metadata, budgets.

## Invariants

- Never store raw client datasets or unmasked gradients in the coordinator database or logs.
- Reject replayed or stale `modelVersionHash` values.
- Require `cohortSize >= minCohortSize` before releasing an aggregate.
- Enforce clipping **before** DP noise. *Target only:* the API does not check clipping. It stamps every stored update `clipped: true` (`apps/api/src/index.ts`, contribution route) whatever the participant did, and its responses label that as `not_verified`.
- Track ε and δ every round; refuse rounds when budget exhausted. *Today:* round creation refuses when a per-model counter would exceed its total. That counter is not a privacy accountant: it is labelled `legacy_reservation_counter` with `differentialPrivacy: not_established` (`apps/api/src/index.ts`, `LEGACY_ACCOUNTING`; [privacy-accounting.md](privacy-accounting.md)).
- Bind proofs to model hash, round ID, protocol version, participant set, and public parameters.
- Use domain-separated hashes; keep experimental cryptography out of production paths.

## Out of scope (v0)

- Formal verification of the Rust crypto crate.
- Proving full large neural-network training runs in ZK.
- Post-quantum secure aggregation.
- Absolute anonymity of participants (membership may be visible to the coordinator).

## Current state of the privacy claims (#64)

| Component | What the code does today | Source |
|---|---|---|
| Ordinary round path | `POST /v1/federation/rounds` reserves `epsilonPerRound` (default 0.5) against a per-model total, summed by addition. The round's `clipNorm` 1.0, `noiseMultiplier` 1.1 and `samplingRate` 1.0 are fixed declared values; no executed mechanism applies them. Responses carry `accounting.status: legacy_reservation_counter` and `differentialPrivacy: not_established`. | `apps/api/src/index.ts` (`LEGACY_ACCOUNTING`, round creation); `apps/api/src/privacy-budget.ts`; [privacy-accounting.md](privacy-accounting.md) |
| Legacy counter | Per model, so it does not compose across models that share protected data; its label `gefi-rdp-basic-v0` predates the correction and does not mean RDP accounting is performed. | `apps/api/src/privacy-budget.ts`; [privacy-accounting.md](privacy-accounting.md) |
| Conditional accountant | Pinned `dp-accounting` 0.6.0 RDP accounting for one declared profile: fixed public roster, zero-out adjacency of one participant slot, sampling rate 1, Gaussian noise `sigma*C`. Its bound holds only if that mechanism was actually executed as declared. `require_production_release()` always fails. | `services/privacy-accountant/README.md`; `services/privacy-accountant/gefi_privacy_accountant/__init__.py` |
| Discrete Gaussian mechanism and durable exposure ledger | Exercised in tests on public synthetic fixtures only. The normal entry point builds no ledger, and no route samples noise. Moving ordinary rounds onto them needs owner decisions recorded on #64. | `services/privacy-accountant/mechanism/README.md`; `apps/api/src/privacy-ledger.ts`; [privacy-ledger-integration.md](privacy-ledger-integration.md) |
| Participant flags | `dpApplied` is copied from the participant's request and is never evidence. `clipped: true` is a constant written by the server, not a check. Both are labelled in contribution and round responses (`assurance.clipping: not_verified`, `assurance.dpApplied: participant_declared`). | `apps/api/src/index.ts` (contribution route, `CONTRIBUTION_ASSURANCE`) |
| Ordinary private aggregation | Unavailable. The secure-aggregation and proof components are research candidates or simulations, not a production path. | `apps/api/src/index.ts` (`CURRENT_PRIVACY_CLAIM`); `services/secure-aggregation/README.md` |

## Public claim language

Use this current claim, which matches the API's `privacyClaim`:

> Ordinary private aggregation, enforced differential privacy and full-workload proof assurance are unavailable. Explicit reference/demo outputs do not establish those guarantees.

Raw training data is not uploaded to the control plane by design. That is a data-locality property, not a privacy guarantee for updates or released models.

The earlier wording below is the **design target and must not be used as a current claim**. It needs, at least:
- ordinary rounds running an executed mechanism through the durable exposure ledger;
- the owner decisions listed on #64;
- an approved production secure-aggregation path.

> *(Target, not established.)* Individual updates are protected through secure aggregation. The released model is subject to an explicitly tracked (ε,δ)-differential privacy guarantee under the documented threat model. Zero-knowledge proofs attest to protocol compliance; they do not by themselves make underlying data private.

## References (foundational)

- McMahan et al., FedAvg  
- Bonawitz et al., Practical Secure Aggregation  
- Abadi et al., Deep Learning with Differential Privacy  
- Dwork & Roth, Algorithmic Foundations of Differential Privacy  
- Kairouz et al., Advances and Open Problems in Federated Learning  
- Surveys on ZK-based verifiable ML / ZK-FL  
