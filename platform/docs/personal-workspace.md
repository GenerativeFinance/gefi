# My workspace: a private space for one person (#1256)

**Status: proposed, awaiting the owner under #1256. Nothing here is live.** No deployment switches it on, gefi.io sign-in stays
unavailable, and no real figure may be entered anywhere. This note records the proposed scope and the questions that only the owner
can answer. Each question below is **open**. The recommendation next to it is a proposal, not a decision.

## What is in the repository today

| Part | State |
|---|---|
| Shared contract: `packages/schemas/src/domain/personal-workspace.ts` | Present, with its test. Shapes only: it stores nothing and calls nothing |
| Storage (tables, migration) | Not built. Waits for open question 1 |
| API routes under `/v1/personal` | Not built. Waits for open questions 1 and 2 |
| Cookie sign-in for a person without an organization | Not built. Waits for open question 3 |
| Stored report records | Not built. Waits for open question 4 |

A screen that cannot reach the personal routes must say that saving is not offered on this deployment. It must never show
"Saved to My workspace" without a server record.

## Proposed scope

A person who signs in and belongs to no organization gets one workspace, named "My workspace" and shown as **Only you**.

- **Who owns it.** The verified identity of the person. There is no member list, no invitation and no grant, so no organization
  member or administrator can open it.
- **What it holds.** Saved runs of the six-input cash runway example (`example-runway-1`): six bounded numbers, the result the
  server calculated itself, and two digests. A change makes a new version. An earlier version is never rewritten.
- **What it does not hold.** No email, no free text, no file, no dataset, no model other than the example.
- **What it is not.** It is not a demo role and not a hidden project of an organization.

## What the hosting organization id means

One API process serves one organization (`GEFI_ORGANIZATION_ID`, see [persistence](persistence.md)). Under the proposal, personal
rows would sit in that deployment's database partition and carry its organization id as a **storage key only**.

- It is not a membership. It grants nobody access.
- The API would never return it, and the contract refuses a response that carries it.
- Access would be decided by the person's verified identity, enforced in the database as well as in the API.

So "Only you" is a statement about **access**. It is not a claim of separate storage, and no screen may say that a personal
workspace is stored apart from the deployment. A workspace stored outside every organization's partition is not possible while one
process serves one organization. Whether this shape is acceptable is open question 1.

## The switch

Proposed, and set nowhere by this work:

- Personal routes are off unless the deployment sets `GEFI_PERSONAL_WORKSPACES=synthetic`.
- They are refused whenever `GEFI_MODE` is `production`, even after a future go record, until a reviewed change follows the #1287
  decision.
- Demo mode stores no private run.
- A cap on the number of workspaces (proposed default 25) limits open enrolment.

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
| `personal_workspace_not_offered` | 403 | The switch is off, or the deployment runs in production mode |
| `workspace_limit_reached` | 403 | The cap is reached |
| `session_required`, `session_revoked` | 401 | Sign in again |
| `not_found` | 404 | Unknown record. Another person's record gives the same answer |
| `idempotency_conflict` | 409 | The same key was used with another request |
| `version_conflict` | 409 | The save was based on a version that is no longer the latest |
| `unchanged_inputs` | 409 | The inputs equal the latest version |
| `notice_required` | 409 | The notice version is out of date |
| `run_limit_reached` | 409 | 200 versions are kept per workspace |

## Not available

- Sign-in on gefi.io. It needs secrets and a staging deployment that only the owner can set up (open question 3).
- Real customer figures in a personal workspace. Blocked by #1287.
- A report for a named project audience with independent review. It needs an organization project and a second reviewer; the
  person who made a run may not review it. It is shown disabled, with that reason (open question 7).
- Stored report records (open question 4). Until then a private report is a browser file rebuilt from a saved run and labelled
  unreviewed.
- Datasets, backtests, scenarios, model AI, or any model other than the six-input example.
- Closing a workspace, recovering an account whose sign-in identity changed, and moving a personal run into an organization
  project (open question 5 covers the first).
- A workspace switcher, signed-in navigation and per-session acknowledgement of the notice. Other open changes own those.

## Open questions for the owner

None of these is decided. Storage, routes, sign-in and stored reports wait for the answers.

| # | Question | Recommendation (not a decision) | Blocks |
|---|---|---|---|
| 1 | Where may personal workspaces be stored? | Inside the deployment's database partition, keyed by the verified identity, visible to no organization member. One database or organization per person is not possible while one process serves one organization | Storage, routes |
| 2 | Who may create a personal workspace once it is switched on? | Off by default. For a pilot, any verified Google account up to a cap of 25 workspaces. An invite list before any wider opening | Routes |
| 3 | Will a staging deployment be set up for sign-in (sign-in secrets, an HTTPS owner API in staging mode with PostgreSQL and the identity verifier, and the switch)? | Yes, on a staging host first, after the #1287 reviewers note that it stores real people's sign-in identifiers with synthetic figures only | Sign-in |
| 4 | Should reports be stored in the personal workspace, or stay a private file rebuilt from the saved run? | Store them later, for the "Only you" audience only, so they do not overlap reviewed institutional reports | Stored reports |
| 5 | May a person erase a saved run and close their workspace themselves? | Erase a run: yes, with figures removed and ids and digests kept. Closing a workspace waits for the retention decision (#1253) | Erase, closing |
| 6 | May an organization member also have a My workspace that the organization's administrators cannot open? | Yes, because it holds only synthetic example figures and belongs to the person. Say so in the organization's pilot terms | Routes |
| 7 | Should a report for a named project audience stay disabled until stored, reviewed reports exist? | Yes. A one-person workspace cannot satisfy the rule that the creator may not review their own result | Report audience |
| 8 | Should personal sign-in require MFA? | No change now. No environment requires MFA today, and that is an open #1256 decision | Sign-in |

## Risks to weigh with the questions

- **Open enrolment.** With the switch on, any verified account could create a workspace up to the cap. There is no rate limit.
- **Shared audit chain.** Events for personal saves (ids, versions and digests only; no inputs, no identity, no email) would go
  into the deployment's audit chain and would appear in that organization's exported chain.
- **Exit packages.** An organization export must list the personal tables as withheld, or the export stops.
- **"Built" is not "live".** Until the owner sets the secrets, a staging owner API and the switch, none of this is reachable on
  gefi.io.
