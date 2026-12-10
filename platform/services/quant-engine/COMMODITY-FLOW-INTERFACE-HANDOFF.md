# GF-M05 calendar-validated observed-flow interface

Refs #118 and #81. Separately versioned `commodity-flow-interface-1.0.0` wraps the unchanged `commodity-flows-1.1.0` observed-arrival calculation. It rejects impossible ISO week-years and duplicate requested weeks and serializes the existing exact voyage quantity/error as rational JSON objects. It does not retrieve observations, forecast flows or prices, change coverage/arrival/revision calculations, or rerun an empirical holdout. Historical1.0/1.1 producer bytes and evidence are unchanged.

## Reproduced defects and resulting behavior

The existing1.1 entry accepts duplicate requested weeks and repeats the same corridor/week/cargo cell. It also accepts2021-W53, which `datetime.date.fromisocalendar(2021,53,1)` correctly rejects. Its full result cannot pass `json.dumps`: voyage quantity and relativeError are Python Fraction objects. The retained minimal before example has2cells but1unique key, accepts2021-W53 and raises the Fraction serialization error. The initial existing two-cargo fixture independently showed4cells with2keys.

The new interface requires distinct actual ISO weeks for requested periods and validates coverage weeks too. Duplicates fail DUPLICATE_WEEK; impossible week53/year0000/invalid syntax fail INVALID_WEEK. No period is silently removed. An arrival on1January2021 belongs to2020-W53, which remains valid. Voyage quantities and source relative errors are exact reduced `{numerator,denominator}` integer-string objects, without float conversion or display rounding. Existing cell displays retain twelve-place half-even rounding.

The worked source has a500barrel AIS observation and a customs observation of158.987294928m3 for the same vessel/voyage. The existing definitional conversion gives exactly1000barrels; customs wins the existing dedup priority. The source-declared0.1 relative error yields900..1100barrels. These are source-error bounds, **not calibrated confidence intervals**. With missing coverage, even a zero coverage floor leaves the estimate/interval null while the1000observed barrels remain visible. Exact whole-second receipt cutoffs, provisional arrival withholding, missing/zero/negative input distinctions and unavailable price impact are preserved.

## Concrete integration inputs

- Definition `model-commodities-flow-nowcast`, experiment `GF-M05`.
- Version ID `commodity-flow-interface-1_0_0`.
- Entry `gefi_quant.commodity_flow_interface.estimate_observed_flows`.
- Declaration/example `declarations/commodity-flow-interface-1.0.0{,-example}.json`.
- Worked configuration SHA-256 `d998a89ac458cb505ee2bf2c4f4c1495394e62a3edadf508842dd52e3342a6b0`.

Six producer/import files are pinned; complete import closure and deterministic Capability are checked by the existing shared declaration tooling. Shape schemas do not establish source rights or replace cross-field runtime validation. Availability remains planned, experimentStatus remains not_run, and proof-required returns blocked/UNSUPPORTED_CAPABILITY. Price impact remains unavailable/SEPARATE_VERSIONED_MODEL_REQUIRED, not zero error.

## Actual checks and reproduction

Source44aafccb; Python3.12.16/jsonschema4.23.0; Node24.22.3/pnpm10.33.3. From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests python -m unittest test_commodity_flow_interface test_commodity_flows evaluation/tests/test_gfm05_flow_interface_declaration.py
python evaluation/observe_commodity_flow_interface.py /tmp/new-flow-interface-observations.json
pnpm --filter @gefi/api exec node --import tsx --test ../../ci/tests/model-declarations.test.mts
GEFI_PYTHON=/path/to/python pnpm --filter @gefi/api exec node --import tsx ../../evaluation/results/s06-commodity-flow-interface/verify-declaration.mts /absolute/path/to/platform
```

17/17 Python tests pass:7new runtime checks,1new schema check and9existing commodity checks. Four existing shared declaration-checker tests also pass. The nonterminating m3 conversion is checked by an exact integer cross-product, not by a float or a rounded producer answer. The JSON schema rejects a float substituted for a rational, duplicate requested periods and an unsupported passed experiment claim. Input immutability and legacy parity are verified.

Twelve complete invented interface examples have zero expected/observed mismatches; all input/output/error bodies are retained. They are not added to test counts and do not measure real-source coverage or nowcast accuracy. See `evaluation/results/s06-commodity-flow-interface/` for actual commands, before/after observations, schema/pin results and SHA-256 inventory. Existing evaluation/quant discovery collects the two new test modules; no workflow changes are made.

## Remaining model acceptance

S01 must supply an allowlisted authorized execution path and bind the exact declaration, current project/source rights, snapshot, configuration, environment and retained artifacts. This interface itself neither enrolls a provider nor authorizes data use. S02 owns result admission and a preregistered port/time population and inherited holdout policy. S03 needs the supported run/result path and should distinguish observed quantity, coverage status, estimated output and provisional records.

A qualifying nowcast study still needs licensed point-in-time vessel/cargo/corridor observations with receipt/revision history and coverage, independently matched discharged quantities, frozen port/time roles and baselines/criteria registered before scoring. Price-impact assessment requires a separately versioned model and outcome source. Existing NOAA/BTS source qualification does not establish those permissions or matching targets. No real-world volume MAE, interval coverage, price-impact error or product activation is claimed; #118 remains open.
