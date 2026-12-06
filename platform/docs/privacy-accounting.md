# Privacy accounting

GeFi has three separate privacy capabilities. They have different evidence, and one does not imply another. No ordinary round establishes differential privacy today (`CURRENT_PRIVACY_CLAIM` in `apps/api/src/index.ts`; production release is `blocked_sampler_unavailable`).

| Capability | Where | What it establishes |
| --- | --- | --- |
| Legacy per-model reservation counter | `apps/api/src/privacy-budget.ts`, ordinary `/v1/federation/rounds` path | Nothing about privacy. See below. |
| Numerical accountant | `services/privacy-accountant` (dp-accounting 0.6.0 `RdpAccountant`), see `INTEGRATION.md` | `conditional_accounting_only`: epsilon/delta for a declared Gaussian profile over a complete supplied exposure history. |
| Randomized mechanism | `services/privacy-accountant/mechanism` (`gefi.central-discrete-gaussian.zero-out.v1`, OpenDP 0.16.0), see its `README.md` | An actual sampled trusted-curator component, conformance-tested on public synthetic data only. |
| Durable exposure ledger | `apps/api/src/privacy-ledger.ts` (`protected_privacy_scopes`, `model_privacy_policies`) | Reservations, possible and disclosed exposure across models within a protected scope; retries reuse a release and do not double-spend. Evidence: `docs/evidence/issue-64.md`. |

## Legacy per-model reservation counter (`gefi-rdp-basic-v0`)

The ordinary round path still reserves and spends from a per-model budget:

```text
reserve:  refuse if epsilonSpent + reserved + epsilonPerRound > epsilonTotal
accept:   epsilonSpent ← epsilonSpent + reservedEpsilon   (reserved when the round was created)
```

The stored label `gefi-rdp-basic-v0` predates this document and is kept for compatibility with stored rows and the acceptance context. Despite the name, this counter performs no RDP accounting and runs no mechanism. Its epsilon is a configured number summed by addition. It is kept per model, so it does not compose when protected data is reused by another model.

The round's `privacy` parameters (`clipNorm`, `noiseMultiplier`, `samplingRate`) are fixed declared values. No executed mechanism applies them. The participant-supplied `dpApplied` flag is stored as submitted and is never treated as evidence.

The API marks every response that carries these numbers (round create and read, `/v1/models/:modelId/privacy-budget`) with:

```json
"accounting": { "status": "legacy_reservation_counter", "differentialPrivacy": "not_established" }
```

They also carry `privacyClaim`.

## Remaining integration (#64)

Moving the ordinary round path off the legacy counter needs three owner decisions (Session 01): an approved enrollment from protected unit to fixed slot, an immutable discrete policy version, and the switch itself. After those, a round would stage one sampled artifact, `reserve`, `markPossible` before dispatch and `markDisclosed` on confirmed delivery through the durable ledger. Until then the counter stays labelled as above, and no privacy guarantee is claimed.
