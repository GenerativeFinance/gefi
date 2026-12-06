# Bound policy terms for a cash result

Historical #567 record below. Its deferred browser gates are now exercised in the [main integration acceptance record](main-acceptance-2026-12-06/README.md); the original commands and observations remain intact.

Refs #101. Draft UI slice stacked on #444, base `b4ebfcefb6adafb9ef822d6124b7263264298463`. Tested implementation `3cd28b794345aa4da1414d448fd39779a17c7c26`. No API, migration, shared schema, canonical encoding or CI change was authored.

## Actual boundary

The cash privacy panel can read `GET /v1/projects/:projectId/datasets/:datasetId?snapshotId=…` with current owner authorization. The reader uses the accepted `Dataset`, `DataPolicy`, `Scope` and `digest("data-policy", …)` implementation. It checks tenant/project/dataset/provider identities, snapshot identity and digest, the snapshot's policy binding, returned policy digest and the run's exact policy digest. A current policy that differs from the historical binding is not substituted. Missing tenant scope retains Unknown; no context is inferred from a caller-imported file.

Matching terms show provider/version, permitted uses, training permission, output types, validity, retention and expiry/revocation action. These are owner-recorded policy declarations plus local consistency checks. They do not prove training happened, deletion happened, lawful rights, private processing or authorization of a new export. Recipient/audience and processing region remain Unknown because this contract does not supply them. Browser observation time is labelled as such. Revoked/expired/future policy states remain explicit.

Each read clears previous terms. Denied/unavailable/malformed/mismatched responses show a recovery action, with no fallback policy. Per-result keys, cancellation and request generations prevent a completed read from attaching to a different result after navigation. That lifecycle guard is source-reviewed; a timed browser race is not claimed.

## Executed checks

- **92/92 web unit tests**, zero skips. Six new top-level tests cover the genuine accepted digest, eight scope/snapshot substitutions, tampered uses/digest, a correctly hashed changed policy, revoked/expired/retention-ended/future states, malformed/missing metadata and recovery.
- TypeScript, scoped ESLint (including the service harness) and production build pass. Impeccable's scoped mechanical detector returns `[]`; this is not visual acceptance.
- **Six real HTTP/PostgreSQL cases** pass through the actual Hono API and repository on a fresh disposable database: a real cash run's exact policy metadata200; reviewer without dataset permission404; foreign project404; owner grant revoked before consumption404; restored current grant200 with the same bound policy; correctly admitted changed current policy200 whose metadata the adapter rejects as `changed` for the historical run.
- Actual run `9751f733-a7e7-4b48-ab9f-4b2d84fc0760`; snapshot digest `044e6c18f2882e07bb9e59b7d3e23b541c6395c2767c4aa172274fc80149fe04`; policy digest `60bff88e40cde66a621e2278ca2bc60d8abb9b9238268d4335fd2093179bec2a`. Denial occurs at the authenticated metadata route before policy terms are returned. The adapter does not perform native proof verification or admit an output.
- PostgreSQL18.6, Python3.11.14, Node24.22.3, pnpm10.33.3, Next15.5.29. Fixture bearer identities and owner-repository policy update are explicitly test arrangements, not provisioned login or UI capabilities. The policy change uses the existing owner repository; no ledger or migration is duplicated.

The first service attempt incorrectly expected201 from the cash creation route. The current supported success is200 with a passed run and receipt; this was a harness assertion error, not a product failure. That database/run was preserved. Correcting the expectation and using a fresh database produced the six passing cases. Automatic permission review also timed out before the first command started; its permitted retry succeeded. No test was skipped to satisfy this gate.

Logs: [unit](unit-tests.txt), [build](build.txt), [real service cases](service.txt).

Reproduce on an **empty disposable** database, with the supported Python environment:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web build
GEFI_CASH_DATABASE_URL=postgres://…/empty_test GEFI_CASH_PYTHON=/path/to/supported/python \
  pnpm --filter @gefi/api exec node --import tsx ../web/scripts/cash-policy-service-check.mjs
```

## Activation gates

Fresh responsive, keyboard, inline status/recovery, service-outage and rapid-switch browser acceptance at1440/1024/390 was not executed because the connected Chrome surface had become unavailable. No alternative browser-control technology was used. This PR stays draft pending those checks and the exact hosted preview.

S01 owns policy history/current grant enforcement and genuine recipient/audience/region fields. S04 must review policy-vs-execution wording; no cryptographic/privacy assurance was upgraded. S02 owns canonical CI/Pages wiring; the standalone executable gate above is offered for collection without changing shared workflows. After #444 reaches main, recheck the base and retarget this focused residual to main. #101 also retains public policy ownership/effective-date, imported evidence and broader result/export acceptance criteria; this patch does not close it.
