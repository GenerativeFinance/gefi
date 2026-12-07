# GF-M39 fund lifecycle and shared execution candidate

Refs #151. Producer `fund-cash-model-1.0.0`, registry version
`fund-cash-model-1_0_0`, definition `model-fund-cash-flow-modeler`.
Python implementation/declaration revision: `4f27edb9e62217e1da863e4cee863781291083be`.
The new producer composes the accepted allocation, timing and dated-return kernels.
Existing producer versions, textual seeds and historical results are unchanged.

## Financial contract

The closed [declaration](declarations/fund-cash-model-1.0.0.json) and complete
[worked example](declarations/fund-cash-model-1.0.0-example.json) specify:

- A zero-opening fund, explicit original LP commitments, ordinary/recall calls,
  fulfillment assumptions, expenses and portfolio/LP distribution schedules.
  Calls use the preserved remaining-uncalled-commitment allocation policy;
  distributions use original commitment proportions. Defaults are not silently
  reassigned to other LPs. These assumptions require LPA review before use.
- Initial and follow-on investments with unique identities and source company.
  A follow-on cannot precede its initial investment, including shifted scenarios.
  `recycledMinor` is a subset of the investment, not another cash outflow or call.
- Explicit period fees OR original-commitment × annual PPM × actual days / 365.
  Exact rational fees are posted half-even per period. Post-investment NAV/cost
  bases are not inferred. Expenses are separate supplied cash outflows.
- Recycling requires specified retained realizations, capacity and deadline under
  the accepted kernel. The extra unrestricted liquidity requirement is additional
  to the recycling reserve. A shortfall/negative cash balance remains visible.
- Single fund currency, explicit minor digits and signed64 monetary strings.
  Posting dates are inside each half-open reporting period. All cash in that
  period is assumed netted on that date for returns. Liquidity is measured at
  period close; intraperiod solvency and notice timing are not established.
- Baseline NAV = portfolio marks + other assets + closing fund cash − additional
  accrued liabilities − accrued carry. Those terminal adjustments must not already
  be included in cash. Negative NAV is preserved; assigning it as an LP liability
  requires a contract not supplied here, so net residual multiples/IRR are unavailable.

Gross returns use portfolio investment/receipt cash before fund costs; LP-net
returns use actual paid calls, LP distributions and the explicit NAV bridge.
These are different bases, not interchangeable gross/net IRRs. DPI, RVPI and
TVPI/MOIC are exact rational multiples. Zero paid-in is undefined, never infinity.
Dated IRR reuses ACT/365F, 70-digit Decimal bisection with absolute rate tolerance
`1e-12` and NPV tolerance `1e-8` minor units. Multiple sign changes return
`nonconventional_cashflows_require_all_root_method`; neither the 10% nor 20% root
of the authored `−100,+230,−132` case is arbitrarily selected.

In the authored USD/2-digit worked case, commitment is 100000 minor units. An LP
pays 10500, the fund invests 10000 and pays a 500 fee. A year later the portfolio
returns 12000, another 500 fee is paid and the LP receives 11500. Ending cash/NAV
are zero; original unfunded commitment is 89500. Gross MOIC is `6/5` and IRR is
20%; net TVPI is `23/21` and IRR is `2/21` (about 9.5238095%). Additional reserve
100 creates a 100 funding gap without changing those dated cash returns.

Generated scenarios explicitly select `seeded_timing` and provide delay weights.
Canonical text seeds preserve all bits through `9223372036854775807`. Calls and
purchase bundles move together; exit/distribution bundles move together; fees
and operating expenses remain on their declared schedule. Beyond-term amounts
are counted. Infeasible paths remain in the population and are excluded only from
feasible liquidity dispersion. Call-date frequencies count all draws and report
feasible counts separately. Scenario returns are unavailable because baseline
terminal marks have no binding to shifted exits. The one-period late-exit example
has four assumed paths, each with a 500 minor-unit gap/negative ending cash.
These are assumption scenarios, not calibrated probabilities or predictive intervals.

Unpaid calls include unpaid recalls; **original unfunded commitment excludes
recalls**. Do not equate original unfunded to uncalled-original plus *all* unpaid
calls when recalls default. The API's independent BigInt readback tracks ordinary
and recall fulfillment separately and tests that distinction.

## Independent evidence and history

Original #703 report remains SHA-256
`d66928597599e4cfb0553e0f49509c2e489643ff5478463c0937dabf720b7742`:
22 synthetic cases,129 hand checks,99 reconciliation checks,25 timing draws,
19 feasible. Its producer attribution is unchanged.

New protocol [fund lifecycle v1](../../evaluation/protocols/gfm39-fund-lifecycle-conformance.json)
was committed at `66614395` before source/reference commit `4f27edb9` and retained
measurement. This is development-visible numerical conformance, **not a blinded
holdout or empirical performance study**. Attempt1 passed24 authored cases and876
checks:416 financial references,204 return references,144 invariants,49 replay/
immutability checks and63 missing-state checks; all five mismatch counts are zero.
Four seeded late-exit paths are retained. The eight development unit methods also
cover leap days, rounding ties, recycled follow-ons, ambiguous IRR and refusals.
References use independent Python Fraction/80-digit Decimal equations; no Excel or
LibreOffice execution is claimed. Forecast error remains unavailable without
permitted, matched realized fund/LP observations.

Complete inputs, expected/observed values, commands, source/formula/protocol/
environment hashes and measured resources are in
[the full report](../../evaluation/results/gfm39-fund-lifecycle/attempt-1/report.json),
SHA-256 `ad971c6c6b5e6b4238fa480e3c6ddd7beb9a8cdf292351dff8e267adb5ac1007`.
The top-level `final-attempt-1.json` is a byte-identical discovery copy of that
same attempt, not another run. Its contract mapping recomputes the same outcome.
Existing `discoverRegisteredStudies` finds both GF-M39 studies without shared CI
changes; its `not_admitted` label means discovery alone grants no authority.

The shared ManifestRepository/EvidenceRepository exporter/verifier materializes
the retained attempt and its actual times from the precommitted protocol. That
materialization occurs **after measurement** and is labeled accordingly; it does
not claim protected-holdout admission. Project adoption and activation are separate
authorized actions. The closed primary financial-tier registered set was not changed.
S02 must review any promotion into that primary set/scheduled publication.

The initial571402-byte bundle was refused with413 `admission_bundle_too_large`.
It remains as `admission-bundle-oversize.json`, a superseded packaging representation
of the same measured attempt, never adopted. The corrected292094-byte bundle
retains every complete case/input/output; its report references the full876-check
audit by digest rather than duplicating verbose checks inside the512KiB request.
The accepted report projection SHA is
`b23b919686b77dfbb14f46ed72ffad5ce02cac011d173b2e331e4cdc3f7d1a45`.

## Operational path and acceptance matrix

The existing catalogue execution path now allowlists this exact version. It checks
the declaration, complete14-file Python closure, pinned interpreter, current project
activation, saved model revision and current grants. Closed input/output validation
and original configuration digest precede artifact admission. Exact BigInt cash,
LP, recycling and NAV readbacks contribute four additional shared criteria/metrics
(`violations`, threshold0) alongside `artifact_valid`. Money magnitudes stay strings.
An unfunded plan can pass calculation validity; that does not approve its financing.

No new registry, datastore or admission authority is introduced. Real PostgreSQL
tests adopt actual evidence, append the existing registry version, activate through
the existing owner interface, execute real Python, verify bytes/receipt after a
separate repository reopen, preserve failed/blocked attempts, race identical requests,
refuse changed idempotent requests, deny reader execution, recheck artifact rights,
and refuse superseded/revoked activations. Manifests retain inline assumptions and
the saved plan snapshot. `datasets: []` is accurate: this profile consumes no
external dataset; it grants no raw-dataset rights.

| Original criterion | Candidate evidence | Remaining acceptance |
|---|---|---|
| Versioned contract/units/policy | Closed declaration, full worked case and source pins | Owner review of supplied contractual assumptions |
| Authorized runs/provenance/artifacts | Actual PostgreSQL adoption/activation/run/receipt, immutable inline input and plan snapshot | Production operator's exact-version configuration and browser credential transport |
| Distinct GF-M39 checks | Preserved allocation/stress/dispersion tests; new independent references and runtime readbacks | Hosted collection/check readback |
| Shared attempt envelopes | Actual conformance bundle plus failed/blocked/passed run records and financial observations | S02 review for primary-tier promotion; no retrospective holdout claim |
| Numerical CI/broader tier | Existing fail-on-empty quant collection discovers tests; declared/measured worker bounds | No new statistical study is represented; realized forecast evaluation requires permitted observations |
| Shared UI/evidence | Existing `/workspace/models` exact-version entry, assumptions, pacing, cash table, scenarios, receipt download and history warning | Genuine browser sign-in remains S01's interface; final preview/browser gates recorded separately |

The UI never changes model admission/activation permissions. Its local browser
fixture injects a public synthetic identity **only on loopback**, with a visible
fixture banner, and uses real PostgreSQL/owner API/Python. It is not production SSO.
Network recovery retries reuse the same request identity for the same submission;
edited assumptions create a new request. Project/version changes unmount the runner,
abort reads/downloads and ignore delayed responses. Downloads recheck current access,
byte digest, model/run/attempt/manifest identity and financial assumptions.

## Verification and reproduction

From repository root, using Python3.11+ with jsonschema:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_fund_cash test_fund_cash_scenarios test_fund_cash_stress test_fund_cash_dispersion test_fund_performance test_sparse_dated_returns test_fund_cash_model -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python platform/services/quant-engine/tests/run_fund_lifecycle_reference.py /tmp/new-fund-reference-attempt
```

The reference runner refuses changed/uncommitted reference source or an existing
output directory. It does not overwrite attempt1 or run a statistical final holdout.
Observed focused result:57/57 methods. Full pre-integration quant:1471 collected,
1466 passed,5 existing macOS archive failures; all five reproduce on clean current
main `048be1cf` in the retained baseline log. No tests were weakened.

From `platform/apps/api`:

```sh
node --import tsx ../../services/quant-engine/tests/export_fund_lifecycle_evidence.mts
TEST_FUND_PYTHON=/absolute/path/to/python node --import tsx scripts/measure-fund-bounds.mts
```

Both evidence writers refuse overwrite. Existing exports are inspected with
`node --import tsx ../../ci/gfm-admission-bundle.mts <bundle.json>`.
For a fresh disposable PostgreSQL database, from `platform/packages/db`:

```sh
TEST_FUND_DATABASE_URL=postgres://USER@127.0.0.1:PORT/NEW_DB TEST_FUND_PYTHON=/absolute/path/to/python node_modules/.bin/vitest run tests/fund-cash-runs.test.ts
```

Do not target a production or populated database: the fixture creates synthetic
organizations/grants/snapshots. The test's optional `TEST_FUND_EXAMPLES_DIR` retains
request/response JSON. Ordinary CI without that database verifies the retained
bundle and explicitly does not claim a new PostgreSQL execution.

Measured exact worker profiles `(periods,LPs,draws)`:
`(120,16,12)`737ms/1808197output bytes; `(46,43,32)`1150ms/1733510bytes;
`(20,100,32)`815ms/1095264bytes. Input/output hashes and full inputs are retained
under `evaluation/results/gfm39-fund-lifecycle/bounds`. These observed profiles
fit the5s proxy. Worker enforcement remains10s wall/4MiB stdout, model3.5MB output;
CPU/RSS limits are declared, not OS isolation guarantees.

Browser and final build/check observations live in the adjacent `browser` and
`verification` directories. Use `Refs #151` until the remaining acceptance gates
are actually satisfied. No issue closure or production release is asserted here.

## Final local browser and integration readback

PR [#775](https://github.com/GenerativeFinance/gefi/pull/775) preserves the complete
candidate; it has not been merged. The web code at
`c0804093de1eaae594aff50646b783f4192b0781` adds the required inspectable LP allocation,
separate portfolio/LP net cash columns, pacing and sampled call-date populations.
The final production Next/Pages build and dry-run passed. All312 ordinary web tests,
typecheck and focused lint pass. The API suite passes142 tests with one existing
local database-dependent skip; the distinct real PostgreSQL fund case passes.

Normal Chrome UI success and invalid-JSON recovery passed1440/1024/390 on that
production build. Keyboard Enter submits and opens the LP/timing disclosures;
ArrowRight actually scrolls the focused LP table by40px. Page scroll widths equal
the respective viewports. Recovery focuses the status; successful runs focus
`fund-result-heading`. LP-A's10500 paid/11500 distributed/89500 remaining original
commitment and the separate gross/net cash dates are visible. Four late-exit draws
show500 gap,−500 ending cash and unavailable scenario returns; the call-date table
shows count4,feasible4,frequency1/1 with the all-draw denominator explained.

[Complete browser observations](../../evaluation/results/gfm39-fund-lifecycle/browser/complete-browser-checks.json)
and three `fund-complete-*.jpg` screenshots retain the evidence. The read-only
`tests/retain_fund_browser_records.py` retrieves those displayed identities through
the existing authorized API, verifies their five actual observations and receipt
bytes, and preserves complete attempt/evidence/receipt/artifact responses under
`browser/retained-c080`. The three scenario artifacts are17245bytes each. The
earlier deterministic download is7659bytes and its final displayed SHA is
`e35a3ad6ab7f96c6d68352624c7b47ebe96e0b933d487042189c19baa30ae560`.
Earlier observations/downloads are retained separately, never relabeled as this
later UI execution. Repeated deliberate runs have distinct run/attempt IDs;
unconfirmed same-input requests alone reuse their idempotency key.

The additional **live browser** grant-loss case passed after the user explicitly
approved the exact disposable fixture scope. Removing only `models:read` from
owner`e1510000-0000-4000-8000-000000000002`, project`fund151-fixture`, organization
`e1510000-0000-4000-8000-000000000001`, database`gefi_s03_fund151_browser` on
localhost:4689 produced actual403`artifact_use_denied`. The UI removed both the
financial result and download button and focused the access alert. The permission
was restored, preserving all other grants; Check access again and a new normal-UI
run succeeded, with focus on`fund-result-heading`. Recovered run
`ce1389bdf8d56c0f836c249dd4ba3034193970768280de5bf388fb50ede04142` is a distinct
retained attempt. Complete observations and screenshots are in `access-loss*` and
`access-restored*`. The initial automatic-review refusal preceded the explicit
user approval; no workaround or production permission change occurred. The fixture
now has its original seven permissions. Production browser sign-in remains a
separate S01 integration gate; the loopback identity gateway does not establish it.

The editor also explicitly distinguishes the selected **workspace model revision**
from the run's inline assumptions. It neither loads assumptions from nor saves
edits into that revision. Both the context snapshot and the exact submitted
assumptions remain bound in the run manifest.

Historical hosted revision`b21a853c` passed all five non-skipped GitHub workflows,
including Required in [run47920201005](https://github.com/GenerativeFinance/gefi/actions/runs/47920201005).
Actual counted quant groups are1384+76+20=1480, all passed with zero skips;
API142 and web311 passed there. That hosted run predates the final allocation view,
whose local count is312, so its result is not attributed to a later commit.
The Cloudflare connector confirms preview deployment
`e1eaea31-6e34-4796-bb81-c88321b87132` is bound to head`b21a853c` and still **queued**,
not a failed UI/build or an available preview. Final-head hosted checks/preview
must be read back separately; no CI/protection or deployment configuration changed.

## Adjacent readiness disposition

Read the latest #144/#145 issues, comments, #57 ownership and existing PRs. S05
already delivered #697's`startup-1.0.0`/`vc-valuation-1.0.0` declarations and original
passed worked studies, plus #707's separate startup unit economics. Fifteen existing
startup/VC/unit-economics methods pass in the retained read-only readiness log.
No producer or experiment is duplicated or retuned.

Their remaining generic execution and dataset path overlaps S01's active
#736/#734 claims. In particular, the startup declaration's actual callable is
`gefi_quant.startup.startup_model`, which must not be dispatched by assuming that
the function name equals the module name. This readiness fact and #775's narrow
fund adapter/readback changes were handed to S01 on #736. No competing worker,
new registry or second UI implementation was started for those owned dependencies.
