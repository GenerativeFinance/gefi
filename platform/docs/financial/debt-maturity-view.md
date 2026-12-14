# Debt maturity presentation — #160

The canonical Evaluation workspace links to `/evaluation/debt-maturities`. This read-only model-specific view uses four existing public synthetic `debt-1.0.0` input/output pairs. It does not execute debt calculations, change balance/accrual/capitalization mechanics, or activate an API model. It is a partial delivery, `Refs #160`.

## Dates, principal and concentration

An observation is either the opening input balance **before first-period draws/service**, or one actual output period end **after modeled payments**. Only these known dates are selectable. Output rows and maturity dates must match the input terms. There is no interpolation or extrapolation. Calendar dates are displayed as ISO dates without timezone conversion.

Maturity concentration uses principal in an exact maturity-date bucket divided by **all remaining principal at the same observation date and currency**. It is not the facility's commitment, original loan amount, arrears, or a complete credit-exposure metric. Whole USD minor units become two-decimal USD amounts; no FX or cross-currency aggregation is introduced. Fractions remain exact; displayed percentages use half-even rounding to two decimals. Rounded shares may not total100%.

The selected review window is `(observation, end]`. Its end is included, while remaining balances due on/before the observation are explicitly due/overdue. Later maturities retain a separate beyond-window bucket and stay in the denominator. Choosing a longer maturity-review window adds no future cash/interest schedule. This window is distinct from the producer's exclusive accrual-period end, at which service posts.

A settled/zero-principal date remains visible with no concentration denominator. It is not shown as0% risk or as a covenant pass. Undrawn commitment is excluded from principal exposure. Unpaid mandatory service and funding shortfalls are shown separately; unpaid service can include principal already in the balance and must not be added again.

## Known-output cases and independent checks

The fixed extraction/display plan was committed at `1d6f118715d2cd35ae3293b29c9f0b898b3cced4` before new execution. This is conformance over known outputs, not a new quantitative holdout, forecast or utility score. `evaluation/debt_maturity_view.py` only extracts existing inputs and observations with source hashes. Tests separately replay the unchanged owner producer.

All following amounts are **USD integer minor units**:

| Existing case | Opening / closing principal | Date-specific observation |
| --- | --- | --- |
| Registered two-facility reference |400000 /393993 | After payments2026-02-01: revolver50000 at2028-01-01, senior343993 at2030-01-01. Largest share343993/393993 =87.31% rounded. Opening largest share360000/400000 =90%. |
| Balloon repayment at boundary |1000 /0 | Maturity2026-02-01 equals posting date. Mandatory due1000, paid1000. Opening concentration100%; afterward not applicable. |
| Undrawn and fixed fees |0 /0 | Undrawn capacity1000 is not principal; modeled fees110 still exist. No zero-debt claim about all obligations. |
| Mandatory-priority shortfall |2000 /1500 | Remaining senior600/junior900, both due2030-01-01. Unpaid mandatory service/funding gap300 retained separately. Covenant definitions unavailable. |

At the reference closing observation, window end2028-01-01 includes50000 and retains343993 outside. End2026-12-31 retains all393993 outside. The total and largest-date fraction do not change when the window narrows. These are principal balances **at the observation**, not predictions of balances at future maturity after hypothetical amortization.

## #802/version boundaries and artifact identity

Merged #802 head `6cc6bf55fb2ca36cab2c4246aa307489df9a3b2a` preserves the original hosted GF-M48 v1 admission bundle. The view links to its pinned fixture, manifest and receipt as **separate registered catalogue evidence**, not project authorization or admission of every displayed unit fixture. The original passed population is seven cases/17executions/25checks. Its aggregate metrics are not re-labeled as this selected snapshot's metrics. Balloon/undrawn/shortfall unit cases remain identifiable by their separate source artifact and exact input/output digests.

The public extraction archive includes all four cases, original source revisions/hashes and producer hash. Full archive pin verification precedes schema decode; dates, facility identity and output bucket totals are also checked. Unknown/duplicate selections, unrecorded observations, invalid dates/windows and substituted artifacts withhold amounts, charts and download. The download contains all named cases; selected case/observation and inner hashes identify the exact display. It is not a tenant receipt or private-run fallback.

`debt-construction-capitalization-1.0.0` from #692 is a separate identity; it is not coerced into debt-1.0.0. #802's existing readback/substitution tests are unchanged. There is no new registry declaration, shared schema, ledger or CI lane.

## Reproduction

```sh
python platform/evaluation/debt_maturity_view.py --output /tmp/debt-maturity-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_debt_maturity_view.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/services/quant-engine/tests -p 'test_debt*.py' -v
GEFI_PYTHON=/absolute/path/to/python node --import ./platform/apps/api/node_modules/tsx/dist/loader.mjs --test platform/ci/tests/gfm-admission-bundle.test.mts platform/ci/tests/model-declarations.test.mts
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
# Separate local server, after confirming port is unoccupied:
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --hostname 127.0.0.1 --port 45681
WEB_TEST_URL=http://127.0.0.1:45681 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/debt-maturity-browser-check.mjs
```

The standard web and evaluation test patterns already collect the new tests. Exact tested commits, commands, counts, tool versions, initial failures and1440/1024/390 screenshots are indexed in `evidence/debt-maturity-view-2026-12-08/verification.json`. Native select/date-popup and screen-reader behavior remain distinct from automated option selection and keyboard form/disclosure/table checks. No deployed authenticated journey is claimed.

## Original criteria and owner handoff

| #160 acceptance criterion | Observed scope / exact remaining gate |
| --- | --- |
| Version/schema/units/horizon/missing values | Existing #802 v1 contracts/readback preserved; known-output view restricts supported version/currency/dates and null concentration. Reviewed production registry input/output declarations and lender-specific definitions remain owner work. |
| Authorized runs/provenance | Public sources/producer/inner bytes and original admission identities inspected. S01 owns permitted snapshots, model activation and durable project/configuration/environment/attempt/receipt authority. Current main allowlist has no debt execution entry. |
| Meaningful GF-M48 checks | Original registered25/25 seven-case study/17executions retained; existing debt/construction and v1 substitutions plus additive display checks collected normally. Passing arithmetic is not predictive or financing utility. |
| Every attempt/result/retained retries | Existing catalogue bundle is separate from project runs. Owner needs authorized per-attempt result envelope, retry history and actual failure-state binding. This static known-output extraction is not a new admitted attempt. |
| CI invariants/statistical tier | Standard local suites execute the focused tests. Hosted required-check results must be read separately. No statistical dataset or uncertainty estimate is invented. |
| Shared UI/availability | Canonical model-specific maturity strip/tables, explicit unavailable operational state and invalid-selection recovery. Authorized tenant result adapter/activation and deployed/assistive-technology acceptance remain open. |

S01: supply the admitted, authorized debt-version input/output receipt with exact currency, period grid and facility identities. S03: use one observation's principal for every date bucket/denominator, preserve later liabilities and balloon posting dates, and never substitute a public reference for an unavailable private run. Numerical and construction owners retain their mechanics/version contracts. Issue #160 stays open.
