# Custom domains for GeFi on Cloudflare Pages

The canonical website uses the Pages project `gefi` in the Cloudflare account for the `gefi.io` zone. The project's assigned hostname is `gefi-1ns.pages.dev`. Its production branch is `main` in `GenerativeFinance/gefi`.

## Domain bindings

Add or verify both hostnames under **Workers & Pages → gefi → Custom domains**. Confirm the domain and TLS certificate are active, then verify the proxied records in the Cloudflare DNS dashboard.

| Record | Host | Target |
| --- | --- | --- |
| CNAME | `gefi.io` (apex) | `gefi-1ns.pages.dev` |
| CNAME | `www.gefi.io` | `gefi-1ns.pages.dev` |

Cloudflare flattens proxied CNAME responses, so public DNS can return Cloudflare IP addresses. A successful lookup alone cannot identify the deployed app. Check any Worker custom domains or routes matching either hostname when the Pages deployment URL and the public domain serve different content. Preserve backend API and unrelated subdomain routes when migrating website traffic.

## Verification

Find the production deployment for the expected main commit in the Pages dashboard. Run the application check on its deployment URL, then on the public domain.

```sh
node platform/infra/pages/smoke.mjs https://gefi-1ns.pages.dev
node platform/infra/pages/smoke.mjs https://gefi.io
curl --silent --show-error --head https://www.gefi.io/
```

If `www` is configured as a redirect, verify its destination and run the application check there. If it serves the site directly, run the same application check on `https://www.gefi.io`.

Use the [Cloudflare Pages operations guide](../platform/infra/pages/README.md) for the canonical build, PR preview projects and rollback. The separate [Cloudflare backend workflow](../.github/workflows/deploy-cloudflare.yml) covers backend Worker services.
