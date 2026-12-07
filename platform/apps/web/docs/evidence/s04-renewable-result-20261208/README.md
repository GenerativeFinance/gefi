# GF-M44 renewable result view

Refs #156. Route: **`/models/renewable-project-modeler/results`**, linked from
the existing GF-M44 model definition. This is the existing workspace and design
system, with a model-specific recorded-result reader. No producer, API activation,
shared schema, original study/receipt or unrelated component is changed.

## Versions and source identity

- Base main: `b113e112f9c5d9035c8d3ecccd53e76db790dbc1`.
- Tested UI/build/browser source: `3fc9eeb0fd021be223a5f233bdd0586db1df9102`.
- Six `renewable-1.1.0` display records replay the **exact accepted #548 inputs**:
  construction paid/unpaid, operation on time, and 0%/25%/100% supplied negative-price
  curtailment. The accepted test file and producer match their original bytes.
  These are public worked fixtures, not newly admitted project runs or a new
  empirical experiment.
- Separate #706 is verified **merged**, merge `dafbbe0c`. Its
  `renewable-ppa-project-1.0.0` full-hedge and negative-price-suspension records are
  copied from the unchanged receipt, SHA-256
  `f3bd35367d460440bed688dcefa65e6f429d904d3ffab5a941ecf67dd9d2f1f2`.
  Receipt publication revision `c87e591889e6e1a9805178cbcc586143b21643bb` is kept
  distinct from its recorded execution source `ba1475b3f5f74a48e0df603ab48bd5c244bae712`.
  The latter predates the receipt file, so it is not used as a broken file link.
- [Display manifest](../../../../src/lib/m8/renewable-result-manifest.json) pins
  every artifact, producer, accepted input source, declaration and supplemental
  receipt. Manifest SHA-256:
  `1cb58955a6b8b72128930f1bdd18cb0b87463de7006de0030231bdd971b0af3b`.
  [Validation identities, exact commands, hashes and retained failures](validation.json).

The original registered GF-M44 numerical experiment and renewable-1.0.0 reference
stay attributable to their original population. Its arithmetic outcome is not
transferred to these version-specific worked outputs. The displayed outputs
retain their recorded `experimentStatus:not_run`.

## What the reader presents

The URL selects a case and version together. Before rendering, the reader checks
the complete artifact byte digest, source/case/version identity, money context,
input and output period identity, the financing prefix and outer terminal/default
status, the physical/curtailment identity and the signed PPA cash bridge. It clears
old values during a read, aborts obsolete requests and ignores delayed replies.
Unknown/cross-version/duplicate selectors refuse values. A `run=` URL explicitly
reports unavailable authorized execution; it never substitutes fixture values.

Money uses exact signed integer minor units with the recorded currency precision,
including values above JavaScript's safe integer range. Energy is exact rational
MWh. Nonterminating quantities and coverage ratios retain exact fractions rather
than being silently rounded. No exchange rate is applied.

- **Generation / curtailment:** `renewable-1.1.0` generation is recorded. Its
  curtailed MWh are explicitly labeled as derived from the bound capacity,
  active hours, outage, capacity factor, degradation and supplied curtailment.
  The PPA version lacks curtailment input, so it shows unavailable, not zero.
- **Merchant / contracted cash:** renewable-1.1.0 returns a signed blended
  settlement, so separate components are labeled not reported. The separate
  PPA version supplies exact market, contract and merchant-residual components,
  alongside the posted rounded settlement. They are never substituted across
  versions.
- **Financing:** reported interest/fees due, paid and unpaid, CFADS, due debt
  service, closing cash, covenant state and funding shortfall are visible by
  period. The summary uses the **largest reported** shortfall rather than
  summing possible repeated exposures.
- **Coverage / stops:** missing operating coverage is unavailable; a reported
  construction DSCR of zero remains zero and is labeled not tested construction.
  The outer default stop governs the view. Physical rows beyond the financing
  prefix are labeled physical-only; later cash/returns are not fabricated.

## Tested financial states

| Selected state | Actual displayed values / behavior |
| --- | --- |
| Negative merchant price, 25% supplied curtailment | 18 MWh generated, 6 MWh derived curtailed; signed settlement **−0.90 USD**, payment **0.90 USD**, CFADS **−0.90 USD**. Separate merchant/contract cash unavailable in this version. |
| Full supplied curtailment | **0 MWh** generation, **24 MWh** derived curtailed, **0.00 USD** settlement; zero is kept distinct from missing. |
| Paid construction interest | 12 USD minor units = **0.12 USD** due and paid; unpaid **0.00 USD**; first construction closing cash **0.08 USD**. |
| Unpaid construction interest / unresolved default terms | Outer **blocked_default_terms_required**; interest due **0.12 USD**, paid **0.00 USD**, unpaid **0.12 USD**, funding shortfall **0.12 USD**. Only one financing period; later physical row explicitly has no financing result. |
| Missing operating coverage | `minimumOperationDscr:null` stays **Unavailable**; no zero or success ratio is inferred. |
| Separate PPA full hedge | Market **−1.50 USD**, contract **6.70 USD**, posted settlement **5.20 USD**, CFADS **5.00 USD**, DSCR **5×**. |
| Separate PPA negative-price suspension | Market **−1.50 USD**, contract **−0.50 USD**, settlement **−2.00 USD**, CFADS **−2.20 USD**, minimum operating DSCR **−2.2×**; covenant breach remains visible. |

These tiny public examples are accepted arithmetic fixtures, not credible project
budgets, calibrated forecasts, approved contractual interpretations or investment
recommendations. Curtailment was supplied; no optimal dispatch is claimed.

## Executed checks

- **324/324 web tests**, zero skipped, including **13 new result-contract methods**.
  Refusals cover substituted bytes, source/version/currency/period swaps,
  incomplete finance presented as computed, lost default status, changed energy,
  wrong PPA cash admission, network failure, oversized data and aborted reads.
- **5/5 Python methods**, zero skipped: three unchanged #548 accepted methods
  plus two display-output/schema/receipt checks. All **eight complete outputs**
  replay through the unchanged producers; the two PPA copies equal the original
  receipt, including original inputs and execution identity.
- Typecheck and production build passed, including Next's type validation.
  Focused ESLint has zero warnings/errors. Full web lint has zero errors and one
  existing unused `dashes` warning in `scripts/state-contrast-browser-check.mjs:109`.
- [Browser record](browser-results.json): pinned **Chromium headless shell
  159.0.8154.6**, Playwright 1.63.0, production build, loopback, `GEFI_MODE=demo`.
  All eight cases at **1440/1024/390**: 24 case/layout observations, three journey
  summaries, one grouped recovery/refusal journey; zero page errors. No document
  horizontal overflow; the quantity table owns its horizontal scroll region.
- Browser journeys cover model-definition navigation, same-case reselection,
  reload/Back, real Enter activation of Previous/Next case buttons with result
  focus recovery, focusable energy table, exact source disclosure, 503/retry,
  substituted bytes/retry, delayed old response isolation, unknown/cross-version/
  duplicate selection refusal, unresolved-run refusal and explicit fixture recovery.
- Nine final screenshots are hashed in the browser record: negative-price,
  blocked-construction and PPA cash states at all three widths. Desktop/mobile
  captures were visually inspected against the incumbent design. The design
  detector found no deterministic issues; this is not a full accessibility audit.

### Retained failures and validation limits

- At `37c79e4f`, selecting the already active default case stalled at loading:
  key identity was unchanged after invalidating the read. [Actual reproduction](same-case-initial-failure.json)
  and [capture](same-case-initial-failure.jpg) are retained. Fixed at `2dc65702`;
  same-case reselection is exercised in every final layout journey.
- Native option-popup ArrowDown/Enter selection did not commit even in a bare
  HTML select on this headless host, with both external Chrome and pinned
  Chromium. [Host probe](native-select-host-probe.json) is retained. **That native
  popup-keyboard path remains unverified**; it is not counted as passed. The real
  Previous/Next button path passes Enter activation and accesses the same cases.
- The first sandboxed build could not resolve `fonts.googleapis.com`. The existing
  font setup was not changed; the final production build passed with authorized
  network access. Browser and build logs do not establish deployed Pages behavior.

## Replay commands and owner handoff

From repository root, Python 3.12 with existing locked evaluation dependencies:

```sh
PYTHONPATH=platform/evaluation/tests:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest -v test_renewable_result_view test_m44_renewable_acceptance
```

With locked platform Node dependencies and matching Playwright Chromium installed:

```sh
cd platform/apps/web
npm test
npm run typecheck
GEFI_MODE=demo npm run build
GEFI_MODE=demo npm run start -- --hostname 127.0.0.1 --port 33156
# In another shell at the same directory:
WEB_TEST_URL=http://127.0.0.1:33156 WEB_TEST_EVIDENCE=/tmp/gefi-renewable-review node scripts/renewable-result-browser-check.mjs
```

The source-only materializer is `scripts/build-renewable-reference.py`; rerunning
it deliberately produces new provenance/artifact identities. Do not claim newly
materialized values are the original receipt. Use the replay tests for immutable
verification.

**#156 remains open.** S01 still owns authorized project/version/dataset/attempt/
receipt binding and current model activation; this view cannot consume a private
retained run until the supported interface exists. S02 retains hosted CI/Pages
and release admission. S03's shared result work is preserved; the shared hook is
only a GF-M44-specific link. Interactive native-popup keyboard and screen-reader
validation, exact hosted-preview acceptance, calibrated resource/weather-price
evidence, probabilistic coverage, project-specific PPA/default/tax policies and
ordinary authorized execution remain separate gates. No live execution or
unrelated subsystem changes are included.
