# Readable recorded evaluation values and comparison restoration

Base main5f62c5f6aaaf1bf4cfe76c2b606fb0d48c3addc2 contains merged #499 at1f1c9e7d. Initial read-only renderer source7ad399e8; final production source644e26aed65e7f726fb3b147433d2cf800007500. Existing author page, S05 producer values, independent hand references, digests, match flags and experiment statuses are preserved. No financial producer, dataset, shared schema, API, CI, model performance or privacy semantics changed. Refs #103 #94 #96; this remains partial against #103's original full scope.

## Actual defects before the change

Current case rows directed the reader to raw JSON for period balances, crossing dates and pending receipts. Readable units/match flags existed, but the actual expected/observed values were unavailable until opening JSON. This was captured at1440/1024/390 through normal public→Home→Evaluation→Recorded financial validation navigation on localhost4156. That served the specialist candidate, whose evaluation production files are byte-identical to #499 source063aec76; it is not labelled an exact063 browser build.

Native Back after submitting a Venture portfolio comparison removed compare from the URL and incompatibility panel but left Other study=vc-portfolio-owner-reference. The actual390 observation is retained. The final form is keyed by study+compare so the route and selector restore together; native result anchors focus comparison/case headings after explicit submissions.

Exact successful old #499 preview https://f98fc7a9.gefi-1ns.pages.dev, source063aec763086bf9ac8083747bcb40ee44b056f7b, deployed22:48:43.257693Z. Fresh hosted public→Home→Evaluation→reference confirmed raw-only values and the Back mismatch. It also showed document overflow1893at1440/1665at1024/390contained. Git diff confirms that this old head lacks #492's public :where(.site) status scoping already on main; final source644e26ae inherits that accepted fix. No duplicate stylesheet patch was added here. The old preview is baseline/failing evidence, not the corrected candidate.

## Changed presentation and model-owner meanings

The new read-only case tables show expected and observed values before the still-closed raw JSON:

- USD/EUR integer-string minor units use BigInt for exact major-unit display, retaining the original minor string. No Number conversion, FX conversion or new rounding is applied.9007199254740992minor displays90,071,992,547,409.92USD and the next period9007199254740991minor remains90,071,992,547,409.91USD.
- Period numbers preserve the extract's recorded order; missing period boundaries are not invented.
- S05 confirmed null crossing means Not reached within the modeled horizon. Threshold crossing is strictly below the configured threshold; zero-cash includes zero. Unbounded static runway means nonpositive current monthly net burn; a recorded zero-cash date remains separately visible.
- S05 confirmed pending receipts are scheduled at/after the exclusive horizon end. They are labelled Receipts scheduled beyond the modeled horizon. Delayed-collection5000minor is50.00USD.
- VC write-off keeps zero holdings NAV distinct from omitted fund NAV (Not recorded). A missing balance is never derived. Position units and DPI/TVPI remain exact integer/rational values. A distribution under the mixed units/multiples criterion retains its minor value with currency undeclared for that criterion, rather than inferring an FX or unit conversion.
- Complete serialized artifact retains its recorded match flag while its expected/observed bytes remain unavailable. No replacement artifact, hash verification, experiment result or project permission is invented.

## Actual final browser execution

Connected Chrome/CUA on6December2026UTC /7DecemberEurope/Istanbul. Local production build http://127.0.0.1:4166, final source644e26ae. Browser build is not exposed by this surface and is not guessed; no standalone Playwright script ran.

At measured1440/1024/390:

- Incompatible cash/VC comparison remains explicitly refused. Submit focuses h-compare; native Back restores the exact cash URL and empty comparison selector. This fixes the recorded stale selection.
- Read case focuses case-result. Large-exact-money, delayed-collection, zero-burn-zero-cash and writeoff-is-not-cash preserve the exact values/semantics above. The serialized artifact refusal remains visible. Raw JSON is closed and readable values precede it. All measured document widths exactly match viewport widths.
- Null projected crossings and unbounded static runway remain distinct from the zero-cash date2026-01-01 in zero-burn-zero-cash.
- All three write-off readbacks show Fund net asset value / Not recorded / Not recorded. An initial text-pattern probe expected newline-separated pseudo-labels and returnedfalse; the actual DOM cell read confirms the correct missing values. This was a probe issue, not a missing-NAV defect.
- Predictive GF-M49-FA remains failed; ENG28distribution1.3.0 remains passed only in its recorded synthetic population; strategy backtest stays unavailable. No status promotion or execution occurs on page load.

A complete desktop traversal read all18declared cases (15cash+3venture),115display rows. Every explicit case submission focused case-result with raw JSON closed. Source field/record identities are retained in all-18-readable-cases.json. Phone comparison tables become labelled rows, caption retained; keyboard region has solid focus, client/content322/322, document390. Final screenshot is final-readable-390.jpg. Captured console errors: none. No screen-reader speech or provisioned-private-session claim.

## Independent presentation readback

Actual command from apps/web:

```sh
python3 docs/evidence/s03-evaluation-completion/readable-values-2026-12-07/verify_display.py --source src/lib/m8/owner-evaluation.json --observed docs/evidence/s03-evaluation-completion/readable-values-2026-12-07/all-18-readable-cases.json --out docs/evidence/s03-evaluation-completion/readable-values-2026-12-07/independent-display-verification.json
```

Python standard-library Decimal checks each major/minor conversion; Fraction checks exact multiples; date parsing and recorded-state/absence checks preserve the owner meanings.230expected/observed field comparisons across18cases,0mismatches:128money-field observations (including missing fields),60dates,30states,4position units,6multiples,2distribution values. Full expected raw and observed text are retained. This checks UI representation only, not producer correctness or a new model experiment.

Unchanged source JSON SHA256:9b7b37e7eace115dd1e9986f91556d4a3de8666bcbe4038867598f33001175bb. Git diff --exit-code confirms owner-evaluation.json, its schema adapter and evaluation-result-kinds are unchanged against main. The source receipt digest remains distinct from this file checksum.

## Actual commands and remaining gates

Node24.22.3 / pnpm10.33.3 from platform:

```sh
CI=true pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web lint
pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start -H 127.0.0.1 -p 4166
```

194tests passed,0failed/skipped; typecheck, lint and production build passed. Lint retains the existing pages-entry.mjs warning. Seven meaningful new tests cover unsafe-width/negative/zero/invalid money, mismatched/missing observations, date boundaries/unbounded states, missing NAV, rational/undefined denominators and immutable18case inputs. Initial194-test logs are attributed to7ad399e8; final194-test logs to644e26ae. These are two executions of the same test population, not388unique tests.

New exact-head Pages and main readback remain pending. Original #103 gaps remain: authorized private project/run/attempt evidence and broader compatible configuration/data comparisons, plus a scoped historical strategy-backtest record with windows, benchmark, capital/cost/execution constraints. Nothing here promotes a public reference match to financial performance or an authorized project capability. The no-value serialized-artifact state stays blocked. Existing registered failures and not_run studies remain preserved.
