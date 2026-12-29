# Deploy the GeFi website to Cloudflare Pages

The canonical website is the Next application in `platform/apps/web`. Its root route serves the landing page. The workspace opens at `/home` and the public `/dashboard` alias redirects there. The Pages advanced-mode Function handles dynamic routes, server actions and the same-origin control API proxy. Versioned JavaScript, styles, fonts and public assets are served by Pages.

## Primary project

Connect the existing Cloudflare Pages project `gefi` to `GenerativeFinance/gefi`. Keep its existing `gefi.io` and `www.gefi.io` custom domains. Set the production branch to `main`, enable automatic production deployments and enable preview builds for all branches except `pages-fork-pr-*`. Use the following build settings.

| Setting | Value |
| --- | --- |
| Root | `platform` |
| Build command | `pnpm --filter @gefi/web build:pages` |
| Build output relative to root | `apps/web/.pages` |
| Toolchain | Node `24.22.3`, pnpm `10.33.3` |
| Runtime | `platform/wrangler.jsonc` sets `nodejs_compat`, `fetch_redirect_error` and the compatibility date |

Install dependencies from `platform/pnpm-lock.yaml` with the pinned pnpm. Pages' native Git integration posts the deployment status and preview link on same-repository PRs. Check the generated URL in the status. The project name and its assigned `pages.dev` hostname can differ. After the migration lands, update pre-existing PR branches to include it before rebuilding their branch heads.

The frontend renders its demo workspace with its current source data. To enable live actions, configure the intended production control API and runtime mode for the web proxy, and configure the contact receiver independently. Never put production bindings or credentials in the preview environment. The `/ready` endpoint returns HTTP 503 while the control API is unavailable.

### Size of the server code

Cloudflare Pages refuses server code over 25 MiB. Its check on GitHub then only says "Build failed"; the reason is in the Pages build log. After the build command, Cloudflare bundles `_worker.js/index.js` once more without shortening it, which adds about a sixth to a large file, and uploads the other modules of that folder unchanged. `scripts/package-pages.mjs` therefore writes a one-line `index.js` that hands over to `server.js`. It prints the size, warns above 23.5 MiB and stops the build when the code is over the limit.

To measure what Cloudflare receives, run this in `platform/` after `build:pages`. The size of the output file is what counts.

```bash
apps/web/node_modules/.bin/wrangler pages functions build --build-output-directory apps/web/.pages --outfile /tmp/pages.bundle --compatibility-date=2026-12-01 --compatibility-flags=nodejs_compat --compatibility-flags=fetch_redirect_error
```

On 29 December 2026 that was 16.7 MiB, with 208 pages.

The same script compresses every stored JSON record over 8 KB in the server code (`scripts/pack-records.mjs`), which saves 5.6 MiB. A page unpacks its record when it first loads it, so the pages and their figures stay the same. Only the Cloudflare package changes, not the container image.

For every page, Next.js lists the client components that the page can load (`page_client-reference-manifest.js`), and most entries are the same on every page. `patches/@opennextjs__cloudflare@1.20.19.patch` stores each entry once, which saves 4.4 MiB. Check that patch when the adapter is updated.

## Fork previews

Cloudflare's Git integration does not build a PR from a fork. The read-only GitHub Actions build checks out GitHub's proposed merge for each open, reopened or updated fork PR. It freezes dependencies and uploads a prebundled Pages artifact. GitHub may require maintainer approval before a first-time contributor's build runs.

Connect a second Pages project named `gefi-pr-previews` to the same repository. This project has no custom domains, runtime secrets, API endpoints or service bindings. Reserve `production` as its production branch, disable production builds and configure custom preview builds to include **only** `pages-fork-pr-*`. Set the root to the repository root, leave the build command empty, set the build output to `site`, and set the build environment variable `SKIP_DEPENDENCY_INSTALL=1`. The trusted publishing workflow supplies the project-specific Wrangler configuration at the root of each preview branch. Configure other Git build integrations to ignore the reserved branch prefix.

After an unprivileged fork build succeeds, a workflow from the default branch verifies its workflow ID, source repository and current open PR head against GitHub. It publishes an orphan branch containing only validated files under `site/` plus a trusted Pages configuration. It uses the built-in GitHub token with repository contents and commit-status write permissions. No Cloudflare API token is needed. Keep the default branch protected and allow GitHub Actions to create, update and delete the reserved preview branches.

The publisher stages the build, rechecks the PR, pushes the reserved branch, posts a `pending` **Cloudflare Pages / fork preview** status on the PR head and ends; it is bounded at 15 minutes and never waits for Cloudflare. Just before the push, `verify_preview.py settle` reads the head the reserved branch still names. If that is an earlier head of the PR whose status is still `pending`, it becomes `error` (superseded), because the push removes the sweep's only record of it. A failed lookup in this step leaves that status as it was and does not stop the push; the push step then records that earlier head in the new mirror commit as a `GeFi-Preview-Replaces-SHA` trailer (`verify_preview.py carry`, keeping up to ten such records across replacements), and the sweep reads those trailers, so the head is not forgotten. The `pending` status is posted by `verify_preview.py link`: a publisher re-run whose tree is unchanged starts no new check run, so it posts `pending` only when that head has no status in this context yet and never turns a finished `success` back into `pending`. The mirror commit carries trailers written by the trusted staging script: `GeFi-Preview-PR`, `GeFi-Preview-Source-SHA`, `GeFi-Preview-Run-Id`, `GeFi-Preview-Run-Attempt` and `GeFi-Preview-Marker`. If publishing fails while the PR is still at that head, the status becomes `error`.

`pages-verify.yml` gives every preview a terminal status. Its `verify` job runs from the default branch when the `cloudflare-workers-and-pages` app completes the `Cloudflare Pages: gefi-pr-previews` check run on a `pages-fork-pr-<N>` branch; it ignores the same-repository `Cloudflare Pages: gefi` check, other apps and other branches. `platform/infra/pages/verify_preview.py` reads the trailers of the checked commit and accepts only that check run's own immutable `https://<deployment>.gefi-pr-previews.pages.dev` URL. It requires the PR to be open at the source SHA and the reserved branch to still name the checked commit, reads the exact marker for the build run and attempt from the immutable URL, runs `smoke.mjs` there and rechecks the PR and the branch before posting. Outcomes are `success` (landing page, dashboard and evidence pages verified, linked to the immutable deployment), `failure` (the website checks failed) and `error` (Cloudflare failed, the marker does not match, or the PR closed or moved). A result for a commit the publisher has since replaced with a later attempt for the same head is ignored, whether it passed or failed: the later attempt's own check run decides. It never checks out or runs mirror content.

A GitHub read that fails is not an answer. Only HTTP 404 means a PR or branch is absent. Any other failure is retried up to three times; after that `verify` and `settle` write nothing and fail, and `sweep` leaves that candidate's status as it was, lists it as `unresolved`, checks the remaining candidates and fails the run.

The hourly `sweep` job turns a `pending` status into `error` when its PR has closed or moved to a new head, or when it is older than `PAGES_PREVIEW_DEADLINE_HOURS` (12 hours; same-repository builds were observed to take up to 622 minutes). It checks open fork PR heads, the source SHA of each reserved branch and fork PRs closed in the last two days. It reads up to 1,000 statuses of each commit, 100 a page, until it finds this context; a longer list is `unresolved`, not treated as having no preview status. To publish again, re-run the original fork build for the current PR head. Build artifacts are retained for three days. A scheduled reconciliation removes the reserved branch some hours after the PR closes (see below). Historical deployments and unreferenced Git objects follow their providers' retention policies.

**Sweep age.** GitHub has started the hourly `pages-verify.yml` and `pages-fork-cleanup.yml` schedules only every 14–18 hours here, and a sweep cannot report its own absence. `platform/infra/pages/sweep_age.py` reads the newest successful `schedule` run of each and reports its age. Every fork publish prints that report in its summary, independently of the schedule. Operators can run it read-only with `GITHUB_REPOSITORY=GenerativeFinance/gefi python3 platform/infra/pages/sweep_age.py --max-age-hours <H>`. The overdue threshold is the owner's choice (`--max-age-hours`, or the repository variable `PAGES_SWEEP_MAX_AGE_HOURS` in the publisher). Without one, ages are reported as `unjudged`.

**Shared fork head.** `select-target.py` publishes one fork build to every open PR from that fork branch at that head. When those PRs share a base this is faithful. With different bases, one PR's preview can be built against another PR's base. The policy for that case (fail closed, publish to all, or bind the run to its PR from trusted data) is an open owner decision on #965. `test_pages_lifecycle.py` pins today's behaviour until then.

Rejected alternatives: a capped polling job holds a hosted runner and observed Cloudflare latency exceeds any short cap; `repository_dispatch` needs an external caller that holds a GitHub token. `check_run` and `schedule` workflows run only from the default branch, so this path is exercised only after it merges.

## Removing mirrors of closed fork PRs

GitHub restricts `pull_request_target` on public repositories by default. The earlier close-time cleanup was therefore rejected before any job started (#964); every run ended in `startup_failure` with zero jobs. `pages-fork-cleanup.yml` now runs default-branch code only.

| Event | What it does |
| --- | --- |
| `schedule` (hourly, minute 41) | `plan`, then `cleanup` |
| `workflow_dispatch` | `plan` only, as a report-only dry run. It refuses any ref but the default branch. |

A dispatch runs the workflow file of the selected ref. The guard protects the default branch's own path; it does not stop someone who can push a branch with a changed workflow, and such a user already has write access.

**`plan`** (`contents`, `pull-requests` and `statuses` read) runs `platform/infra/pages/reconcile_forks.py plan`. It lists every `refs/heads/pages-fork-pr-*` ref with `git ls-remote`, which returns the full set with no pagination. It gives each ref one outcome, writes a table to the run summary, and fails the run if any GitHub API error remains after bounded retries. A ref is a deletion candidate only if all of these hold:

- its name is exactly `pages-fork-pr-<positive PR number>`;
- its commit is a parentless commit by `github-actions[bot]` whose `GeFi-Preview-*` trailers (written by `stage-fork.py`) name that PR;
- the PR is this repository's PR with that number, is closed, and its head was not in this repository.

A closed fork PR whose fork repository was later deleted still qualifies through these trailers, because the publisher mirrors only fork PRs.

Everything else is kept and reported:

| Outcome | Meaning |
| --- | --- |
| `open` | The PR is open. |
| `same_repo` | The PR's head is in this repository. |
| `unrelated` | The PR is not this repository's PR with that number. |
| `invalid_name` | For example `pages-fork-pr-012` or `pages-fork-pr-12x`. |
| `unverified_provenance` | Refs older than the trailers, or written by hand, stay for review. |
| `pr_not_found` | Missing or inaccessible PR metadata is never read as closed. |
| `ambiguous` | One name was listed with two SHAs. |
| `lookup_error` | Permission, rate-limit, server or unknown API errors. |

Candidates also wait while the PR has been closed for less than 2 hours, or while its preview status is still `pending` (for up to 2 days). The `pages-verify.yml` sweep (minute 17) uses existing mirrors as one source of preview identity, so it turns such a status into `error` first. At most 20 refs are deleted per run; the rest are `deferred` to the next run.

**`cleanup`** (`contents: write`) runs once per candidate, at most 4 in parallel, in the publisher's `gefi-pages-fork-<N>` concurrency group:

1. It checks the ref is still at the planned SHA.
2. It rechecks the PR.
3. It deletes with `git push --force-with-lease=<ref>:<sha>`, so a mirror the publisher moved meanwhile is kept (`ref_changed`).
4. A rejected push, for example a ruleset, is `delete_rejected` and fails the job.

GitHub keeps one pending job per concurrency group, so a publisher job can replace a pending cleanup, or the reverse. The next hourly run retries. `concurrency.queue` is not used: it is not a key the workflow linter accepts.

A PR reopened between the recheck and the push is a residual cross-system race. Its next fork build recreates the mirror: the publisher's lease expects an absent ref when none exists.

This workflow changes GitHub branches only. It makes no Cloudflare calls. Deleting a mirror does not delete the `gefi-pr-previews` deployments built from it, nor necessarily their `pages-fork-pr-<N>.gefi-pr-previews.pages.dev` alias or immutable URLs. Cloudflare keeps preview deployments under its own retention and deletion rules. Check the alias behaviour on a disposable preview before relying on it, and delete deployments separately, as an owner action.

**Offline lifecycle fixtures.** `platform/ci/tests/test_pages_lifecycle.py` runs `select-target.py`, `stage-fork.py`, the publisher's push step (read verbatim from `pages-publish.yml`) and `reconcile_forks.py` against a local bare repository in place of github.com. It covers a closed or reopened PR, a stale head, a repeated attempt with an unchanged tree, a retry facing a different tree, a missing, ambiguous or moved ref, a failed lookup, mirror provenance, and statuses read from the source head. The smoke probes of the landing page, dashboard and evidence pages are covered by `test_pages_smoke.py`. Until a real fork PR has gone through build, publish, verify and cleanup, these fixtures are the only end-to-end evidence. The hosted probes that would replace them, with the exact evidence each must show, are listed in [fork-probe-matrix.md](fork-probe-matrix.md); none has run.

**Post-merge test (repository owner; nothing here has run in production).**

1. Dispatch the workflow on `main`. Expect a normal runner start with jobs `plan` (success) and `cleanup` (skipped), and a summary with `0 reserved ref(s)` while no fork PR exists.
2. The next scheduled run should look the same.
3. With explicit approval, open a PR from a disposable fork against a `ci-protection-probe/**` base. Let the build and publisher create `pages-fork-pr-<N>`. Dispatch again: expect `open`, and no deletion.
4. Close the PR. Within 2 hours, a dispatch shows `grace` or `status_pending`.
5. After that, the scheduled run deletes only `refs/heads/pages-fork-pr-<N>`. `git ls-remote` then lists no such ref, and no other ref changes.
6. Re-running that schedule reports nothing for it.
7. Reopen the PR and push to it: the publisher recreates the mirror.
8. Record the Cloudflare alias state for `<N>` before and after. Delete the disposable preview deployments as a separate owner action.

## Verification and recovery

Run `node platform/infra/pages/smoke.mjs https://<deployment-hostname>` from the repository root to check a deployment. The check validates the web Function even if its control API reports an unavailable backend. It requires `/` to stay at `/`, `/home` to stay at `/home` and `/dashboard` to end at `/home` (or be served in place), all on the given origin; the workspace shell's `id="workspace-main"` landmark on both dashboard routes; `/evidence` and its four sub-pages to be served by the app, and one public file below `/evidence/` to be served as JSON; and every `/_next/static/*.js` script those pages reference to be served as non-empty JavaScript. It does not run those scripts: a browser check of a user action after hydration belongs in a separate job without publishing credentials. Test a same-repository PR, a fork PR and a push to main independently. After production succeeds, run the same probe on `https://gefi.io` and `https://www.gefi.io` if both hosts serve the application directly. If a custom domain redirects to the canonical domain, verify that redirect and run the probe on the destination.

For a production incident, select a previously verified production deployment in the Pages project's deployment history and use its rollback action. Preserve the previous deployment until the landing, workspace, assets and custom domain checks have passed. Rollbacks change the served deployment. A new push to main starts the normal production flow again.

- [Cloudflare GitHub integration and fork preview limitations](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)
- [Pages preview branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/)
- [Advanced-mode Pages Functions](https://developers.cloudflare.com/pages/functions/advanced-mode/)

## Google sign-in on Production

Create a web application OAuth client in Google Cloud project
`generativefinance-464320` with this authorized redirect URI:

```text
https://gefi.io/api/auth/google/callback
```

The redirect flow requires no authorized JavaScript origin. Set
`GOOGLE_OAUTH_CLIENT_ID` and the encrypted `GOOGLE_OAUTH_CLIENT_SECRET` on
Cloudflare Pages project `gefi` under **Production** variables and secrets.
Use the Cloudflare dashboard to enter the secret directly. Google sign-in uses
only the canonical `gefi.io` host. Provisioning the Google settings on preview
or local environments is unnecessary. Rotate the Pages secret when rotating
the Google credential. Rotation invalidates existing GeFi session cookies.

The Pages callback verifies Google's signature, client audience and nonce
before starting a browser session. It stores the ID token in an encrypted,
secure, HTTP-only cookie expiring no later than the token. Sign-out clears the
browser cookie. Provider access and refresh tokens are discarded.

For authorized workspace access, also configure the same public client ID as
`GOOGLE_OAUTH_CLIENT_ID` on the production private `gefi-auth` Worker, deploy
the matching verifier and control API, and connect the Pages production proxy
to the live HTTPS API (`GEFI_MODE=production`, `API_INTERNAL_URL`). Google
subjects use `google|<sub>`. The existing organization and project grant
checks still apply. An operator must provision or link that subject through the
existing identity process. Email is only displayed and does not link accounts.
Until the production API is ready, sign-in alone does not enable project access.

After deploying, use `https://gefi.io/sign-in` to sign in with an authorized
test account. Verify the private session, the user's current workspace grants
when the control API is available, and sign-out. Check that previews show the
provider as unavailable.
