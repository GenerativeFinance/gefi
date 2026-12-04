# Session 06 follow-on adapters: GF-M42 to GF-M45

Refs #154 #155 #156 #157. Each adapter composes, or feeds, a producer that
Session 03 already merged, and leaves that producer unchanged. Common
behaviour matches `RELATIVE-VALUE-TRADING-HANDOFF.md`:

- strict fields and a configuration digest;
- `experimentStatus: not_run`;
- `proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`;
- outputs carry `permittedUse` and `limitations`.

Money is in integer minor units, posted half-even once per stated quantity.

| Issue | Entry point | Version | What it adds | Limits |
|---|---|---|---|---|
| #154 GF-M42 | `project_finance_sensitivity.project_finance_sensitivity` | `project-finance-sensitivity-1.0.0` | Declared one-at-a-time ppm shocks to revenue, cash opex, tax, maintenance capex or construction capex (by phase). Also construction delays: operating drivers move later; debt actions and test dates stay contractual; drivers pushed past the horizon are dropped and counted. Each scenario re-runs `project_finance` unchanged and returns minimum DSCR, breach dates, funding shortfall, max reserve shortfall, debt tail, sponsor distributions and deltas against the base. Scenarios are ordered by a declared attribution rule. | There is no probability weighting, and no assumption is revised to restore compliance. The kernel's `fundingShortfallMinor` includes reserve deficits. A construction capex overrun can close the period with **negative cash** while still reporting the shortfall; this is existing kernel behaviour, recorded here for Session 03/01 review. |
| #155 GF-M43 | `tariff_escalation.tariff_escalation` | `tariff-escalation-1.0.0` | Indexed escalation (lag, pass-through, per-period floor and cap), fixed-rate escalation or none. The cap is either escalated or fixed nominal. Rounding is half-even once per period on base × exact cumulative factor, so it never compounds. Discretionary adjustments are kept separate from contractual values. Real values use a supplied deflator. `infrastructureDriverTariffs` is the exact tariff/cap fragment that `infrastructure` reads (tested end to end). | The index path and its publication timing are supplied. Other contract wordings need review. |
| #156 GF-M44 | `ppa_settlement.ppa_settlement` | `ppa-settlement-1.0.0` | Settlement within a period over generation blocks, for three contract types: fixed-price physical, two-way CfD and one-way floor. Volume is either a pay-as-produced share or a baseload MW profile; baseload shortfalls are bought at the reference price, which is the shape risk. An optional negative-price suspension applies. The physical envelope is MW × hours. A one-block two-way CfD reproduces the `renewable` blended-price identity exactly. | `renewable` still takes blended prices for each period; combining the two needs a #81 adapter. No tax or incentive rules, imbalance penalties or price forecasts. |
| #157 GF-M45 | `re_development_appraisal.re_development_appraisal` | `re-development-appraisal-1.0.0` | Runs `re_development`, then marks unsold units at the horizon with supplied per-phase values, haircut and selling cost, and marks receivables with a collection fraction. Returns appraised terminal value, profit and MOIC labelled `appraised_not_realised`. Realised metrics are copied unchanged and stay null when incomplete. On a fully realised path the appraised profit must equal the realised profit (enforced). | Appraisals are assumptions. No holding cost, time value or sale timing is applied. |

## Checks

`tests/test_m42_*.py` … `tests/test_m45_*.py` run in PR CI as the required
counted group `python-project-finance-adapter-tests`. Local results: 13
collected, 13 passed; full quant-engine suite 452 passed.

Each file includes hand-computed reference cases run through
`reference_study.execute`, built on the merged Session 03 fixtures:

- GF-M42: a 25% revenue cut breaching both years, a one-period delay leading to
  default stop, a capex overrun, and a unit multiplier that reproduces the base.
- GF-M43: lag, the cap on growth, deflation floor, non-compounding rounding,
  binding nominal cap, real conversion and a missing index.
- GF-M44: full hedge, negative-price suspension, floor, physical share,
  baseload shape risk, half-even posting and the envelope check.
- GF-M45: an unsold-unit mark, a zero-value stress, agreement on the complete
  path, and the required-appraisal and horizon-date checks.

## Not done

#81, #73 and #67 integration, API/UI work, calibrated data and preregistered
studies remain with their owners. GF-M42 to GF-M45 remain `not_run`.
