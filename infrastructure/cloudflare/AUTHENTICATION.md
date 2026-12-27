# Cloudflare identity and participant authentication (ENG-13 / #61)

## User identity

**GitHub is accepted in `dev` only** (owner decision on #1256, 23 December 2026).
Staging and production accept Google ID tokens alone.

The development provider is a GeFi **GitHub OAuth app**, following the
repository's move away from Auth0. Users present the app's `gho_` access token.
The private `gefi-auth` Worker calls GitHub's `POST /applications/{client_id}/token`
using that app's credentials. It verifies the returned app ID, human user ID and
expiry, and emits an identity envelope with `credential_type: user`, issuer
`https://github.com`, subject `github|<immutable numeric id>` and an environment
specific audience (`gefi-api:user:dev`, `:staging`, `:prod`). It does not accept
PATs, other apps' tokens, bot identities, arbitrary JWTs or service credentials.

**Google OpenID Connect (added by #1205, merged 12 December 2026).** The same Worker
also verifies Google ID tokens when `GOOGLE_OAUTH_CLIENT_ID` is configured
(`workers/auth/src/google.ts`): JWKS signature (RS256), issuer
`https://accounts.google.com`, audience and `azp` equal to the client ID, a numeric
subject and `email_verified: true`. It emits issuer `https://accounts.google.com` and
subject `google|<id>`. It reads no `amr` or `acr` value, so no multi-factor check exists
yet (#1256 row 2). The canonical Node API accepts both issuers
(`platform/apps/api/src/authorization.ts` L15-L39) and reaches this Worker through an
operator relay (`platform/apps/api/src/identity-relay.ts`). Refs #1291.

`gefi-api` validates that envelope over its `AUTH` service binding. It selects
only identity fields and loads the primary tenant and roles from the current
`users → memberships → tenants` join. The historical `users.auth0_sub` column
stores the `github|<id>` subject without a schema rename. Existing Auth0 accounts
must be explicitly linked by an operator after ownership verification; emails
are never used for automatic account linking. Suspended/closed organizations
are denied. Missing membership yields a verified loose identity usable only by
onboarding; it grants no protected access. No user, roles or tenant can be
supplied by a caller through decoded JWT claims or identity metadata.

Every request checks GitHub and D1 again. There is no positive authentication
cache, so token revocation and membership removal take effect on the next
request. The envelope's maximum five-minute lifetime is an additional check,
not a cache allowance. GitHub timeout (5 s), non-200/non-404 errors, malformed
responses, missing binding/secrets or D1 errors fail closed as 503. GitHub 404
(invalid/revoked token) returns 401. The API binding has a 6 s timeout. Redirects
are returned for explicit status rejection; credentials are never followed to
a redirected host. Protected responses with no identity remain 401.

References: [GitHub token-check contract](https://docs.github.com/en/rest/apps/oauth-applications#check-a-token)
and [Cloudflare HTTP service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/).

## Participant audience and round authorization

The service credential audience is exactly **POST
`/v1/federation/rounds/:id/updates`** (optional trailing slash). The middleware
checks `FEDERATION_INTERNAL_TOKEN` only on that method/path and creates no user
principal. The handler additionally checks the participant's `X-Participant-Token`
against its stored hash, binds participant, round and tenant together, rejects
dropped/rejected participants, and requires an active organization and matching
participant/round/worker jurisdiction. A valid user credential cannot submit as
a node; service credentials cannot access user, read, invite or aggregate routes.
The shared credential alone never identifies a participant.

A round's coordinating organization is its model's `developer_tenant_id`.
Creating, inviting and aggregating require an admin membership in that
organization and matching jurisdiction. Reads require membership in that
organization or an eligible invited/accepted/submitted participant organization.
An admin in an unrelated tenant has no exemption. Participant readers receive
only their own participant row; token hashes and attestation quotes are omitted
from round reads, including owner reads.

## Setup and deployment

1. Create separate Google OAuth clients for staging and production. Configure
   `GOOGLE_OAUTH_CLIENT_ID` on `gefi-auth`, equal to the web app's client id
   (see [SECRETS.md](./SECRETS.md)). Provision the existing API D1/R2 resources.
2. Deploy `gefi-auth` first, then compliance, regional API siblings and public
   API. The manual deployment workflow now uses this order. The auth Worker has
   no public routes, workers.dev endpoint or preview URLs. The regional API
   retains its required edge JWT gate. Local development must run both Workers.
3. Clients select their data plane using the existing `?region=eu|us` parameter
   on the public edge. GitHub access tokens are opaque; they do not contain a
   jurisdiction to decode. Region selection routes the request. Authorization
   uses the selected data plane's D1 membership and regional checks. In
   production, a credentialed cross-region request returns
   `503 region_unavailable` when its service binding or edge signing key is
   missing, or the forwarding call fails. It never checks membership in the
   edge's local D1 as a fallback. A regional Worker uses its configured region
   after verifying the edge credential. Onboarding and subsequent calls must
   select the same region.
4. Use a configured app-issued token to onboard, then call `/v1/auth/me` and a
   permitted round read. Revoke it in GitHub and verify the next request is 401.
   Test a provider outage/missing secret and confirm 503 without a demo user.

For GitHub, the code verifies already-issued OAuth access tokens; it does not implement the
browser OAuth redirect/code exchange. For Google, the canonical web app implements the
browser redirect and code exchange with PKCE, state and nonce, and keeps a sealed
`HttpOnly`, `Secure`, `SameSite=Lax` session cookie
(`platform/apps/web/src/lib/google-session.ts`, #1205). Neither path implements a passkey
issuer or automatic migration of old identity subjects. Live login and revocation
validation are **blocked until the OAuth apps/secrets and resources are
provisioned**. No deployment or live GitHub credential test is claimed here.
The auth Worker uses the same pinned Wrangler 4 toolchain as the other Workers.
New auth Worker configuration uses the current date; local workerd may cap it at its supported
date and reports that limitation.

## Reproducible checks

From `infrastructure/cloudflare`:

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm --filter @gefi/worker-api typecheck
pnpm --filter @gefi/worker-auth typecheck
pnpm test:auth-runtime
pnpm --filter @gefi/worker-auth build
pnpm --filter @gefi/worker-api build
```

Vitest covers the API credential matrix, provider errors, envelope validation,
revocation, removed memberships, same-region foreign tenant admins, participant
secrets, enrollment state, tenant binding and jurisdiction. The runtime script
bundles the actual Workers and exercises the edge, regional and private identity
bindings, separate regional D1 databases, and R2 submission in workerd. It
verifies that loss of the regional binding cannot authenticate a valid local
member. GitHub HTTP uses fixtures. This supplements the repository's
pre-existing skipped live integration test.
