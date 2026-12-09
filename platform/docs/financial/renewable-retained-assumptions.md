# #156 retained operational assumptions — plan and scope

Resume #806 exact e05c627063c43a4806f27f50ee186c600620f028; current main
6625746095e8f4ce96f0085d9c2d002ed41f4d4f merged normally. No duplicate PR.
Read #706 merged head c87e591889e6e1a9805178cbcc586143b21643bb; its cash adapter
and raw receipt remain separate. No producer, energy/cash/coverage calculation,
PPA settlement, activation, schema/CI or original asset/manifest edits.

Fixed conformance decisions committed before new candidate execution:

- Existing construction-paid retains1MW (1000milliMW), COD2026-01-31, annual
  degradation100000ppm(10%), zero completed anniversaries and retained fraction1.
  Its grid2026-01-01→2026-01-31→2026-03-02 is two30-day intervals, not calendar
  January/February. Per-period capacity factor100%, outage0hours, curtailment0%.
- Review-only capacity candidate doubles1000→2000milliMW. Original record/bytes,
  input, generation0/720MWh and financing must remain attributable to1000milliMW.
  An independent unchanged-kernel probe for revised input expects0/1440MWh;
  those probe outputs are not admitted/displayed as a current project result.
- Missing operational input candidate removes outageHours from the first active
  interval. No0 is invented; candidate remains blocked and original retained
  output stays unchanged. The unchanged producer must reject the missing field.
- A modified retained outage input paired with old output must be rejected,
  including after reserializing the envelope. Preserve bytes/source selection
  checks and all previous positive/negative finance/energy cases.
- Negative-price25%curtailment retains1MW, factor100%, outage0, annual10% but
  completedYears0/retained1; output18MWh and6MWh derived curtailment unchanged.
- PPA project version uses supplied blocks. Physical capacity, outage, annual
  degradation and curtailment assumptions are unavailable, not inferred from
  MWh, hours, finance or contract prices. Physical draft options must not apply.

Facts must show JSON pointers relative to the retained envelope, exact case/
model/source/execution and display-artifact identities. Changing a review draft
must never relabel the old result as current for the changed input. Draft state
resets on a new retained case; no run/save/publication is simulated. Financial
summaries keep existing calculations and formatting. Unknown/missing values and
unsupported profiles remain explicit. This is public synthetic conformance,
not a new statistical holdout or empirical resource/P50/P90 evaluation.

## Implemented scope

The existing #806 result route now has an operational-assumption section keyed
to the selected retained case/version. It shows capacity in MW/milliMW, COD,
annual degradation in percent/ppm, per-period factor/outage/curtailment, active
hours, completed degradation years and recorded retained fraction. Exact dates
and duration are shown: the construction fixture has30-day intervals; no
calendar-month relabeling occurs. Every displayed fact has its input/output
JSON pointer and existing artifact/source/execution identity.

A review-only double-capacity candidate shows1→2MW without changing the original
input or energy/finance display. The separate missing-outage candidate removes
the first active interval's outageHours and blocks that review draft instead of
substituting0. Neither candidate requests a run, save or admission. The retained
result is explicitly inapplicable to the changed candidate. Draft state resets
when the retained case changes. A PPA block profile has no physical draft control;
all four physical assumption categories remain unavailable.

The red regression reproduced a parsed-record gap: outage input could be changed
or removed while old output outage metadata still passed. Existing whole-asset
SHA checks already protected the published files; this was not a demonstrated
HTTP integrity bypass. The reader now requires the input outage and binds it to
the output field. No energy arithmetic, money formatting, cost/coverage math or
producer behavior changes. The initial failing regression is retained alongside
the passing checks. All old public artifacts and the manifest remain byte-exact.

## Reproduction

From repository root, Python3.12 and Node24:

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_renewable*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_renewable test_m44_renewable_acceptance test_renewable_ppa_project test_m44_ppa_settlement test_project_finance -v
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_gfm_s03_project.py -v
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --port 3254
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/renewable-assumptions-browser-check.mjs
WEB_TEST_URL=http://127.0.0.1:3254 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/renewable-result-browser-check.mjs
```

The new6 Node/4 Python tests use existing collectors. The Python capacity probe
executes the unchanged kernel on a separately copied revised input and checks
0/1440MWh against hand-derived expectations; old0/720MWh and full old financial
output remain exact. Missing outage is rejected as INPUT_FIELDS/interval. This
is synthetic conformance, not an admitted candidate project execution, empirical
performance or resource probability. The UI reports no new execution.

## Original criteria and exact gates

| #156 criterion | Scoped observation / remaining gate |
| --- | --- |
| Versioned schemas/units/horizon/missing values | Existing1.1.0 and separate PPA version unchanged. Source fields/units/date semantics visible; approved operational dataset/assumption revisions still need owner integration. |
| Authorized runs/model/data/provenance/artifacts | Existing public case/source/execution/byte binding reused. No retained private project run/receipt or currently authorized assumption resolver exists here. |
| Collected GF-M44 checks | Old exact outputs and registered study preserved; new assumption identity and candidate rejection tests add no statistical score. |
| Shared attempts/results/retry | Original reader recovery/late-response isolation preserved. Local review drafts are not shared model revisions or new attempts. |
| CI and empirical validation | Normal counted tests/build run; hosted/deployed results separately reported. Calibrated resource, matched weather/price and permitted operational inputs remain missing. |
| Truthful UI availability/failures | Existing result reader extended; PPA unknown physical fields and incomplete review draft explicit. Authorized activation/rights/session/receipt and exact deployed acceptance remain open. |

#706 owner coordination is posted; adapter input/cash bridge and original
f3bd35367d460440bed688dcefa65e6f429d904d3ffab5a941ecf67dd9d2f1f2 receipt are
unchanged. S01 owns activation and model/dataset/attempt authorization; S03 owns
production presentation adoption. Project-specific PPA/default/tax/legal terms,
calibration, native popup/screen-reader and hosted-preview acceptance remain
separate gates. #156 stays open; no source fixture is a private-result fallback.

## Executed verification

Source `716946c9c5024b2c5ac87ab488cfec08dd4e174e`:334/334 web methods
(including6 new),9/9 renewable evaluation methods (including4 new),21/21
unchanged producer methods and5/5 registered project-group methods pass; zero
failures/skips. Typecheck, lint and normal production build pass (one existing
unrelated lint warning). Original8 complete outputs replay exactly.

Existing browser regression records28 passing observations/9 screenshots across
1440/1024/390, including prior navigation/focus, same-case, bad selection/private
run refusal,503/retry, byte substitution and late-response isolation. The new
assumption journey passes those3 widths with zero page overflow/errors, proving
source field values, candidate separation, unchanged energy/financial text,
missing-outage unavailable state, case reset and PPA unsupported physical fields.
Native select-popup arrow behavior remains unverified; disclosure/table keyboard
focus and browser option changes were exercised. All captures use the exact
committed source. Hosted/deployed acceptance is separately pending.

The unchanged public manifest SHA256 remains
`1cb58955a6b8b72128930f1bdd18cb0b87463de7006de0030231bdd971b0af3b`.
Initial failed binding regression, passing logs, full offline capacity/missing
probe, both browser reports and screenshots are retained in the
[verification index](evidence/renewable-assumptions-2026-12-08/verification.json).
The capacity probe measures energy scaling only; unchanged supplied capex/costs
establish no expansion-financing viability. Python3.12.14/Node24.22.3/Next15.5.29
used pnpm11.25.0 fallback/dependency reuse; declared pnpm10.33.3 is unchanged.
