# Scenario comparison fact contract1.0

Refs #191. `services/quant-engine/declarations/scenario-comparison-1.0.0.json`
binds the existing producer/import closure, original GF-M79 protocol/study,
input/output JSON Schemas, units, comparison horizon, rounding, missing behavior,
permitted use and exact limitations. Registry-compatible version is
`scenario-comparison-1_0_0`. It changes no producer or registered receipt and
enables no upstream run, model activation or language provider.

The [complete worked comparison](examples/scenario-identified-comparison.json)
uses public synthetic records `run-base` and `run-adverse`, not an executed stress
engine. Period,12-month horizon, EUR currency and `stress-semantics-v3` match.
Net income1200.50→−300.25 gives exact−1500.75 and a critical sign reversal;
relative change is unavailable. Provisions0→450 retains absolute450 and a null
relative value with `zero_baseline`. CET1 percent14.2→11.7 is−2.5 **percentage
points** and approximately−17.605634 **relative percent**, kept separate.
Supplied contributors−1.8/−0.5/−0.2 sum to−2.5 with exact zero residual; this is
arithmetic reconciliation, not causal evidence. A changed decomposition retains
a critical contradiction; absence of decomposition stays unavailable.

## Supported scope and identity

Inputs have decimal strings with up to18 integer and12 fractional digits and
explicit `currency_amount`, `percent`, `ratio` or `count` units. A count label
does not enforce an integer value in this1.0 profile. Monetary source records
require currency. Distinct run IDs must share numerical semantics, date range,
horizon1–1200 months, currency and metric/unit sets. Incomplete/failed valid run
records return `blocked/INCOMPLETE_RUN` without completed payloads. A caller's
`completed` flag and IDs do not establish authenticated source execution.

Exact Fraction arithmetic supplies deltas, thresholds and attribution residuals.
Displayed levels/deltas/contributors/relative percent round half-even at
`places`0–12. A zero/negative baseline or sign reversal leaves relative change
null with a reason even while absolute change computes. Scenario outputs remain
conditional; `causalClaims:unsupported` must survive into the narrative.

The declaration records two limits found while reading actual1.0 behavior:

- **Digest scope:** comparisonManifestDigest binds listed run/scenario IDs,
  result values, semantics, period, horizon, attributionMetric and algorithm
  version. It omits contributor and threshold lists. Changing a threshold leaves
  that digest unchanged while configurationSha256 and the full output/source
  payload change. It must not stand in for full configuration/artifact identity,
  source authorization or application-round acceptance.
- **Level precision:** level facts round at `places` but1.0 does not attach a
  rounded qualifier. With places0, source1200.50 displays1200. Consumers need
  declared precision and original result identity; they cannot label that level
  as an exact unrounded source value. A future explicit producer version can add
  complete comparison binding/precision metadata while preserving1.0 receipts.

These are retained scope limits, not passing claims about a broader profile.
The exact input configuration and source artifact hashes remain necessary. The
accepted shared validators/canonical serializer remain authoritative; this
model declaration creates no second result contract or cryptographic assurance.
A complete proof-required request remains blocked with `UNSUPPORTED_CAPABILITY`.

## Verification and handoffs

Run from `platform`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p test_scenario_declaration.py -v
```

The existing canonical Python evaluation group collects the gate. It validates
both schemas and exact producer/protocol/study hashes, replays all six registered
outcomes and checks full worked output against independent deltas/percent/
attribution arithmetic. It also exercises incomplete records, wrong run context/
units, manifest scope, rounded levels, false causal claims and unsupported proof.
No shared CI wiring changes.

S01 owns actual source admission, current project authority, activation and
retained shared results. The service's seven false-positive cross-source
conflicts remain an S01/S02 semantics handoff in #576/#580. Upstream stress runs
are synthetic records here. Configured/evaluated language and permitted register/
comprehension review remain provider-owner gates. #191 remains open for those
criteria and the explicit1.0 precision/binding limits above; no Closes claim.


Tested `843a1dceae027d5e912c5172569ee5772091de64`:8 declaration and6 owner tests passed, zero skips, with all6
registered outcomes replayed. Exact Python3.11.14/jsonschema4.23.0 environment,
file identities and results are retained in
[`scenario-declaration`](../../evaluation/results/scenario-declaration).
