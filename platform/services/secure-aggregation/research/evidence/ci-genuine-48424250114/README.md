# Hosted genuine-tier run of the single-process aggregate fixture (#78)

Retained because the uploaded artifact expires on 2026-12-16T22:51:36Z.

| Field | Value |
|---|---|
| Workflow run | [48424250114](https://github.com/GenerativeFinance/gefi/actions/runs/48424250114), attempt 1, `workflow_dispatch` with tier `genuine` |
| Candidate | `6d20b17e430aa3e5060deb74e9334c637c821c83` (the commit before this record was added) |
| Job | `Platform / Genuine native proof`, id 148733475747, `ubuntu-24.04`, Python 3.11.14, Rust 1.85.1 |
| Run conclusion | success, including `Platform / Required` |
| Upstream | FZKML `1a8192fb1552ae4e124ef305841e81f540079d43`, pinned by `ci/prepare_native.py` |
| Artifact | `aggregate-fixture-6d20b17e…`, id 16343922455, 886 bytes, zip `sha256:3b7c15eb5ae3e591b7e22761655151ac8eca200a73f7abcb0ecb534a470d9204` |

`genuine-steps-9-11.txt` is the job log from the start of step 9 to the end of
step 11's upload, unchanged. It covers the locked build of
`fzkml-aggregate-demo`, the gate's output and the artifact upload. Its SHA-256
is `49477eb485ec169e286c0cacc8e0a3bae0bfaed83f4f2ebd0cc439b3aea341c1`. The full
job log fetched through the GitHub API had SHA-256
`bd00f20eb165839aa52b76384a85e95ac0361a9ed484dfba216ec9692bf25dce`. It is not
retained here.

The artifact zip itself is not retained. Its download host was outside this
session's network policy. The runner's measurements and the gate's counted
result are both printed in the retained log.

## What the log shows

- The locked release build finished in 27.13 s.
- The runner reported `binarySha256`
  `66006ae9703a06df1d333b6143b559ff6abad83b7611685858b95181d168d7a2` and native
  exit 0.
- Its independent reference (`expected`) is model 9, weighted sum 36,
  denominator 4, three accepted clients, three recipients, threshold 2 and
  `reference_match: true`. The independent local updates were `[10, 10, 6]`.
- The gate reported `aggregate-reference-fixture` passed:
  `collected 1, passed 1, failed 0, skipped 0`, `mismatches: []`. So every
  observed field equalled the reference in both value and type.

## Scope

This is a single-process fixture: every role runs in one native process on
public synthetic inputs. It is not a network, separated-process, privacy or
production result. The fixture's own limitations, printed in the log, still
apply.

A local build of the same upstream revision produced a different binary
digest (`116020e5…`). The build is not claimed to be reproducible across
hosts. `reportSha256` differs on every run, because the report carries
timings and fresh setup randomness.
