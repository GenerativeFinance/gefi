# Internal adversarial review, 25 December 2026 (#1258 decision 9)

**This is not the external penetration test and closes no gate.** It was done by an automated agent of the team that wrote the code. No independent person took part. It prepares the external test described in `external-test-scope.md`.

- **Reviewed:** commit `dff9ea457` (`main` at `63aeb9c7c` plus the tests of #2148).
- **Set-up:** the real API on a local PostgreSQL 17, and SQL sessions as the application role. Fictional people, organisations and projects. Nothing hosted was touched.

## Finding

| | |
|---|---|
| **What** | Every member could read a project's old and new names in the audit feed after a rename, without a grant on the project. |
| **Severity** | Medium. The names stay inside the organisation, but every other route hides them from people without a grant, and a name can reveal a client or a deal. |
| **Repeat** | As an owner, create and rename a project. As a `viewer` without a grant, `GET /v1/projects/<id>/name` gives 404, and `GET /v1/audit` returns the `project.renamed` event with both names. |
| **Cause** | The event is recorded against the organisation, and every member may read organisation events. |
| **Fix** | Only owners and administrators see `project.renamed`, like every other project event. The rule also covers renames recorded earlier. Test: `apps/api/src/audit-visibility.test.ts`. |

## What was tried

"Run" means a request or statement was sent and refused. "Read" means only the code or an existing test was read, so the external test should not rely on it.

| Surface | Tried | How | Result |
|---|---|---|---|
| Sign-in and sessions | Replayed sign-in, open redirect, sign-out from another site | One replay against the database run, the rest read | Held |
| Web app and its proxy | Dot segments, encoded slashes, another host, injected session header | Read, and the path check run on its own | Held |
| Separate organisations | Audit feed, project list and names, unknown ids | Run | The finding above; the rest held |
| Roles and projects | Administrators' events read by other roles | Run | Held |
| Internal worker routes | Forged references, another worker's lease, token length and comparison | Read | Held |
| Database role | Reading without or across an organisation, switching row-level security off, changing audit events, temporary tables, the invitation function | Run, 9 statements | Held |
| Limits | Request sizes | Read | Held |

The application role can append an audit event for its own organisation with plain SQL, because the API writes the log with that role. It cannot change or delete one. The hash chain shows an altered or reordered event, but it cannot tell a forged new event from a real one.

## Not tested

- The Google and GitHub sign-in with real providers, and the web app in a browser.
- The calculation container (#1521), except by its own check, `check_container.py`.
- The request limits of #1969, which were not in the reviewed commit.
- The worker, submission and result routes added for #1522 after this review.
- Races between two administrators and between two workers, beyond the existing PostgreSQL suites.
