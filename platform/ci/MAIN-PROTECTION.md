# Main branch protection (ENG-35, #89)

The versioned policy is `ci/main-ruleset.json`. `ci/main_protection.py check` validates it offline. `ci/main_protection.py read-back OWNER/REPO` compares the live ruleset and the effective `main` rules with it, read-only. `ci/tests/test_main_protection.py` runs in the canonical `python-ci-tests` suite.

## Policy

| Rule | Setting | Why |
|---|---|---|
| Pull request required | 0 approvals; merge, squash and rebase allowed | Every change reaches `main` through a PR. Agent sessions open PRs under the owner's account, and GitHub does not let an author approve their own PR, so a required approval would block every normal PR. Adding reviewers is a separate owner decision: raise `required_approving_review_count` once a second reviewer identity exists. |
| Required status check | `Platform / Required`, pinned to the GitHub Actions app (`integration_id` 15368) | This is the only check produced on every `pull_request` without path filters (`.github/workflows/platform-ci.yml`). Pinning stops another app or a commit status from satisfying the name. |
| Up-to-date branch (`strict`) | off | Several sessions merge concurrently. Strict mode would force a rebase and full CI rerun after every merge, without adding to what `Platform / Required` already verifies on the candidate. |
| Deletion, non-fast-forward | blocked | `main` history cannot be removed or rewritten. |
| Bypass | Repository admin role, `pull_request` mode only | This is the emergency path. See below. |

The other workflows are path-filtered: dependency security, the standalone container workflow, contracts, native profiles, Pages and Cloudflare. Container builds reach the gate instead through the `Platform / Containers` lane of platform CI (#963), which runs on every pull request and states a reason when a change is not affected (see below). Requiring any of them would leave a docs-only or playground-only PR waiting forever on a check that never starts. The static check fails if a required context is produced by:
- a filtered or absent `pull_request` trigger;
- more than one workflow;
- a job without `if: always()`.

## How check outcomes behave

`Platform / Required` runs with `if: always()` after every lane and executes `ci/aggregate.py`.

| Outcome | Result |
|---|---|
| A lane fails, is cancelled or is skipped | The aggregate check fails, and `main` rejects the merge. `ci/tests/test_runner.py` covers this aggregate behaviour. |
| A report is missing, comes from another revision or source, has a dirty checkout, or collects zero tests | The aggregate check fails. |
| `Platform / Containers`: the change reaches a Docker context (`ci/containers.py`) and the clean build or smoke fails, or the smoke is missing | The aggregate check fails. |
| `Platform / Containers`: the change reaches no Docker context | The lane passes without building, and `required.json` and the step summary carry its reason, `not affected: 0 of N changed paths in any Docker context`. A not-affected decision without that reason fails. |
| The whole workflow is cancelled (superseded push, `cancel-in-progress`) | The check is cancelled. A cancelled check is not success, so the merge is blocked until the new head's run passes. |
| No run exists for the head SHA | The required check is missing, and the merge stays blocked. A workflow-file syntax error causes this; fix the workflow in the PR. |

One caveat: a manually dispatched tier (`financial`, `research`, `genuine`, `release`) on a PR branch also reports a check named `Platform / Required` on that SHA. GitHub evaluates the most recent run of the name. A deliberately blocking tier (for example `release` without genuine capability) can therefore block the PR until the `pull_request` run is re-run.

## Emergency process

Only a repository admin can bypass, and only while merging a PR. GitHub shows an explicit "bypass rules" choice in that merge, so the bypass is never silent. Direct pushes, force pushes and deletion stay blocked for everyone.

Each bypass is recorded in rule-suite insights, which can be reviewed with:

```bash
gh api "repos/GenerativeFinance/gefi/rulesets/rule-suites?ref=refs/heads/main"
```

Record the reason on the PR.

If the gate itself is broken (for example, the check name is renamed by mistake):
1. Fix the workflow in a PR merged with the admin bypass.
2. If even that is impossible, set the ruleset `enforcement` to `disabled` with `gh api -X PUT repos/GenerativeFinance/gefi/rulesets/<id> -f enforcement=disabled`.
3. Restore `active` immediately afterwards.
4. Run `read-back` and record both outputs on #89.

## Applying, verifying and probing

Applying is an owner-approved repository-settings change:

```bash
gh api -X POST repos/GenerativeFinance/gefi/rulesets --input platform/ci/main-ruleset.json
```

```bash
python3 platform/ci/main_protection.py read-back GenerativeFinance/gefi
```

The controlled probe runs on throwaway branches, never on `main`:
1. Create a temporary ruleset with the same rules whose `conditions.ref_name.include` is `["refs/heads/ci-protection-probe/**"]`.
2. Push `ci-protection-probe/base`.
3. Confirm that a direct push, a force push and a deletion of that branch are rejected.
4. Open a PR into it with a deliberately failing test, and confirm `mergeable_state` is `blocked` while `Platform / Required` fails.
5. Fix the test, and confirm the PR becomes mergeable.
6. Delete the probe ruleset and branches.

## Recorded state

The "before" state was read back on 2026-12-04 at main `bfe5005`:
- `main` reported `protected:false`, with 0 rulesets and 0 effective branch rules.
- `read-back` exited 1, as expected, with: no ruleset named `main-required-platform-gate`, and `deletion`, `non_fast_forward`, `pull_request` and `required_status_checks` absent from `main`.

The "after" state and probe results are recorded on #89 once the owner approves applying the ruleset.
