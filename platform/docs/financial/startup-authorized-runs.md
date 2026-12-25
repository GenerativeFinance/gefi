# Startup financial model: authorized runs and funding comparison (#144)

`main` had the admitted GF-M31 evidence and the `startup-1.0.0` declaration (#697), but no
authorized way to execute the model. This change lists `startup-1_0_0` in the valuation producer
catalogue:

- entry `gefi_quant.startup.startup_model`;
- declaration `639029ea…`;
- module pins for `startup`, `debt`, `runway` and `working_capital`, plus `cash` and `__init__`.

GF-M31 reports no `computationStatus`, so the output gets its own identity check. The output must
declare `model: "GF-M31"`, the dispatched `modelVersion`, the requested `scenarioId`, currency and
minor digits, `experimentStatus: not_run` and `assurance: unsupported_complete_workload`. GF-M38
runway keeps its separate identity, so neither model's output can be accepted as the other's.

The producer command now passes the declared entry function, which defaults to the module name.
Existing models invoke the same function as before.

## What `scripts/test-startup-runs.sh` verifies

The suite runs against real PostgreSQL and the real Python producer, in writer and reader phases
separated by a database restart.

- **Admitted bytes.** The GF-M31 bundle names the study input digest (`75453c83…`) and the
  dispatched engine sha. The declaration and the frozen study name the same digest.
- **Authorized dispatch.** The admitted scenario `reference-cohorts-hire-equity`, with its committed
  500 round on 2026-01-15, returns 201 `passed` and reproduces the frozen observation exactly.
  The manifest records the version, `sourceRevision`, engine, declaration, activation and exact
  input.
- **Reproducibility.** A retry under a new key is a new attempt and receipt with byte-identical
  output. The first attempt is retained.
- **Funding comparison.** The same operating scenario runs without the round and with an added
  conditional 300 round on 2026-02-15. Each is a separate, receipt-bearing attempt.
  - At every common month end, closing cash differs by exactly +500 (committed versus none) and by
    +300 after 2026-02-15 (conditional versus committed).
  - `additionalFundingToThresholdMinor` equals the threshold minus each projection's own minimum,
    or 0 when that is not positive. It is never assumed.
- **Identity.** A producer that answers with GF-M38-shaped output for the startup version is
  recorded as `failed` with no receipt.
- **Refusals.**
  - Before activation: 409.
  - A viewer gets 403 and cannot activate.
  - Another project gets 404.
  - `STALE_INPUT` and `UNSUPPORTED_STARTUP_POLICY` return `failed` with the producer's code and no
    receipt.
  - A request that requires a proof returns `blocked` `UNSUPPORTED_CAPABILITY`.
  - Reusing a key with a different funding assumption returns 409.
  - Revocation returns 409 with the counts unchanged, and retained bytes stay readable.
- **After restart.**
  - All four attempts reopen with exact bytes and replay with 200.
  - Another project gets 404.
  - A downgraded grant gives 403 on reads and 404 on runs.
  - **Shared reader:** each of the four results is read through
    `reconcileValuationScenario` (`valuation-scenario-reconciliation.md`) with its own funding input. For each:
    - the input match is exact;
    - source revision, engine and declaration digests are the admitted producer's;
    - the receipt id and artifact digest are the retained ones;
    - the output equals the retained bytes.
  - **Distinct financing assumptions:** reading the committed-round result against the no-round input
    reports exactly `$.funding[0]` as `absent_in_history`. Reading the conditional-round result against
    the committed-round input reports `$.funding[1]`. Reading a result as `runway-1_0_0` is refused
    with `valuation_scenario_model_identity`.
  - **Reproducibility:** the committed, no-round and conditional assumptions each re-run under a new key.
    Each gives a new attempt and receipt whose output equals the retained output, and the shared
    reader returns the same value.
  - **Binding refusals:** a retained key with a different funding input returns 409. A producer whose
    engine or declaration digest differs from the registered version returns 409
    `valuation_version_binding_mismatch`. No attempt or receipt is added.

## Relation to other #144 work

- **#807 (open):** the registered result mapping and the `/evaluation/startup-funding` view over
  fixture assumptions. It is untouched here. This PR supplies authorized attempts those views can
  bind to.
- **#707:** the unit-economics version. It is not dispatched here.

## CI

Since #1206, the TypeScript job runs `scripts/test-startup-runs.sh` as the PostgreSQL check `postgres-startup`
(`platform/ci/run.py`, `POSTGRES_FIXTURES` and `POSTGRES_WITH_RESTORE`), on the PostgreSQL server binaries it finds on
the runner. The writer phase reports to `postgres-startup` and the reader phase, after a server restart, to
`postgres-startup-restore`.

## Not established here

- Forecast error against permitted actual observations (`forecastError` stays `unavailable`).
- Debt or other non-equity financing policies.
- Real company data and its rights.
- A web run surface (Session 04).
- Hosted acceptance.
