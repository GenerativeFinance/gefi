# Scope for the external penetration test (#1287, #1258 decision 9)

Prepared 24 December 2026 for the owner to give to a tester. **No tester is chosen, no test is commissioned and no spending is approved.** The owner sets the dates, the contract and the authorization to test.

## Before the test can start

1. The synthetic staging environment runs (#1284), and the candidate commit and image digests are recorded.
2. #1272, #1273 and #1274 are done, and the internal adversarial review that decision 9 asks for has been held. Its open findings go to the tester.
3. The owner signs the authorization to test. It names the hosts, dates, source addresses, a contact who can stop the test, and the rules of the hosting providers.
4. The tester gets two fictional organisations. Each has one account for every role, projects with similar names, and one disabled and one expired member.

## In scope: staging only

| Surface | What to try |
|---|---|
| **Sign-in and sessions**: web app, private identity verifier | Another issuer, audience or subject. Replayed or altered tokens and state. A session used after sign-out, removal, disabling or expiry. Fixation, cross-site requests, missing `Origin`. Whether the multi-factor claim can be avoided. |
| **Web app and its API proxy** | Requests to other hosts through the proxy. Header and path confusion. Cached private pages. Script injection through names, notes, uploads and exports. |
| **API: separate organisations** | Read, change, count or infer another organisation's records with every route and id type, also in errors, timing, audit feeds, exports and links. |
| **API: roles and projects** | A member who grants themselves more. Two administrators who act at the same time. A grant that is revoked during a run or a download. |
| **Internal worker routes** | Reach them from outside. Use one worker's token, lease or job for another. Publish after a cancellation or an expired lease. |
| **Database roles** | With the application role only: read across organisations, disable row-level security, edit or remove audit events. |
| **Calculation container** (#1521) | Reach the network, the host, another attempt's files or the supervisor from inside. Exceed a limit and still publish. |
| **Uploads, exports and shared reports** | Read another project's file or export by its id. Download after the grant, the report or the file was withdrawn. Resend a part with other bytes. |
| **Audit feed** | As each role and with each single project permission, look for an event that shows more than the route for the same record. The internal reviews found this kind of fault twice. |
| **AI tools, and the agent interface if it is enabled** (#2196) | Use a tool on another project or with fewer rights. Apply a change that the same person proposed. Put instructions in names, notes and documents. Reuse a key for another request. |
| **Limits** | Request and spending limits avoided by many accounts, organisations or parallel requests. Agree the request rate first. |

`packages/db/tests/route-authorization.test.ts` lists every API route and how it is protected. Give it to the tester as the inventory. The server adds some routes only when they are configured, so that list lacks them: job submission and results (`apps/api/src/calculation-jobs.ts`), the worker and supervisor commands (`job-worker-routes.ts`) and `transport-dispatch-routes.ts`.

## Out of scope

- Production, `gefi.io`, and any system that is not on the authorization.
- Real customer, partner or market data. Stop and report if any appears.
- Denial of service, social engineering, physical access, and the providers' own infrastructure.
- Live trading, payments and production federation. They are not enabled.

## What the tester returns

- For each finding: the affected host and commit, steps to repeat it with fictional data, the effect, a severity and a suggested fix.
- What was tried and did not work, for each row above, and what was not tested.
- A summary that can be published, and a private full report. Send findings privately, never as a public issue.
- A retest of each fix on a named commit.

Every finding is then fixed, with a link, or accepted by the approvers with an owner and an end date. An open finding keeps the decision at no-go. The result goes in `<date>-p0.md`, as `p0-record-template.md` sets out.
