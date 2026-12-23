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

> Superseded in part (2026-12-14): both limits below stay true of the pinned 1.0.0 producer and its receipts. The
> separate successor `scenario-comparison-1.1.0` (#1066) addresses them for new outputs; see the dated section at the
> end of this file.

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

> Superseded in part (2026-12-14): the seven-conflict S01/S02 handoff below was resolved by #613 (shared grounded-fact
> same-quantity semantics; the seven false `contradictory_source_values` pairs are now zero). The other handoffs in
> this paragraph remain open; see the dated section at the end of this file.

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

## 1.1.0 successor and current-authorized-comparison handoff (2026-12-14)

Refs #191 (S15-T18). Base `origin/main` `7ea8ec55`. This section adds a test and documentation only. No producer,
declaration, protocol, frozen study, reference plan, API or shared adapter changes.

### What has landed since the text above

- `scenario-comparison-1.1.0` landed as a separate successor in #1066: `gefi_quant/scenario_comparison_bound.py`,
  `declarations/scenario-comparison-1.1.0.json` and `-example.json`, and their tests. It calls the unchanged 1.0.0
  computation, so the 1.0.0 bytes stay pinned. It adds `displayPlaces`, `scenarioThresholds` and
  `scenarioContributors` to the comparison manifest and digest. Levels, absolute and pp changes, contributors and
  residuals keep exact source precision (`source_precision_preserved`). A nonzero relative change that would display
  as zero is extended to 32 places (`precision_extended_to_preserve_direction`). These changes resolve the 1.0
  digest-scope and level-precision limits for new 1.1.0 outputs. Retained 1.0.0 receipts keep both limits.
- #613 resolved the seven-conflict S01/S02 handoff. The shared grounded-fact same-quantity semantics now give zero
  false `contradictory_source_values` pairs.
- 1.1.0 is not admitted. It has no registered study, no reference-plan entry and no ExperimentResult. Its declaration
  says `evidence.revised.experimentStatus: not_run`. The frozen GF-M79 study `scenario-comparison-2026-12-04` stays
  the 1.0.0 evidence (6 cases).

### Resolver and acceptance contract (pinned by the test)

`evaluation/tests/test_scenario_comparison_current_handoff.py` pins the following. A future operation that returns
"the current authorized scenario comparison" for a project or model, and an acceptance step that checks one, must
do all of this:

1. **Receipt identity.** Compare all four of `modelVersion`, `comparisonManifest.algorithmVersion`,
   `comparisonManifestDigest` and `configurationSha256` against the retained receipt.
   - `configurationSha256` hashes the input only. It is the same for 1.0.0 and 1.1.0 on the same input, so the
     version must be compared separately. The two versions' digests always differ.
   - **1.0.0 receipts:** the digest does not move when the scenario thresholds, the contributors or `places` change.
     Only `configurationSha256` moves. A resolver that accepts 1.0.0 receipts must compare `configurationSha256`
     as well as the digest.
   - **Both versions:** `currency` is checked for cross-run equality but is in neither manifest. A EUR and a USD
     comparison with the same numbers have the same 1.0.0 digest and the same 1.1.0 digest. Only
     `configurationSha256` and the payload facts' `currency` differ. So `configurationSha256` is required for
     1.1.0 receipts too. A version that adds currency to the manifest would be a new successor, and the owner
     would have to approve it. This slice does not propose one.
   - These terms move both digests: `comparisonId`, both `runId`s, both `scenarioManifestId`s,
     `numericalSemanticsId`, `period`, `horizonMonths`, result values (spelling included, e.g. `1200.50` versus
     `1200.5`), result units and `attributionMetric`. Run `status` and `requestedAssurance` are not in the digest.
     A run that is not completed, or a request with `proof_required`, returns blocked output with no manifest.
2. **Fact readback.** Recompute every baseline and scenario payload fact from the 1.1.0 manifest with exact
   Fractions, and take the currency from the input record. The facts are: levels; the absolute change, or the pp
   change for percent metrics; the relative change, half-even at `displayPlaces`, or null with `zero_baseline` /
   `sign_change_or_negative_baseline`; threshold states; contributors; and the attribution residual. Then check:
   - the fact-ID set, value, unit, currency, missing reason, severity and the required qualifiers;
   - that `baselineRunId`, `scenarioRunId` and `comparisonId` equal the manifest's;
   - that the digest equals `domain_digest("scenario-comparison", manifest)`.

   A digest check alone does not detect any of the following, but the readback does:
   - a fact copied from another comparison's output (32 substitutions across the example and the three computed
     frozen cases);
   - a payload or run ID from another run;
   - swapped baseline and scenario payloads;
   - a 1.0.0 manifest or digest, or 1.0.0 payloads, paired with 1.1.0 facts.
3. **Behaviour that must be kept.**
   - Sign, unit and baseline vectors: positive to negative, negative to positive, zero baseline, zero to zero,
     negative baseline with the same sign, positive to zero, percent pp versus relative percent, and ratio.
   - The refusal codes and fields are the 1.0.0 ones: `SAME_RUN`; `CROSS_RUN_MIXING` on each of
     `numericalSemanticsId`, `period`, `horizonMonths` and `currency`; `METRIC_SET_MISMATCH`; and `UNIT_MISMATCH`.
   - The blocks are the 1.0.0 ones: `INCOMPLETE_RUN` for an incomplete or failed run, and `UNSUPPORTED_CAPABILITY`.
     Neither carries a manifest or payload.
   - All six frozen GF-M79 cases replay through 1.1.0. The retained milder-cet1 +0.8pp residual stays a critical
     `contradictory_totals` result. It is read back, not rewritten.

Run from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python3 -m unittest discover -s evaluation/tests -p 'test_scenario_*.py' -v
```

The existing `python-evaluation-tests` group collects it. No CI wiring changes.

### Still blocked, with decision owners

| Item | Decision owner |
| --- | --- |
| Admitting 1.1.0: a registered study or reference-plan entry and an ExperimentResult | S09 (declaration and catalogue register) with the evaluation/reference-admission owner. The `ci/financial-owner-reference-plans.json` edit goes through S02, under #1258 DEC-05 threshold policy. |
| The operation that resolves the current authorized comparison, its version and its admitted receipts for the authenticated project or model, plus an atomic acceptance precondition (#82) that applies the contract above | S01 (API and persistence), with S04 for route registration and migrations. This needs central routing, so it is a handoff only. |
| An approved language provider (`GroundedOptions.planner`) with a model identity recorded for each attempt | Repository owner, under #1257 DEC-04. |
| Human comprehension ratings in the board, specialist and supervisory registers, using the #804 kit | Independent human reviewers, under #1258 DEC-05. An AI session cannot supply them. |
| A supported, reconciled positive replacement for a changed scenario. The milder-cet1 refusal stays as recorded. | The upstream stress-results owner. |
| The GF-M79 catalogue entry, which is still planned with empty schemas | S09/S13 |
| Deployed authenticated preview, native select popup and screen-reader acceptance | S12/S05 |
| An actual authorized upstream stress-engine execution | The upstream model owner, through S01 activation |

Not run and not claimed: provider-generated narrative, human comprehension, upstream execution, 1.1.0 admission.
#191 stays open.
