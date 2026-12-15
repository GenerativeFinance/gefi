# GF-M81 (`ecl-1_0_0`): authorised-dispatch contract for S06 (#193)

This is a handoff, not a change to the dispatcher. S06 owns `apps/api/src/valuation-producer.ts` and
`apps/api/src/valuation-runs.ts`; this page states exactly what the ECL entry needs, so that its runs can be
read back by the existing reader (`apps/api/src/model-results/ecl-readback.ts`, #935). Rechecked by S14 on main
`852df7d0` (14 Dec 2026). It extends S02's 10 Dec checklist on #193; every pin there still holds.

## Pins (unchanged since 10 Dec)

| Item | Value |
|---|---|
| Producer | `services/quant-engine/gefi_quant/ecl.py`, entry `gefi_quant.ecl.ecl` |
| Producer sha256 | `1beeeb12d1ea0ebafe87112d7abe4f74cfa13bda6759cb5a9c17769cf21d0820`; equals `producer.sha256` in the declaration |
| Declaration | `services/quant-engine/declarations/ecl-1.0.0.json`, sha256 `e01ce7f5e296c4c8c73e525f2f9f6f4a6a7124e94014c07c47d4d92b9abd0525` |
| Source revision | `295c857be0a6030a5491bf6b6fa45f48708545c1`, the first commit with both the declaration and the current `ecl.py` (last changed at `f2e5894b`) |
| Dependencies | `grounding`, `reference_common` (already pinned in `moduleHashes`; their only relative import is `cash`) |
| Catalogue entry | not present on main; `ecl-1_0_0` is not dispatchable today |

## Catalogue entry (proposed, for S06)

```ts
"ecl-1_0_0": {
  sourceRevision: "295c857be0a6030a5491bf6b6fa45f48708545c1",
  definitionId: "model-cecl-ifrs9-ecl-engine", module: "ecl", tag: "ecl-1.0.0",
  declarationDigest: "e01ce7f5e296c4c8c73e525f2f9f6f4a6a7124e94014c07c47d4d92b9abd0525",
  dependencies: ["grounding", "reference_common"],
},
```

and `moduleHashes.ecl = "1beeeb12d1ea0ebafe87112d7abe4f74cfa13bda6759cb5a9c17769cf21d0820"`.

## What the stored run must carry for the reader

`readEclResult` refuses a run unless all of the following hold, so the dispatch path must record them:

- **Model identity:** manifest `modelDefinitionId` and `modelVersionId` from the declaration; `engine.sha256` is the
  producer sha256 above; `engine.mediaType` is `text/x-python` (`ecl_model_identity`).
- **Declaration identity:** `parameters.configuration` is the declaration's sha256, byte length and
  `application/json` (`ecl_declaration_identity`).
- **Provenance:** result `environmentDigest`, `sourceRevision` and `configurationDigest` equal the manifest's, and
  `dataVersions` equal the manifest datasets' snapshot ids (`ecl_provenance`).
- **Framework:** the stored input's `framework` is the one selected on read; IFRS 9 and CECL are never mixed
  (`ecl_framework_mismatch`; prior allowances carry a stage under IFRS 9 and none under CECL).
- **Assurance:** the reader accepts `requestedAssurance: "none"` only.
- **Artifact:** one artifact with the ECL role, whose receipt, bytes, sha256 and envelope (run, attempt, manifest,
  version) bind to this result.

Recommended identity branch in `valuation-runs.ts` (as for runway, startup and lease-buy): require
`model: "GF-M81"`, `modelVersion: "ecl-1.0.0"`, `experimentStatus` and `assurance` as the producer reports them,
and the manifest's currency and minor digits for computed outputs. The generic check does not look at `model`,
`experimentStatus` or `assurance`.

## Outcomes of the eight public studies (`ecl-2026-12-04`), producer on main

| Study | Producer outcome | Dispatch must record |
|---|---|---|
| `reference-ifrs9-stages-bridge`, `dpd-backstop-transfer`, `downturn-weight-zero` | computed, IFRS 9, EUR | computed result + artifact |
| `cecl-straight-line-reversion`, `cecl-immediate-reversion` | computed, CECL, USD | computed result + artifact |
| `framework-crossover-rejected` | raises `INPUT_FIELDS` (`policy`) | failed attempt, typed code, no artifact |
| `scenario-weights-not-one` | raises `SCENARIO_WEIGHTS_SUM` (`scenarios`) | failed attempt, typed code, no artifact |
| `proof-required-blocked` | `computationStatus: "blocked"`, `UNSUPPORTED_CAPABILITY`, no currency or minor digits | **owner decision**, below |

Every computed output reports `sourceIdentityStatus: caller_declared_not_registry_verified`.

## Blocked proof requests: decision for the dispatcher owners

Main's `checkedOutput` rejects the blocked shape (it has no money context), and `executeValuation` then stores the
attempt as `failed` / `valuation_producer_or_artifact_validation_failed` with no artifact. Options:

1. **Keep failed.** No dispatcher change; a proof request reads as a validation failure, which misstates it.
2. **Record `blocked`.** An ECL branch accepts `{computationStatus: "blocked", code: "UNSUPPORTED_CAPABILITY"}`
   without a money context, stores no amount and no artifact, and `readEclResult` keeps refusing it as
   `ecl_computed_result_required`. `ecl-outcome-shape.test.ts` already pins the shape (no money context, no amount).

S14 recommends option 2. The choice is S06's and the owner's; nothing here applies it.

## Not decided or done here

- Approved input provenance and snapshot binding (activation prerequisite named in #935); `caller_declared` stays.
- An admitted GF-M81 bundle, a project activation and `GEFI_VALUATION_PYTHON` on the host.
- Institution-specific IFRS 9 / CECL governance. A synthetic arithmetic pass is not a policy approval.
