# G11 · Pilot shell and identity states

> Board specification for implementation (#95, as narrowed on 14 December 2026). Written from merged code and issue scopes; not exported from a design canvas. It covers the staging pilot only. Demo mode keeps its existing shell.

**Fixture:** "Fictional fixture" on every screen: Northwind Analytics, project PRJ-014 Atlas Runway Plan, analyst `analyst@example.com` and partner `partner@example.com`.

**Decision:** the analyst and the partner who reviews their work must each see which organization and project they are in, what they can do there and, if they cannot get in, why and who can fix it.

Tables marked "generated" come from [`data/g11-pilot-shell.json`](data/g11-pilot-shell.json). Change the source or `apps/web/scripts/pilot-shell-board.mjs`, then run it with `--write`.

## Journey

1. Open a saved link while signed out: `G11-S33`
2. Sign in with Google and return to that link: `G11-S33`
3. If refused, read the cause and the next step: `G11-S34`
4. If invited, accept and go on to Projects: `G11-S35`
5. See the pilot navigation and accept the notice: `G11-S31`, `G11-S32`

## G11-S31 · Pilot navigation

Generated. Exactly these entries, in this order, in the sidebar and in page search. Export is part of the evidence review page.

<!-- generated:navigation -->
| Entry | Route |
| --- | --- |
| Projects | `/workspace/access` |
| Venture round pack | `/venture-round-pack` |
| Run record | `/workspace/runs` |
| Evidence review | `/reviews/bundle` |
<!-- /generated:navigation -->

Hidden from both:

<!-- generated:hidden -->
Home, Authorized models, Models in use, Files for a dataset, Run with a dataset, Authorized cash review, Project jobs, Board and risk reports, Funding applications, Control register, Organisation people, Access changes and reviews, Activity, Audit exports, AI token usage, Datasets, Connections, Provider proposals, Dataset rights, Connector recovery, Registry, Model Builder, Scenario Studio, Evaluation, Marketplace, Reviews, Cases, Evidence & privacy, Portfolio (paper), Reports, Collaboration, Funding & bounties, Learning & docs, Administration, Federations, Deployments, Job history, Monitoring.
<!-- /generated:hidden -->

- A hidden page opened by its address prints "Prototype" and "Not part of the pilot", with one link: "Back to your projects".
- The header keeps the organization, project, breadcrumbs, search, skip link and the "Workspace navigation" toggle. "Demo perspective" is absent, because staging has real roles. The role shown is the one the service returned.

In code since #1293: the keys and texts are in `apps/web/src/lib/pilot-notice.ts`.

## G11-S32 · Synthetic-data notice

Every workspace page prints this in the page, above the first task. It cannot be dismissed.

> Synthetic data only. Do not enter real company figures.

In code (#1293). `NOTICE_TEXT` in `apps/web/src/lib/pilot-notice.ts` holds the full sentences.

| State ID | Shown when | Beside the notice |
|---|---|---|
| `G11-S32.pending` | this session has not accepted this version | "Accept this before your first run", and the button "I will enter synthetic data only" |
| `G11-S32.accepted` | the service has stored the acceptance | "You accepted this notice for this session." |
| `G11-S32.failed` | the service did not confirm | the answer could not be checked or saved, and "Check again" |
| `G11-S32.newsession` | signed in again after a session ended | as `G11-S32.pending`; an acceptance belongs to one session |

The API refuses a run until the notice is accepted. Calculate buttons stay enabled, and the refusal says what to do.

## G11-S33 · Sign in and return

| Step | What the person sees |
|---|---|
| Signed out on a saved link | The access page keeps the address and offers sign-in. |
| `/sign-in` | "Continue with Google". GeFi has no password, one-time-code or authenticator screen. |
| No sign-in on this host | "Google sign-in is unavailable on this deployment." Staging shows this until #1284 records its sign-in address. |
| Back from Google | **Gap:** the merged callback always returns to `/workspace/access`, without the project from the link. The target is the original address, accepted only when it is a path on the same site. |
| Signed in again | The same project or run opens, after its access has been checked again. |

## G11-S34 and G11-S35 · Every state

Generated. "In code" means the message is read from the code that shows it. "Page pending" means the API gives this answer and no page shows it yet. Those messages, and the ones marked "Code pending", are proposals.

<!-- generated:states -->
| State ID | State | API answer | Cause | Who can fix it | Next action | First sentence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `G11-S33.signedout` | Signed out | 401 `unauthorized`, or no session cookie | No current sign-in | You | Sign in | A current browser session is required. | In code |
| `G11-S33.expired` | Session expired | 401 after an earlier success on the page | The sign-in ended | You | Sign in again | Your session has ended. | In code |
| `G11-S34.mfa` | MFA missing | 401 `mfa_required` | The organization requires a second factor; this sign-in did not show one | You, or your administrator | Turn it on with the identity provider, then sign in again | Your organization requires multi-factor sign-in. | In code |
| `G11-S34.revoked` | Session revoked | 401 `session_revoked` | Signed out elsewhere, ended by an administrator, membership changed, or expired; the code does not say which | You, then your administrator | Sign in again | This session is no longer open. | In code |
| `G11-S34.provider` | Identity-provider outage | 503 `identity_verifier_unavailable` | The identity service did not answer | GeFi operator or the provider | Check access again | Your sign-in could not be checked. | In code |
| `G11-S34.membership` | Missing profile, or no organization | 403 `membership_required` | One code for both; the page names both and does not guess | Organization administrator | Request access | This session does not have workspace access. | In code |
| `G11-S34.permission` | No permission for this action | 403 `permission_denied` | Your role does not include the action | Project owner | Go back to the project | Your role in this project does not allow this action. Nothing was changed. | Code pending: #95, page wiring |
| `G11-S34.project` | Wrong or lost project | Project absent from the grant list | Grant removed, or a link to another project | Project owner | Choose another project | Your previous project is no longer available in this session. | In code |
| `G11-S34.noprojects` | No projects yet | 200 with an empty list | No grant for you | Project owner | Ask for a grant | This session has no authorized projects. | In code |
| `G11-S34.service` | Workspace service failure | 503, or an unreadable answer | The access service did not answer | GeFi operator | Check access again | The workspace access service is unavailable. | In code |
| `G11-S34.offline` | Offline | No request made | The browser has no connection | You | Reconnect, then check again | You are offline. | In code |
| `G11-S34.checking` | Checking | Pending | The answer has not arrived | Nobody yet | Wait | Checking workspace access… The page is asking the access service who you are. | In code |
| `G11-S35.accepted` | Invitation accepted | 201 with the organization and role, and no project | Signed in as the invited person | Nobody | Open Projects | You have joined [organization] as [role]. | Page pending: #1276 |
| `G11-S35.expired` | Invitation expired | 409 `invitation_expired` | More than 7 days since it was sent | The person who invited you | Ask for a new invitation | This invitation has expired. No access was granted. | Page pending: #1276 |
| `G11-S35.used` | Invitation already used | 409 `invitation_used` | An invitation works once | You, or the person who invited you | Check workspace access | This invitation has already been used. If you used it, check your workspace access. | Page pending: #1276 |
| `G11-S35.revoked` | Invitation withdrawn | 409 `invitation_revoked` | Withdrawn, or the person who sent it can no longer give this role; the code does not say which | The person who invited you | Ask for a new invitation | This invitation is no longer valid. No access was granted. | Page pending: #1276 |
| `G11-S35.mismatch` | Invitation for someone else | 403 `invitation_identity_mismatch` | The signed-in account is not the invited one | You | Sign in with the invited account | This invitation is for a different account. No access was granted, and the invitation can still be used. | Page pending: #1276 |
| `G11-S32.notice` | Notice not acknowledged | 403 `pilot_notice_not_acknowledged` | A run was asked for before the notice was accepted | You | Read and accept the notice | Accept the synthetic-data notice at the top of the page first, then try again. | In code |
<!-- /generated:states -->

- **MFA missing:** no environment requires a second factor today (#1256), so nobody can reach this state yet.
- **Identity-provider outage** and **workspace service failure** are different messages. Neither falls back to a demo user or demo data.
- **Session revoked:** the page must not say "an administrator ended your session", because the code covers four causes.
- **No permission:** the API code exists. The pages show a general refusal today.

## G11-S35 · Invitation page

**Route:** `/workspace/invitation` (proposed) · **File:** `(services)/workspace/invitation/page.tsx`

1. The invitation link opens this page. The secret is in the address fragment, so it stays out of server logs and referrer headers. The page removes it from the address bar after reading it.
2. Signed out: the page says an invitation is waiting and offers sign-in. It does not name the organization or project before the service has checked the account.
3. Signed in: it offers "Accept invitation". Nothing is accepted on load.
4. Accepted: it shows the organization and role the service returned. Focus moves to the heading, and one link opens Projects.

**Gaps in the API:** an invitation carries a role in the organization and no project, so a project grant is a separate step. Nothing returns the organization, role or expiry before acceptance.

Keeping the invitation through sign-in needs a design in #1276, because a fragment does not survive the trip to Google.

## Layout and access

| Width | Layout |
|---|---|
| 1440 px | sidebar, then notice and task |
| 1024 px | navigation behind its toggle; notice, then task |
| 390 px and 320 px, and 1280 px at four-times zoom | project, notice and main task above the navigation; one column; no sideways scrolling |

- Tab order: skip link, project, search, navigation, notice, task. The focus ring is #B3AAFF, 2 px.
- After a page load, a refusal is announced in a `role="status"` region and focus stays where it was. After an action, such as "Accept invitation", focus moves to the result heading.
- An outage is also an alert. Buttons are 44 px high. No state depends on colour.

## Acceptance tests

1. **Success path.** Open a saved PRJ-014 link signed out, sign in, and land on PRJ-014 with the notice shown.
2. **Failure and recovery.** End the session on the server. The next check shows `G11-S34.revoked` and no project data. Sign in again: the same project opens and the notice must be accepted again.
3. Each code in the table shows its own first sentence. An unknown code shows the general message and is not printed.
4. In staging, sidebar and search contain only the entries above. Each hidden page opened by address says "Prototype".
5. A run requested without an accepted notice is refused by the API and writes nothing.
6. An invitation opened by the wrong account is refused and can still be used by the right one.
7. Repeat 1 and 2 with the keyboard only at 1440, 1024, 390 and 320 px.

## Checked and not checked

- **Tested in a browser (23 Dec 2026):** MFA missing, session revoked, provider outage and recovery to the same project on `/workspace/access`, with a synthetic service, at 1440, 1024 and 390 px (`scripts/workspace-access-browser-check.mjs`).
- **Checked by test:** `src/lib/m8/pilot-shell-board.test.mjs` confirms each code marked "In code" is in the named API file, and that no two states share a first sentence.
- **Checked by hand (23 Dec 2026):** this file and its data against the brief's "must not appear" list. No category appears.
- **Built by #1293 with its own browser check** (`scripts/pilot-shell-browser-check.mjs`): staging navigation, the prototype label and the notice.
- **Design only:** the invitation page and the return to a saved link. No real Google sign-in was run.
