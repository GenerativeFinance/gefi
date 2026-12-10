# Retained property refinance context — #158

Refs #158. Plan/fixed cases `949000f7` precedes execution. Build/application source
`a21250c8818d037c1225dc663b10d4ea8eca7d73`; tested browser revision
`4d8e8086d8782bc0ee50eb5896e18798f0bf9c8f` changes only the test keyboard sequence
after that build. Base `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.
Subsequent commits only archive/document evidence.

Route: `/models/re-acquisition-underwriter/refinance`, linked from the existing
model definition. Separate child reader; dated comparable adapter #714 and
base/downside presentation are not edited. Actual project execution remains
unavailable, as the parent page states. Public synthetic numerical records are
not accepted production receipts, lender approvals or a financing offer.

## Fixed population and actual results

| Case | New draw / old principal paid, USD minor | NOI per365-day year | Debt cash paid | Distribution | Funding shortfall | Exit debt / equity, USD minor |
|---|---|---|---|---|---|---|
| Original explicit annual refinance |600 /600|100|660|40|0|600 /400|
| Missing refi.ratePath |unavailable|unavailable|unavailable|unavailable|unavailable|unavailable|
| Refinance proposed after horizon |0 /40|100|100|0|560|560 /440|

Original old facility600 at10% ACT/365F, maturity2028-01-01. Replacement600 with
explicit0 reference rate, maturity2030-01-01. In the retained window, replacement
draw occurs2027-01-01 and old principal600 plus interest60 settle2028-01-01.
The annual kernel does not implement an atomic refinance at a single date.
Interest on old debt during the overlap is retained; zero new interest is an
explicit synthetic assumption, not omitted cost or a real quote.

Operating NOI100 excludes borrowing, debt costs, capex and tax. The operating
cash-on-cash ratio remains−7/5 despite a distribution40; refinancing cash is not
operating yield. Separate property cash path remains−1000,100,1100. Exit next-year
NOI100/cap100000PPM gives1000 gross sale,0 selling costs; debt and arrears
remain explicit payoff requirements, not recorded loan settlement. The view displays only this selected
exit, not the comparables owner's base/downside comparison.

Missing ratePath produces actual `INPUT_FIELDS` and no computed output. No rate0
fallback or earlier successful values are substituted. Future proposal2028-02-01
is outside the final2028-01-01 boundary; its variant input contains no replacement
draw in modeled periods. Existing operating cash100 pays interest60/principal40;
mandatory funding shortfall560 remains. Exit equity440 does not retroactively
cure the missed payment: investor IRR remains unavailable, overall scenario
unfunded. This is not an extension of the forecast horizon or a future draw.

`controls.json` preserves the original archived input/output plus two new authored
controls, actual Python environment and source-file pins to the authored expectations. The
original record is copied from its archived numerical source, not newly admitted
as a project run. `property_refinance.py --record` uses exclusive write and cannot
overwrite it. No original model/experiment/comparables file changed. No holdout was
generated or scored, no predictive/property investment performance is established.

## Binding and executed cases

The existing domain canonical/configuration digest and byte-digest primitives
bind the complete input, versioned synthetic financing annotation and actual
numerical outcome. The selected record digest is checked before returning a view;
changed principal, date, terms, exit context, source or output cannot reuse its
identity. Source-file SHA, public payload SHA and configuration-context digest
retain separate names. This does not supply current runtime authorization.

The adapter also refuses wrong currency/scale/horizon/facility maturity or a
freshly rebound annotation that claims the original600 draw occurs outside the
horizon. It does not independently re-solve the debt or underwriting calculation.
Full old/new terms, original property/investor cash paths, source identities and
exit assumptions remain in the actual downloaded selected record.

- Web normal Node test entry:325 passed,0skipped,10new readback/source/binding methods.
- Python:3new controls +5original underwriting +5comparables +7debt methods passed.
- Web typecheck, focused ESLint and production Next15.5.29 build passed.
- Actual Chrome158.0.8127.108, production server3358:15 success/recovery groups at
 1440/1024/390,0page errors. Checks model navigation, original dates/principal/
 terms, operating-vs-financing values, missing input, after-horizon shortfall,
 selected-download identity, rapid switching/Back, unknown selection/recovery,
 keyboard type-ahead/download, no horizontal page overflow and parent unavailable.
- Screenshots and real downloaded JSON are in `browser/`. Initial native arrow-key
 sequence did not change the select; its timeout/screenshot/log are retained under
 `initial-browser/`. A focused actual-browser probe confirmed native type-ahead
 `s` selects the first Synthetic option. Final replay uses that real keyboard
 action with the same unavailable-state assertions, not a mocked selection.
- Initial extractor invocation used the wrong relative hook path and failed
 before execution; correct root-relative invocation succeeded. No observation was
 overwritten and no numerical/financial assertion was relaxed.

Local runtime Python3.12.14, Node24.22.3, pnpm11.25.0 versus declared10.33.3;
existing dependencies reused with verify-deps-before-run=false. No dependency,
font, CI, protection or data-right policy changed. The build used authorized
network access for existing Google Fonts. Full source hashes in `validation.json`;
`index.json` hashes retained files except itself.

## Replay from repository root

```sh
# Read retained controls; no re-record or final holdout scoring.
PYTHONPATH=platform/services/quant-engine python3 platform/evaluation/property_refinance.py
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m unittest discover -s platform/evaluation/tests -p test_property_refinance.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p test_real_estate.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p test_real_estate_comparables.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p test_debt.py -v
node --import ./platform/apps/web/scripts/ts-extension-hook.mjs \
 platform/apps/web/scripts/build-property-refinance.mjs
pnpm --config.verify-deps-before-run=false --dir platform/apps/web test
pnpm --config.verify-deps-before-run=false --dir platform/apps/web typecheck
pnpm --config.verify-deps-before-run=false --dir platform/apps/web exec eslint \
 src/lib/m8/property-refinance.ts src/components/m8/property-refinance-reader.tsx \
 'src/app/(workspace)/models/[slug]/page.tsx' \
 'src/app/(workspace)/models/re-acquisition-underwriter/refinance/page.tsx'
pnpm --config.verify-deps-before-run=false --dir platform/apps/web build
GEFI_MODE=demo pnpm --config.verify-deps-before-run=false --dir platform/apps/web exec next start -p 3358
# Another shell; use a nonexistent output directory and an installed Chrome binary.
cd platform/apps/web
WEB_TEST_URL=http://127.0.0.1:3358 WEB_TEST_EVIDENCE=/tmp/property-refinance-replay \
 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
 node scripts/property-refinance-browser-check.mjs
```

## Original criterion assessment / remaining owner gates

| #158 original criterion | Observed scope / exact remaining gate |
|---|---|
| Version/schema/units/horizon/missingness | Original re-underwriting-1.0.0 unchanged; this model-local parser displays its annual365-day window/PPM/ACT365/NOI definition, original terms, refusal and outside-horizon status. Registry declaration/eligibility remains S01/#81. |
| Authorized version/snapshot/environment/artifacts | Exact public input/output/source/context archived and downloaded. No actual current-authorized project run/durable receipt. S01 must wire activation, source permissions, selected manifests, attempts and durable artifacts. |
| GF-M46 collected tests | Existing criterion was already checked; original7case study/#407 outcome remains. This slice adds10web/3Python methods and executes17old model/debt/comps methods. Hosted collection pending on this PR. |
| Shared result envelope/attempt preservation | Original outcomes retained; new controls explicitly numerical records, not invented admitted shared experiments or durable retries. S01/#73 admission/current rights and retry lineage remain. |
| Numerical CI/statistical tiers | Normal-entry local checks pass; no canonical CI edit. S02 owns hosted collection/promotion. No new statistical/empirical score. |
| Genuine UI/failure/evidence | Existing workspace child route, source-bound outputs/download and actual missing/late/unknown recovery verified. Parent availability stays unavailable. Live API execution, approved source/financing/exit assumptions and permitted empirical validation remain outstanding. |

S01 should supply a current-authorized selected input/output with manifest,
attempt, model/environment and output-receipt identity before connecting private
project records. Date-granular/atomic refinance requires an approved producer or
adapter beyond the annual window; never relabel the existing draw/settlement
semantics. Loan approvals, lender/default/covenant/penalty policies, permitted
dated comparables and empirical valuation remain separate. #714 adapter and
base/downside reader ownership are preserved. Keep #158 open. FZKML/live execution
excluded.
