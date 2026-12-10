# Recorded IPO offering review · #143

The IPO model specification links to the recorded financial validation reader with an exact `ipoScenario` selection. The notice, calculation, and receipt all follow that selection. An unknown selection has no receipt or result.

The projection reads the full qualifying receipt from [#813](https://github.com/GenerativeFinance/gefi/pull/813) at `aed224694ee24cf739b28369f335daac94388579`. It checks the receipt SHA-256 before selecting fields. The unresolved conversion comes from the original pinned `ipo-2026-12-04` study, whose exact observation carries an error instead of a calculation. No offering mechanics or registered study is rerun.

| Recorded scenario | Low USD 0.10/share | High USD 0.20/share | Primary dilution |
| --- | --- | --- | --- |
| Mixed primary and secondary offering | Issuer net USD 2.09. Selling-holder net USD 1.10. | Issuer net USD 4.23. Selling-holder net USD 2.21. | 23/123, displayed as 18.7% |
| Secondary-only sales | Issuer net −USD 0.05. Selling-holder net USD 1.10. | Issuer net −USD 0.05. Selling-holder net USD 2.21. | 0% |
| Offering with unresolved funding | Blocked. Issuer gap USD 0.05 and seller fee gap USD 0.88. | Blocked. Issuer gap USD 0.05 and seller fee gap USD 0.00. | 0% in the blocked calculation |
| Unresolved conversion terms | No calculated proceeds. | No calculated proceeds. | Unavailable because conversion is unresolved |

The reader gives gross primary and secondary proceeds their own rows. Calculation diagnostics for the blocked scenario remain labeled as such. The available result is fixture-only, with indicative inputs and no authority to price or fund an offering.

## Reproduce

From the repository root:

```sh
git fetch origin refs/pull/813/head
PYTHONDONTWRITEBYTECODE=1 python3 platform/evaluation/gfm30_ipo_reviewer_fixture.py | \
  cmp - platform/apps/web/src/lib/m8/ipo-review-fixture.json
```

With the demo web server running, from `platform/apps/web`:

```sh
node --import ./scripts/ts-extension-hook.mjs --test \
  src/lib/m8/report-format.test.mjs src/lib/m8/owner-evaluation-readable.test.mjs
WEB_TEST_URL=http://127.0.0.1:3289 node scripts/ipo-review-browser-check.mjs
```

At `68905df46beadf3eda2511b6f11b98c6d9842661`, the projection matched byte-for-byte. All 11 focused reader/format tests passed. Web typecheck and focused lint passed. Chromium passed at 1440, 1024 and 390 px on a local Next demo server. [Retained observations](browser-observed.json) cover keyboard selection, primary and secondary labels, both indicative prices, reload, Back, pinned receipt, unavailable terms, and no writes or page errors.

## Remaining acceptance

The readback meets the bounded synthetic presentation goal. An approved executable model registry declaration and authorized tenant/model/configuration/dataset execution and artifact receipt are still required. Durable review, export and shared attempt ingestion remain separate from the synthetic display. The issuer proceeds, selling-holder proceeds and dilution still carry the original study limitations, including approval terms, multi-holder structures and market pricing.
