# GF-M66 opt-in benchmark lane

Refs #178. Base main `30a57b04b3b7045d7fe30e714bc4148eb21fdf20`.
Issue/comments, #57 claims, architecture and #815/#925 were read before editing.
#815 is merged at head `f4cc139110e33f23bc9ac4c0c64daf36b5961383`;
#925 remains open at exact head `fd33f687d014e7294656b6a8cd848217b62c8fab`.
The existing reader branch is untouched. Claims/CI-owner coordination:
#57 comment7532614705, #178 comment7532617022, #67 comment7532619484.

## Confirmed gap and bounded correction

On the base runner, `python ci/run.py benchmark --profile
gfm66-exact-clock-benchmark-v1` exits2: `invalid choice: 'benchmark'`.
The direct #815 benchmark exists, but no canonical CI entry/profile or explicit
opt-in artifact job discovers it. This change adds an adapter to the existing
`ci/run.py`, not another evaluator or model registry. The new workflow is
manual-only and disabled by default; existing Required aggregation, PR,
scheduled/research workflows and protection are unchanged.

The profile pins the complete #815 runner and protocol. Original producer and
transitive imports remain checked by that runner. Its frozen seed178 population
is 432 events,64 samples,2 delays,128 rows, exact decimal-string ns above2^53.
No tuning, new holdout, statistical threshold or simulator change occurs.
This is an additional host diagnostic using an already registered fixed
synthetic population, not a new empirical GF-M66 study.

From `platform/`:

```sh
python ci/run.py benchmark --profile gfm66-exact-clock-benchmark-v1
python ci/run.py benchmark --profile gfm66-exact-clock-benchmark-v1 --enable-benchmark
```

Disabled: `status:not_run`, `executionStatus:skipped`,
`measurementStatus:unmeasured`, `performance:null`, `artifact:null`; no measurement
child. Enabled: existing `--out` then `--verify`, each bounded30s; existing timing
and RSS children bounded5s each. Retain every trial, environment and exact output
digest. Positive durations/RSS and artifact arithmetic are verified; there is
no speed floor or RSS ceiling. Timeout is an operational process bound, not a
claim about acceptable market throughput.

Each invocation uses a new directory and UUID CI invocation identity. This is
not shared protocol-attempt admission. Summary and native bytes remain under
`ci-results/benchmarks/<profile>/<invocation>/`; the top-level `benchmark.json`
is only a latest index. A missing/mismatched profile fails before execution.
Exit-zero without artifact, verification failure, changed bytes and operational
failure do not become measured success. Partial output remains retained for a
failed attempt. Workflow artifacts include all invocation summaries and native
files, even for failed or disabled runs. Job summaries visibly say unmeasured
when skipped. No raw/private feed is uploaded.

## Verification

Normal collected entry (no host performance sampling in these tests):

```sh
PYTHONPATH=ci:evaluation python -m unittest discover -s ci/tests -p test_benchmark_profiles.py
PYTHONPATH=ci python -m unittest discover -s ci/tests -p test_runner.py
PYTHONPATH=ci python -m unittest discover -s ci/tests -p test_workflow_bounds.py
```

Initial actual result:13 new profile tests,23 existing runner tests,8 workflow
bounds tests passed, zero skips/failures. The normal `run_python_suite` collector
also reports13 collected/13passed. The runner suite's deliberately broken
imports/failures/skips are expected canaries and its enclosing23tests pass.
All17 unchanged producer tests pass. An initial broader evaluation invocation
could not import `jsonschema` in the stdlib-only local environment; dependency
qualification and a rerun are reported with the final evidence, not hidden.

On #925's exact existing head,19 focused reader tests pass without edits,
including missing resources, mismatched profile and another unmeasured
environment: no copied Linux timings, no zero-filled unavailable metrics and
no cross-environment pooling. They make no measurement calls. No browser/UI
change or new browser acceptance is claimed by this CI-only slice.

Actual disabled/enabled CLI evidence was recorded after committing the adapter,
at clean source `4aa8ea454fa7851142ce99af86a1e02a84368b96`. Both normal-entry
commands exited0. Disabled invocation `49371f4db85c426988b4f4ac339c0e4e`
retains skipped/unmeasured/null performance and no benchmark artifact. Enabled
invocation `30c04f73b243457c953d33e8a172c844` retains passed/completed/measured,
with run and verifier both exit0. Both original summaries coexist; the latest
index does not replace the skipped summary.

The enabled run used **CPython3.12.16 / Darwin25.5.0 / arm64**. Whole-adapter
trial times were **18,316,542 /17,255,625 /17,341,583 ns**; median17,341,583ns,
exact throughput `432000000000/17341583` input events/s (about24,911.22).
Separate-process peak RSS was28,246,016bytes. All four subprocess outputs match
the original deterministic artifact
`c4410927644d67b3906cb477d55d27e930ae99b86587bf2c5ff061df9d8f52de`.
No comparison or speedup against the earlier Linux host is inferred.
The new raw154,037byte report SHA-256 is
`0faa79abd0a54fb74c9b37cb114a3e019dea2d9ff1c4e0047e1584d362a26477`.
Native deterministic criteria remain exactly the frozen128row profile.

Original job summaries, both invocation receipts, native report and complete
retention checksums are in `results/gfm66-benchmark-lane/`. After copying, verify
without new performance sampling:

```sh
python evaluation/hft_exact_clock_benchmark.py --verify evaluation/results/gfm66-benchmark-lane/benchmarks/gfm66-exact-clock-benchmark-v1/30c04f73b243457c953d33e8a172c844/report.json
```

The initial evaluation dependency failure was resolved by using an existing
CPython3.12.16 environment with jsonschema; all11 benchmark/declaration methods
pass, alongside17 original producer methods. Thirteen new CI-profile,23 runner
and8 workflow-bound methods pass. Existing #925 reader19/19 remains separate,
on its exact original head, with no UI changes or cross-host metric relabeling.

Historical #815 report
SHA-256 remains `47495d25019746e872cc798d9166bb65120bd5fa627b664e6f711cbb57d77c9a`;
its clock producer, protocol, historical result and #925 readback are unchanged.

## Remaining gates

An unmerged new workflow may need registration on the default branch before
GitHub permits manual dispatch; local canonical-entry execution is distinct
from hosted execution. Current CI/manual-dispatch availability and results are
reported on the PR. No merge, production action or check bypass is requested.

Empirical GF-M66 remains `not_run`. Permitted venue data with clock/coverage
qualification, registered out-of-time predictive/calibration/decay evaluation,
defensible queue/fill semantics, reviewed host comparability and authorized
durable run/attempt/artifact adoption are still required. Native benchmark
files and CI metadata do not fabricate shared result admission. Keep #178 open.
