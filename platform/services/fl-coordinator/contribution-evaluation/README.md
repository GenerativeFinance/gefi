# Bounded held-out contribution research — #90

This experiment compares **unverified sample-weight shares** (`declared_count /
sum(declared_count)`) with exact Shapley values for a specified fixed-predictor
game. Predictors are fixed linear functions chosen in source before evaluation.
For a nonempty coalition, predictions are its uniformly averaged predictions;
value is zero-baseline MSE minus coalition MSE on an independently generated,
public synthetic held-out set. The empty coalition has value zero. Every subset
is evaluated exactly. There is no retraining, federated training or measured
economic value. Negative scores remain signed; scores never authorize a payment.

The predeclared cases are the original three predictors, a manipulated declared
count, duplicate predictor content under a new identity, two Sybil identities
sharing the original declared count, and a changed cohort. Duplicate contribution
IDs reject. Identical content under distinct IDs is deliberately admitted to
measure the method's identity sensitivity. Uniform ensembles and their Shapley
game are **not Sybil resistant**. The report compares the owner's summed score
and sample share; their changes are observations, not security guarantees.

The dataset has 96 independent synthetic observations, `x ~ Uniform(-2,2)` and
`y = 1.5*x + .3 + Normal(0,.2)`, using published seed 20261201. No real financial
data, training or predictor selection uses this held-out set. Seed 701 selects
80 paired row bootstrap resamples for each declared game. Each predictor's
nominal interval is `score ± 1.96 * bootstrap SD`, conditional on these fixed
predictors and IID synthetic rows. Version2 also sums each owner's bootstrap scores before computing its standard
error, preserving covariance between duplicate/Sybil predictors. The four changes
from the baseline use paired differences at the same seeded row-resample
positions. Their intervals are conditional nominal normal intervals, with no
selection, multiplicity, temporal-dependence or regime correction. Version2 is an
explicit extension of analysis on previously observed public synthetic mechanics;
it is not a new blind confirmation, predictor selection or financial evaluation.
The protocol records its v1 parent and reason; predictors, data and games are
unchanged.

The Python runner consumes Session 02's unchanged `platform/evaluation/harness.py`
for protocol identity, chronological splits, holdout-use restrictions and MSE.
The TypeScript adapter registers the existing manifest and immutable experiment
plan **before** executing scores, then records actual report bytes and ingests
through the existing domain evidence repository. Its passing criteria concern
algorithmic efficiency and count-independent scoring, not model quality. All
proof/privacy states remain `not_run`; no new shared contract is introduced.

Access tests reject unauthorized readers, wrong snapshot versions/digests and
private evaluation before the loader runs. Each actual holdout read and number
of observations, computed predictions, coalition utility evaluations, bootstrap
resamples, disclosed scores and interval endpoints is counted. Private epsilon
is `null`, not zero: no private-data evaluation or disclosure mechanism exists.
Local policy callbacks and reference ledgers do not establish durable admission,
privacy or protection against adaptive reuse. Synthetic labels are not printed
in the score report; the public generator and snapshot digest reproduce them.

Bounds: 1–8 predictors, 2–256 aligned rows, 2–200 bootstrap resamples, declared
integer counts 1–1e9, finite predictor coefficients within 100 and observations
within 1e6. Booleans, nonfinite values and duplicate IDs reject. Standard-library
Python binary64 plus `math.fsum` is used; no shared financial numeric utility is
changed. There is no payment, protected-data upload or financial recommendation.

From repository root using CPython 3.11 and the locked platform Node environment:

```sh
python3.11 -m unittest discover -s platform/services/fl-coordinator/contribution-evaluation/tests -v
cd platform
CONTRIBUTION_PYTHON=/absolute/python3.11 pnpm --filter @gefi/api exec tsx ../../services/fl-coordinator/contribution-evaluation/evidence.mts /tmp/contribution-evidence
```

Node 24.22.3, pnpm 10.33.3 and the existing locked API `tsx` dependency run the
contract adapter; no new Node dependency or financial implementation is added.

Eight meaningful Python tests include an analytic signed two-player example and
an independent permutation oracle. Evidence includes actual source and artifact
digests, suite counts, per-case scores/uncertainty/costs, runtime and limitations.
#90 remains open for real model/data experiments, durable evaluation admission,
identity policy and financial/economic interpretation owned by the programme.

## Owner contrasts and disclosure inventory (protocol v2)

An owner score's variance is computed from the sum within each joint bootstrap
replicate. Adding per-identity variances would incorrectly drop covariance. The
paired count-manipulation control has exactly zero score difference and zero
contrast standard error; this is a property of the explicitly count-independent
game, not Sybil resistance. Clone/owner covariance and unaligned-draw rejection
have independent property tests. Raw bootstrap draws remain internal.

`disclosure_inventory` enumerates actual score, standard-error and interval
occurrences in the raw public report, including repeated aliases and population
IDs. It explicitly excludes structural/runtime/cost metadata. The separate
`export-disclosure.json` counts metrics and interval endpoints in the existing
whitelisted domain export. Additional summaries reuse already computed draws
without additional holdout queries, but they still disclose derived statistics.
Counts do not define epsilon or authorize private evaluation. The private
mechanism remains unavailable, with epsilon null.

`reward-review.json` gives a reviewer the exact manifest, result and attempt
identity, protocol and dataset digests, and digests of the evidence export and
actual research-report bytes. It labels the held-out score as the payoff of the
declared synthetic game and the unverified sample share as an allocation proxy.
It carries no payout approval. An owner-approved payout record must separately
bind the qualifying result, reward policy, round, authorized recipients and
amount. A legacy score row or a successful research test cannot provide that
approval.

The legacy Cloudflare reward route now refuses a configured rail with
`503 reward_approval_unavailable`: its score table has neither versioned
evaluation evidence nor an independent reward approval. It creates no payout
row and leaves the round open. Missing rails retain `payment_rail_unavailable`.
Legacy contribution responses identify unversioned, unreviewed proxy rows as
ineligible; caller `verified`, method or payout-approval flags cannot override
the refusal. This is a non-durable guard, not the missing positive approval
workflow. [The S01 handoff](./REWARD-APPROVAL-HANDOFF.md) records that boundary.

The review consumer now reads the existing permissioned result, manifest and
output receipt, checks the supplied report bytes at consumption, and validates
`gefi.public-synthetic-contribution-review.v1`. The admitted policy names the
exact evaluation method, fixed synthetic dataset, five scenarios and no payment
or private evaluation. Source, protocol, snapshot and configuration substitutions
are rejected even when a producer has registered matching artifact bytes.
The allocation reference has its own versioned name,
`unverified-declared-sample-weight-share-v1`. The accepted domain serializer and
repositories are reused; this adds no cryptographic statement or durable store.

The executable adapter requires eight TypeScript review tests in addition to the
twelve Python methods. It retains their counts separately and refuses failed,
missing or skipped tests. The TypeScript cases exercise foreign scope, removed
permissions, substituted/truncated bytes, another attempt's receipt, policy and
method changes, undeclared scenarios, context substitutions and private/zero-
epsilon claims. These are local repository/consumer checks, not deployed identity
revocation or durable payout acceptance. Standalone command from `platform/`:

```sh
pnpm --filter @gefi/api exec node --import tsx --test ../../services/fl-coordinator/contribution-evaluation/tests/review.test.mts
```

The scoring access counter names authorized loader calls in this experiment;
public synthetic generation, metadata fingerprinting and unit fixtures are
separate. Original v1 evidence remains retained; new v2 evidence records the
source, versioned protocol and configuration. Twelve Python test methods cover
the original eight cases plus joint owner covariance, paired contrasts, invalid
replicates and the exact disclosure inventory.

Owner totals sum identity-level game scores; the game’s players remain contribution IDs.

## Canonical recovery provenance

PR235 head a4eeffaaa8abcbcb25cae28af1e9a5f75bf2049f delivered this public synthetic study through the Session02 feature stack. This recovery restores that experiment, tests and adapter unchanged, depending on Session02's approved evaluation recovery PR313 at3a7855f70b8071d46160d0a4d3860e34450b2463. Retained original evidence describes its historical sources. Fresh recovery executions are mechanical conformance/reproduction of the already-observed fixed synthetic study, not a new independent scientific confirmation. No approved dataset/fixed financial model was supplied, so no new financial study is run. Contribution scores stay separate from payment approval.
