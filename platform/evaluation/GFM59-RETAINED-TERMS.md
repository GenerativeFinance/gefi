# GF-M59 retained term identity — Refs #171

This bounded reader starts from main `bd0ca56ea848c602be274082d72526254e940760`
on isolated `codex/s13/171-retained-terms`. The GitHub destination is verified
GenerativeFinance/gefi. Original issue/comments, active claims, canonical ADR,
model specification, shared manifest/result/receipt contracts and #832 were read.
No applicable AGENTS.md exists in the checkout or its filesystem ancestors.

## Existing pricing evidence stays separate

#832 remains the pricing-limit, Greeks, barrier and financed paper P&L candidate
at exact inspected head `59ca8aec77fd3621a86ad9c02bcd38a03bee654e`.
Its 4,650-byte protocol SHA is
`231c60b5f6ad03d1a0f4138119ff0373f9dd317be981b2dc15bee4189b237d0d`;
its 6,982-byte report SHA is
`7ec56051a7d7d72397ea286cc3d2f7cf8074648466eb3c046fab0612d6872638`.
These Git blobs were read without importing or executing that scorer. They are
context, not an admitted runtime dependency. The #730 declaration, producer,
worked example and historical observed receipt are unchanged and SHA-pinned.
No option policy, Greek calculation, financial output or empirical score changes.

The accepted producer uses `convertible-arb-1.0.0`. `conversionRatio` means
shares per bond; coupons are amounts per bond at relative `timeYears`.
It does not supply an absolute contractual effective date, terms revision,
currency code or annual coupon rate. None of those can be inferred from the
coupon amount or the model version. Genuine source qualification and reviewed
contractual terms remain owner gates.

## Frozen independent fixtures

`apps/web/src/lib/m8/fixtures/convertible-retained-terms-v1.json` was frozen in
`aa98cf9a` before the checks ran. Its original ratio and coupon amounts come
from the unchanged accepted worked input. Dates, security/version identifiers,
amendments and unknown-field examples are authored **synthetic metadata**.
They are not authentic security terms, a new market population or a holdout.

| Retained fixture | Conversion ratio | Coupon schedule | Effective date |
| --- | --- | --- | --- |
| Original with later amendments | 0 shares/bond | 5 currency units/bond at each of years 1–5 | 2026-01-01 |
| Amended, zero coupon | 2 shares/bond | explicitly 0 at year 1 | 2026-02-01 |
| Unknown amendment | unknown | unknown | unknown |
| Known no payments | 2 shares/bond | explicitly empty | 2026-02-01 |
| Undated original | 0 shares/bond | original amounts at years 1–5 | unknown |

A true zero, an explicitly empty schedule and a missing schedule remain distinct.
The original selected `terms-v1` survives the later `terms-v2` and `terms-v3`
records; its coupon amounts, effective date and conversion ratio do not change.
The later unknown amendment does not erase that retained record. The historical
model version and the terms revision are displayed separately.

## Reader and existing route

`readConvertibleReceipt` calls the existing shared `checkExperimentReceipt`.
Shared manifest/configuration digests, project/model/run/attempt identity,
criteria/outcome and artifact receipt metadata checks execute first. The
model-local parsed snapshot then checks:

- Selected security, exact terms version and canonical snapshot digest.
- Unique versions, known amendment parents and strictly later recording times.
- Known effective/recorded dates do not postdate the recorded valuation date.
- Every displayed conversion and coupon amount/time matches the recorded bond.
- A declared unknown has a reason and a null recorded value; no zero default.
- Missing versioned provenance produces visibly unknown fields. It never looks
  up the current catalogue or substitutes its latest terms.

The model-local fixture field lives inside the existing free-form manifest
parameters; this is not a shared production terms schema or a terms registry.
Money/ratio/time literals remain strings. Bounds mirror the displayed accepted
producer terms (ratio up to 10,000; coupon amounts up to 1,000,000; relative years
strictly above zero and at most 50). No coupon rate or currency is fabricated.

The existing `/evidence/experiment` route renders the checked terms for convertible
receipts. It also exposes an explicitly labeled fixture selector with five
retained synthetic terms-check bundles. Those reference in-memory bundles were
actually admitted/read back on clean source
`e10d705083ea072064f087308cb02341ff6989d1`; they identify the **fixture reader**
engine, not an execution of the pricing producer. The unknown amendment's check
is inconclusive. A known metadata check passing is not a passed GF-M59 valuation
or empirical experiment. Reopening a fixture retains its old attempt identity.

The page's existing metadata-only limitation remains visible: uploaded receipt
metadata alone does not verify artifact bytes, current authorization or genuine
source rights. Shared repository tests verify their supplied artifact bytes at
reference admission, but there is no new durable source binding, activation,
permission or authorized financial execution. No real brokerage action occurs.

## Actual commands and bounded evidence

From `platform/apps/api`:

```sh
npm test -- src/model-results/convertible-terms.test.mjs
```

12 focused methods pass, including five complete shared-reference round trips,
all displayed assumptions, stale/current-version substitution, malformed and
missing provenance, unknown/zero distinctions, immutable history, shared
identity refusal, and source/archive pins. The route's retained example pack
must reproduce its checked projections exactly.

From `platform/apps/web`:

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

331 existing web tests pass. Typecheck passes. Lint has zero errors and one
unchanged `dashes` warning in `scripts/state-contrast-browser-check.mjs`.
The initial sandboxed production build could not fetch existing Google Fonts;
the normal network-enabled build passed. No font/build policy was relaxed.

A development test-placement attempt failed on Node's strip-only parsing of the
existing shared repository's TypeScript parameter-property constructor. Its log
is retained. Moving the reference-repository integration checks to the existing
API Vitest entry fixed collection without changing runners or shared classes.
No quantitative attempt was scored or replaced during this work.

Complete observed bundles/views, commands, logs, source/fixture digests and
checksums are retained in `evaluation/results/gfm59-retained-terms/`. Browser
checks and hosted checks are reported against their exact tested revision/URL
in the PR; a build alone does not count as browser or Pages acceptance.

## Remaining original issue gates

Keep #171 open. Full empirical GF-M59 remains `not_run`. #832 retains its own
review/checks, limits, Greeks, barriers and paper P&L scope. Genuine revision and
absolute effective-date binding must come from reviewed source terms and the
authorized execution/admission owner; the unchanged producer cannot provide
fields it does not emit. Current project-authorized durable artifact reads,
exact-version activation, permitted contractual/equity/credit/borrow data,
empirical value/hedge evaluation and complete workspace availability remain.
No excluded-system work, protection change, live execution or alternate registry
is included.
