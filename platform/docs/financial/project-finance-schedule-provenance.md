# Project-finance schedule provenance — #154

This model-local reader consumes the **existing** shared ExperimentResult,
RunManifest, Attempt, OutputReceipt and `valuation_result` artifact envelope.
It binds dated source paths to one retained version; it neither introduces a
result contract nor computes debt coverage, principal, reserves or debt tail.
Those calculations/readiness questions remain with #819.

Base inspected: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. #819 is open at
`0c46b93ee426d3f6cdab90257cb0e77242de21b3`; its retained result/readback SHA-256 is
`f11768a89a08fd16d7bc886fb97a41077681e90ab52538f139b7f89bd7e0f1ff`.
Joint-stress #695 merged at reviewed head
`1e02c7dca49f4068c879b7577540024b8797935f`; its original study/weights/seeds and
all core producers stay unchanged. Coordination is on #57/#154/#695.

## Version chain and precise scope

The binding reports model-definition/version ID, producer tag, source revision
and digest, engine digest, numerical-semantics ID, environment digest,
configuration digest, manifest/result/run/attempt/receipt IDs and artifact-byte
SHA-256. Configuration uses the accepted `digest("configuration", parameters)`;
there is no second canonical serializer. JSON source pointers below are relative
to **manifest.body**. A verified hash establishes recorded identity, not lender
approval or current permission by itself.

| Aspect | Source and interpretation | Version information actually available |
| --- | --- | --- |
| Construction | `parameters.input.periods[i]`, dated construction phase boundaries | The retained configuration digest and manifest; named milestone/document revisions are absent. |
| Modeled operation start | First operation phase's `startDate` | Derived phase-grid date only; a contractual commercial-operation milestone/date is absent. |
| Debt maturity | `parameters.input.facilities[i].maturityDate` | Facility ID and immutable configuration; separately versioned lender/origination document absent. |
| Draw-to-maturity span | First scheduled positive draw at period start, through maturity | Explicitly scheduled span in calendar days, **not** contractual origination tenor. Missing draw/start remains null, never zero. |
| Covenant definitions | CFADS/DSCR/LLCR strings, minima, discount and reserve policy | Configuration-level version only; no approved standalone policy revision inferred. |
| Observation schedule | Operation-phase `endExclusive` boundaries; whether present in the actual retained prefix | Legacy modeled grid only; no independently approved lender calendar, frequency, grace or applicability record. No coverage assessment is performed. |

The reader verifies shared lineage, exact expected model/version, pinned core
producer identity, source/configuration/environment/data-version agreement,
receipt metadata and actual UTF-8 bytes before reading fields. Output date/phase
rows must match the requested grid prefix, and reported facility IDs/maturities
must match the bound input. A blocked producer output cannot be labelled a
transport/computation pass. Ports recheck current access after byte retrieval.
This is an **unwired component**, not an admitted production route or durable
permission guarantee; ports must be server-composed from current authorized
`evidence.get`, `runs.run` and `evidence.retrieveArtifact` operations.

## Changed operation date versus the joint delay

`project_finance_sensitivity._delayed` moves operating **cash drivers**, not the
phase grid, debt dates, capex timing or covenant observation dates. The joint
adapter uses that same helper. Do not label its `operationDelayPeriods` as a
contractual COD amendment. The tests invoke the unchanged helper rather than
implementing another stress sampler.

A separately authored moved-start configuration shifts drivers and changes one
phase from operation to construction. Its modeled operation start moves from
2027-01-01 to 2028-01-01, while the loan's scheduled first draw remains
2026-01-01 and maturity remains 2028-12-31. The original retained result keeps its
original dates/configuration digest. Candidate metadata establishes no execution.
A real new kernel fixture for that moved grid stops at the earlier default
prefix; its later requested observation is **not_in_retained_output**, not a
fabricated covenant result. No debt-tail balance is calculated by this reader.

Changing source/environment/engine identity with unchanged parameters is also a
different execution binding. It cannot relabel the historical artifact as a
current result. Unsupported candidate engine identity blocks version review.

## Missing definition and readiness

Removing `dscrDefinition` from a candidate leaves construction and facility facts
inspectable but yields `unavailable_missing_definition` and
`blocked_covenant_definition` for current covenant review. Historical definitions
stay tied to their original version. No null value becomes a ratio, zero or pass.
The actual unchanged producer rejects that input with `INPUT_FIELDS` at
`projectFinance`; the test does not create a financial result/receipt for it.
Unsupported definitions likewise block interpretation. Even complete known
strings are only `definitions_in_configuration_only`, with approval
`not_established`; this does not resolve #819's grace-period policy gap.

## Reproduction and operating mode

```sh
GEFI_SCHEDULE_PYTHON=/path/to/python3.12 pnpm --dir platform/apps/api test src/model-results/project-finance-schedule-readback.test.ts
pnpm --dir platform/apps/api typecheck
```

Optional `TEST_PROJECT_SCHEDULE_EVIDENCE=<fresh-directory>` retains full fixture
inputs/outputs, existing shared admission/readback records, changed/missing
candidate manifests and the resulting source traces. The tests run a public
synthetic fixture exporter through unchanged Python producer/helper code and
use existing reference in-memory manifest/evidence repositories. They measure
contract/schedule conformance only, not a quantitative holdout, financial
accuracy, legal covenant policy, real service authentication or PostgreSQL
acceptance. No new historical GF-M42 or joint-study outcome is scored.

## Smallest owner integration needed

S01 must supply reviewed declaration/status mapping, current source/model rights,
actual project runtime/activation and admitted result access. GF-M42 is not in
the inspected runtime allowlist. The production adapter must compose this trace
with #819's coverage/default/readiness checks; this reader is not a substitute.

The existing strict producer input cannot silently gain new date/version fields.
For actual contractual interpretation, the contract owner must approve versioned
milestone/COD records (planned versus actual and documentary basis), loan-start
and tenor semantics, and lender covenant definitions plus observation/applicability
calendar, including grace/zero-service and distribution policy. Bind those
reviewed artifacts through the **existing** manifest configuration/dataset/policy
mechanisms; no competing artifact registry or ledger is proposed here. Whether
metadata lives beside numerical input or requires a new producer version is an
owner decision. Until approved, named revisions/origination/calendar remain
explicitly unavailable rather than being invented from a phase or cash date.

#154 remains open. Broader permitted project evidence, complete shared attempts,
service admission, review/export UI and contractual default/negative-cash policy
approval remain acceptance gates. Original #819 numerical evidence and both
single/joint stress implementations and receipts are preserved.

## Executed result and acceptance map

Source `731220a61ff652f273f3c4a85c8d14e2b99af92e` passes all 19 schedule-binding
cases through the normal API test entry and API typechecking. The complete API
suite has 168 collected, 167 passed, zero failed and one pre-existing optional
Rust-service skip; none of the schedule cases is skipped. The
[retained evidence](evidence/project-schedule-provenance-2026-12-08/verification.json)
contains complete producer fixtures, shared record/receipt bindings, candidate
manifests, source pointers, exact source hashes, commands and raw test results.

Three genuine unchanged-kernel outputs were used. The base is computed; the
cash-driver delay and separately moved phase grid retain actual blocked default
prefixes. Missing `dscrDefinition` is rejected by the actual producer and has no
new financial artifact. The scoped comparison/readback remains readable for
schedule facts while current covenant review is blocked. No registered study is
rescored, no covenant ratio computed and no debt-tail arithmetic duplicated.

Meaningful negatives include altered phase/date/maturity even under rehashed
byte metadata, old manifest relabelling, corrupted bytes, another-attempt receipt,
foreign project candidate, post-byte-read access loss, source/environment/engine
changes with identical inputs, and a transport pass hiding a blocked output.
All pointers to present date/definition values resolve exactly in the bound
manifest. A missing-definition pointer identifies the expected absent field; its
null diagnostic value is not an observed covenant definition.

| Original #154 criterion | Observed scope / exact remaining gate |
| --- | --- |
| Versioned declaration/units/horizon/policy | Version/source/configuration identities traced; standalone declaration and legal milestone/loan/covenant semantics still need owner approval. |
| Authorized runs and provenance | Existing shared validators exercised with synthetic reference repositories; actual server-authorized runtime and durable ports remain unimplemented here. |
| GF-M42 collected numerical evidence | #819 and original joint/core study hashes preserved; 19 schedule tests add no new financial score. |
| Shared result envelope and retry | Existing envelope/attempt/receipt bindings reused; no competing result format or new serving attempt is introduced. |
| CI and broader validation | Normal API collection and typecheck pass; shared CI unchanged. Permitted project/lender evidence and broader financial validation remain with their owners. |
| Workspace availability/failures | Scoped component statuses supplied; production wiring, policy review, current-access UI and review/export workflow remain open. |

Local Node 24.22.3, Python 3.12.14, Vitest 4.1.12 and TypeScript 5.9.3 were used.
The available pnpm 11.25.0 fallback reused dependencies with auto-install disabled;
the repository declares pnpm 10.33.3. Hosted results remain a separate gate.

## Reference consumer continuation

The [retained scenario consumer](project-scenario-consumer.md) now composes this
unchanged reader with the original public archive. Evaluation exposes scenario
selection, exact original configuration reopening, unexecuted moved-phase and
missing-definition candidates, and explicit unavailable execution. Private
authorized ports remain unwired. The new evidence is separate from the original
19-case component evidence above; no historical record or financial result was
replaced.
