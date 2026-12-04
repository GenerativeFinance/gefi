# Executed Python coordinator mechanism — #64

The public simulation computes each participant's mean example gradient, joins the weight and bias coordinates, and clips that vector with `min(1, C/(norm+1e-12))`. NumPy seeded normal perturbation of scale `sigma*C` is added **at each participant**, followed by the learning rate. The coordinator centers toy masks and takes the equal-client mean of model deltas. The `fedavg` helper is also an equal-client mean. No sample counts enter aggregation. The Flower wrapper executes this same NumPy path even when Flower is installed.

The local perturbation shares a public seeded generator with toy mask generation. It is reconstructible and does not execute the accountant's hypothesized central Gaussian release. Spent epsilon and accountant version remain null; `production_release` remains `blocked_sampler_unavailable`. Existing `PrivacyParams` describes nominal fixture parameters rather than measured privacy spending. This audit does not modify the owner ledger, reference TypeScript mechanism or approved accountant.

Run with the accepted CPython 3.11.14 / NumPy 2.2.6 runtime after committing source:

```sh
python platform/services/fl-coordinator/mechanism-audit/run.py --out /tmp/coordinator-mechanism-evidence
```

Eight arithmetic/metadata methods plus four existing boundary methods exercise joint clipping, clipping after averaging examples, noise after clipping, learning-rate scaling, nonzero model gradients, public seed recovery, unequal participant row counts, mask cancellation, repeatability and truthful Flower metadata. Scalar loops and `math.hypot` provide independent oracles; model bytes are compared with explicit floating tolerances before checking their fixture fingerprint. Initial exact-hash comparison failed because scalar/vector arithmetic and mask cancellation differ in final rounding bits; this was a fixture assertion error and is not a cryptographic failure.

The machine-readable result gains a `mechanism` object for Sessions02/05. It names equal-client aggregation, participant-local seeded perturbation and unavailable production release. Session02 owns canonical CI promotion; the runner fails for missing dependencies, optimized Python, modified source, skipped tests or test failure. The report inventories source hashes, runtime, counts and public synthetic outputs. These checks establish reproducible mechanics on the recorded host; they do not establish independent participant isolation or a financial/privacy validation.
