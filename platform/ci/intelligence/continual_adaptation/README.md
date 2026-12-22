# INT-12 controlled continual adaptation

## Paired evaluation

Register the changed component, frozen baseline, conditions, protected tasks,
per-task call/work budget, and maximum fresh waves before scoring. Each
candidate changes exactly one named component. Tool permissions, approval
policy, and held-out custody remain fixed across every method.

Each wave compares the same task identities and digests in both arms.
Missing observations remain visible and the result gives worst/best
net-gain bounds over the registered population. Known safety violations,
budget overruns, and protected-task losses stop review. Earlier stops or
inconclusive comparisons remain reflected in subsequent waves. Report
lineage rejects changed conditions, missing earlier waves, and reused task
IDs or digests. The trusted caller supplies the independent evaluator
identity, verified previous reports and the holdout exposure status.

The exact two-sided discordant-pair sign test uses the count of wins among
discordant pairs and an allocation of 0.05 across up to five methods and the
predeclared number of waves. Its statistical interpretation assumes
independent exchangeable paired directions under the null. The scripted
synthetic corpus provides a test of arithmetic and policy, not evidence
that this assumption holds for real specialist tasks.

## Adaptation design

Inputs require a version, content digest, independent admission,
explicit permitted use, clear revocation state, and a registered
non-holdout split. Training designs additionally require a separately
recorded training review and approved training split. Every design result
leaves execution authority with the approving service. These are offline
references and do not consume raw held-out answers or modify integrated
knowledge. Treat the identities and revocation feeds as authenticated
inputs from their existing owners, including the repair, admission,
specialist, and independent qualification workstreams.

One admission covers one content digest. A training review counts only when it
appears in the review authority's registry and is not revoked.

### Adapter experiment design

`experiment_design.design` reviews a proposal and runs nothing. It binds:

- a dataset manifest, with record fingerprints, an independent admission and
  cleared rights for training and derivative weights that last until the
  experiment ends
- a frozen baseline without an adapter
- one adapter specification with rank, parameter and step limits and at least
  three distinct seeds
- a paired evaluation plan whose tasks are held out and include a protected
  control

Contamination controls compare fingerprints, so held-out text stays with its
custodian. A record is contaminated if it matches a held-out record exactly
after normalisation, shares at least half of the smaller record's five-word
shingles, or concerns the same entity. One unqualified dataset rejects the
whole design. The best result is `design_ready_for_review`, always with a
separate training approval outstanding and `execution_authorized: false`.

Limits: the 50% overlap limit is a proposed value for owner review.
Paraphrases and translations are not detected. Unsalted hashes of short
records can be guessed, so fingerprints of private holdouts must stay with the
evaluator. To roll back, stop calling the module; it stores no state.

The frozen synthetic fixture compares a broad lexical selector plus an
exact access check against two changes. One filters by scope before
selection. The other adds approved metadata aliases while preserving the
selection algorithm. The corpus is newly constructed for each of two
waves, with three protected controls per wave. Prompt evolution, adapters
and fine-tuning are tracked as separate unexecuted methods; a production
study would require approved models and independently held-out tasks.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_continual_adaptation*.py'
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.continual_adaptation.study \
  --source-revision "$(git rev-parse HEAD)" --output /workspace/int12-paired-study.json
```
