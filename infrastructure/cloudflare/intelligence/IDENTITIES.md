# Least-privilege identities and Access contract (GEFI-INT-01.02, #1606)

Contract: `gefi.intel-infra.identities.v1` (`identities.v1.json`), checked by `intel_identities.py` against the
isolation spec of #1605. Nothing here creates a token, an Access application or a group. Secrets appear by name and
store only.

## Identities

| Token | Role | Standing | Max lifetime | Permissions (Cloudflare permission groups) | Holder → approver |
|---|---|---|---|---|---|
| `provisioner` | provision | no, just in time | 4 h | D1 Write, Workers R2 Storage Write, Queues Write, Access: Apps and Policies Write (account) | operator → owner |
| `deployer` | deploy | no, just in time | 2 h | Individual Workers Editor on the three intelligence Workers, D1 Write (account), Workers Routes Write (intelligence zone) | operator → owner |
| `emergency` | emergency | yes, break-glass | 90 days, rotated | Workers Routes Write (zone), Individual Workers Editor on `reader` only, Queues Write, Access: Apps and Policies Revoke | break-glass holder → owner |
| `auditor` | audit | yes | 90 days, rotated | Read-only: Individual Workers Metadata Read-Only, D1 Read, R2 Read, Queues Read, Access Read, Account Analytics Read, Zone Read | reviewer → owner |

| Runtime credential | Worker | Kind | Lifetime | Scope |
|---|---|---|---|---|
| `collector-github` (`INTEL_GITHUB_TOKEN`) | collector | GitHub App installation token | 1 h | `GenerativeFinance/gefi`; `actions`, `contents`, `metadata` read |

Every token's secret sits in its own `intelligence-*` GitHub environment or operator vault. The product's
`cloudflare-staging` and `cloudflare-prod` environments, and names such as `CLOUDFLARE_API_TOKEN`, are refused.

## Access

- **Default:** deny.
- **Coverage:** one application per route in the isolation spec. Today that is `reader` at `intel.<zone>/api/*`.
- **Who:** allow only the identity-provider group `intelligence-engineers`, with MFA required (the literal `true`).
- **Sessions:** 8 hours; the allowed range is 1 to 24.
- **Refused:** `bypass`, `non_identity` and `service_auth` decisions; `everyone`-style groups; email-domain or IP
  rules; and a route with no application.

## Rules and finding codes

| Rule | Code |
|---|---|
| Permission group outside the reviewed catalogue | `permission_unknown` |
| Named refusals, each with its reason: account-wide Worker write or admin, token minting, members, billing, DNS, zone and zone settings, certificates, firewall, KV, logs, Access organisation and service tokens, Workers Tail | `permission_forbidden` |
| Scope kind does not match the group, or a Worker permission names no Workers or names a non-intelligence Worker | `permission_scope`, `unknown_worker` |
| An audit token can write | `audit_writes` |
| An emergency token can do more than take the system offline | `emergency_scope` |
| A provision or deploy token is standing | `standing_write` |
| Lifetime over 8 hours (just in time), 90 days (standing) or 1 hour (runtime) | `ttl` |
| One token can change Worker code and Access policy; a holder approves itself; a role both holds and approves | `separation_of_duties` |
| Secret store, environment or name is wrong, or reused | `secret_store`, `secret_name`, `duplicate` |
| Runtime write or non-allowlisted GitHub permission; repository outside GenerativeFinance; kind other than an App installation token | `permission_write`, `permission_forbidden`, `repository_scope`, `credential_kind` |
| Isolation secret without a credential contract, or a contract for an undeclared secret | `secret_uncovered`, `secret_undeclared` |
| Access default, bypass, everyone, group, MFA, session, coverage and policy rules | `access_*` |
| The isolation spec it depends on is invalid | `isolation_invalid` |

## Limits

- **Permission names.** Group names follow Cloudflare's API token permissions reference as of December 2026. The
  operator checks each one against the live list when creating a token; that is a pending step in the #1607 plan.
  A renamed group fails `permission_unknown` until this catalogue is reviewed.
- **Account scope.** D1, R2 and Queues permissions apply to the whole intelligence account; Cloudflare offers no
  narrower token scope for them here. That is acceptable only because the account is separate (#1605).
- **Worker Editor.** Detaching a route requires Editor on the Worker, so the `emergency` token can also upload
  `reader` code. Two mitigations limit this: the token is scoped to `reader` only, and it is held by one
  break-glass role whose use the owner reviews.
- **Workers Routes Write.** Cloudflare's description of this group also covers KV. The intelligence account has no
  KV namespace (#1605 refuses KV), so the extra scope reaches nothing.
- **Owner decisions still open.** Group membership, the identity provider, and who holds each role (#1256 row 2,
  #1258) are not decided here.
- **Not proven.** No identity, group or MFA behaviour has been tested against a live account.
