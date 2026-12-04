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

The pending commit status links to the stable PR preview. That URL can continue to serve the preceding build while the new one is queued. The publisher waits up to **two hours** for the exact build's marker, rechecks whether the PR is still open at the same head, and verifies the landing page, dashboard, redirect, JavaScript and readiness handler once the marker appears. A successful check marks the commit verified. A failed website check marks it failed and links to the Actions log.

If the marker has not arrived after two hours, the workflow records **publication pending** in its summary, releases the runner and leaves the PR status pending. A maintainer can open that publisher run and select **Re-run all jobs** once Pages finishes. The marker uses the original build run and attempt. An identical Git tree already on the reserved branch is reused so verification can resume without putting the build back at the end of the Cloudflare queue. If a different tree already occupies that branch, a publisher retry leaves it in place. To publish the current PR head again, re-run its original build. Build artifacts are retained for three days. If the artifact has expired, re-run the original fork build for the current PR head. Closing the PR removes its reserved branch. Historical deployments and unreferenced Git objects follow their providers' retention policies.

## Verification and recovery

Run `node platform/infra/pages/smoke.mjs https://<deployment-hostname>` from the repository root to check a deployment. The check validates the web Function even if its control API reports an unavailable backend. Test a same-repository PR, a fork PR and a push to main independently. After production succeeds, run the same probe on `https://gefi.io` and `https://www.gefi.io` if both hosts serve the application directly. If a custom domain redirects to the canonical domain, verify that redirect and run the probe on the destination.

For a production incident, select a previously verified production deployment in the Pages project's deployment history and use its rollback action. Preserve the previous deployment until the landing, workspace, assets and custom domain checks have passed. Rollbacks change the served deployment. A new push to main starts the normal production flow again.

- [Cloudflare GitHub integration and fork preview limitations](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)
- [Pages preview branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/)
- [Advanced-mode Pages Functions](https://developers.cloudflare.com/pages/functions/advanced-mode/)
