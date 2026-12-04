# Actual reference mechanism audit — #64 / #77

This bounded public-vector audit executes the existing merged PR220 TypeScript clipping/seeded perturbation functions, then compares clipping against Python math.hypot and independently invokes the pinned conditional accountant. It adds no sampler, ledger or canonical serialization. It does not repeat the assurance-guard implementation.

The supported accounting hypothesis is fixed public roster/dimensions/denominator, zeroing one entire participant contribution, q=1, L2 bound C, Gaussian standard deviation sigma*C before optional fixed-n mean scaling. The audit explicitly distinguishes this conditional hypothesis from the reference function that actually executed. It checks bounded and extreme public vectors, invalid inputs, production capability failures, deterministic repeat/scaling, and recovery of the clipped vector from the known public seed. Empirical moments are reported descriptively; they are not a sampler-validation gate or privacy proof.

Run with the existing locked accountant environment (CPython3.11/dp-accounting0.6.0), Node24 and tsx:

```sh
python3.11 platform/services/privacy-accountant/mechanism-conformance/run.py --node /absolute/node --tsx /absolute/tsx/dist/loader.mjs --out /tmp/fresh-mechanism-audit
```

Commit source before running. The output retains exact source hashes, tool versions, actual probe output, conditional epsilon and independent capability states. `productionRelease:blocked_sampler_unavailable` must remain. Session01 owns durable reservations/exposure/release; this audit performs no ledger writes or private disclosures. Identical retries, changed release identities and post-disclosure failures remain covered by the existing owner handoff corpus and durable ledger gates, not a new ledger here.

The canonical Python coordinator is explicitly seeded/public simulation: it averages example gradients within each participant, jointly clips the weight/bias gradient with a 1e-12 norm offset, adds participant-local seeded NumPy perturbations, applies the learning rate and takes an equal-client mean of model deltas. It does not sample-weight the aggregate. Centered toy masks cancel in that mean. This path does not execute the accountant's hypothesized central release mechanism; spent epsilon remains null. Importing Flower does not execute a Flower strategy. See the coordinator's `mechanism-audit` for independently reconstructed public executions.

## Executed observation

Source0c303e9e5cf7f4192d5eefb9167d910295ba4c12 passed26audit checks with0skips on Mac arm64, CPython3.11.14, Node24.22.3, tsx4.23.15 and dp-accounting0.6.0. The4096public fixture coordinates had empirical mean-0.02981346 and variance1.25541591 (declared scale squared1.21); these are descriptive values only. Subtracting the known seeded perturbation recovered the clipped public input with maximum absolute error2.22e-16. Production sampler/training/legacy accountant entry points returned503; the accountant's own production-release guard also rejected. The separate conditional Gaussian calculation was epsilon4.84883502 at delta1e-6 for one hypothetical sigma1.1 release. It is not a privacy guarantee for the executed seeded fixture.

The initial tsx CLI attempt failed because the local sandbox denies its optional IPC socket. The retained successful run loads the same existing tsx package directly through Node --import and requires no socket. No scientific failure was relabeled as a pass.
