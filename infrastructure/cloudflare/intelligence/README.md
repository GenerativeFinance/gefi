# Engineering intelligence: Cloudflare definitions (GEFI-INT-01)

**Status: definitions only. Nothing here is provisioned or deployed, and nothing here can be.**

This folder declares the isolated Cloudflare footprint of the GeFi engineering intelligence system (epic #1593). It
holds reviewable specs and stdlib-only Python validators. It holds no wrangler config, no account ID, no resource ID
other than `REPLACE_WITH_INTEL_*` placeholders, and no secret value.

| File | Issue | What it is |
|---|---|---|
| `isolation.v1.json` | #1605 | Workers, D1, R2 and Queue identities, the binding allowlist and egress hosts (`gefi.intel-infra.isolation.v1`) |
| `intel_infra.py` | #1605 | Validator and evidence writer for the isolation spec |
| `ISOLATION.md` | #1605 | Boundary, threats, assumptions and limits |
| `identities.v1.json` | #1606 | Cloudflare tokens, runtime credentials and Access applications (`gefi.intel-infra.identities.v1`) |
| `intel_identities.py` | #1606 | Validator for the identities contract, checked against the isolation spec |
| `IDENTITIES.md` | #1606 | Roles, lifetimes, Access policy, finding codes and limits |
| `limits.v1.json` | #1608 | Budget (unset until the owner approves), usage caps, retention, kill switch and shutdown runbook (`gefi.intel-infra.limits.v1`) |
| `intel_limits.py` | #1608 | Validator, plus the reference run-or-halt gate `decide` |
| `shutdown-fixtures.v1.json` | #1608 | 34 gate cases with hand-written expected decisions |
| `LIMITS.md` | #1608 | Budget, caps, retention, gate and runbook, with their limits |
| `intel_plan.py` | #1607 | Dry-run planner: rendered wrangler configs, ordered operator steps, pending approvals, safeguards. No apply path |
| `workers/`, `WORKERS.md` | #1605, #1618, #1619 | Worker source: gate, egress list, envelope checks, collector, indexer and reader |
| `PLAN.md` | #1607 | Plan format, safeguards, rollback and limits |

## Ownership

| Interface | Owner |
|---|---|
| This folder and its specs | Local AI Engineering Intelligence session (GEFI-INT-01) |
| `platform/ci/intelligence/` (CI artifact sidecar, collector controls) | INT-02 and INT-03 sessions (#1594, #1595) |
| `deploy-cloudflare.yml`, `platform-ci.yml`, `run.py`, `aggregate.py`, `merge-contract.json` | CI coordinator; not changed here |
| Production wrangler configs, `pnpm-workspace.yaml` | Product Workers owners; read here, never written |
| Platform gate register (#1281), staging IaC (#1283), ADR-0002 (#1256) | Their own issues; referenced, not pre-empted |

## Why the existing pipeline cannot deploy this

- `deploy-cloudflare.yml` deploys only `@gefi/worker-auth`, `@gefi/worker-compliance` and `@gefi/worker-api`, and only
  on `workflow_dispatch`. Its `verify` job runs on pull requests touching `infrastructure/cloudflare/**`. That job
  typechecks and tests the pnpm workspace, and it reaches no account.
- `pnpm-workspace.yaml` lists `workers/*`, `packages/*` and `apps/*`. This folder is none of those, so it is no
  package and has no `wrangler` dependency.
- `platform/ci/tests/test_intelligence_infra_isolation.py` pins all three facts. A change that brings this folder
  into the workspace or a workflow, or adds a `wrangler.*` file here, fails `python-ci-tests`.

## Validate

From the repository root (Python 3.11 or later, no dependencies):

```bash
python3 infrastructure/cloudflare/intelligence/intel_infra.py validate --source-sha "$(git rev-parse HEAD)" --out isolation-evidence.json
```

```bash
python3 infrastructure/cloudflare/intelligence/intel_identities.py validate --source-sha "$(git rev-parse HEAD)" --out identities-evidence.json
```

```bash
python3 infrastructure/cloudflare/intelligence/intel_limits.py validate --source-sha "$(git rev-parse HEAD)" --out limits-evidence.json
```

```bash
python3 infrastructure/cloudflare/intelligence/intel_plan.py plan --source-sha "$(git rev-parse HEAD)" --out "$(mktemp -d)/plan"
```

Each later contract validates the specs it depends on as well. An invalid isolation spec therefore fails the
identities check too (`isolation_invalid`), and its evidence lists every subject with its digest.

The evidence (`gefi.intel-infra.evidence.v1`) records:
- the spec path and its SHA-256;
- the validator's SHA-256;
- the source commit, and whether the spec bytes match the blob in that commit;
- the production configs read, with their digests;
- every finding.

| Result | Exit | Meaning |
|---|---|---|
| `passed` | 0 | No finding, and the spec, every validator file and every production config read are exactly their blobs at the named commit |
| `failed` | 1 | At least one finding: malformed or unknown input, an unreadable or empty production inventory, or a broken rule |
| (usage) | 2 | Bad command line |
| `inconclusive` | 3 | No finding, but some input or tool is not attributed to the commit (uncommitted edit, short or unknown SHA, no git) |

Missing evidence is never success: no production config, an unreadable one, or no git revision all prevent `passed`.

Tests:

```bash
cd platform && PYTHONPATH=ci:ci/tests python3 -m unittest discover -s ci/tests -t ci/tests -p 'test_intelligence_infra_*.py'
```

## Change and rollback

- **Change:** edit the spec in a pull request; `python-ci-tests` runs the validator against the tree's own
  production configs. A new binding type, a provisioned state or a real resource ID needs a new schema version
  (`v2`), which needs owner review. v1 refuses all three.
- **Rollback:** revert the pull request. Nothing outside the repository changes, because nothing here is applied.
