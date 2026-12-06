# Evaluation method and public sample scope — 6 December 2026

Refs #103, #328. This is a focused continuation of #499, not whole-issue completion. The original readable reference-case interface and comparison/failure states remain intact.

## Sources and changes

Started at the author's updated `8cc5d062`. Current main `e02c977dc33fdbab618fa649f7518a2783737626` is integrated. The package.json conflict retained both existing scripts: evaluation-coverage-browser and integration-review-browser. No shared CI wiring, backend or schema was authored. The author's concurrent main merge `4df0fbac` was also preserved; merge `75edc03c` has the same tree as tested implementation `29a8863b`.

`/evaluation/owner-reference` now shows separate method-specific readings of the existing drift-checked `evaluation-evidence.json`:

- Predictive: **GF-M49-FA, working-capital-1.0.0, final attempt 1, failed**. Cash-gap absolute-error difference **247,058.009 USD minor units** (display rounded to three decimals), **2,108 entity-origin forecasts**; 95% interval **124,274.359–378,084.226**. Positive is worse than the contractual due-date baseline. Passing other criteria do not erase this failure. The error-comparison interval is distinguished from unavailable forecast-interval coverage. The synthetic-population limitation remains visible.
- Distribution: **ENG-28, cashflow-generator-1.3.0, final attempt 1, passed**. Scaled CRPS difference **−0.195 months of receipts**, 95% entity-cluster interval **−0.220–−0.172**; **976 scored entity-origin units**, **153 entities**, **7 origins**. These counts are not independent people or training cases. Synthetic scope and entity/time holdout remain visible.
- Strategy: **Unavailable on this page**, because no backtest is connected with immutable attempt/data/window/benchmark/capital/cost/execution scope. No fabricated return, drawdown, turnover or Sharpe appears.

Both recorded result cards link to the existing detailed criteria, source digests, retained failures, exclusions and registered protocols in `/evaluation/evidence`. The existing source-to-extract drift tests pass. No experiment was rerun, rescored or promoted; no newer model result was substituted for either retained study.

The public catalogue and `/explore/models/cash-flow-runway` no longer display an unexplained **6/6**. Their shared adapter computes the existing cash-reconciliation helper on **RUN-2291**, **MDL-0007 v1.3 / ASM-0007 v4**. The scope text identifies the fictional Atlas baseline, USD, January 2027–December 2028, and the existing absolute-residual tolerance **less than 0.50 USD**. It is one check on that sample, not forecast accuracy or validation of edited inputs, other runs or the whole model. The badge links directly to this explanation.

## Executed verification

Node24.22.3, pnpm10.33.3, Next15.5.29. At `29a8863b`: **82/82** web tests, zero skips; TypeScript and production build passed. Scoped ESLint passed on the implementation's five files. The earlier build/HTTP run at `84733fd1` used the same changed components before the final unrelated main integration.

Production HTTP/HTML assertions passed: the actual rendered predictive value and denominator, distribution denominators, strategy unavailable state, 15-of-15 reference count, both evidence fragment targets, named sample badges on both public routes, removal of the unexplained count, scope target, and unknown-profile refusal to substitute the default study. Scripts/styles were excluded from text assertions. An initial test expected a comma-formatted count (2,108); the rendered integer is 2108. Correcting the test expectation required no product change. [Recorded HTTP assertions](http.json), [unit log](unit-tests.txt), [production build](build.txt).

Impeccable context used the incumbent DESIGN.md. The scoped detector reported only pre-existing public-page colors (#FAFBFF, #B45309, #047857); the new component has no deterministic findings. No global palette or typography was changed.

## Browser and hosted gates

Fresh browser acceptance was **not executed** for this patch. The connected Chrome tool had reset/interrupted and Chrome was no longer an available surface after the cash journey; no headless tool was substituted. Therefore no new 1440/1024/390, focus/keyboard, comparison recovery, chart/table or screenshot result is claimed. Original #499 browser evidence keeps its original tested revision.

Cloudflare successfully deployed old #499 head30be7994 to `https://66a37555.gefi-1ns.pages.dev`; the author's newer head4df0fbac had deployment1f834184 queued when inspected. Neither is the final patch's exact preview. #498 head191fe8ba successfully deployed to `https://b454bb2c.gefi-1ns.pages.dev`; its landing/demo/privacy navigation still needs exact-revision browser acceptance. S02 owns Pages/CI. Deployment success alone does not satisfy browser acceptance.

Remaining #103: current-head responsive/keyboard and success/recovery acceptance; authorized project/run/attempt evidence; a recorded strategy backtest with the required data, benchmark and costs; broader compatible-run/config comparisons and all original brief states. Remaining #328: exact preview journey, confirmed processing/training/retention policy content, pricing terms, twelve template families and portfolio filtering. No Closes claim is made.
