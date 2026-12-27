# Incident response runbook

Work item OPS-02 ([#1282](https://github.com/GenerativeFinance/gefi/issues/1282)). This is a draft.

> **Unconfirmed commitments.** The owner chose a shared security mailbox for reports on 24 December 2026 (#1282), but has not yet confirmed its address, that someone reads it, or a reporter acknowledgement target. Every time target below marked *proposed* is a planning value, not a commitment, and must not be published until the owner confirms it on #1282.

## Roles

People are assigned when an incident opens. One person may hold several roles; the incident lead role cannot be left empty.

| Role | Responsibility |
|---|---|
| **Incident lead** | Opens the incident, sets severity, assigns roles, decides containment and keeps the timeline. |
| **Technical responder** | Runs containment and recovery steps, and preserves evidence. |
| **Communications** | Drafts every external message. Sends nothing without the owner's approval. |
| **Owner and legal** | Decides customer, partner and regulator notice, and approves external messages. |

## How reports arrive

Reports go to one shared security mailbox at a role address, not to a person. Until the owner confirms the address on #1282, no address is published, and a report that reaches anyone another way is handled the same.

- Two people can read the mailbox, so a holiday does not stop it. The owner names them; both sign in with their own account and MFA. No password is shared.
- Whoever reads a report first replies that it arrived, then opens the incident record. A reply asks for no secret and promises no date.
- The mailbox is not the incident record. Copy the facts, not credentials or customer data, into the private record.
- When a reader leaves, remove their access the same day. The address stays the same.
- Send a test message each month (*proposed*) and note who answered and when. If nobody answers in a day, treat it as SEV3.

## Severity

| Level | Meaning | Examples |
|---|---|---|
| **SEV1** | Customer or partner data exposed, or a credential that grants production or tenant access leaked | Cross-tenant read; leaked `DATABASE_URL`; leaked `GOOGLE_OAUTH_CLIENT_SECRET` |
| **SEV2** | Rule or licence breach without confirmed exposure, or the service is down | Real company figure on staging; licensed dataset used outside its terms; outage |
| **SEV3** | Weakness with no evidence of use | A vulnerability report; a misconfiguration found in review |

## First hour (all scenarios)

1. Open an incident record: a private issue or the channel the owner names. Include UTC start time, reporter, severity and lead. Never use the shared mailbox as the record.
2. [Preserve evidence](#evidence-preservation) before changing anything that would overwrite it.
3. Contain, using the scenario steps below.
4. Note every action in the timeline with a UTC time.
5. By the end of the first hour (*proposed*), the lead decides whether the [disclosure decision points](#disclosure-decision-points) apply.

### Leaked credential

1. Identify the secret in [`secrets-inventory.md`](../security/secrets-inventory.md) and read its "What breaks on rotation" column.
2. Rotate the secret at its current store, and its provider counterpart (the Google or GitHub OAuth client, a database role password or a Cloudflare token).
3. Remove the value where it appeared, for example by deleting a CI log. Do not rewrite shared git history without the owner's approval. A value that was committed stays compromised even after removal, so it must be rotated.
4. Review access logs for the exposure window: Cloudflare, the database and the identity provider.
5. For `GOOGLE_OAUTH_CLIENT_SECRET`, rotation ends all sessions; tell users through Communications.

### Cross-tenant exposure

1. Stop the affected route or service. A process refusing to serve is preferred to a partial fix.
2. Record which tenants, resources and time window are affected, from `audit_events` and API logs.
3. Do not delete the exposed records or audit rows; they are evidence.
4. SEV1. Owner and legal decide notice.

### Real company figure found on staging

Staging and demo hold synthetic data only. A real company figure there is an incident, whatever its source.

1. Record where it was found (table, row identifier, route) and who entered it, without copying the figure into the incident record.
2. Delete it from staging. Append-only tables cannot be edited in place, so record the deletion in the incident record and follow the database operator's procedure.
3. Check backups and CI artifacts that may also hold it.
4. Find the cause: the input path that accepted it, and the person or process that supplied it.

### Data-licence breach

1. Stop the use: disable the dataset or the run that uses it.
2. Record the dataset, licence terms, use and time window, from dataset rights records and run receipts.
3. Owner and legal decide whether the licensor must be told.

### Outage

1. Check whether a recent deploy caused it. For the web app, roll back through the Pages deployment history ([`platform/infra/pages/README.md`](../../infra/pages/README.md), "For a production incident").
2. Do not override a production refusal: production start-up is refused on purpose until the release gates pass.
3. Emergency changes follow [`platform/domain/DELIVERY.md`](../../domain/DELIVERY.md): a named authorized owner, incident reason, time boundary, audit trail, follow-up and readback.

## Evidence preservation

- Keep the append-only tables (`audit_events` and the evidence tables protected by `immutable_evidence` triggers). Do not disable triggers to clean up.
- Keep the CI run logs and artifacts for the window. Download them before they expire.
- Take a database dump before any recovery step that changes data, and record its hash.
- Record who accessed which evidence.

## Disclosure decision points

The lead brings each of these to the owner and legal. They decide; this runbook does not.

| Decision | Who | When (*proposed*) |
|---|---|---|
| Is personal data or customer financial data involved? | Owner and legal | Within the first hour |
| Must a customer or partner be told, and when? | Owner and legal | Within 24 hours of confirmation |
| Is a regulator or authority notice required, and by what legal deadline? | Legal | As soon as the facts are known. Statutory deadlines depend on jurisdiction and contract and are not set here. |
| Reporter acknowledgement target | Owner | **Not confirmed.** The owner confirms it on #1282. |

## After the incident

- Write a review within five business days (*proposed*): timeline, cause, what worked, gaps and one follow-up issue per gap.
- Update the affected rows in [`platform/security/release-gates.json`](../../security/release-gates.json) (#1281) only with evidence links. An incident never marks a row `passed`.

## Technical rehearsal on 20 December 2026

Scenario: the private verifier or its provider becomes unavailable. Exercised from
source `4a7e14802f5c04113ff79eb0e55de62fc6fdaa50` using local fixture identities, a
disposable relay socket, and synthetic upstream responses. The exercised checks
are the authority for this record.

| Exercise | Observed evidence | Follow-up |
|---|---|---|
| A provider or key-set request fails | [API issuer and relay tests](../../apps/api/src/identity-issuers.test.ts) pass. The private binding reports an unavailable verifier, and the API fails closed. | Validate the same response and recovery on the approved staging path with provisioned fixture identities under [#61](https://github.com/GenerativeFinance/gefi/issues/61). |
| An operator reads identity readiness during the failure | [Readiness tests](../../apps/api/src/identity-readiness.test.ts) pass. The identity check distinguishes an unavailable dependency and withholds private configuration from the response. | Confirm the candidate deployment binds the staged verifier and exercise the operator action from [#1271](https://github.com/GenerativeFinance/gefi/issues/1271). |
| Containment requires revoking previously issued sessions | The [browser test](../../apps/web/scripts/google-session-states.test.mjs) tracks copied-cookie revocation as pending. Expiring a browser cookie is insufficient evidence of server-side revocation. | Prove next-request revocation with the durable lifecycle from [#1273](https://github.com/GenerativeFinance/gefi/issues/1273). |

The identity, relay, readiness and runtime test files passed 36 tests on Node
24.22.3 in this rehearsal. The fixture tested technical containment only. The
incident lead, communications and legal roles did not convene, and the monitored
address and notification commitments still require the owner's decision under
[#1282](https://github.com/GenerativeFinance/gefi/issues/1282).
