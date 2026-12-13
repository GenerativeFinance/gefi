# Explicit-schedule waterfall project execution boundary

Refs #162. Checked main `8ff9ab76ee1520882232de18c9179b89ba06f41b`.
Tested source `92348a16dbe51f0afd39117500e137fa8a667fd1`.
[Plan committed before checks](securitization-project-run-plan.md),
[complete observations](evidence/securitization-project-run-2026-12-09/live-observed.json),
[evidence/source index](evidence/securitization-project-run-2026-12-09/index.json).

## Selection and actual outcome

Merged [#894](https://github.com/GenerativeFinance/gefi/pull/894), exact head
`45e95978f2aaa0c80b198c40de125e58d0abe1ed`, merge
`4e9c0cd84172d283aaf92271932109f32ca300f8`, declares two identities separately:

| Identity | Explicit schedule | Supplemental stress |
| --- | --- | --- |
| Selectable ID | `securitization-waterfall-1_1_0` | `securitization-1_1_0` |
| Declared version | `securitization-waterfall-1.1.0` | `securitization-1.1.0` |
| Entry in `gefi_quant.securitization` | `model_securitization` | `stress_securitization` |
| Research study | `GF-M50-WF`, #711 | `GF-M50-SC`, #450 |
| Raw implementation version | `securitization-1.1.0` | `securitization-1.1.0` |

A common module digest or implementation version does not equate these entries.
The standalone declaration's eight imported source modules exactly match the
existing static import-closure tool's result; no pin is missing or extra.

The current project executable loader supports liquidation, real-options and
runway only. Neither securitization entry is configured. The retained research
reports are **not admitted project evidence**. The existing admission-bundle
verifier rejects both raw report shapes as `gfm_bundle_view`. This is not a
claim that either research result is invalid: each retains its original scope.

The live test used fresh PostgreSQL18.6 on macOS arm64, existing migrations,
two repository connections and the canonical API's `app.request` dispatch. The
actual loader performed its Python3.12.14 interpreter/source/declaration checks.
Authentication used an explicitly synthetic server verifier and real current
project grants. No external identity provider, deployed HTTP listener, browser,
restart/restore or production source-rights approval was exercised.

| Executed operation | Actual result | Meaning |
| --- | --- | --- |
| Append standalone candidate citing primary research ID | `model_version_evidence_unavailable` | No exact-version shared evidence bound in this project |
| Append same candidate citing supplemental ID | Same rejection | Stress result is not substituted as waterfall approval |
| Project registry discovery | HTTP200; no versions, activations or active capabilities | No selectable admitted project version inferred from a declaration file |
| Direct existing execution-eligibility check | `blocked / valuation_version_unsupported` | Unsupported state from the actual function, separate from HTTP lookup |
| POST original explicit schedule | HTTP404 `not_found` | Registry lookup; no financial validation or execution |
| Identical request retry | Same HTTP404 | No admitted execution/idempotency claim |
| Changed-input retry under same key | Same HTTP404 | Rejects before idempotency lookup, not a demonstrated conflict rejection |
| Explicit input sent to supplemental selector | Same HTTP404 | No fallback, alias or implicit stress execution |
| Missing identity | HTTP401 `unauthorized` | Authentication |
| Remove current run/write grant and retry | HTTP404 `not_found` | Shared authorization hides existence; registry write also rejects |

The HTTP request does not return the direct eligibility reason because its
registry lookup fails earlier. The audit preserves both stages without calling
HTTP404 an explicit unsupported-response payload.

Before and after: **0 project attempts, 0 experiment results, 0 output receipts**
for the new fixture organization. There is no manufactured blocked receipt.
**Input retention by an admitted project attempt remains blocked and unverified.**

## What is retained about input identity

The synthetic draft snapshot records the exact standalone ID, declaration and
implementation versions, entry, declaration/report hashes, selected case and
full input. An independent repository reopens identical bytes/hash after the
request candidate changes. This is a draft snapshot, not an execution manifest.

The test reuses the existing shared canonical serializer and the service's
`digest("valuation-request-v1", { versionId, request })` calculation. Original
and identical-retry digests agree. Changing the first period's interest from100
to101 USD minor changes the digest. Keeping the input but selecting the stress
ID also changes it. Neither change mutates the retained input or snapshot.
The full synthetic requests and actual digests are in the observation artifact;
no parallel encoding or alternative attempt ledger is introduced.

Selected case: `oc_breach_turbo_writedown_delayed_recovery`, from #711's exact
fixture. Input canonical-JSON SHA256:
`8b0d71684f29a2b4ee2946863adab24754018a44113ee0fb71450e6d9dd73760`.
All eight retained research observations still contain their original inputs;
the six computed outputs' `configurationSha256` values match those exact inputs.
The two controlled recovery refusals keep their original codes.

Preserved study identities:

- Standalone declaration SHA256
  `1e2d209e5993d061b204cee30d27906180bae7ff201fc35aeae59713a722020f`.
- Explicit-schedule protocol SHA256
  `e142f091c69cfc28f4d51fe13a1719e1237ddcd4f9e9d6aeff3249bda2358e2a`.
- Explicit-schedule fixture SHA256
  `0e239700ddb4b171061d19bf1efd43dd4d94efb356e53abbb8d6dbc7848630a1`.
- GF-M50-WF retained final report SHA256
  `c816ca2196be26040d928886bccf40c82c7b4c89dc78699edfb0ddbadc6f4b40`,
  recorded passed for its8 cases/165 exact checks. Source remains
  `666b999fd1886add0820498bb7e448fef7e214df`.
- GF-M50-SC retained final report SHA256
  `6910c26d84f28818923c69815ce4ecffaa463b0b6f37dec4bb604ab1378915f4`,
  recorded passed for its own240-deal synthetic population. All5 development
  attempts, final attempt and original protocol remain byte-identical.

These are independent research outcomes, not a combined model pass, empirical
credit calibration, current authorized project attempt or activation. No stored
study was overwritten and no new final study result was produced.

## Focused verification and replay

Node24.22.3, pnpm10.33.3, Python3.12.14, Vitest4.1.12. From `platform/`:

```sh
pnpm --filter @gefi/db test tests/securitization-run-binding.test.ts
# Existing migrations; fresh disposable database only.
TEST_SECURITIZATION_DATABASE_URL=postgres://USER@127.0.0.1:PORT/FRESH_DATABASE \
TEST_SECURITIZATION_PYTHON=/absolute/path/to/python3.12 \
TEST_SECURITIZATION_SOURCE_REVISION=92348a16dbe51f0afd39117500e137fa8a667fd1 \
TEST_SECURITIZATION_OBSERVATION=/absolute/writable/path/observed.json \
pnpm --filter @gefi/db test tests/securitization-run-binding.test.ts
pnpm --filter @gefi/db test
pnpm --filter @gefi/db typecheck
pnpm --filter @gefi/db exec tsc --noEmit --strict --target ES2022 \
  --module ESNext --moduleResolution Bundler --skipLibCheck --esModuleInterop \
  --resolveJsonModule --allowImportingTsExtensions tests/securitization-run-binding.test.ts
PYTHONPATH=services/quant-engine:services/quant-engine/tests:evaluation \
  python -m unittest discover -s evaluation/tests -p 'test_securitization*.py' -v
PYTHONPATH=services/quant-engine python -m unittest discover \
  -s services/quant-engine/tests -p test_securitization.py -v
PYTHONPATH=services/quant-engine python -m unittest discover \
  -s services/quant-engine/declaration-tests -p test_study_execution_declarations.py -v
pnpm --filter @gefi/api exec node --import tsx --test \
  ../../ci/tests/registered-studies.test.mts ../../ci/tests/model-declarations.test.mts
python ci/import_closure.py services/quant-engine gefi_quant/securitization.py
```

Actual results: focused file3/3 passes (2 archive/digest tests plus1 real
configured PostgreSQL/API test). Without the database variable only2 ordinary
tests collect; that is not live evidence. Normal DB14 passes/327 existing gated
skips; those skips are not claimed as execution. DB and strict fixture typechecks
pass. Existing Python evaluation15/15, producer10/10 and owner declaration5/5
pass; TypeScript declaration/registered-study helpers9/9 pass. No failures/skips
in these focused executed groups. Counts are separate suites, not unique totals.
The original helper verifies retained research contracts without admitting them.

No production code or UI changed, so no new browser, download, layout or build
acceptance is claimed. The offline install lacked a locked tarball; frozen
network-enabled installation succeeded without lock changes. Initial tooling
output is retained. Disposable PostgreSQL was stopped after the checks.

## Exact owner handoff and remaining acceptance

Coordination preceded execution on
[#894](https://github.com/GenerativeFinance/gefi/pull/894#issuecomment-7534673741),
[#711](https://github.com/GenerativeFinance/gefi/pull/711#issuecomment-7534675304),
[#450](https://github.com/GenerativeFinance/gefi/pull/450#issuecomment-7534676543)
and [#81](https://github.com/GenerativeFinance/gefi/issues/81#issuecomment-7534677658).
No approved execution/admission candidate was supplied. Existing owner branches
were not edited; #741 public research copy remains separate.

1. S01/S02 must bind approved standalone evidence to the exact declaration ID,
   configuration/entry and current permitted source snapshots. Research study
   discovery currently says `not_admitted`; copying a raw report or citing the
   supplemental ID cannot create the required shared result/activation.
2. S01 must allowlist the standalone entry and preserve **both** the selectable
   declaration version and raw implementation version. Current generic dispatch
   assumes a function named like its module, and output checking equates the raw
   output version to the selectable tag. Neither assumption describes #894.
   Do not rename the old output, alias the stress ID or loosen generic checks.
3. The existing service must create the real manifest/attempt with its input
   request digest, declaration/configuration, entry, runtime, source rights and
   limits; then admit the exact artifact under an active authorized version.
   Only that path can establish the requested project-attempt input retention.
4. Execute positive, invalid-input, retry/conflict, changed model, revoked
   activation/current rights and receipt readback cases on that approved path.
   Current pre-admission refusals do not satisfy those later lifecycle criteria.

| Original #162 criterion | Observation / remaining gate |
| --- | --- |
| Version schemas, units, horizon, missing behavior/use | #894 separate declaration and complete source pins verified; product adoption absent |
| Authorized runs preserve version/data/environment/artifacts | Exact selection/request/snapshot audit and refusal; no successful admitted project execution |
| Distinct GF-M50 checks collected | Existing explicit and supplemental suites execute; populations/outcomes remain separate |
| Every attempt shared envelope; retry retains history | No project attempt admitted; actual attempt/input/artifact lifecycle remains blocked |
| Numerical CI/tier/bounds and accurate utility scope | Existing normal entry checks pass locally; no new hosted/resource/market claim |
| Shared UI availability/failures/evidence | Existing UI unchanged; direct unsupported eligibility and earlier API lookup refusal recorded; authorized project consumer remains gated |

Keep #162 **open**. Permitted pool/source data, reviewed contractual policies,
calibrated credit/stress evaluation where required and deployed workspace
acceptance remain separate model gates. This PR completes only the available
selection/refusal conformance slice.
