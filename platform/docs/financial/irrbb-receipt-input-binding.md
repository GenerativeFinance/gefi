# IRRBB retained input binding — #194

## Scope and integration boundary

The existing `/evidence/experiment` local-file consumer now reads ALM context
from the **existing shared manifest parameters**. It checks the same manifest,
configuration, plan, attempt and receipt metadata as other experiments. This is
not a second envelope, ledger, execution API or authorization decision.

This deterministic consumer-conformance check is not a quantitative evaluation,
a new holdout or an adopted GF-M82 experiment. No new price, performance,
behavioral-model error or supervisory result is scored. Dates, revision names
and consumer envelopes are synthetic fixtures. Numeric EVE/NII observations
come from the unchanged `reference-parallel-shocks` case in
`services/quant-engine/tests/reference_studies/irrbb-2026-12-04-observed.json`:
777750 USD minor EVE and 77000 USD minor one-period NII. The synthetic consumer
attempt is inconclusive under its example plan; it does not replace the primary
study outcome, establish a new authorized valuation date, or alter the admitted
six-case study or the separate 33-case NMD supplement.

## Versioned read projection

`manifest.body.parameters.irrbbReceiptContext` contains:

| Field | Meaning and check |
| --- | --- |
| `schemaVersion` | `gefi.irrbb-receipt-context.v1`, local consumer projection |
| `valuationDate` | Valid ISO calendar date; no current-date fallback |
| `currency` | Three-letter code matching `parameters.input.currency` |
| `curveSnapshotId` | Exact recorded curve revision, matched to `body.datasets[].snapshotId` |
| `curveDigest` | Same dataset binding's `snapshotDigest` |
| `behavioralPolicyRevision` | Recorded immutable revision name, included in the configuration digest |
| `behavioralPolicyDigest` | Must occur in `body.policies` |
| `behavioralPolicyProfile` | Only `supplied-periodic-runoff-beta-1.0.0` is interpretable here |

`parameters.input` holds the recorded producer input, including currency,
period frequency, supplied curve, NII horizon and balance-sheet treatment. Only
`irrbb-1_0_0` is interpreted. The projection is deliberately not a complete
producer validator. The producer/declaration retains that responsibility.

EVE describes full runoff on the recorded periodic curve grid. It does not
borrow NII's horizon. NII requires an explicitly recorded positive integer
within that grid and `run_off` or `constant_balance_sheet`. Missing, null or
out-of-grid NII stays unavailable. Unknown policy profiles/treatments withhold
both horizon interpretations. Legacy records without context stay unavailable;
no historical record is backfilled from a current registry selection.

The existing configuration and manifest digests bind **recorded** identities.
This local reader does not independently establish the calendar interpretation,
curve-file contents, policy-content/revision mapping, source rights or policy
approval. Merely constructing a self-consistent local bundle establishes none
of those facts. The actual owner service must resolve and admit the referenced
curve/policy content and retain it with an authorized run before activation.
The UI explicitly reports this boundary.

ALM metric comparison requires both contexts, supported policy interpretations,
available NII horizons, matching currencies, period frequencies and NII
horizon/treatment. A curve/date refresh may be compared as a distinct retained
record; it cannot relabel the original result. Existing generic checks for
project, model, result/attempt identity, experiment, semantics, criteria and
metric units remain in force.

## Executable checks

From the repository root (Node 24.22.3; repository-pinned pnpm 10.33.3):

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
PYTHONPATH=platform/ci python -m unittest discover -s platform/ci/tests -p test_runner.py -v
```

The web package's normal test command is unchanged. Its existing test-only
import hook handles shared-schema JSON imports and TypeScript constructor
parameter properties so the actual receipt checker is tested. Production code,
shared contracts and canonical CI files are unchanged.

Browser acceptance uses the same component on a real Next development server,
not a reimplementation of the consumer:

```sh
cd platform/apps/web
GEFI_MODE=demo pnpm exec next dev --hostname 127.0.0.1 --port 3244
# In another terminal, at the same directory:
WEB_TEST_URL=http://127.0.0.1:3244 pnpm test:irrbb-receipt-browser
```

Set `CHROMIUM_EXECUTABLE_PATH` if the installed Playwright browser requires it,
and `WEB_TEST_EVIDENCE` to choose screenshot/summary output. Tests check 1440,
1024 and 390px, old EVE/NII and identities beside a refreshed **not_run** record,
unsupported policy, unavailable NII horizon, legacy unbound state, changed-date
rejection, cleared stale state, recovery and keyboard submission.

## Owner handoffs and remaining criteria

- **S01 / execution owner:** no IRRBB execution dispatch is configured on the
  inspected main revision. Adopt/populate this read projection from independently
  resolved curve and approved/versioned policy inputs, enforce source rights,
  validate output content/units against the actual producer, and emit the shared
  retained envelope for every authorized attempt. This PR cannot establish
  durable API execution or retention by testing local files.
- **Fixed/floating replay owner:** PR #845 head
  `cd82466e148ed90d2a9034a9337083706bae1f1c` supplies independent periodic shock
  arithmetic. This slice does not repeat or adopt its experiment. Its basis
  proxy and supplied-behavior limitations remain.
- **Posting owner:** #750 head `0424b905189479d31e8118e1ab27a3a034557879`
  remains a separate posting-ledger implementation; no files or logic imported.
- **S02:** normal web collection includes the new contract cases; the focused
  browser script is a separate normal package entry. No claim of hosted browser
  execution or scheduled statistical coverage follows from local acceptance.
- **Product owner:** the receipt consumer shows recorded identities and distinct
  unsupported/unavailable states. Shared builder activation and authorized
  retained-run selection remain separate integration work.

#194 remains open. Full declaration approval, authorized dataset/curve/policy
admission and execution, per-attempt production envelopes, broader validation
where suitable permitted observations exist, and complete shared workspace
availability are not established by this bounded consumer patch. Supplied NMD
assumptions are not estimated or approved behavior; no optionality, dynamic
balance sheet, independent-index basis model or production acceptance is added.

## Recorded local result

Committed source `9e9cca11ee14d71ac1eea5f706c67f4503d2a51b` passed 334 web
checks (19 new ALM cases; zero failed/skipped), 21 CI-runner checks, type checking
and focused ESLint. Chromium 151.0.7922.34 passed the declared consumer cases at
1440/1024/390 with zero page errors. See
[evidence index](evidence/irrbb-receipt-input-binding-2026-12-08/verification.json)
for exact source/study hashes, commands, logs and screenshot identities.

Local execution used Node 24.22.3, Python 3.12.14 and the available pnpm 11.25.0
fallback with dependency auto-install disabled while reusing locked dependencies;
the repository declares pnpm 10.33.3. This records local outcomes, not a hosted
check or production/authorized-run outcome. The canonical CI command shape is
unchanged and its collection assertions passed.
