# GF-M57 retained candidate-selection reader — Refs #169

Assignment09 continues existing #834, verified before edits at exact head
`8bcc0df5b021f75b0ee76c5e2250d4481dc6769f`, in its isolated existing
`codex/s03/169-nested-selection-study` checkout. Refreshed main
`40bda0bf03a9a8ce18be93760203af0d727ece7d` is merged into that branch; no
duplicate implementation PR. Origin is `https://github.com/GenerativeFinance/gefi.git`.
Original criteria, comments, claims, pinned specification, canonical ADR and
existing shared discovery/readers were inspected. No AGENTS.md exists on main
or in the checkout's ancestors.

## Finding and bounded correction

The existing registered-study consumer exposes both failed/passed mechanical
attempt metadata, protocol binding and `not_admitted`, but no typed candidate
family/correction/window projection. Existing `supplementalStudy` describes a
different criterion/metric/interval shape and cannot safely cast this raw report.

The existing web `evaluation-evidence.ts` now exports `statArbSelection` from a
model-specific typed reader. It consumes already retrieved protocol/report bytes
with expected SHA-256 identities, validates the original registration/producer
binding and projects the recorded data. It imports no Python/scoring code and
runs no candidate fit, selection rule, null draw, threshold optimization or study.

This is a reader over public synthetic evidence, not a new route, registry,
admission issuer, policy grant or genuine private-result availability. Trusted
expected digests must come from the existing evidence retrieval layer; a caller
choosing their own digest establishes no source authenticity or permission.

## What remains identifiable

- Exact source protocol `61f259dfc35f6f240d08069e7cb2572f1efad42839b66edd45c90659c8e0ed99`
  and report `d45055acf064625c64f92536dedac99135eb88e354f1cddc631a06140391c2f4`.
  Report source is `50da128fd7bd11a0e13a09c104bfda786e8f71de`; producer stays
  `stat-arb-causal-1.0.0`. Raw failed attempt001, passed mechanical attempt002,
  discovery wrappers, protocol, compressed panels/ledgers and all31 archived
  checksummed files stay byte-identical.
- Population: five synthetic seeds16901–16905,244 closes/panel,16 pairs
  (6stable/6unrelated/2break/2delist),15 outer windows. Recorded470 hypotheses
  are repeated inner/outer pair-formation records, **not a global correction
  denominator or470 independent market discoveries**.270 inner threshold trials
  remain separate.
- Inner and outer formation ranges, all eligible identities with exact discrete
  p-value numerator/denominator, excluded identities/reasons and null-distribution
  digests survive. Inner family has16 throughout; outer family has16/16/14.
  Third-window inner formation ends162 (before delisting180), outer ends196;
  the two exclusions cannot be retrospectively applied to inner selection.
- All six screen identities remain separate: all, correlation ranking baseline,
  uncorrected alpha, Bonferroni, Benjamini–Hochberg and Benjamini–Yekutieli.
  Alpha0.10, exact registered family/control wording, null-calibration/BH
  limitations, selected/unsuccessful memberships, chosen thresholds and recorded
  inner scores remain attributed to their windows. Nothing reselects a method.
  Fixed-threshold and no-position baselines have no invented inner correction.
- Per-window actual summary/sample counts, signed PnL and descriptive IID
  volatility/Sharpe are retained. Per-pair observed/requested bars and delisting
  truncation stay distinct (e.g30/44, not complete44/44).

## Missingness and uncertainty

The accepted report has **no registered or retained per-window confidence
intervals or confidence levels**. The reader explicitly returns null and
`not_recorded`, with the reason; sample std, AR1, exceedance fractions, IID
volatility and five-panel ranges cannot silently become confidence bands.
These are descriptive synthetic diagnostics, not validated market uncertainty.

A missing report returns `unavailable_missing_result`: declared population and
15 expected seed/windows remain visible, while actual counts, methods/families,
mechanical status and report digest stay null. Missing data never become passed
zero observations or a no-position baseline.

A hand-authored **reader-only structural regression** replaces one window's
eligible lists with16 explicit source-unavailable exclusions, empty selections
and absent score/summary records. No candidate score is computed and no archived
file is changed. It maps to `no_eligible_candidates`, inner/outer m0, no cash/PnL
summary and no confidence interval. A recorded empty-selection FDP convention0
is preserved separately; displayed FDP is unavailable when the selected-set
denominator is0. The actual measured-zero no-position baseline remains distinct.
This fixture is not a new admitted experiment, actual producer output or claim
that the retained study observed an empty family.

Malformed/mismatched byte/source/version/window identity, duplicate/foreign
candidates, bad family/count/selection mappings and contradictory coverage are
refused. This checks transport/structure; it does not revalidate statistical
calibration or rederive correction membership from prices.

## Actual verification and reproduction

From `platform/apps/web`:

```sh
npm test
npm run typecheck
npm run lint -- src/lib/m8/stat-arb-selection-readable.ts src/lib/m8/evaluation-evidence.ts
```

Normal web collection: **343/343**, including **13 new reader regressions**,
zero failed/skipped. Typecheck and focused lint pass. The first typecheck found
nine TS18048 nullable-window guard errors; the lookup now uses an explicit
nullish refusal, retaining the same runtime behavior. No tolerance or assertion
was removed. Initial runtime tests already passed.

From `platform` using the workspace's normal shared-discovery runner:

```sh
pnpm --filter @gefi/api exec tsx --test --test-reporter=tap ../../ci/tests/registered-studies.test.mts
```

The unchanged discovery suite passes5/5 and retains failed/passed attempts as
bound/not_admitted. An initial direct `node --import tsx` invocation failed
before collection because tsx is an API-workspace dependency, not a platform-root
dependency; switching to the existing CI entry point resolved that invocation
error. It was not a numerical/study failure.

The new consumer suite uses raw retained JSON only. The study's Python test
class initializes a generated development fit in setUpClass, so it was deliberately
not invoked for this reader work. Full hosted CI may run its unchanged development
unit tests; neither the registered scoring command nor summarize/scoring runner
is invoked or used to replace any outcome here.

Additive `results/stat-arb-selection-reader/` records the clean source, actual
commands/environment, complete mapped readback, test logs and archive digests.
Original study directories/receipts are preserved. Hosted checks are reported
on #834 for the final published head rather than inferred from its earlier green
run. No browser or deployed-product acceptance is claimed for a pure mapping.

## Remaining gates

#169 stays open; full GF-M57 remains `not_run`, study mechanical outcome `passed`
and admission `not_admitted`. Missing per-window inference cannot be supplied by
this reader; any required confidence interval needs a separately reviewed and
registered statistical method/population before execution. Existing BH/null and
execution/capacity assumptions remain limited to their synthetic scope.

Permitted point-in-time histories and source/borrow/corporate-action rights,
reviewed statistical/execution assumptions, authorized exact-version activation,
durable shared result admission/current-authorized artifact retrieval and actual
workspace exposure/recovery remain with the existing owners. This component
may be composed into that path; its export alone grants no model availability.

## Verified-byte snapshot correction

A post-publication regression on reader source43eeca64 exposed a mutable-buffer
race: while protocol SHA verification awaited WebCrypto, changing the caller's
alpha bytes0.10→0.99 made the reader return0.99 under the original protocol digest.
The focused suite recorded12passed/1failed; no archive or score changed. The reader
now copies the input bytes and expected digest before awaiting and parses exactly
that private verified snapshot. The same regression then returns the original
alpha0.10. This is a source/readback integrity correction, not statistical tuning.
Original consumer evidence remains attributed to source43eeca64; new snapshot
verification/failing log is additive under results/stat-arb-selection-reader/buffer-snapshot/.
