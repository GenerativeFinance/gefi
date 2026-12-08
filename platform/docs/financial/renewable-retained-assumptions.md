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
