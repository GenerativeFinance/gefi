# My workspace: a private space for one person (#1256)

**Status: built and tested, switched on nowhere.** No deployment offers it, gefi.io sign-in stays unavailable, and no real figure
may be entered anywhere. The owner answered the eight questions below on 25 Dec 2026. Counsel has not reviewed any of the answers.

## What is in the repository today

| Part | State |
|---|---|
| Shared contracts: `packages/schemas/src/domain/personal-workspace.ts`, `personal-report.ts` | Built, with their tests. Shapes only |
| Storage: `packages/db/drizzle/0060_personal_workspace.sql`, `0061_personal_reports.sql` | Built. Five tables under forced row-level security: an organization request reads none of them, and a row can be written only for its own person. Both numbers are working numbers and change at the final rebase |
| API routes under `/v1/personal`: `apps/api/src/personal/` | Built. Workspace, saved runs and versions, sessions, report drafts, the owner's own check, export, erasing a run, the owner's own history |
| Cookie sign-in for a person without an organization: `apps/web/src/lib/google-session.ts` | Built and tested with a simulated Google and a simulated owner API. Never run against Google |
| Pages: `/workspace/personal`, `/sign-in` | Built. "Erase this run" is at the end of a saved run. The API's own check and export of a report draft have no button: the page makes its file in the browser |

A screen says that saving is not offered only when the deployment answered so. When the service did not answer, it says that
My workspace could not be checked and offers to check again. It never shows "Saved to My workspace" without a server record.

## Scope

A person who signs in and belongs to no organization gets one workspace, named "My workspace" and shown as **Only you**.

- **Who owns it.** The verified identity of the person. There is no member list, no invitation and no grant, so no organization
  member or administrator can open it.
- **What it holds.** Saved runs of the six-input cash runway example (`example-runway-1`): six bounded numbers, the result the
  server calculated itself, and two digests. A change makes a new version. An earlier version is never rewritten.
- **Report drafts.** A stored draft records choices: the saved run version it cites, that version's result digest and the parts of
  the report. It holds no figure and no text. The document is rebuilt from the cited run for each export, and an export is refused
  until the owner has recorded their own checks for exactly that version. That is not an independent review, and the document says so.
- **Your activity.** What the person saved, checked or erased, with its time, newest first, at most the latest 100. It is worked out
  from the person's own rows, so the organization's audit chain is not read. It holds no figure and no digest. Opening a page is not recorded.
- **Projects and datasets.** The home view lists the projects an organization lets this sign-in open, with links to their files, jobs
  and reports. The list comes from the organization's own access check, not from My workspace, and nothing is copied either way. The
  page asks for its workspace again after that list, so another account's projects are never shown.
- **Erasing a run.** The six inputs and the result are removed from every version of the run. Its ids, numbers, digests and times stay,
  and a report that cites it can no longer be exported. The page says so before the choice. It also says what an erasure does not
  reach: files a person downloaded or printed, a result kept in the browser, another tab that still shows the run, and database
  backups made earlier. Erased versions still count toward the 200 saved versions of a workspace. The request names the latest
  version the person was shown; when a later one exists, nothing is erased.
- **Two people, one browser.** Run and report numbers start again for each person, so `RUN-0001` is another run for each of them. A
  page adds `?workspace=<workspace id>` to its requests. When someone else has signed in meanwhile, the request is refused and
  nothing is read, saved or erased. A person without a workspace has no id to name yet. The answer to `GET /v1/personal/workspace`
  then carries `visitor`, an opaque mark of that person, and the page adds `?visitor=<mark>` instead. So a page that one person
  left open never makes a workspace for the next one. The mark is a digest over the hosting organization id and the person's
  identity. These routes never return that id, so the mark cannot be worked out from an account number alone. A caller that leaves
  both out is answered for whoever is signed in.
- **What it does not hold.** No email, no free text, no file, no dataset, no model other than the example.
- **What it is not.** It is not a demo role and not a hidden project of an organization.

## What the hosting organization id means

One API process serves one organization (`GEFI_ORGANIZATION_ID`, see [persistence](persistence.md)). Personal rows sit in that
deployment's database partition and carry its organization id as a **storage key only**.

- It is not a membership. It grants nobody access.
- The API never returns it, and the contract refuses a response that carries it.
- Access is decided by the person's verified identity, enforced in the database as well as in the API.

So "Only you" is a statement about **access**. It is not a claim of separate storage, and no screen may say that a personal
workspace is stored apart from the deployment. A workspace stored outside every organization's partition is not possible while one
process serves one organization. The owner accepted this shape (decision 1).

## The two settings

Both are read by the API only, from its environment, and nothing in this repository sets either outside tests.

| Setting | Value | Anything else |
|---|---|---|
| `GEFI_PERSONAL_WORKSPACES` | The exact word `synthetic` switches the personal routes on | Unset, empty, another word or another case: off. The personal routes answer `personal_workspace_not_offered` |
| `GEFI_PERSONAL_WORKSPACE_LIMIT` | Optional. A whole number from 0 to 25: how many workspaces may exist on the deployment. Unset or empty means 25 | Above 25 counts as 25. Anything that is not a whole number (`-1`, `2.5`, `ten`) counts as 0, so no new workspace is made |

- The switch is refused whenever `GEFI_MODE` is `production`, even after a future go record, until a reviewed change follows the #1287
  decision. Demo mode stores no private run.
- A limit that is reached stops new workspaces only. People who already have one keep it and can still sign in.
- Google sign-in needs its own settings on the web app and the API; see [secrets inventory](security/secrets-inventory.md) and
  [canonical authorization](canonical-authorization.md). The web app offers it only on the origin `https://gefi.io`.

Nothing in the release gate changes. `PRODUCTION_GATE_RECORD`, `requireSupportedRuntime`, `security/release-gates.json` and the
gate reviews are not edited. These checks are added on top.

## Synthetic data only

"Synthetic data only. Do not enter real company figures." appears on every personal screen and above the consent tick. The text
and its version live in `apps/web/src/lib/pilot-notice.ts`; the contract pins the same version and a test compares the two.

The rule is enforced in the contract in three ways:

1. A save must carry `dataClass: "synthetic"` and the current notice version, and any other value is refused.
2. A save must carry the consent that names what is copied (the six inputs) and where (My workspace).
3. Only six bounded numbers are accepted. Extra keys are refused at every level, and the request has no result field.

Software cannot tell whether six typed numbers are real. The control is the notice, the recorded consent and the closed production
gate. This note claims no more than that. The identity of a real person is personal data even when the figures are invented, and
belongs in the #1287 review.

## Refusals

| Code | Status | Meaning |
|---|---|---|
| `authenticated_mode_required` | 409 | Demo mode. Nothing private is stored |
| `personal_workspace_unavailable` | 503 | No durable store on this deployment |
| `personal_store_failed` | 503 | The store refused or failed for this request. Nothing was stored; the same request may work later |
| `personal_workspace_not_offered` | 403 | The switch is off, or the deployment runs in production mode |
| `workspace_limit_reached` | 403 | The cap is reached |
| `session_required`, `session_revoked` | 401 | Sign in again |
| `not_found` | 404 | Unknown record. Another person's record gives the same answer. For `GET /v1/personal/workspace` it means that this person has no workspace yet; only that answer also carries `visitor` |
| `idempotency_conflict` | 409 | The same key was used with another request |
| `version_conflict` | 409 | The request names a version that is no longer the latest. Nothing was saved or erased |
| `unchanged_inputs` | 409 | The inputs equal the latest version |
| `notice_required` | 409 | The notice version is out of date |
| `run_limit_reached` | 409 | 200 versions are kept per workspace |
| `too_many_requests` | 429 | More changes in a short time than one person may make (#1524). Nothing was read or changed. `Retry-After` gives the seconds to wait. Reading, signing in and signing out never count, and none of it uses the organization's allowance |
| `workspace_changed` | 409 | The request names another workspace, or another person's mark, than the signed-in person's. Nothing was read, saved, made or erased |
| `invalid_request`, `idempotency_key_required` | 400 | The request could not be read. Nothing was stored |
| `payload_too_large` | 413 | The request is over 16 KiB. Nothing was stored |
| `verified_email_required` | 403 | The identity provider has not verified the account's email address |
| `sign_in_already_used` | 409 | That sign-in already opened a session. Sign in again |
| `self_check_required` | 409 | The owner's own checks are not recorded for this exact report version |
| `run_erased` | 409 | The run's figures were erased. It gets no new version, and no draft can cite it |
| `run_not_reproduced` | 409 | The cited run's figures do not give the stored result again |
| `audience_unavailable` | 409 | A report for anyone other than "Only you" |
| `unchanged_report`, `report_limit_reached` | 409 | Nothing changed since the last version, or 200 versions are kept |

## Not available

- Sign-in on gefi.io. It needs secrets and a staging deployment that only the owner can set up (decision 3).
- Real customer figures in a personal workspace. Blocked by #1287.
- A report for a named project audience with independent review. It needs an organization project and a second reviewer; the
  person who made a run may not review it. It is shown disabled, with that reason (decision 7).
- Datasets, backtests, scenarios, model AI, or any model other than the six-input example.
- Closing a workspace, recovering an account whose sign-in identity changed, and moving a personal run into an organization
  project (decision 5 covers the first).
- A workspace switcher and signed-in navigation. Other open changes own those.
- Acceptance of the notice once per session. Staging asks for that on organization pages (#1293). My workspace asks on every save
  instead, and the notice at the top of its page says so.

## The owner's decisions

Given by the owner on 25 Dec 2026. Counsel has not reviewed any of them.

| # | Question | Decision |
|---|---|---|
| 1 | Where may personal workspaces be stored? | Inside the deployment's database partition, keyed by the verified identity, visible to no organization member |
| 2 | Who may create one once it is switched on? | Off by default. For the pilot, any verified Google account up to a cap of 25 workspaces. An invite list before any wider opening |
| 3 | Where is sign-in set up? | On a staging host first, with synthetic figures only. The owner sets up that deployment |
| 4 | Are reports stored? | Yes, for the "Only you" audience only |
| 5 | May a person erase a saved run and close their workspace? | Erase a run: yes, with the figures removed and the ids and digests kept. Closing a workspace waits for the retention decision (#1253) |
| 6 | May an organization member also have a My workspace that the organization's administrators cannot open? | Yes |
| 7 | A report for a named project audience? | Stays disabled until the stored, reviewed reports of pull request 2048 are merged |
| 8 | Must personal sign-in require MFA? | No change now |

## Known limits and risks

- **Open enrolment.** With the switch on, any verified account could create a workspace up to the cap. There is no rate limit.
- **A removed organization member.** Someone an organization removed can still open a personal session, because any verified account
  may (decision 2). They reach their own personal rows and nothing of the organization.
- **One sign-in, one session.** A sign-in that opened an organization session cannot open a personal one. The reverse is not refused
  yet: that check belongs in `browser-sessions.ts`, which other open changes own.
- **Sessions are not in the audit chain.** Opening and ending a personal session writes no audit event.
- **Shared audit chain.** Events for personal saves, report drafts and erasing a run (ids, versions and digests only; no inputs, no
  identity, no email) go into the deployment's audit chain and appear in that organization's exported chain.
- **Backups.** A database backup made before an erasure still holds the figures until that backup is deleted. How long backups are kept
  belongs to the retention decision (#1253).
- **Digests outlive an erasure, their key does not.** Every digest that covers figures is keyed with a random value kept in that
  version's row. Erasing the run removes the value, so nobody can test guesses at the erased figures against the digests that stay
  in the record, the report drafts or the audit chain. A digest therefore shows that a record is unchanged; it cannot be recalculated
  from the six inputs outside the service. A backup made before the erasure still holds the key with the figures.
- **A page open in another tab.** It keeps showing a run that was erased meanwhile until it is loaded again. A new version saved
  from it is refused with `run_erased`: an erased run gets no new version.
- **Exit packages.** An organization's exit package lists the five personal tables as withheld, with their row counts only.
  No personal row leaves in it, and it does not close a personal workspace or a personal session.
- **"Built" is not "live".** Until the owner sets the secrets, a staging owner API and the switch, none of this is reachable on
  gefi.io.
