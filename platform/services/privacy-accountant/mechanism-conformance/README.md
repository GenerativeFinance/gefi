# Actual reference mechanism audit — #64 / #77

This bounded public-vector audit executes the existing merged PR220 TypeScript clipping/seeded perturbation functions, then compares clipping against Python math.hypot and independently invokes the pinned conditional accountant. It adds no sampler, ledger or canonical serialization. It does not repeat the assurance-guard implementation.

The supported accounting hypothesis is fixed public roster/dimensions/denominator, zeroing one entire participant contribution, q=1, L2 bound C, Gaussian standard deviation sigma*C before optional fixed-n mean scaling. The audit explicitly distinguishes this conditional hypothesis from the reference function that actually executed. It checks bounded and extreme public vectors, invalid inputs, production capability failures, deterministic repeat/scaling, and recovery of the clipped vector from the known public seed. Empirical moments are reported descriptively; they are not a sampler-validation gate or privacy proof.

Run with the existing locked accountant environment (CPython3.11/dp-accounting0.6.0), Node24 and tsx:

```sh
python3.11 platform/services/privacy-accountant/mechanism-conformance/run.py --node /absolute/node --tsx /absolute/tsx/dist/loader.mjs --out /tmp/fresh-mechanism-audit
```

Commit source before running. The output retains exact source hashes, tool versions, actual probe output, conditional epsilon and independent capability states. `productionRelease:blocked_sampler_unavailable` must remain. Session01 owns durable reservations/exposure/release; this audit performs no ledger writes or private disclosures. Identical retries, changed release identities and post-disclosure failures remain covered by the existing owner handoff corpus and durable ledger gates, not a new ledger here.

The canonical Python coordinator is also explicitly seeded/public simulation: it averages example gradients within each participant, clips that participant contribution, adds seeded NumPy perturbations and sample-weights aggregates. That is neither an enforced fixed-denominator central release nor a validated deployed sampler. Its epsilon remains unavailable. No inference of production randomness is made from historical PRNG comments.
