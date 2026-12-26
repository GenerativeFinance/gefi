# Isolated calculation runner (#1521)

`platform/services/calculation-supervisor/supervisor.py` runs one approved calculation in one container that shares nothing with the host. It uses synthetic data only. Nothing in the platform calls it yet, and it has no `production` environment: that needs #1287.

## What the container gets

The input bytes on standard input, and nothing else. There is no network, credential, job or tenant name, or mounted file. The root file system is read-only. `/work` is a private in-memory directory that disappears with the container. The process runs as user 10001 without capabilities. The supervisor reads the output from standard output and is the only side that can publish it.

## What must be pinned before a start

The attempt names the image by content id (a tag is refused), the CPU architecture, the digest of the source the image was built from, the model version, the input's digest and size, the seed, the rounding, the tolerance, all seven ceilings and an expiry time. Any missing or different value refuses the attempt before a container exists. Allowed calculations are listed in `entries.json`. The image installs no package, so the pinned base image and the copied files are its whole dependency manifest.

The interpreter version matters. The stat-arb reference is bit-identical on Python 3.12 and 3.13. On 3.11 it differs in the last digits of 525 values.

## Ceilings

| Ceiling | Enforced by | Recorded reason |
|---|---|---|
| Memory | container limit, no swap | `memory_limit` |
| CPU time, one process | process limit | `worker_exit:137` |
| CPU time, whole container | host counters, checked before publication | `cpu_limit` |
| Workspace | size of the in-memory directory | the calculation's own failure |
| Processes | container limit | the calculation's own failure |
| Wall time and grant expiry | supervisor | `wall_limit`, `grant_expired` |
| Output | supervisor, from the announced length | `output_limit` |

The engine can report a memory kill late or never: a hosted run missed 3 of 20 and still had not named them 2 seconds later. The calculation therefore runs in a child process inside the container. Its parent survives the kill, reads the kernel's count and exits with the code `MEMORY_LIMIT`. If neither the engine nor the parent names a memory kill, the reason is `worker_exit:137`.

The workspace is memory-backed, so files in it also count towards the memory ceiling. If the host's counters cannot be read, usage is recorded as `null`, never as zero, and the whole-container CPU check does not apply.

## Stops and restarts

Each attempt has one journal file, flushed to disk before the step it announces. Capacity is reserved there and released only when the engine confirms that the container is gone. An engine that does not answer counts as still running.

| Status | Meaning |
|---|---|
| `completed` | The caller's `publish` returned. |
| `failed` | Nothing was published, or `publish` raised (`publication_failed`). |
| `stop_unconfirmed` | The container may still run. Its capacity stays reserved. Call `recover()` again. |
| `publication_unknown` | The supervisor died during `publish`. Ask the output store what it holds. |

Call `recover()` once when a supervisor process starts. It stops what the previous process left behind and never publishes. An attempt id is never used twice.

## Check it

```bash
python3 platform/services/calculation-supervisor/check_container.py --out <directory>
```

This needs Docker and takes about half a minute. It compares 19 frozen reference cases exactly (12 outputs and 7 refusals), probes the isolation with a hostile worker, reaches every ceiling, kills a supervisor in the middle of an attempt and makes a cleanup fail. `Platform container stack` runs it. `platform/ci/tests/test_calculation_supervisor.py` covers the same rules without Docker.

## Not done

- **Connection to the job API.** A client must claim the attempt, read the input, renew the lease and pass the output to the output store of #1525. That code is not on `main` yet.
- **The hosted profile.** The ceilings are passed in by the caller. The Cloudflare or managed-region limits, and start times there, need the approved staging environment.
- **Container escape.** The container shares the host's kernel. A calculation from outside the repository would need a stronger boundary, such as a virtual machine.
- **Repeated starts.** The report compares the first start of a workload with later ones on the same host. It does not clear the host's disk cache.
