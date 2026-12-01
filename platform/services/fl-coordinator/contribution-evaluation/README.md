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
predictors and IID synthetic rows. These approximate normal intervals have no
selection, multiplicity, temporal-dependence or regime correction. Owner/cohort
contrast intervals are not estimated. This is a demonstration of uncertainty
bookkeeping, not a financial model evaluation or calibrated confidence guarantee.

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
