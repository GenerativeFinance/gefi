# Calculation jobs (#1522)

A person submits a calculation, an isolated container runs it, and the project's members can download the result. Synthetic or self-supplied input only: a job cannot use a licensed dataset. Nothing is deployed, and the server leaves all of this off until both variables below are set.

## What happens

| Step | Who | What makes it safe |
|---|---|---|
| Submit | A member with `jobs:write` and `runs:write` | The server chooses everything except the input: code, image, model version, limits. The answer is a stored receipt (202). The same `idempotencyKey` returns the same receipt, also after the settings changed, and other input under it is refused (409). Input is at most 256 KiB, and at most 50 jobs of a project may wait (429). |
| Queue | PostgreSQL | A waiting job is an event in the job's own history, so no message can be lost. The worker asks for references and claims them one at a time. After 15 minutes unclaimed, a job is no longer offered and needs an authorised redrive. |
| Run | `client.py` with `supervisor.py` | The worker gets the exact input text and checks its pins again. The container gets no credential, name or network. The lease is renewed three times per period. A cancellation, a refused renewal or a lost connection stops the container. |
| Confirm the stop | The supervisor | A worker cannot confirm its own stop, and a supervisor can do so only for its own worker. The confirmation is an audit event. Without it the job keeps its capacity and cannot complete or restart. |
| Publish | The worker | Output bytes are written once, beside the receipt, in PostgreSQL. A receipt commits only while the worker holds the lease. |
| Read | Members with `jobs:read` and `runs:read` | Only the accepted result. Every download checks access again and is recorded. |

## Routes

- `POST /v1/projects/:projectId/jobs` with `{calculation, idempotencyKey, input}`
- `GET /v1/projects/:projectId/jobs/:jobId/result`
- `GET /v1/projects/:projectId/jobs`, `GET …/jobs/:jobId` and `POST …/jobs/:jobId/cancellation` exist without this configuration.
- `/internal/v1/job-dispatches`, `/internal/v1/jobs` and `/internal/v1/job-supervision` are for workers and supervisors. Keep them on the private address.

## Set it up

| Variable | Content |
|---|---|
| `GEFI_CALCULATIONS` | Public JSON: the total capacity and the calculations on offer, each with its image id, source digest, model version and limits. |
| `GEFI_CALCULATION_WORKERS` | **Secret** JSON: for each worker its subject and token, and the same for its supervisor. Every token is different, 64 hexadecimal characters. |

The worker's account needs `jobs:work`, `runs:read` and `runs:write` on the project. The supervisor's account needs only `jobs:recover`.

Changing anything about a calculation stops the jobs admitted under the old settings: they are refused, not run with the new ones. Their old results stay readable.

```bash
GEFI_WORKER_TOKEN=… GEFI_SUPERVISOR_TOKEN=… python3 platform/services/calculation-supervisor/client.py \
  --url http://<private address> --project <id> --state <directory> --environment staging --profile <file>
```

Run one client per worker account. **The state directory must survive a restart.** It is the only record of which containers this host started, and the platform cannot check it:

- Never run two clients with one account, and never restore an older copy of the directory. Either can confirm a stop that did not happen.
- If the directory is lost, first check by hand that no container of this account still runs.
- With a new directory the client waits two minutes before it takes its first job.

## When something fails

| What you see | Meaning |
|---|---|
| Job `running` after its container failed | Normal until the lease runs out. Then it gets another attempt, or fails when none is left. |
| `stop_unconfirmed` for a job | This host cannot show that the container is gone: the engine does not answer (the client keeps trying), or the attempt is older than the state directory. Look for the container on the host that ran it. Never create a confirmation by hand. |
| `publication_failed` | The platform refused the output or did not answer. If the job was in fact completed, it shows as completed. |

## Check it

`packages/db/tests/calculation-jobs.test.ts` covers the whole path against PostgreSQL with the real client and supervisor. In CI the worker program runs as a plain process. To run the container itself, build the image as `check_container.py` does and set `TEST_CALCULATION_IMAGE` to its content id. `ci/tests/test_calculation_client.py` covers lost connections, refusals and restarts.

## Not done

- **A hosted queue, worker and dead-letter queue.** They need the approved staging environment. The worker polls the database.
- **A page to submit a calculation, and a route for a person to redrive an expired job.**
- **Charging.** The spending limit of every calculation is zero (#1523).
- **Removing unreferenced uploads.** There is no source of legal holds yet (#1253), so the clean-up removes nothing.
- **Large outputs.** One output is at most 32 MiB.
