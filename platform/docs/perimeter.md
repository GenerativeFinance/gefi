# Perimeter: headers, content policy, proxy rules and request quotas

Status: in the code, not deployed. The content policy only reports. Firewall and rate rules at the edge need an operator (#1524).

## What each layer does

| Layer | Rule | Where |
|---|---|---|
| Every website response | no framing, no type guessing, HTTPS remembered for one day on this host, no camera, microphone, location, payment or USB | `apps/web/pages-headers.mjs` |
| Every website response | content policy, **reported and not enforced** | the same file |
| Control proxy | a change made with a browser session needs this site's `Origin` and, if it has a body, `application/json`. `OPTIONS` is not forwarded | `apps/web/src/lib/control-proxy.ts` |
| API | a request body is at most 1 MiB, and routes set lower limits. It is received in full **before** the institution's database lock is taken, so a slow sender delays nobody else. A handler that waits for another service must not hold that lock either | `apps/api/src/request-body.ts`, `apps/api/src/index.ts` |
| API | changes are limited for each verified person and each institution. A refusal is `429 too_many_requests` with `Retry-After` from 1 to 60 seconds | `apps/api/src/request-quota.ts` |

## The content policy

Everything has to come from this site. The policy stops loading from another site, sending data to one, posting a form to one and being framed by one.

It does **not** stop injected inline script. Next.js writes inline scripts into each page, so `'unsafe-inline'` stays. Removing it needs a nonce for each response, which also ends static rendering.

To test it enforced on every page of the built bundle:

```bash
cd platform/apps/web && pnpm run build:pages && CHROMIUM_EXECUTABLE_PATH=/path/to/chromium pnpm run test:content-policy-browser
```

On 23 December 2026 all 189 page addresses loaded and started with the policy enforced. Addresses with a parameter used a made-up identifier, so many of those showed "not found". Pages were loaded, not worked through: signed-in screens, downloads and forms still need a person or a longer test. The check also attacks a page from inside: no request reached the other site, though the browser did open one empty connection to it.

Zod tries `Function("")` once per page and uses its slower parser when refused. That is one expected console message for each page. Do not add `'unsafe-eval'` for it.

To enforce it, rename the header in `pages-headers.mjs` to `Content-Security-Policy` and update the check, which looks for the report-only name. To undo it, change it back and deploy. No report address is configured, so violations show only in the browser's console.

## The quota

Defaults, provisional until set from observed use: 60 changes a minute for a person, 300 for an institution, with bursts of the same size.

- Reads are not counted. Session routes are not counted either, so a person can always sign in, sign out and revoke a session.
- A refused request uses nothing, does none of its work and writes no audit record.
- The count is held in one API process. Several processes each hold their own, and a restart clears it. It bounds a burst; it is not an exact allowance.
- The API must identify the caller first, so a refused request still costs one identity check and one load of the institution's state.
- Requests with no verified user are not covered: failed sign-ins, participant updates and the billing webhook. Those need the edge limits below.

## What an operator still has to do

Nothing here was run against a Cloudflare account.

1. Record the hostnames, routes, bindings and secret **names** in use, and turn off preview access that is not needed.
2. Add edge rate limits for sign-in and for unauthenticated paths. Start in log mode, count wrongly blocked requests, then enforce.
3. Rehearse a rule rollback and a secret rotation, and keep the configuration digest from before and after.
4. Raise `max-age` for HTTPS once every host on the domain is known to use it.
