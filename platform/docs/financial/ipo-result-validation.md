# IPO result validation: synthetic worked evidence

`gefi_quant.ipo_result_validation.validate_ipo_result(expected_input, result)` checks the financial and context output of `ipo-1.0.0` against independently supplied expected inputs. It does not execute the producer. It uses exact rational shares and independently implemented Decimal half-even fee posting. Passing this check does not authorize a run, establish security-holder rights or determine an offering price. [Issue #143](https://github.com/GenerativeFinance/gefi/issues/143) remains open.

The original GF-M30 measurement already recomputes aggregate converted shares, fees and issuer cash. This addition makes those checks reusable at a result boundary and checks named security allocations, every price label, currency/version, lock-up metadata, exact schema and per-price fee-block states. A zero residual supplied by the result cannot override the expectations. The caller must obtain and authorize the expected configuration independently of the result. This PR does not connect the checker to an authorized service route.

## Worked offering

All values below are deliberately small **synthetic USD minor units**, not market observations. Prices are minor units per post-split common share. There are 60 common shares and 20 preferred units converting at 2:1: 100 common shares before offering. New primary shares are 20 plus 3 exercised extra shares; secondary sales are 10 plus 2 existing extra shares. Offer lots are already post-split. The supported extra-share policy has no borrowed shares.

Post-offering shares are `100 + 23 = 123`. Offered shares are `23 + 12 = 35`; retained existing shares are `100 - 12 = 88`. Thus `35 + 88 = 123`, public ownership is `35/123` and primary dilution is `23/123`. Secondary sales change ownership but create no shares.

| Result (USD minor except price) | Low: 10 minor/share | High: 20 minor/share |
| --- | ---: | ---: |
| Primary gross (23 shares) | 230 | 460 |
| Secondary gross (12 shares) | 120 | 240 |
| Issuer underwriting, 7%, half-even | 16 | 32 |
| Seller underwriting, 7%, half-even | 8 | 17 |
| Issuer fixed fees | 5 | 5 |
| Seller fixed fees | 2 | 2 |
| Issuer net proceeds | 209 | 423 |
| Seller net proceeds | 110 | 221 |
| Issuer closing cash, opening cash 0 | 209 | 423 |

At the low endpoint, `230 + 120 = 209 + 110 + 16 + 8 + 5 + 2`. At the high endpoint, `460 + 240 = 423 + 221 + 32 + 17 + 5 + 2`. Issuer closing cash is opening cash plus issuer net proceeds only.

The other frozen cases establish:

- A 2:1 split doubles each named converted holding and every offer lot, while prices halve to 5/10. Pre/post shares become 200/246; proceeds and ownership fractions stay unchanged.
- A 3:2 conversion combined with a 3:2 split gives 90 common and 45 converted preferred shares, then 147 post-offer shares after 12 primary shares. The six secondary shares give public ownership `6/49` and primary dilution `4/49`.
- Separate half-even postings include issuer ties `1.5 → 2`, `4.5 → 4` and seller ties `0.5 → 0`, `1.5 → 2`. A self-consistent half-up producer mutation is rejected.
- Primary-only issuance funds the issuer; secondary-only sales leave shares at 100 and issuer cash at 5 at **both** prices (opening 10 less fixed issuer fee 5), while sellers receive 110/221.
- With opening cash 0 and issuer fee 5, the issuer funding gap stays 5 even when sellers have a surplus. Seller fixed fees of 200 produce a separate low-price shortfall of 88. Both endpoints remain `blocked_fee_funding` because of the issuer deficit.

## Frozen population and actual execution

The [plan](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-plan.json) and [seven hand-derived cases](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-inputs.json) were committed at `ae06859bdcdf1e8480cd7551542cf44a454bd4b9` before implementation and scoring. This is deterministic conformance, with no fit, tuning, holdout selection or market-performance inference.

Qualifying tested source: `5a3757f7ec26404a2feb9f3fb0904e6e2661b211`. The [raw receipt](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-observed.json) retains inputs, complete outputs, checks, mutation failures, subprocess test log, original experiment replay, source hashes and environment. The [summary](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-summary.json) maps the raw results to the frozen plan's metric names.

| Frozen criterion | Actual | Threshold |
| --- | ---: | ---: |
| Genuine cases accepted | 7 cases | 7 |
| Hand-expected mismatches | 0 fields | 0 |
| Forged results accepted | 0 of 27 mutations | 0 |
| Original complete receipt differences | 0 fields | 0 |

Each genuine result has 56 validation checks. Corruptions include per-security redistribution preserving total shares, mislabelled/missing/duplicated endpoints, fee/cash redistribution preserving residuals, secondary cash entering issuer funds, suppressed funding blocks, substituted context and malformed fields. **16 focused unittest methods passed, 0 skipped**: 12 new methods plus 4 original IPO methods. The existing canonical Python collector independently collected/passed all 12 new methods, with 0 failures/skips; no CI configuration changes were needed. Hosted PR checks are reported on the PR, separately from these local outcomes.

The original `ipo-2026-12-04` complete receipt replays unchanged: 7 cases/22 checks. The original registered GF-M30 experiment also replays passed: 7 cases/9 executions, with zero share, proceeds and issuer-cash residuals and zero reexecution mismatches. Its source, protocol and archived receipt are unchanged. [Original experiment evidence](../../evaluation/GFM-EXPERIMENTS-S03.md). The separately merged [comparables #712](https://github.com/GenerativeFinance/gefi/pull/712) remains outside this claim; see [its evidence](ipo-comparable-range.md).

The qualifying execution used Python 3.12.14 on macOS arm64: 0.126052 seconds wall time and 36,995,072 bytes observed peak **parent-process** RSS. Test-subprocess RSS is not aggregated; these are observations, not enforced system limits. Monetary cost is unavailable. No market-data feed, live pricing or empirical investment utility was measured.

| Artifact | SHA-256 |
| --- | --- |
| Plan | `bdab555e80a98e979a8e69693594f8394b9be2774d78cbf9378e99fb39242f51` |
| Inputs | `3db54c53739f8e79f15bf8be7ccdaae9118e71ae5d48abf8bf1e02ad9ec51ac3` |
| Qualifying receipt | `30a1f10b2d6c632ba7bce85cf669ea5db18b4b82a6b064c33de3811a44ed9ab0` |

The first execution passed numerically but recorded the plan commit while validator files were still untracked. Its [raw receipt](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-uncommitted-observed.json) is preserved unchanged and **does not qualify as committed-source evidence**. The [provenance note](../../services/quant-engine/tests/reference_studies/ipo-result-validation-v1-provenance-note.json) explains the defect. The recorder now refuses a dirty checkout and overwrites no receipt. The clean-source rerun above used the same frozen inputs, formulas and thresholds.

## Replay

From `platform/services/quant-engine`, using a supported Python 3.12 environment:

```sh
PYTHONPATH=.:tests python -m unittest -v test_ipo_result_validation test_ipo
PYTHONPATH=.:tests python tests/record_ipo_result_validation.py --output /tmp/ipo-validation-new-attempt.json
```

The output path must be new and the source checkout clean/committed. On the recorded host, `python` was `/private/tmp/gefi-s04-model-validation/bin/python`. Compare financial checks and pinned artifacts, rather than expecting identical runtime/source-revision fields in a new attempt.

The canonical collector was also executed from the repository root:

```sh
PYTHONPATH=platform/ci python - <<'PY'
import run
code, counts = run.run_python_suite(
    run.ROOT/'services/quant-engine/tests', 'test_ipo_result_validation.py',
    extra_paths=(run.ROOT/'services/quant-engine',))
print(counts)
raise SystemExit(code)
PY
```

## Criterion handoff and remaining gates

| #143 criterion | Observed scope and remaining requirement |
| --- | --- |
| Model version/schema/units/rounding/limitations | Existing `ipo-1.0.0` plus this checker and worked evidence establish bounded numerical behavior. A registry declaration and approved input/output contracts remain required for activation. |
| Authorized runs/provenance/artifacts | Local source/input/output identity is retained. Authorized tenant/configuration/version/dataset binding and service-produced artifact receipts remain required; IPO is not enabled in the valuation producer allowlist. |
| Meaningful collected GF-M30 checks | Existing admitted study/registered experiment preserved and replayed; 12 new methods collected and passed through the canonical collector. |
| Shared attempt envelope/retained retry | Original admitted GF-M30 evidence remains intact. New model-local conformance receipts are not a substitute for authorized application attempts or shared envelope admission. |
| PR numerical CI / broader tiers | New tests match the existing counted quant-engine suite. Hosted checks must pass on the actual PR revision. No predictive utility claim follows from arithmetic. |
| Shared UI availability/failures/evidence | This document supplies a worked result and failure-path handoff. Authorized run/review/export UI remains with its owner; no UI or API activation is included. |

Conversion approval flags remain supplied assertions. Per-holder rights, multi-holder/staged lock-ups, borrowed greenshoe, full pro-forma statements, access/view/export logging and permitted real comparable/pricing inputs require their corresponding approved implementations and workflow evidence. The existing single-expiry lock-up is a permission date, not a sale forecast. Issue #143 cannot close from this numerical validation slice.
