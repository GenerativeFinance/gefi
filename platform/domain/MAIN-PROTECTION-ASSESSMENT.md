# Main branch protection assessment

GitHub readback on 3 December 2026 at `d93fcb9332afebbdab367cc9be4eb858a36d483b` returned `protected: false` and an empty effective-rules array for `main`. This records the live repository state. [Branch metadata](https://api.github.com/repos/GenerativeFinance/gefi/branches/main) · [Effective rules](https://api.github.com/repos/GenerativeFinance/gefi/rules/branches/main)

| Observed context | GitHub App | Trigger and role |
| --- | --- | --- |
| Platform / Required | github-actions, integration ID 15368 | Runs for every pull request and requires successful, same-source TypeScript, Python, Rust and live-contract reports. [Observed check](https://github.com/GenerativeFinance/gefi/actions/runs/47109543207/job/144265677534) |
| Production advisory gate | github-actions, integration ID 15368 | The independent platform dependency workflow uses path filters. [Observed check](https://github.com/GenerativeFinance/gefi/actions/runs/47109543021/job/144264280445) |
| contracts | github-actions, integration ID 15368 | The independent service-contract workflow uses path filters. [Observed check](https://github.com/GenerativeFinance/gefi/actions/runs/47109543262/job/144264280735) |
| Workers Builds: gefi | cloudflare-workers-and-pages, integration ID 85455 | Transitional Cloudflare preview check. Canonical Node/PostgreSQL build, required reports and release assessment have their own identities. |

For an authorized ruleset change, the proposed universal required-check entry is:

```json
{
  "type": "required_status_checks",
  "parameters": {
    "strict_required_status_checks_policy": true,
    "required_status_checks": [
      {"context": "Platform / Required", "integration_id": 15368}
    ]
  }
}
```

Use that entry for `refs/heads/main` after a maintainer approves the check and
verifies that an ordinary platform pull request and a documentation-only pull
request both report it. Keep existing review, bypass and merge settings in the
configuration review. The separate path-filtered checks should remain independent
under their current triggers. Scheduled research, native profile and exact-artifact
assessment retain their own execution conditions.

After an authorized change, read back the effective branch rules and the stored
configuration, confirm the exact check context and App, and verify that GitHub
blocks the merge of a disposable pull request with the required check pending.
Record the pre-change configuration and its rule identifier for rollback. Changes
to GitHub protections require separate approval.
