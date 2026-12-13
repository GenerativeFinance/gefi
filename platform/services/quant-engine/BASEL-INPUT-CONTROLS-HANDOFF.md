# GF-M84 supplied-pack arithmetic controls

Refs #196, #81. New separate producer `basel-rwa-controls-1.0.0` calls the unchanged `basel-rwa-1.0.0` kernel. The original registered eight-case/26-execution GF-M84 numerical study remains passed. This new input-control supplement is unregistered, experiment `not_run`; no institutional predictive or regulatory validation is claimed. FZKML is excluded.

## Concrete defects and bounded correction

A negative guarantee of -1 on the authored synthetic book previously became protected exposure -1 and exact RWA102.8. A negative deduction -1 previously increased CET1 from gross20 to21. The new entry refuses both before calling the old kernel, including nonbeneficial or unresolved guarantee branches that formerly ignored the malformed amount. Complete old inputs/outputs are retained in `evaluation/results/basel-controls-2026-12-07/references.json` as reproductions, never expected acceptable answers.

Guarantee coverage and deduction-only lines are nonnegative; deduction IDs unique. AT1/Tier2 are nonnegative supplied components. Gross/net CET1 can be negative: gross20 less deduction30 returns CET1-10, ratio -5/39, minimum not met. No clamping, eligible-capital certification or balancing plug. A reversal/addition needs another explicit contract, not a negative deduction. Nonnegative overcoverage remains capped at eligible exposure; nonbeneficial protection stays unapplied. Missing classifications and zero RWA keep ratios unavailable.

IRB numerical domain checks require 0<=PD floor<1, LGD0..1, positive maturity, positive `1-1.5*b` and nonnegative `1+(M-2.5)*b`, where `b=(.11852-.05478*log(max(PD,floor)))^2`. Existing kernel bounds still apply. These checks prevent invalid normal quantiles and negative maturity multipliers; they do not prescribe lawful floors, maturity or LGD. Nonfinite/negative IRB weights or negative RWA are refused. Existing per-row signed64 monetary posting, exact SA fractions, half-even RWA and supplied-pack classifications remain intact; aggregate sums can exceed signed64 and are decimal strings.

The profile bounds exposures1..5000, caller approval records0..8, deductions0..256, LTV bands1..64, off-balance/collateral arrays0..64 each. Combined deductions, approvals, bands, off-balance, collateral and guarantee rows cannot exceed20000; refusal precedes legacy serialization/evaluation and never truncates. Lookup IDs are validated before dictionary operations. LTV edges increase strictly, with only the final edge unbounded. Policy validity preserves upstream start-inclusive/end-exclusive dates.

## Worked equations and actual evidence

Illustrative EUR minor-unit input, not a legal policy: EAD=100+40*0.5=120; adjusted collateral=20*(1-0.1)=18; net102; protected30 at weight0.2 plus unprotected72 at weight1 => RWA78. CET1=20-1=19; Tier1=22; total24. Exact capital ratios19/78,11/39,4/13. The supplied minimums are illustrative, not verified jurisdictional rules.

- 16 new producer methods plus6 old Basel methods:22 passed.
- 5 model-local declaration/retention methods passed, including original GF-M84 replay.
- 64 authored SA configurations:832 exact comparisons, tolerance0, plus7 complete refused inputs. Expected equations use independent `Fraction` expressions and `round(Fraction)`; no produced answer enters the oracle.
- Maximum5000 exposures/20000 nested rows retains all5000 rows and RWA489960. Row20001 is refused. Two signed64-max exposures preserve aggregate18446744073709551614 and total capital27670116110564327421.
- Existing shared TypeScript declaration tests:4 passed. The shared checker verifies all6 source pins and complete import closure, correctly classifies this as `separate_producer` from admitted original GF-M84. The actual Node consumer passed1664 digest/BigInt/identity checks over64 configurations. This is not registry admission.
- Full quant discovery at initial base92d0b39a collected1436, passed1431, with the same5 pre-existing macOS archived float-comparison failures (fixed income arbitrage, pairs, reversal, fund PME, statistical arbitrage). Current-main2e860350 rerun collected1457, passed1452, with the same5 failures. Exact commands are retained in the evidence manifest. No archive or tolerance was changed.

The committed worked example and complete grid outputs are SA-only exact observations. IRB outputs are structurally validated and the existing published four-decimal references and1e-12 replay checks retained; no new whole-output archived libm equality is introduced.

## Reproduction and adoption

Run from the repository root using Python3.11+ with the repository evaluation dependencies installed:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/services/quant-engine/tests -p 'test_basel_rwa*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_basel_controls_declaration.py' -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python platform/services/quant-engine/tests/record_basel_controls_reference.py --verify
```

The closed model-local declaration and example provide S01 the unchanged input shape with stricter controls, exact output shape, version, source closure and configuration digest. Python callable: `gefi_quant.basel_rwa_controls.basel_rwa_controls`. S01 must bind this distinct version, current project activation, permitted snapshots, authoritative policies/approvals, durable job/receipt and current read rights before supported API availability. No parallel registry or evaluation system was added. S01's merged #700 aggregate floor/buffer producer remains separate and untouched.

Remaining #196 gates: authoritative effective jurisdiction/rulepack and legal eligibility, qualified capital/reversals, applicable standardised/IRB restrictions, complete credit/operational/market and leverage scope, approved floor/buffer integration, institutional validation and authorized product exposure. Historical CRE22 guarantee paragraphs are context only, not an effective jurisdictional adoption: https://www.bis.org/committees/bcbs/basel-framework/standard/cre/22/inforce/2019-12-15/published/2019-12-15 . No compliance approval or regulatory certification is supplied; #196 stays open.
