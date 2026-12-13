# Growth-equity definition help — Refs #142

Branch `codex/s08/142-definition-help`, current-main base
`8ff9ab76ee1520882232de18c9179b89ba06f41b`. Application/browser source
`19207451fc4788ce1492946636fc666382e3f516`.

## Delivered surface and evidence

`/models/growth-equity-model` now explains one primary/secondary distinction and one supplied preference
assumption using already verified #825 examples. #825 is merged at
`f5d37c71b86051d3e88bd628cb90dc1afba2a066` and is contained in this base. #893's workspace comparison at
`84476627446ff778e4551b7edd3946fd2d5699b6` remains unchanged; no foreign branch write was required.

The small help projection selects three cases from the exact retained report:

`platform/evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json`

SHA-256 `b8e4376b9b493ebf65e3ae6fdbe4a738d772df87b6b3be2c36d39816afa7e31c`.
The report retains implementation revision `7cb87dcf1973ba1efb004b94fd639111218b8111`, model
`growth-equity-1.0.0`, scope `public_authored_synthetic_numerical_conformance`, admission `not_admitted`
and ordinary-output experiment status `not_run`. No producer or new experiment executes to render help.

| Funding example, USD minor units | Primary only | Secondary only |
| --- | ---: | ---: |
| Investment purchase |200 |200 |
| New company funding |200 |0 |
| Selling-holder proceeds |0 |200 |
| Company opening cash |50 |50 |
| Company closing cash |250 |50 |
| Outstanding units after transaction |120 |100 |

Both cases have zero issuer/investor fees and entry date2026-01-01. Primary issuance creates new units;
the accepted secondary-common transfer leaves the existing unit count unchanged. The help follows this
explicit capitalization basis and distinguishes company funding from selling-holder liquidity.

The preference example is `primary-below-breakpoint`: a supplied **1× non-participating preference** with
an `elect_common` conversion right. On the recorded2027-01-01 exit,600 USD minor units of distributable
equity pay200 to primary and400 to remaining common. The recorded election is `preference`. A retained
preference and a converted-common payout are alternatives; the help does not add both. Entry company cash
is not added again to the supplied exit equity. Rights and results remain specific to the authored terms.

The displayed amounts use the shared exact minor-unit formatter:200 minor units is **USD2.00**, not USD200.
Source links are pinned to the report commit and case anchors, verified through the GitHub connector:

- [`primary-only`, /cases/0, line368](https://github.com/GenerativeFinance/gefi/blob/f5d37c71b86051d3e88bd628cb90dc1afba2a066/platform/evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json#L368).
- [`secondary-only`, /cases/1, line526](https://github.com/GenerativeFinance/gefi/blob/f5d37c71b86051d3e88bd628cb90dc1afba2a066/platform/evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json#L526).
- [`primary-below-breakpoint`, /cases/3, line845](https://github.com/GenerativeFinance/gefi/blob/f5d37c71b86051d3e88bd628cb90dc1afba2a066/platform/evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json#L845).

## Availability and browser acceptance

The visible labels distinguish **Available · synthetic numerical evidence**, **Unavailable on this
definition page** for authorized execution, and **Not measured by these examples** for predictive
performance. The source disclosure retains `not_admitted`, model version, money units, report digest and
case pointers. The existing executable-version-unavailable state remains visible. Help has no run control.

Supported in-app browser against production Next (`GEFI_MODE=demo`, localhost:4416) passed at
**1440/1024/390**: all four funding rows, share-unit distinction, preference values/election wording,
availability labels, exact source hrefs, keyboard table/disclosure access, reload and catalogue/Back
restoration. Expanded source details fit at all widths; no page overflow or captured errors. A different
model definition was checked to confirm this help appears only on the Growth Equity definition.

Current proof of work is local production-browser acceptance; hosted deployment and authorized project
execution are not claimed. No separate browser automation script was executed.

## Actual commands and results

From `platform/apps/web`, Node24.22.3 / Next15.5.29 / frozen pnpm10.33.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/growth-equity-definition-help.test.mjs
npm test
npm run typecheck
npm run lint
npm run build
```

Results: **5/5** focused tests and **467/467** normal web tests, zero failures/skips. The focused tests bind
copied values and exact source anchors to the retained report, independently check the primary/secondary
funding distinction and units, preserve the supplied preference/election, and test availability scope.
Typecheck and production build pass. Lint has zero errors and one existing unrelated unused-variable warning.

From the repository root, Python3.12.16:

```sh
PYTHONPATH=platform/services/quant-engine python -B -m unittest discover -s platform/services/quant-engine/tests -p 'test_growth_equity*.py' -q
```

The unchanged growth-equity tests pass **13/13**. No original study outcome, holdout, calibration threshold
or producer was changed or rescored. The historical GF-M29 numerical experiment and the #825 retained
results keep their original identities.

Full expected/observed values, logs, source identities, browser observations/screenshots and SHA-256
manifest are in `evidence/growth-equity-definition-help-2026-12-09/`.

## Ownership and remaining issue gates

Coordination is on #893 comment7536559184 and #57 comment7536584543. This is a complementary definition-help
slice, since #893 owns the workspace scenario comparison. Only model-local help/component/projection/tests,
a two-line conditional hook on the shared definition page, and verification documentation changed.
The workspace comparison, exit waterfall/bridge, model producers, accepted report, research specification,
registry/API/authorization and CI remain unchanged.

#142 stays open for reviewed declaration/status and input-security policy, GF-M29 allowlist/activation,
current rights, admitted shared manifest/attempt/result/receipt readback, supported unresolved-term result
semantics and the authorized product journey. Empirical predictive claims need permitted point-in-time
inputs and separately registered evaluation. This help establishes no performance, legal or investment
approval.
