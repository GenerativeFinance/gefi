# GF-M75 point-in-time signal composition

Refs #187 and #81. The Python callable is
`gefi_quant.signal_composition.compose_signals`, producer
`signal-composition-1.0.0`, registry ID `signal-composition-1_0_0`,
model definition `model-strategy-construction-engine`. The closed schemas and
worked replay are under [declarations](declarations).

## Composition and evidence identity

- Every fixed positive weight identifies a source, model version, snapshot
  and common score unit. All weights sum to one million parts per million.
  The adapter neither estimates weights nor converts score units.
- A source row is visible when its UTC publication timestamp is at or before
  the inclusive cutoff. For each asset/source, select the latest observation
  date and then its latest published revision. Ambiguous visible vintages
  fail. A missing selected score, stale observation or incompatible holding
  horizon excludes that asset with component-level reasons. A caller gets
  no fallback to an older row or redistribution of the missing source weight.
- The weighted sum and each contribution are exact ratios. The existing
  constructor input preserves the oldest contributing observation date, uses
  the declared horizon, and rounds the exact sum half-even to twelve decimal
  places once. A deliberate zero and opposing component directions remain
  observable.
- `configurationSha256` covers the full configuration.
  `selectedLineageSha256` covers the normalized decision, policy, selected
  source/model/snapshot rows, diagnostic states and constructor interface.
  An unseen valid future revision cannot change that selected identity.
  These digests are calculation evidence. Authorization, actual snapshot
  permission and durable artifact integrity are supplied by the control API.
- Up to 500 assets, eight sources and 10,000 source observations. The output
  distinguishes complete, partial and unavailable composition. Consumers
  must apply the selected constructor's exclusions policy. The joint-lot
  candidate #732 freezes excluded holdings; the legacy constructor has
  different exclusion semantics. Partial composition alone never authorizes
  a trade or liquidation.

## Worked fixture

Two invented source vintages weighted 75% and 25% produce exact scores
+0.5 and −0.5. A revision released one second after the cutoff is excluded.
The unchanged legacy constructor consumes those rows in a two-asset fixture
with no opening holdings. It proposes A +50 shares and B −50 shares, with
gross exposure 1, net exposure 0 and zero budget residual. It computes a
single 100-minor-unit transaction charge from the final trades. Independently
specified lower bounds that force gross leverage over the cap are refused
before any sizing or cost is produced.

The fixture covers decision-time composition and existing construction.
Retained #709 mechanics reported eight rejected final books with feasible
joint-grid alternatives. Those 32 final books and their outcomes remain
unchanged. No empirical score quality or benchmark superiority follows
from the worked fixture.

A separate numerical bridge exercised the exact #732 candidate at
`cf8ecb2b`. On its invented long-only grid, complete composition produced
A +50 and B +10 with a 240-minor-unit charge and 3,760 post-cost cash.
With B's source observations removed and B already holding 10 shares,
composition returned partial. The joint constructor froze B at 10,
charged 200 only on A's trade, and retained 3,800 post-cost cash.
Both proposals had zero budget residual. This was a worked-interface
readback, separate from the original registered final books.

## Acceptance on this branch

| Original criterion | Evidence and remaining requirement |
| --- | --- |
| Versioned boundary | This composition stage pins a complete producer import closure, closed schemas, worked input/output and the unchanged constructor evidence it uses. #698 and #732 own their distinct construction declarations. |
| Authorized runs and provenance | The API still needs an approved dispatch, project activation and admitted snapshot rights. The composed and constructed outputs need durable manifest and receipt bindings. |
| Distinct model checks | The new tests cover cutoff, incompatible/stale/missing input, opposing scores and separation of sizing/risk/cost. Existing tests and #709 retain leverage, nonlinear once-only costs, paired benchmark mechanics, stress refusals and net outcomes. |
| Shared attempt evidence | The existing synthetic reports and this conformance replay retain distinct identities. S02 owns admission of per-attempt registered outcomes and bounds. |
| CI and statistical experiment | Existing collection covers numerical and declaration checks. Any new empirical strategy evaluation needs permitted, point-in-time data and a fresh preregistered population and criteria. |
| Product availability | Activation, genuine availability/failure states, supported configuration and exact receipt retrieval still need the existing API/worker and UI owners. |

GF-M75's empirical experiment remains `not_run`. Financial-use and
production activation require the separate platform acceptance above.
