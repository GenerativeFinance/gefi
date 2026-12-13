# Multifactor policy guidance before configuration — Refs #179

The existing `/models/multifactor-ranking-engine#factor-configuration-policy`
model page now explains normalization, missing factors and dated rebalance
semantics **before** its local help choices. Catalogue navigation reaches the
same page. The existing executable-version-unavailable state stays intact.

The choices change explanations only: no configuration is saved, no ranking is
calculated, no order is scheduled and no API request is issued. Numerical
implementation support is separate from an approved executable project version.
Save/run stays disabled in every state. This is a typed UI-help adapter, not a
new model input contract, policy authority, registry or scoring implementation.

## Current implementation and evidence

- Merged #801 head `d10b11f2f33c22eaadb12027b562d8e110932397`, merge
  `f8c6b3c6bcb7fbb26d538e9c6e0cdc35e50b2992`, retains the registered synthetic
  normalization/timing study. Its development remains inconclusive and final
  passed on that registered synthetic panel. Neither report, protocol, generator,
  scorer nor result is changed or replayed here.
- Open #926 at `8b0723004ab03c2ecb9d2e43452bb5b4595997e7` owns score-contribution
  readback and its independent missing-policy fixture. Its component, validation,
  route, numerical producer calls, results and branch are untouched. A tiny
  byte-identical copy of its already frozen policy fixture supports this PR's
  source-link checks; it is not used to calculate/display contributions.
- Accepted `multifactor-ranking-1.0.0` and offline
  `multifactor-walk-forward-1.0.0` remain unchanged. Four immutable help targets
  bind their current source, the #801 protocol and the #926 control. Exact Git
  object bytes were checked independently, alongside normally collected SHA
  drift guards. This proves link/content identity, not source-use permission or
  reviewed production policy. See [source pins](evidence/factor-configuration-policy-2026-12-09/source-links.json).

Claims and scope coordination were posted on #179, #57 and #926 before editing.
No acknowledgment or foreign-branch write is assumed. Isolated branch
`codex/s09/179-configuration-policy-20261209` starts from main
`8ff9ab76ee1520882232de18c9179b89ba06f41b`.

## Guidance and unsupported states

| Topic | Supported meaning and explicit limits |
| --- | --- |
| Normalization | Type-7 quantile winsorization then population z-score, across the supplied cross-section or within supplied sectors; constant groups yield z0. The preview offers #801's global10/90, global0/1 (unclipped) and sector10/90 variants. They are examples, not the entire native domain of ordered quantiles0≤lower<upper≤1. Within-sector standardization does not construct a sector-neutral portfolio. |
| Missing factors | `renormalize_available_weights` omits absent factors and rescales positive available weight after minimum coverage. `exclude_security` requires all configured factors, including zero-weight factors. Normalization precedes coverage-based security exclusions. An absent, future or stale observation is not measured zero. |
| Policy-specific evidence | #926's separate numerical control supports the exclusion explanation. #801 used renormalization, so selecting exclusion cannot inherit its walk-forward outcome. Changing help options never updates the old study result. |
| Timing | Explicit rebalance as-of dates strictly increase. Calendar-date publication cutoffs are inclusive, subject to staleness and other input constraints. Outcomes start strictly after their cutoff. The offline harness flags overlapping windows; it neither corrects dependence nor executes trades. |
| Study settings | #801 supplies monthly calendar cutoffs on day4, outcome days5–25, maximum age55days and minimum2 of3 factors. These are the registered synthetic settings, not a business-day calendar, universal defaults or production schedule. |
| Unsupported normalization | Percentile-score normalization is absent in1.0.0. Ordinal output ranks do not make it a supported score transform. |
| Unsupported missing data | Zero imputation is not an accepted missingPolicy. The UI labels it unsupported and gives the distinction from an observed zero. |
| Refused/unavailable timing | Same-date outcomes fail `OUTCOME_NOT_AFTER_AS_OF`. Automatic intraday scheduling is unavailable; there is no intraday publication/receipt or trading-calendar execution contract. Arbitrary explicit dated periods are not mislabeled as an unsupported frequency. |
| Unknown UI choices | Unknown identifiers produce an unsupported explanation, never a supported-default fallback. This is not a general model-input validator. |

Normalization/missing/timing help links return to their visible policy sections
above the selectors. Those sections link the pinned current implementation;
expanded sources expose complete hashes and the synthetic evidence scope.
Producer1.0.0 has no separate semantic weighting-policy version. A configuration
digest or caller-declared `weightsApprovedBy` does not supply policy approval.

## Commands and observed checks

Use Node24.22.3, repository-pinned pnpm10.33.3 and Python3.12.14. From repo root:

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web exec eslint 'src/app/(workspace)/models/[slug]/page.tsx' src/components/m8/factor-configuration-policy.tsx src/lib/m8/factor-configuration-policy.ts src/lib/m8/factor-configuration-policy.test.mjs scripts/factor-configuration-policy-browser-check.mjs
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p test_m67_multifactor_ranking.py -v
GEFI_MODE=demo pnpm --dir platform/apps/web build
```

Browser acceptance, from `platform/apps/web`, in separate terminals:

```sh
GEFI_MODE=demo pnpm exec next start --hostname 127.0.0.1 --port 31179
WEB_TEST_URL=http://127.0.0.1:31179 WEB_TEST_EVIDENCE=/tmp/factor-policy-browser TEST_SOURCE_REVISION=$(git rev-parse HEAD) node --import ./scripts/ts-extension-hook.mjs scripts/factor-configuration-policy-browser-check.mjs
```

Final source `c6ff5449d3249d735e4bcc18305b4a7bded30caa` passes **470/470 normal
web tests**, eight new policy tests, zero failed/skipped; typecheck, focused
ESLint and production build pass. Five unchanged ranking-core tests pass. The
help tests cover36 UI-option combinations (six supported numerical explanations,
30 unsupported), not36 model executions or a scientific validation population.
No contribution readback or walk-forward scorer is invoked.

Production headless Chromium159.0.8154.6 passes **1440/1024/390**: catalogue entry,
visible policies before choices, all local help anchors and four exact source
links, three normalization variants, missing-policy evidence distinction,
combined unsupported normalization/zero-fill/intraday state, same-date refusal,
Enter disclosure/reset with focus recovery, reload/Back, disabled save/run and
absence on another model. No document overflow, page errors or API execution
requests. Desktop/mobile captures were visually inspected and confirmed after
one bounded label/list-spacing refinement. Both browser passes succeeded.

An initial test-only lint warning was corrected with ordinary if/else counting;
final focused lint has no warnings/errors. No numerical failure, assertion
relaxation, study retry or scientific outcome promotion occurred. See
[verification index](evidence/factor-configuration-policy-2026-12-09/verification.json)
for logs, exact versions, screenshot hashes and source identities. This is local
demo-configured production-build acceptance, not deployed Pages, authenticated
runtime, screen-reader or multi-browser acceptance.

## Remaining acceptance and owner handoff

The bounded policy explanation and unsupported-state criteria are reviewable.
The real configuration/save/run gate is still blocked by the missing approved
exact-version declaration/activation, reviewed source and weighting policies,
authorized point-in-time inputs and durable configuration/run/artifact/shared
admission. API/runtime owners must supply those operations and enforce current
permissions before the preview can become an executable configuration flow.

#926 retains contribution readback. Research owners retain #801 walk-forward
evaluation and empirical prerequisites: permitted as-published original/revised
filings, effective-dated universe/sector/delisting history, adjusted forward
returns and matched dated costs. The current synthetic results do not establish
empirical investment utility. Shared API/schema/CI and all producer, study,
protocol, report and receipt paths are unchanged from main. New UI tests use
the existing normal collection command; no CI policy is changed.

#179 stays open. Use `Refs #179`; full empirical GF-M67 remains not_run.
