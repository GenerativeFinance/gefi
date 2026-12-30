# Browser sessions (#1273)

A Google sign-in opens one session record in the owner API's PostgreSQL (`browser_sessions`, migration `0037`). The
browser holds a sealed cookie with the session id, the Google ID token and the email address. The token is never sent to
the browser in clear.

## Lifecycle

| Step | What happens |
| --- | --- |
| Sign-in | The callback verifies the ID token, then calls `POST /v1/browser-sessions`. The session ends after one hour or when the token expires, whichever is first. |
| Second sign-in | The callback first ends the session whose cookie it received. If the API does not confirm that, the sign-in stops and the cookie is cleared. |
| Request | The control proxy sends the token and `X-GeFi-Session` in every web mode but `demo`. The API checks both, then re-reads membership. |
| Change | A change must come from this site and be JSON. A change without any content needs no type. Anything else gets 403 or 415 in the web server. |
| Sign-out | The web ends the session in the API, then clears the cookies. If the API does not answer, the page says that the server session was not ended. |
| Administrator | An owner or admin calls `POST /v1/users/{userId}/browser-sessions/revocations`, which ends all of that member's sessions. |
| Member removed or user disabled | A database trigger ends their sessions in the same transaction. Adding the member back does not revive them. |

One sign-in opens one session. The record keeps the SHA-256 of the token's nonce, so a replayed callback or token gets
409 `sign_in_already_used`, even after the session has ended. The record holds no token.

## Answers

| Code | Meaning |
| --- | --- |
| 401 `session_revoked` | The id is unknown, expired or ended, belongs to another user, or its user is no longer an active member. |
| 401 `session_required` | An ID token came without a session id, on any route but the one that opens a session. |
| 403 `membership_required` | A caller without a session is not a member. GitHub command-line tokens need no session. |

The sign-in page shows `error=google`, `error=mfa`, `error=access` (the account is not a member) or `error=sign-out`.

## Configuration

- Sign-in is offered only at `https://gefi.io`, with a Google client and an HTTPS `API_INTERNAL_URL`, outside `demo` mode.
- The issuer, key set and MFA rule come from `src/lib/identity-issuers.json`, a copy of the verifier's file (#1272).
  `GEFI_IDENTITY_ENVIRONMENT` picks its environment. Unset, only an issuer that every environment lists is accepted.
- MFA is off (`"mfa": null`). When it is set, the callback refuses a token without the configured `amr` or `acr` value.

Deploy the migration, the API and the web app together. The new API refuses the old web app's requests, and the new web
app cannot sign anyone in through the old API. Cookies from before the change count as signed out.

## Records

A row is never deleted. Only the revocation and the notice acknowledgement (#1293) can be set, each once; a trigger
refuses any other change. Opening and ending a session through the API writes `browser_session.created` and
`browser_session.revoked` audit events. A revocation made by the database trigger is recorded on the row only.

## The whole journey, checked locally (#2305)

`scripts/session-journey-browser-check.mjs` signs in through the page, the callback and the sealed cookie. It injects no credential and
intercepts no request. Its header gives the commands.

| Part | In this check |
| --- | --- |
| Web app, relay, API in staging mode, identity relay, verifier worker, migrations, `gefi_app` role with row-level security | real |
| Google, DNS, certificates | stand-ins on this computer; every other outbound call is refused and fails the check |
| Clock | moved forward for the web app only, to let a pending sign-in run out |

It covers an expired and a foreign callback, the wrong account and a second use of an invitation, a file that waits for a second person,
access removed during a read, a session ended during an upload, sign-out, another person in the same browser, a turned-off account and a
second organisation with the same names. The permission to send files for a data provider is given in SQL, because no page does that.

The result is local. It says nothing about Google, Cloudflare or a deployment, and no hosted job runs it (#1230).
