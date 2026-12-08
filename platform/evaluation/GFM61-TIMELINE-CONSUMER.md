# GF-M61 retained as-of deal timeline — #173

This is a read-only consumer of the exact merged #823 synthetic archive in the existing web evaluation reader:
`/evaluation/evidence#merger-timeline`. It does not run the producer, point-in-time replay, calibration or scoring.

## Source identity and measured scope

- Base: `28169e7b5c1acc8223cfd51b07709c96fdc0e9c3` on GenerativeFinance/gefi.
- #823 head: `b80cdbbf3195b02f6cd059d795f1562417a49735`; merge: `60c2febb0e12bbce9c77b42f57069dfece126a66`.
- Original registration: `f90354f8d26ea4f48c69d14dc84a2ed0e7dec3e9`.
- Producer: `merger-arbitrage-spread-1.0.0`, declaration #730, exact original producer pins preserved in the extract.
- Protocol SHA-256: `6da379fc2d0cc9b8e7ea4ef8502e52df1d3288c4cfdf33cac7b168dbacae6879`.
- Report SHA-256: `14fea334358a814d331eca0d3532bf04b85003d0ab9633ce5549dfd2202e23fc`.
- Extract canonical JSON SHA-256: `c1270f6a37e5da3e682679938a58bff890a67843c6546d640c23177382d27cc6`.

Seven invented deals, six retained signals, five scored terminal labels, two retained unscored rows. The frozen
synthetic availability check is `passed`; full empirical experiment remains `not_run`. Archived Brier errors remain
exactly `219/1000` supplied, `2/9` past-public-label baseline, and `1/4` fixed 0.50 baseline on the same five rows.
No new population, statistical experiment, threshold choice, calibration or score was run. All original protocol,
producer, declarations, reference fixtures, report and earlier receipts remain unchanged.

## Consumer semantics and independently checked expectations

| Case | View date / expected reading |
| --- | --- |
| 1 / completed | Announced on publication 2027-01-06, separately effective 2027-01-05. At original signal 2027-02-01, settlement remains unresolved. |
| 2 / withdrawn | Effective withdrawal 2027-03-30 remains hidden until first publication 2027-04-01; then recorded settlement 36 USD per target share is evaluation-only. |
| 3 / delayed-completed | On 2027-03-18, extension replaces expected close 2027-05-15 with 2027-07-10 and outside date 2027-06-30 with 2027-08-31. Both publications remain inspectable. |
| 4 / repriced-completed | On 2027-05-10, v2 (effective May 2) becomes public. The original signal already used v2; conditional consideration remains exactly 46 USD per target share. |
| 5 / repriced-withdrawn | v2 effective 2027-06-01 is excluded through June 9; first publication June 10 exposes 14 USD cash + 0.5 acquirer shares. Original June 5 result stays v1, conditional consideration 50, gross spread 4, close-net 33/10, failure-net -1353/100 USD per target share. Its signal digest remains `287ea7467b652e7421a3caa3f8e5d6be9e90c00633db514b0cb6a2442990bd70`. |
| 6 / delayed-unresolved | At label cutoff 2027-09-01, conditional quote-based consideration 47 is known, while actual settlement is unresolved, not zero. A later Oct 1 publication can expose settlement 48 without retroactively changing `terminal_label_after_evaluation_cutoff` or the five-row scoring population. |
| 7 / pre-public-announcement | At May 2, terms effective May 1 but published May 5 are absent. Original unavailable signal stays unavailable even if later terms are viewed. |

Visibility uses date-level first publication inclusive, as #823 does. Effective dates alone cannot expose information.
Published but future-effective terms may be inspected without being treated as already effective. Original signal values
are hidden before the original signal cutoff. That cutoff is **not an authenticated result-publication timestamp**.
Later terms do not cause the old market observation to be used for a new valuation. JSON pointers identify source rows;
links pin the exact source head, not mutable main. Source IDs remain caller-declared synthetic metadata; authentic filing
identity, public-source qualification and precise intraday ordering are not established by this view.

The archived scoring disclosure is separate from the as-of timeline and warns that retrospective case IDs contain
later outcomes. It retains the complete exact scoring rows and earlier-label memberships; it is not a forward feature.
Missing archives, changed bytes, missing publication fields, wrong study/version and changed scores fail closed.

## Actual local validation

Use Node 24.22.3, as hosted CI does. From `platform/apps/web`:

```sh
node scripts/build-merger-timeline.mjs
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/merger-timeline.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
GEFI_MODE=demo npm run start -- --hostname 127.0.0.1 --port 4333
```

- 15 focused reader/extract regressions pass as part of **367/367** web tests; zero skipped.
- Typecheck and production build pass. Lint: zero errors, one pre-existing unused `dashes` warning in `scripts/state-contrast-browser-check.mjs`.
- The initial Node 26.8.1 invocation failed before collection: shared hook `stripTypeScriptTypes({mode:"transform"})` is unsupported on that runtime. The unchanged normal entry point passes under Node 24.22.3. No test-hook or CI workaround is included.
- One intermediate focused assertion used the wrong archive reason text; corrected to the exact frozen `terminal_label_after_evaluation_cutoff`, with the underlying archive unchanged.

Normal connected Chrome checked the **production build**, not a development server. Source revision
`f1fb0b779a761a6853a6be0ff0849f65fec09596`; retained browser observations and screenshots are in
`results/gfm61-timeline-consumer/`. Twenty observations, **68/68 explicit checks**, zero captured page-console errors.
1440×1000, 1024×1000 and 390×844 all have `scrollWidth == innerWidth`, including expanded original identity.
Each width exercised valid repricing, invalid-date recovery, and keyboard select → date → submit → result-heading focus.
1440 additionally exercised announcement, extension, withdrawal and unresolved cases; the mobile scoring disclosure
preserves exact scores and unscored reason. Staged form changes explicitly identify the still-displayed older case.
Temporary viewport overrides were reset, the created tab closed, and the scoped server stopped.

Subsequent wording refinement only renames the pre-cutoff unavailable reason to `signal_cutoff_after_view_date`,
avoiding an unsupported claim about original result publication. It does not change any measured browser path or archive.

## Issue acceptance and remaining gates

This slice supplies a source-linked event timeline, terms-revision identity, truthful availability, historical financial
reading and recovery states in the existing TypeScript application. It contributes to the shared UI/documentation
criterion and collected numerical-contract regression coverage. **Refs #173; issue remains open.**

It does not complete the original issue. Remaining acceptance requires the existing owners' authorized project execution
and durable attempt/envelope/admission path (declaration/configuration, permitted snapshots, environment and artifacts),
reviewed source and use permissions, and suitable permitted point-in-time historical deal data for completion calibration
and the registered broader experiment. No customer/market data or live trading was used. Financing, borrow, impact,
investable hedged performance and authentic-source assertions remain unmeasured. CI and exact-head Pages deployment
are reported from their actual hosted runs separately; local production checks are not hosted-preview evidence.
