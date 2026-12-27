# Reviewable dry-run plan and deployment safeguards (GEFI-INT-01.03, #1607)

`intel_plan.py plan` renders what an operator would create from the isolation (#1605), identities (#1606) and limits
(#1608) contracts. It has **no apply path**:
- no `apply`, `deploy` or confirmation command or flag exists, and the CLI rejects each with exit code 2;
- the module imports no process, socket or HTTP library, and a test pins that.

## Output (`gefi.intel-infra.plan.v1`)

| Field | Content |
|---|---|
| `mode` / `ready_to_apply` | always `dry_run` / `false` |
| `result` | `planned` (exit 0), `refused` (1) or `inconclusive` (3) |
| `source`, `inputs`, `tools` | the commit; the four contract files and four tool files, each with its sha256 |
| `production_inventory`, `pipeline_inputs` | the scanned production configurations, workspace manifest and workflow files, each with its sha256 |
| `worker_sources` | the Worker sources and the two contracts they bundle, each with its sha256; written beside the rendered configs |
| `rendered` | one wrangler config per Worker, by file name and sha256 |
| `steps` | 19 ordered steps, each naming its #1606 identity and whether it is just in time, standing or external. Order: provision (D1, R2, Queue, Access app, R2 lifecycle rule), deploy (secrets by name, `wrangler deploy --dry-run` first), verify (auditor read-back; kill switch engaged), teardown (shutdown runbook, then delete in reverse) |
| `approvals` | 10 pending decisions: owner authorization, independent review, budget, caps and retention, separate account, separate zone, live permission names, identity provider and holders, the #1281 gate rows, a usage-evidence source |
| `findings` | why a plan was refused |
| `plan_sha256` | digest of the canonical plan, excluding the digest itself |

With `--out DIR` it writes `plan.json` and `<worker>.wrangler.json` only when the plan is `planned`. `DIR` must be
outside the repository and empty or new.

## Rendered configs cannot deploy as written

Each config:
- keeps `account_id: REPLACE_WITH_INTEL_ACCOUNT_ID`, the `REPLACE_WITH_INTEL_*` D1 ID and the
  `REPLACE_WITH_INTEL_ZONE` route;
- sets `workers_dev: false` and `INTEL_KILL_SWITCH=engaged`;
- has no service or KV binding;
- carries a `//` note saying it is for review only.

The planner re-checks its own output and refuses (`rendered_*`) on any of these:
- a real account, D1 ID or zone;
- `workers_dev` set;
- a kill switch that is not engaged or is missing;
- any production Worker, store, host or zone.

## Safeguards around the existing pipeline

The plan is refused if:
- `infrastructure/cloudflare/pnpm-workspace.yaml` selects any package root outside the reviewed list of
  product package patterns, uses unsupported syntax, or cannot be read;
- any workflow names `gefi-intel-` or `cloudflare/intelligence`;
- a `wrangler.*` file exists in this folder;
- any contract is invalid (`contracts_invalid`, followed by the contract's own findings).

The planner binds its own source, contract inputs, the production inventory and the pipeline scan to one
commit. It compares inventory and workflow path membership as well as file bytes. A plan without findings
but with unverifiable attribution gives `inconclusive`, and nothing is written. Output-directory refusals
also carry a digest of the final refusal report.

The workflow scan checks literal references. Review of indirect workflow invocation and live Cloudflare
permissions is part of independent qualification.

## Rollback

Nothing is applied, so there is nothing to roll back. Delete the output directory and revert the PR. Teardown of a
future provisioned system is the `teardown` phase of the plan.

## Limits

- **The plan is a review artifact.** Executing its steps needs every pending approval and separate authorization.
- **Commands are text for the operator.** They are not executed, and the command for the Access application is a
  description, because Access is configured in the dashboard or through the API.
- **The Workers halt or refuse as shipped.** `WORKERS.md` lists the decisions they wait for.
- **No real deployment has been rehearsed.** `workers/local_check.mjs` runs `wrangler deploy --dry-run` on the rendered
  configs, which builds them and stops. It contacts no account, so placeholders, routes and permissions stay unproven.
