# Platform threat model

Work item OPS-01 ([#1281](https://github.com/GenerativeFinance/gefi/issues/1281)). Written against main `7ea8ec55` on 14 December 2026.

This document names threats, the control that exists on main for each, and the issue that owns each gap. **It states no status.** Every gate result lives in [`platform/security/release-gates.json`](../../security/release-gates.json). Every result there starts as `not_run`. A green CI run is not readiness. Federation, cryptographic and differential-privacy threats stay in [`docs/threat-model.md`](../threat-model.md); this document links to that file and does not repeat it.

## Components in scope

| Component | Where on main | Notes |
|---|---|---|
| Web | `platform/apps/web` (Next.js on Pages) | Google sign-in ([#1205](https://github.com/GenerativeFinance/gefi/pull/1205)). Encrypted `__Host-gefi-session` cookie, one-hour upper bound ([`google-session.ts` L3-L10](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/web/src/lib/google-session.ts#L3-L10)). A control proxy forwards `/v1` calls to the API and refuses cross-origin writes that carry a session ([`control-proxy.ts` L17-L25](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/web/src/lib/control-proxy.ts#L17-L25)). |
| API | `platform/apps/api` (Node/Hono; canonical per [ADR-0001](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/docs/architecture/ADR-0001-canonical-platform.md)) | Bearer verification hard-codes the GitHub and Google issuers ([`authorization.ts` L34-L35](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/authorization.ts#L34-L35)). One organisation per process ([`runtime.ts` L35-L40](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/runtime.ts#L35-L40)). Production start-up is refused ([`runtime-config.ts` L50-L57](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/runtime-config.ts#L50-L57)). |
| Database | PostgreSQL, migrations in `platform/packages/db/drizzle` | Write-scope triggers ([`0002_durable_invariants.sql` L51-L69](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/packages/db/drizzle/0002_durable_invariants.sql#L51-L69)). Append-only evidence and `audit_events` triggers (L73-L79). There is no row-level security, no separate database roles and no per-tenant hash chain yet. |
| Identity | Private `gefi-auth` verifier (`infrastructure/cloudflare/workers/auth`) and the API identity relay ([`identity-relay.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/identity-relay.ts)) | Issuers, audiences, MFA and the verifier choice are open decisions ([#1256](https://github.com/GenerativeFinance/gefi/issues/1256), [#1272](https://github.com/GenerativeFinance/gefi/issues/1272)). |
| Data rights | [`dataset-rights.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-rights.ts), [`dataset-field-classification.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-field-classification.ts) | Classification, retention and deletion are owned by [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) and [#85](https://github.com/GenerativeFinance/gefi/issues/85). |
| CI and supply chain | `.github/workflows`, `platform/ci` | JavaScript and Ruby dependency audits block high and critical advisories, and no disposition waives them ([`audit-dependencies.mjs` L67-L72](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/scripts/audit-dependencies.mjs#L67-L72)). CodeQL runs. Main has no SBOM, image or secret scanning ([#1286](https://github.com/GenerativeFinance/gefi/issues/1286)). |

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
| 1 | Cross-tenant data leak | Per-process organisation ([`runtime.ts` L35-L40](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/runtime.ts#L35-L40)). Write-scope triggers ([`0002` L51-L69](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/packages/db/drizzle/0002_durable_invariants.sql#L51-L69)). Membership checks in `authorization.ts`. | [#1274](https://github.com/GenerativeFinance/gefi/issues/1274) (RLS and roles), [#1276](https://github.com/GenerativeFinance/gefi/issues/1276) (administration) | `P0-tenant-isolation`, `P0-external-identity-isolation-test` |
| 2 | Credential and session theft | `__Host-` cookie, one-hour session, cross-origin write refusal ([`control-proxy.ts` L21-L22](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/web/src/lib/control-proxy.ts#L21-L22)). There is no MFA requirement and no server-side revocation. | [#1272](https://github.com/GenerativeFinance/gefi/issues/1272), [#1273](https://github.com/GenerativeFinance/gefi/issues/1273), [#1282](https://github.com/GenerativeFinance/gefi/issues/1282) | `P0-oidc-mfa-session-csrf`, `P0-encryption-secrets` |
| 3 | Malicious model | **Not applicable until third-party or proprietary models run.** | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-sandboxed-runtime`, `P1-malicious-model-corpus` |
| 4 | Prompt injection | Generative disclosure review marks prior-filing text as untrusted and tests an injected excerpt ([`disclosure-review-evaluation.test.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/generative/disclosure-review-evaluation.test.ts)). | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-artifact-scanning-output-validation` |
| 5 | Data poisoning | Dataset rights and snapshot digests ([`dataset-rights.ts`](https://github.com/GenerativeFinance/gefi/blob/7ea8ec5531817c3022e870ff180d952d09533ff6/platform/apps/api/src/dataset-rights.ts)). | [#1253](https://github.com/GenerativeFinance/gefi/issues/1253) | `P2-poisoning-collusion-dropout-replay` |
| 6 | Model poisoning (federated) | See [`docs/threat-model.md`](../threat-model.md). | [#63](https://github.com/GenerativeFinance/gefi/issues/63), [#64](https://github.com/GenerativeFinance/gefi/issues/64), [#78](https://github.com/GenerativeFinance/gefi/issues/78) | `P2-poisoning-collusion-dropout-replay` |
| 7 | Backtest manipulation | Append-only evidence triggers (`0002` L73-L79). Registered experiment and replay checks in `platform/ci`. | [#1275](https://github.com/GenerativeFinance/gefi/issues/1275) | `P0-audit-integrity-operator-access` |
| 8 | Model extraction | **Not applicable until third-party or proprietary models run.** | [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) | `P1-resource-limits` |
| 9 | Insider abuse | Append-only `audit_events`. Operators and the application currently share one database role. | [#1274](https://github.com/GenerativeFinance/gefi/issues/1274), [#1275](https://github.com/GenerativeFinance/gefi/issues/1275), [#1283](https://github.com/GenerativeFinance/gefi/issues/1283) | `P0-audit-integrity-operator-access` |
| 10 | Supply chain | JavaScript and Ruby audits, pinned actions (`test_action_pins.py`), CodeQL. | [#1286](https://github.com/GenerativeFinance/gefi/issues/1286), [#966](https://github.com/GenerativeFinance/gefi/issues/966), [#1220](https://github.com/GenerativeFinance/gefi/issues/1220) | `P0-scanning-sbom`, `P1-signed-artifacts`, `S-1220-release-images` |
| 11 | Privacy leakage | See [`docs/threat-model.md`](../threat-model.md) and [`privacy-accounting.md`](../privacy-accounting.md). | [#1253](https://github.com/GenerativeFinance/gefi/issues/1253), [#85](https://github.com/GenerativeFinance/gefi/issues/85) | `P0-data-classification-retention`, `P2-privacy-accountant` |
| 12 | Audit tampering | Append-only triggers, but a database owner can drop them. | [#1275](https://github.com/GenerativeFinance/gefi/issues/1275), [#83](https://github.com/GenerativeFinance/gefi/issues/83) | `P0-audit-integrity-operator-access` |
| 13 | Business continuity | Restart, dump and restore fixtures (gates key `restart-safe-persistence`). There is no exercised disaster-recovery plan. | [#1285](https://github.com/GenerativeFinance/gefi/issues/1285), [#1216](https://github.com/GenerativeFinance/gefi/issues/1216), [#1282](https://github.com/GenerativeFinance/gefi/issues/1282) | `P0-durable-postgresql`, `P0-backup-restore-dr`, `P0-threat-model-incident-response` |

## What this document does not do

- It implements no control and records no result.
- It does not change `platform/ci/gates.json`, `ci/run.py`, `ci/aggregate.py`, the merge contract or any workflow.
- Response headers and rate limits belong to the day-90 review.
