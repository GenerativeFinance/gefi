# IC and credit memo fact contract1.1

Refs #189. `services/quant-engine/declarations/credit-memo-facts-1.1.0.json`
binds `gefi_quant.credit_memo_thresholds.credit_memo_thresholds` from #582 and
its unchanged1.0 dependency. It supplies model-owned input/output JSON Schemas,
source/dependency identities, units, horizon, rounding, missing behavior,
permitted use and limitations. Registry-compatible ID is
`credit-memo-facts-1_1_0`. Current authority and version-correct evidence admission
remain necessary; the declaration enables no run, credit approval or provider.

The [complete synthetic worked case](examples/credit-memo-threshold-case.json)
retains leverage4 from net debt1600000USD / EBITDA400000USD. The supplied maximum
is3.5, headroom−0.5, so the exact covenant comparison breaches. These facts trace
to supplied statements/definitions. The requirement term is separately cited as
`covenant-max-leverage-limit`, basis `requirement`, retaining comparison and test
basis. It is critical for retention even in a favorable-only plan; the term
itself has no adverse flag. It is not an independently approved legal covenant.

## Supported computation profile

Document money is signed64-bit minor-unit integer strings, with one currency and
explicit0–6 minor digits. Source financial figures emit major-unit decimals.
Inputs pin one reporting period; only exactly matching document periods enter
arithmetic. Off-period documents remain excluded with critical null markers.
Historical, forecast, scenario and requirement bases remain distinguishable.

Identity residuals are exact integer differences; reconciliation sums their
absolute values, avoiding cancellation. Missing or contradictory metrics leave
identities unavailable; no supplied identities means unavailable, not zero.
Conflicting same-basis statement values remain side by side with source IDs;
neither document silently wins. Covenant ratios and directional headroom are
exact rational calculations. Missing operands or a nonpositive denominator
leave a covenant undetermined without inventing a ratio/breach.

Displayed ratios/headroom round half-even at `ratioPlaces`0–12. Supplied threshold
facts preserve their exact decimal, up to12 fractional digits and absolute value
at most1000000, independent of display precision. A3.500000000001 requirement
remains exact even when the ratio displays zero fractional digits. Thresholds
remain present when the tested ratio is unavailable.

Normal execution requires explicit fields. The producer enforces semantic
uniqueness/date/range/composite-ID constraints and the accepted256-fact bound;
no adverse fact is truncated to fit. Schemas describe this component and do not
replace shared source/result validators. A complete proof-required request
blocks without facts. Source identities remain caller-declared until authorized
service admission. No credit/investment judgment, memo language or professional
reviewer correction rate is produced.

## Evidence scopes and handoffs

The original eight-case GF-M77 protocol/input/archive/receipt remains1.0 and is
pinned unchanged. The1.1 extension appends requirements; it is **not** a
version-only archive replay or replacement registered experiment. The original
producer replays every archived outcome, and this declaration gate separately
checks the1.1 schemas, preserved original facts/covenants/identities, complete
worked output and independent4/3.5/−0.5 recomputation. It exercises off-period and
conflicting statements, missing operands, exact terms and rejected false approval/
requirement promotion. #582 retains15 producer tests,21 composed service cases,
97 reader cases and the exact durable mutation-rejection stage; those are
component conformance, not language quality.

Run from `platform`:

```sh
PYTHONPATH=evaluation:services/quant-engine:services/quant-engine/tests \
  python -m unittest discover -s evaluation/tests -p test_credit_memo_declaration.py -v
```

The existing canonical Python evaluation group collects the gate; no CI wiring
changes. S01 owns declaration admission, activation, current sources/permissions
and durable attempts/results/artifacts. S03's #580 reader already distinguishes
critical source roles and requirement labels; #582 validates actual1.1 packet
compatibility. Provider owners must supply evaluated language and permitted
reviewer/document-quality evidence. #189 remains open for those original gates.


At `d22622a54708b6c1a29f15a3d236539307461181`,5 declaration tests passed, zero skips; all8 original outcomes
were replayed and preserved separately from the1.1 extension. Exact source/file
identities and Python3.11.14/jsonschema4.23.0 output are retained in
[`credit-memo-declaration`](../../evaluation/results/credit-memo-declaration).
