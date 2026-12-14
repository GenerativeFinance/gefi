# Infrastructure maintenance and terminal obligations — #155

Route: `/evaluation/infrastructure-reference`, reached from Evaluation in the
existing workspace. This is an exact-byte-checked public synthetic reference,
not an activated/authorized project run. It adds no tariff, financing, covenant,
producer, generic scenario, shared contract, database or ledger changes.

## What is actually recognized

`infrastructure-1.0.0` accepts period maintenance cash and one handback amount.
It adds handback **once** to maintenance in the period ending at the effective
concession/termination boundary. This establishes inclusion in a modeled cash
period, not an accounting accrual, a legal provision or evidence of payment.
No work-order date, invoice date, legal obligation revision or separate
restoration liability is present. Missing legal/accounting timing is unavailable.

The operating timeline is generated before financing runs. Its rows can survive
a financial default stop, so timeline presence alone is not a financial cash
observation. The view joins exact source dates to the financial prefix and keeps:

| Case | Independent expected observation / actual result |
| --- | --- |
| Original reference | Maintenance0/0/0; handback10 only at2028-12-31; all3 periods processed. Complete original output matches the frozen receipt. |
| Major maintenance | Maintenance30 at2028-01-01, handback10 at2028-12-31; all3 processed. Separate input columns prevent double counting or relabeling maintenance as terminal cost. |
| Early termination | Original end2028-12-31 stays visible, effective end2028-01-01 posts handback10 with compensation40. Later source maintenance7 remains inspectable but outside horizon; no financial observation or composed cash amount is fabricated. |
| Default before handback | Maintenance100 stops financial processing after period2. Final maintenance7+handback10=17 is scheduled only; included financial amount is null/unavailable, never zero or paid. |
| Zero final-year use | Handback10 remains in the final processed period despite zero final revenue; original blocked terminal-debt outcome is retained, with no payment inference. |

Every amount is **USD minor units**, minorDigits2; 10 means0.10USD. A date at the
exclusive effective end is outside a period-start query, while terminal cash at
that same boundary belongs to the preceding included period. Before-origin and
after-horizon queries are explicit; they do not return zero costs or coverage.
Source paths are relative to the selected case in the downloaded artifact.

## Identity and historical evidence

Model source main: `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
The original `infrastructure-2026-12-04-observed.json` SHA256 stays
`5ab348bcee39f5b8accc0e3437dec550b1f190029214d633aef0a6c4c78fcfa0`.
It reports its original reference-check outcome and per-execution `not_run`;
this does not replace the separately passed registered GF-M43 experiment.

The original reference plus4 new public development cases, full inputs/outputs,
original receipt identity, exact numerical/exporter/plan source digests and
Python identity are retained in
[the browser artifact](../../apps/web/public/infrastructure-lifecycle-reference.json).
SHA256 `50269b555d16147443076724ccbd20d1f993cddbce8aa69c964d54158b65b5f7`.
The web build pins that digest before parsing/display; retries cannot expose
partial or foreign bytes. Changing cases changes assumptions/status/table/source
paths together. This is repository integrity, not a signed/shared tenant receipt.

#809 was reviewed at `aa2585a8d15020d92c93a51f7e8de44281226db3`.
Its6 readback tests replay unchanged against this checkout. #717 tariff adapter
is merged; its timing, complete worked artifact, producer version and original
study remain untouched. The new conformance plan was committed first at
`26ba8d19` before any new case execution. No empirical holdout is scored.

## Reproduction

From repository root, with Python3.12 and Node24:

```sh
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_infrastructure_lifecycle_reference.py -v
python platform/evaluation/infrastructure_lifecycle_reference.py --output /tmp/lifecycle-replay.json
# Deliberate regeneration of public fixture plus the checked web identity:
python platform/evaluation/infrastructure_lifecycle_reference.py --web-assets
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_gfm_s03_project.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_infrastructure test_infrastructure_indexed_tariffs test_m43_tariff_escalation test_project_finance -v
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --port 3248
WEB_TEST_URL=http://127.0.0.1:3248 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/infrastructure-lifecycle-browser-check.mjs
```

Exact raw bytes may vary with Python environment identity; retained numerical
cases/source fingerprints are independently compared in the collected tests.
Seven new Python tests and7 new web tests cover fixed scope decisions and source
binding. Existing CI globs collect both without a new CI lane. Browser checks
cover Evaluation navigation, all5 cases (18 switches across3 widths), receipt
identity, missing503, altered bytes, retry and rapid selection. Keyboard Tab to
table, mobile horizontal scroll and Enter on disclosure pass. Native select-popup
arrow selection was not verified in macOS headless Chrome and remains an explicit
manual browser check. This is local demo/browser evidence; hosted/deployed
revision acceptance and authenticated runtime are separate.

## Original acceptance and owner gates

| #155 requirement | This slice / exact remaining gate |
| --- | --- |
| Versioned schemas/units/horizon/limitations | Current producer identity, supplied obligations and date limits shown; reviewed canonical declaration, legal and accounting timing policies remain. |
| Authorized versioned runs and artifacts | Exact public source/bytes/case binding only. GF-M43 activation and durable authorized run/receipt ports remain unavailable. |
| Meaningful collected GF-M43 checks | Original evidence and results retained; new7+7 conformance checks use normal collectors. No predictive/empirical score. |
| Shared attempts/results/retry | Original record preserved and browser retrieval recovery tested; no new shared attempt/admission or production receipt claimed. |
| CI and broader validation | Normal tests/typecheck/lint run; hosted results reported separately. Permitted realized concessions, maintenance and point-in-time tariff evidence still required for empirical work. |
| Shared UI availability/failures | Existing workspace has scoped reference view and explicit unavailable runtime; real authorized execution/review/export and failure-state integration remain. |

S01 owns declaration/activation and durable permission/result operations. S03 may
consume the bounded reference view, but it must not become the tenant result
fallback. Financial readback/covenant/debt checks stay with #809; indexed tariff
rules stay with #717/current tariff owner. #155 remains open.

## Executed evidence

At source `64440b76df7a1b7ec23b2e3c5e05113d82db32b5`: all322 web tests
(including7 new),7 new Python methods,5 registered project-group methods,
16 unchanged producer methods and6 exact-#809 compatibility methods passed;
zero failed/skipped. Typecheck passed; lint passed with one existing unused
variable warning in `state-contrast-browser-check.mjs`. Exact artifact replay
matched retained bytes on Python3.12.14. Browser checks passed1440/1024/390,
zero page overflow/errors, exact receipt identity, all case switches and503/
integrity/retry paths. Screenshots, commands/counts and logs are in the
[verification index](evidence/infrastructure-lifecycle-2026-12-08/verification.json).
Node24.22.3/Next15.5.29 and available pnpm11.25.0 fallback were used; repository
pnpm10.33.3 remains declared. Dependency reuse disabled automatic install only.
## Run-metadata continuation

The [run-metadata handoff](infrastructure-run-metadata.md) adds a separate
metadata-only reader for the existing indexed adapter. It pins supplied
concession/publication facts to the selected configuration and receipt, rejects
later-source relabelling and declares approved source/asset-life context
unavailable. The lifecycle view, amounts, tariffs and maintenance below remain
unchanged; its earlier browser/evaluation evidence is preserved.
