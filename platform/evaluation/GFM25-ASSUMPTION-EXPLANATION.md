# GF-M25 allocation and stranded-cost explanation — Refs #138

This focused main-based slice adds an explanation to `/evaluation/evidence#spin-off-assumptions`.
It uses the existing #811 reader as context and preserves that PR at `8b62db8e9a91a10c6eee386e7be035e83afc526a`.
The authorized runtime candidate #704 remains at `f581ad0762f1bf68a65fbd260bd0d28b3df34243`.
Neither owner's branch is edited. Coordination is recorded on #811 comments 7534399382 and 7534472401.
The new component is separate from #811's `SpinOffReference`, and adds only one section to the current page.

Main base: `209dbde2054a62e0e4e741f6fc237f3af53fa164`. Isolated branch `codex/s08/138-opposing-assumptions`.
The exact #811/main compatibility merge is preserved separately at `8918d57ee5a96ffab23e573b6ce4f71608ddd56e`:
its existing import conflict was resolved by retaining **both** `RecordedMetric` and `SpinOffReference`.
This explanation does not duplicate that reader implementation or take backend activation ownership.

## Two retained records; two independently named assumptions

All amounts are **USD minor units**, with two decimal digits. Thus 33 means USD0.33, not USD33.

| Measure | Retained usage case | Retained cost-release scenario | Difference |
| --- | ---: | ---: | ---: |
| Parent historical allocation | 33 | 60 | +27 |
| SpinCo historical allocation | 67 | 40 | −27 |
| Parent forecast pool cost | 70 | 60 | −10 |
| Stranded subset within Parent cost | 10 | 0 | −10 |
| Eliminated pool cost | 10 | 20 | +10 |
| Parent closing cash | 245 | 255 | +10 |
| SpinCo closing cash | 115 | 115 | 0 |
| Combined closing cash | 360 | 370 | +10 |

**Historical allocation driver:** usage weights1:2 allocate the100-unit pool33/67 using largest remainder.
Revenue weights600:400 allocate60/40. Both unchanged original reference outputs close at245/115. Historical
allocation alone creates no modeled cash benefit. The exact input/output pointers are linked in the page.

**Standalone cost release:** the existing `stranded-cost-released` plan's named `itPool` override changes
`parentCostMinor`70→60, `eliminatedMinor`10→20, and `parentStrandedSubsetMinor`10→0. Its reference case is
the unchanged revenue allocation. The appendix does not repeat historical-allocation output; the reader
explicitly identifies it as inherited from the unchanged reference inputs/output, rather than inventing a new
retained allocation result. Parent cash600−300−60−5+20=255; SpinCo remains115; TSA stays20.
Stranded cost is already inside Parent cost and must not be deducted a second time.

The decision is to **review and substantiate the named cost-release assumption**, not to infer actual spending
from historical allocation. This is no reviewer approval, activated run, or measurement of realized costs.
The scenario comparison is not presented as a one-variable causal experiment.

## Preserved evidence

The generated explanation reads three pinned sources, with no producer or sensitivity-runner import:

- Frozen reference receipt: SHA-256 `1b8cbdf28267ec50d07fdf9c0b0061fc44501f078949b8493dcfbb9dd3ece76f`.
- Existing #881 plan: `9adee840c3d92fe7972202d60231b509941cc553c9f2dfb8c172ee5c42578c36`.
- Retained #881 appendix: `775196753ee255955ed3326b54ecc21b12aa5c0036f6cb9301b2418797d8af78`.

`usage-largest-remainder` and `stranded-cost-released` are read, never rerun. Original registered outcomes,
all receipt values, transition-sensitivity scoring and accepted `spin-off-1.0.0` remain unchanged. The comparison's
independent bookkeeping expectations were committed first at `fe089d2cdf4eb2e24d1388d14634693f16b0189f`.
No new evaluation population, holdout or experiment is created. Missing source/assumption/result/unit/version
evidence returns unavailable; tampered data is never shown as the original result.

## Actual validation

Application source `f170d708ffb7bab699f9fee83869c42fa2abff8b`: **6/6 new reader tests**, **456/456 normal web
tests**, **11/11 existing Spin-Off/declaration Python tests**, zero skips. Lint has zero errors and the existing
unused-`dashes` warning. Next production build passes including type checking. The first restricted build
failed downloading Google Fonts; the network-enabled build passed. The first Python environment lacked
jsonschema; the qualified existing validation environment passed all11. These are environment failures,
not passing attempts, and their logs are retained with the verification record.
The readback checker at `8695bd8147ed24ee82a2864a7e1ec363dc101157` passes **25/25 complete expected/observed
comparisons**. Its later commit adds only the checker/documentation; the browser-tested application is unchanged.
After main advanced, clean integration source `8a4323304040ddbad3ef3f86d396248cb3a6a9f7` merges
`8ff9ab76ee1520882232de18c9179b89ba06f41b` without conflicts and passes **468/468 web tests**, the same
**6/6 focused checks**, standalone typecheck and lint (zero errors/one existing warning). The explanation
component, typed reader and pinned data remain byte-identical to the browser-tested application. This is a
fresh integration test, not a new browser run; the separate record is `integration-main-8ff9.json`.

The normal in-app browser exercised the production demo at1440/1024/390: exact minor/major-unit values,
both named assumption anchor links with heading focus after Enter, disclosure via keyboard, source identities,
and no page overflow. Three full viewport observations, screenshots and zero captured console errors are under
`results/gfm25-assumption-explanation/`. This is local production-browser evidence, not hosted preview or
authorized API/workspace execution. Missing/tampered evidence is tested at the contract boundary.

From `platform/apps/web`, Node24.22.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/spin-off-assumptions.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-spin-off-assumptions.mjs
npm test
npm run lint
npm run build
```

From repository root, with the existing Python3.12 validation environment containing jsonschema:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests python -B -m unittest test_spin_off test_separation_declarations -q
```

#138 remains open. #704 review/configured authorized activation and durable project/attempt/receipt readback,
#811's original reader integration, full statements/working capital/debt perimeter, and permitted realized
standalone data for any empirical evaluation remain acceptance gates. This public explanation is never a
fallback for an unavailable authorized result. Keep `Refs #138`.
