# Public runway percentage binding and integrated result readback

Refs #328, #96, #103. Base main `ccc31199f18ca2ee082fa358313da08e152212c2`.
Tested fix `1a539f1dd2ac1ee493b799aaf510e69e05a5282f`, branch
`codex/s03/328-public-percent-binding`. Shared calculator, sample fixtures,
financial producer, cash review/privacy, API contracts and CI are unchanged.

## Reproduction and correction

Cloudflare confirmed deployment `e9944abf-dc48-432b-a4e9-6d986d699030` successful
for exact mainccc31199 at https://e9944abf.gefi-1ns.pages.dev.
The normal public form on that revision displayed input3 but calculated a result
labelled0% growth,13-month runway and closing cash−4,179,837USD.
The form divided every rate by100 before the shared parser divided percentage
points once more: revenue3% became0.03%, margin72% became0.72%, and opex1% became0.01%.
Before DOM and screenshot retain this failure.

The public form now passes percentage-point text to the existing shared exact
parser once. It preserves formatted-money normalization, common validation,
stale-result download refusal, error focus and the existing local result/export
identity. No calculation formula or model version changed.

## Actual local verification

Node24.22.3/pnpm10.33.3/Next15.5.29 production build, current connected Chrome/CUA.
No headless browser was run. Local URL http://127.0.0.1:4206.

From `platform/`, with the pinned Node/pnpm PATH:

```sh
pnpm --filter @gefi/web test
pnpm --filter @gefi/web typecheck
pnpm --filter @gefi/web exec eslint src/components/site/runway-try.tsx src/lib/site/runway-inputs.ts src/lib/site/runway-inputs.test.mjs
GEFI_MODE=demo pnpm --filter @gefi/web build
GEFI_MODE=demo pnpm --filter @gefi/web exec next start --hostname 127.0.0.1 --port 4206
```

236/236 tests passed, zero skips; five new public-to-calculator integration tests.
Typecheck, scoped lint and production build passed. The tests include exact3%,
72% margin and1% opex binding through result/explanation/export, unchanged6%
baseline, decimal14.3%, zero/negative rates, missing/invalid/out-of-range inputs,
all monthly monetary bridges and input immutability. A mutation control reproduces
the old double conversion's13-month result.

At measured1440×1000,1024×1000 and390×1000:

1. Enter3 and keyboard Calculate:20-month runway, first negative cash September2028,
   closing−927,715USD, explanation3% and explicit browser-only privacy.
2. Enter−100 and keyboard Calculate: validation error; focus returns to
   `try-A-03`; the previous result is stale and Download is disabled.
3. Restore3, Calculate and keyboard Download: normal browser saves a distinct
  8946-byte JSON at each width. Exact expected filenames were read independently;
   IDs, canonical assumptions, explanation, summary, units and24rows agree.
4. The additional320px success view has no document overflow. This is not a
   separate320px full failure/recovery claim.

`independent-reference.py` independently computes the24 monthly rows from literal
documented inputs using50-digit Python Decimal, without calling the model.
All three actual saved downloads (72rows,360 financial values) are within
USD0.005. Expected closing−927715.40136763916702051231420801665611572775130608;
observed−927715.4013676387. Full expected/observed/differences, inputs, filenames,
byte counts and SHA-256 are retained. Repeated browser/test executions are not
summed as distinct tests or empirical observations.

## Integrated main acceptance, separate from the fix

On exact deployed mainccc31199, keyboard landing→Open the demo workspace→Home
and Leave the demo for the public site returned correctly. The sample identity,
6named checks over3Atlas sample runs, USD andJan2027–Dec2028 scope stay explicit.
This does not qualify edited runs, accuracy or every model.

Normal Home→Evaluation→Open recorded financial validation reached
`/evaluation/owner-reference`. The15/15 reference count measures frozen synthetic
cases against independent hand outputs, not independent people or fitted forecast
accuracy. Four criterion rows retain units and denominators. Predictive
GF-M49-FA staysfailed,2108scored entity-origin forecasts; the comparison interval
is not forecast coverage. ENG-28 stayspassed,976scored entity-origin units from
153entities at7origins, with synthetic holdout and entity-cluster interval.
Historical strategy backtest remains unavailable without a connected recorded
attempt, data/window/benchmark/capital/fees/slippage/execution scope.

Keyboard comparison with Venture portfolio displays incompatible measures and
retains the differences; selecting the same study reports Same study selected
twice. Focus returns to `h-compare`. Success and incompatible-state widths were
actually1440/1024/390, with no page overflow. The initial resize attempt targeted
another open tab: its requested1024/390 images actually measured1440 and are
explicitly named/excluded. The corrected measurements are in evaluation-layouts
and evaluation-recovery-layouts. The ENG-28 detail link reached the right
`/evaluation/evidence#eng28-heading`, retaining earlier failed attempts and144
excluded units. No study was executed or reclassified by opening these pages.

## Remaining gates

This is partial work. The corrected branch's exact Pages deployment and full
landing/model/calculation/privacy/next-action hosted walkthrough remain to be
verified after publication. #328 still requires its complete12-template matrix,
menu/selection/reflow and contact delivery recovery, with actual commercial and
privacy facts confirmed by their owners. Existing unconfirmed policy/pricing
entries remain visibly unconfirmed; no training/retention/recipient/region claim
is inferred. Broader #94/#96/#103 acceptance is not closed by this patch.

Cash evidence remains under its own current-main source and fixture scope.
Automatic approval review rejected the new disposable database's v2 admission;
that exact permission question remains pending. No workaround admission or
fresh current-v2 export is claimed. The user's #108 report-browser hold is
preserved; this public JSON download is not the report/PDF harness.
