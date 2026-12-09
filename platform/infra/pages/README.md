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

## Fork previews

Cloudflare's Git integration does not build a PR from a fork. The read-only GitHub Actions build checks out GitHub's proposed merge for each open, reopened or updated fork PR. It freezes dependencies and uploads a prebundled Pages artifact. GitHub may require maintainer approval before a first-time contributor's build runs.

Connect a second Pages project named `gefi-pr-previews` to the same repository. This project has no custom domains, runtime secrets, API endpoints or service bindings. Reserve `production` as its production branch, disable production builds and configure custom preview builds to include **only** `pages-fork-pr-*`. Set the root to the repository root, leave the build command empty, set the build output to `site`, and set the build environment variable `SKIP_DEPENDENCY_INSTALL=1`. The trusted publishing workflow supplies the project-specific Wrangler configuration at the root of each preview branch. Configure other Git build integrations to ignore the reserved branch prefix.

After an unprivileged fork build succeeds, a workflow from the default branch verifies its workflow ID, source repository and current open PR head against GitHub. It publishes an orphan branch containing only validated files under `site/` plus a trusted Pages configuration. It uses the built-in GitHub token with repository contents and commit-status write permissions. No Cloudflare API token is needed. Keep the default branch protected and allow GitHub Actions to create, update and delete the reserved preview branches.

The publisher stages the build, rechecks the PR, pushes the reserved branch, posts a `pending` **Cloudflare Pages / fork preview** status on the PR head and ends; it is bounded at 15 minutes and never waits for Cloudflare. The mirror commit carries trailers written by the trusted staging script: `GeFi-Preview-PR`, `GeFi-Preview-Source-SHA`, `GeFi-Preview-Run-Id`, `GeFi-Preview-Run-Attempt` and `GeFi-Preview-Marker`. If publishing fails while the PR is still at that head, the status becomes `error`.

`pages-verify.yml` gives every preview a terminal status. Its `verify` job runs from the default branch when the `cloudflare-workers-and-pages` app completes the `Cloudflare Pages: gefi-pr-previews` check run on a `pages-fork-pr-<N>` branch; it ignores the same-repository `Cloudflare Pages: gefi` check, other apps and other branches. `platform/infra/pages/verify_preview.py` reads the trailers of the checked commit and accepts only that check run's own immutable `https://<deployment>.gefi-pr-previews.pages.dev` URL. It requires the PR to be open at the source SHA, reads the exact marker for the build run and attempt from the immutable URL, runs `smoke.mjs` there and rechecks the PR before posting. Outcomes are `success` (landing page and dashboard verified, linked to the immutable deployment), `failure` (the website checks failed) and `error` (Cloudflare failed, the marker does not match, or the PR closed or moved). It never checks out or runs mirror content.

The hourly `sweep` job turns a `pending` status into `error` when its PR has closed or moved to a new head, or when it is older than `PAGES_PREVIEW_DEADLINE_HOURS` (12 hours; same-repository builds were observed to take up to 622 minutes). It checks open fork PR heads, the source SHA of each reserved branch and fork PRs closed in the last two days. To publish again, re-run the original fork build for the current PR head. Build artifacts are retained for three days. Closing the PR removes its reserved branch. Historical deployments and unreferenced Git objects follow their providers' retention policies.

Rejected alternatives: a capped polling job holds a hosted runner and observed Cloudflare latency exceeds any short cap; `repository_dispatch` needs an external caller that holds a GitHub token. `check_run` and `schedule` workflows run only from the default branch, so this path is exercised only after it merges.

## Verification and recovery

Run `node platform/infra/pages/smoke.mjs https://<deployment-hostname>` from the repository root to check a deployment. The check validates the web Function even if its control API reports an unavailable backend. Test a same-repository PR, a fork PR and a push to main independently. After production succeeds, run the same probe on `https://gefi.io` and `https://www.gefi.io` if both hosts serve the application directly. If a custom domain redirects to the canonical domain, verify that redirect and run the probe on the destination.

For a production incident, select a previously verified production deployment in the Pages project's deployment history and use its rollback action. Preserve the previous deployment until the landing, workspace, assets and custom domain checks have passed. Rollbacks change the served deployment. A new push to main starts the normal production flow again.

- [Cloudflare GitHub integration and fork preview limitations](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)
- [Pages preview branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/)
- [Advanced-mode Pages Functions](https://developers.cloudflare.com/pages/functions/advanced-mode/)
