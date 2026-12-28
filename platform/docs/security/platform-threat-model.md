# Platform threat model

Work item OPS-01 ([#1281](https://github.com/GenerativeFinance/gefi/issues/1281)). Control inventory verified against main `4a7e14802f5c04113ff79eb0e55de62fc6fdaa50` on 20 December 2026.

This document names threats, the control that exists on main for each, and the issue that owns each gap. **Gate outcomes live in [the release gate register](../../security/release-gates.json).** Candidate-specific evidence and the independent decision follow the [P0 review process](gate-reviews/README.md). Federation, cryptographic and differential-privacy threats stay in [`docs/threat-model.md`](../threat-model.md); this document links to that file and does not repeat it.

## Components in scope

| Component | Where on main | Notes |
|---|---|---|
| Web | [`platform/apps/web`](../../apps/web) (Next.js on Pages) | Google sign-in uses a sealed browser flow and an encrypted HttpOnly session cookie with a one-hour upper bound. The [control proxy](../../apps/web/src/lib/control-proxy.ts) checks Origin for session-bearing writes and forwards selected headers. Browser sign-out expires cookies. Copied-session revocation and application-side callback single use remain #1273 work. |
| API | [`platform/apps/api`](../../apps/api) (Node/Hono under [ADR-0001](../architecture/ADR-0001-canonical-platform.md)) | [Configured issuers](../../apps/api/src/identity-issuers.json) and [current membership](../../apps/api/src/authorization.ts) control authorized requests. Staging requires PostgreSQL, a provisioned organisation, the private verifier, explicit service URLs and a private bind address. The committed [production gate reference](../../apps/api/src/runtime-config.ts) is unset and production startup refuses. |
| Database | [PostgreSQL migrations](../../packages/db/drizzle) | [Forced RLS](../../packages/db/drizzle/0035_row_level_security.sql) and [derived tenant policies](../../packages/db/drizzle/0036_row_level_security_legacy_tables.sql) supplement write-scope triggers. The [repository](../../packages/db/src/repository.ts) sets tenant scope for the transaction. [Separate application, migrator and operator roles](../../packages/db/scripts/setup-database-roles.sql) are defined. A candidate needs proof that its API and restore paths actually use their assigned roles. |
| Identity | Private gefi-auth verifier and [API relay](../../apps/api/src/identity-relay.ts) | The [accepted issuer configuration](../canonical-authorization.md#accepted-issuers-and-mfa-assurance-1272) selects providers by environment. The verifier checks configured assurance claims when required and fails closed on provider unavailability. The committed issuer entries have no MFA requirement. The approved provider, MFA level and deployed settings await the owner’s #1256 decision and candidate evidence. |
| Data rights | [`dataset-rights.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-rights.ts), [`dataset-field-classification.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-field-classification.ts) | Classification, retention and deletion are owned by [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) and [#85](https://github.com/GenerativeFinance/gefi/issues/85). |
| CI and supply chain | [Actions workflows](../../../.github/workflows) and [platform CI](../../ci) | Dependency audits and CodeQL run. The repository includes a [CycloneDX converter](../../ci/image_sbom.py) and an [image scan policy](../../ci/image_scan_policy.py) that blocks high and critical findings. Each release candidate still needs an SBOM and scanner report tied to each built image digest under #1286. |

## Trust boundaries

This list of eight boundaries comes from the components on main. The gate review ([#1287](https://github.com/GenerativeFinance/gefi/issues/1287)) should check it against the research plan's section 10 list.

1. **Browser and web.** Session cookie, OAuth callback state, Origin check on writes.
2. **Web and API.** The control proxy turns the session into a Bearer token. The API must not trust anything else the web sends.
3. **API and identity verifier/relay.** Token verification, issuer and audience, MFA claim, outage handling.
4. **Identity verifier and external identity providers** (Google, development-only GitHub). JWKS fetch, key rotation, account linking.
5. **API and PostgreSQL.** Tenant scope per request, database role privileges, migration privileges, backups.
6. **API and native services and workers** (verifier, durable jobs, quant engine). Signed or pinned artifacts, resource limits, no network for untrusted code.
7. **External data and model inputs into the platform.** Dataset rights, licences, untrusted text given to generative review.
8. **Source, CI and release artifacts.** Dependency, action and image provenance; who can change the gates.

## Threats

The "Register row" column gives the `id` in [`release-gates.json`](../../security/release-gates.json). The register holds the result.

| # | Threat | Control on main | Owning issue for the gap | Register row |
|---|---|---|---|---|
| 1 | Cross-tenant data leak | Current membership, transaction-local tenant scope, forced PostgreSQL RLS and a restricted application role definition. | [#1274](https://github.com/GenerativeFinance/gefi/issues/1274) (restricted-role route and restore evidence), [#1276](https://github.com/GenerativeFinance/gefi/issues/1276) (administration) | `P0-tenant-isolation`, `P0-external-identity-isolation-test` |
| 2 | Credential and session theft | HttpOnly browser cookies, one-hour maximum session age, configured assurance support and an Origin check on session-bearing writes. Candidate MFA policy and durable session revocation still need evidence. | [#1272](https://github.com/GenerativeFinance/gefi/issues/1272), [#1273](https://github.com/GenerativeFinance/gefi/issues/1273), [#1282](https://github.com/GenerativeFinance/gefi/issues/1282) | `P0-oidc-mfa-session-csrf`, `P0-encryption-secrets` |
| 3 | Malicious model | **Not applicable until third-party or proprietary models run.** | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-sandboxed-runtime`, `P1-malicious-model-corpus` |
| 4 | Prompt injection | Generative disclosure review marks prior-filing text as untrusted and tests an injected excerpt ([`disclosure-review-evaluation.test.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/generative/disclosure-review-evaluation.test.ts)). | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-artifact-scanning-output-validation` |
| 5 | Data poisoning | Dataset rights and snapshot digests ([`dataset-rights.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-rights.ts)). | [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) | `P2-poisoning-collusion-dropout-replay` |
| 6 | Model poisoning (federated) | See [`docs/threat-model.md`](../threat-model.md). | [#63](https://github.com/GenerativeFinance/gefi/issues/63), [#64](https://github.com/GenerativeFinance/gefi/issues/64), [#78](https://github.com/GenerativeFinance/gefi/issues/78) | `P2-poisoning-collusion-dropout-replay` |
| 7 | Backtest manipulation | Append-only evidence triggers (`0002` L73-L79). Registered experiment and replay checks in `platform/ci`. | [#1275](https://github.com/GenerativeFinance/gefi/issues/1275) | `P0-audit-integrity-operator-access` |
| 8 | Model extraction | **Not applicable until third-party or proprietary models run.** | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-resource-limits` |
| 9 | Insider abuse | Append-only audit events and distinct application, migration and operator role definitions. Candidate evidence must identify who can obtain operator access and how that access is reviewed. | [#1274](https://github.com/GenerativeFinance/gefi/issues/1274), [#1275](https://github.com/GenerativeFinance/gefi/issues/1275), [#1283](https://github.com/GenerativeFinance/gefi/issues/1283) | `P0-audit-integrity-operator-access` |
| 10 | Supply chain | JavaScript and Ruby audits, pinned actions (`test_action_pins.py`), CodeQL. | [#1286](https://github.com/GenerativeFinance/gefi/issues/1286), [#966](https://github.com/GenerativeFinance/gefi/issues/966), [#1220](https://github.com/GenerativeFinance/gefi/issues/1220) | `P0-scanning-sbom`, `P1-signed-artifacts`, `S-1220-release-images` |
| 11 | Privacy leakage | See [`docs/threat-model.md`](../threat-model.md) and [`privacy-accounting.md`](../privacy-accounting.md). | [#1253](https://github.com/GenerativeFinance/gefi/issues/1253), [#85](https://github.com/GenerativeFinance/gefi/issues/85) | `P0-data-classification-retention`, `P2-privacy-accountant` |
| 12 | Audit tampering | Append-only triggers, and a per-organisation [hash chain](audit-chain.md) that names the first changed or missing event. A database owner can still cut the end of a chain or rewrite it; only a report kept elsewhere shows that. | [#1275](https://github.com/GenerativeFinance/gefi/issues/1275), [#83](https://github.com/GenerativeFinance/gefi/issues/83) | `P0-audit-integrity-operator-access` |
| 13 | Business continuity | Restart, dump and restore fixtures (gates key `restart-safe-persistence`). There is no exercised disaster-recovery plan. | [#1285](https://github.com/GenerativeFinance/gefi/issues/1285), [#1216](https://github.com/GenerativeFinance/gefi/issues/1216), [#1282](https://github.com/GenerativeFinance/gefi/issues/1282) | `P0-durable-postgresql`, `P0-backup-restore-dr`, `P0-threat-model-incident-response` |
| 14 | Resource exhaustion and runaway cost | The routes that take uploads, exports and calculations limit the size of a request. The database pool is shared, and a request holds its organisation's lock while it runs, so slow requests can make others wait. Limits on those waits are under review in [#2229](https://github.com/GenerativeFinance/gefi/pull/2229). The [spend cap](../spend-cap.md) refuses a job without an approved cap, but nothing in the running platform uses it yet. | [#1523](https://github.com/GenerativeFinance/gefi/issues/1523), [#1522](https://github.com/GenerativeFinance/gefi/issues/1522) | None; the owner or the reviewer of [#1287](https://github.com/GenerativeFinance/gefi/issues/1287) decides whether it needs one |
| 15 | Misuse of the agent and AI tool interfaces | A tool runs in the caller's organisation with the caller's role. A change that a tool proposes is applied only after somebody else approves it. A call that succeeds leaves an audit event, and so does a refused call from a signed-in member, without the refused content. A caller who is not a member, or who is over the request limit, leaves none. No model provider is approved, and the [inference gate](../inference-gate.md) refuses without one approval. | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | None; as above |

Threats 1 to 13 come from the research plan. Threats 14 and 15 were added on 27 December 2026 from the code on main `1ed6cbea4`.

## Candidate evidence for independent review

- Identity evidence must identify the configured issuer and assurance policy, show refusal of an unavailable verifier and of missing required MFA, and exercise the browser and API against the approved configuration. Record the candidate revision and policy identity without recording credentials.
- Tenant evidence must cover the application role through the normal routes, revoked access, and the same isolation rules after restoration under the operator procedure. A deployment with the role definitions still needs proof of the effective runtime role.
- The [secrets inventory](secrets-inventory.md) and the [incident response runbook](../operations/incident-response.md) define evidence to collect. A monitored contact, commitments, rotation evidence and an owner-reviewed tabletop remain separate acceptance items.
- Institutional processing locations, deletion and restore exceptions, and Cloudflare controls need the approved service capabilities and synthetic staging evidence from #1518, #1520 and #1524. The [candidate handoff](gate-reviews/closure-handoff.md) covers independent approval.

## What this document does not do

- It implements no control and records no result.
- It does not change `platform/ci/gates.json`, `ci/run.py`, `ci/aggregate.py`, the merge contract or any workflow.
- Response headers and rate limits belong to the day-90 review.
