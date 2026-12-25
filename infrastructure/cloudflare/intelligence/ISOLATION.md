# Isolation boundary and binding allowlist (GEFI-INT-01.01, #1605)

Contract: `gefi.intel-infra.isolation.v1` (`isolation.v1.json`), checked by `intel_infra.py`.
Baseline audited: `main` at `6958fd36cf509f1c4be50891d5cc5eedddbe4ccf` (19 December 2026).

## The boundary

The intelligence system is its own Cloudflare footprint:
- its own account reference (`intelligence`, never `production`, `staging`, `default` or `gefi`);
- its own zone;
- names under the `gefi-intel-` prefix;
- three Workers and three stores.

| Worker | Binds | Egress | Route |
|---|---|---|---|
| `gefi-intel-collector` | R2 `gefi-intel-artifacts`; Queue `gefi-intel-ingest` (producer) | `api.github.com` and GitHub's 140 artifact storage hosts (see rule 7) | none |
| `gefi-intel-indexer` | Queue `gefi-intel-ingest` (sole consumer); D1 `gefi-intel-metadata`; R2 `gefi-intel-artifacts` | none | none |
| `gefi-intel-reader` | D1 `gefi-intel-metadata`; R2 `gefi-intel-artifacts` | none | `intel.<intelligence zone>/api/*`, behind Access (#1606) |

The validator enforces these rules. Each rule has a finding code, and the test file holds a failing fixture per code.

1. **Closed schema.** Unknown keys, missing keys, duplicate JSON keys, `NaN` and `Infinity` are refused.
2. **Unprovisioned only.** `provisioning_state` must be `unprovisioned`. D1 IDs must be `REPLACE_WITH_INTEL_*`
   placeholders. Account and zone appear as references, never as IDs.
3. **Separate account and zone.**
   - `shared_with_production` must be the literal `false`.
   - The zone may not be, or sit under, any production zone or host.
   - Today that means `gefi.io` and every name under it, so `intel.gefi.io` is refused too: a subdomain would
     share the product's zone settings, cookies and Access configuration.
4. **No production name.** Every Worker and store name starts with `gefi-intel-` and appears in no production
   wrangler config. No production name may use the prefix.
5. **Binding allowlist.**
   - Only `d1`, `r2`, `queue_producer` and `queue_consumer` bindings are allowed.
   - Service bindings, dispatch namespaces, KV, Vectorize, Durable Objects, Hyperdrive, AI, browser, analytics,
     mTLS and email bindings are refused.
   - Each binding's type must match its resource.
6. **Double-entry grants.** A Worker may bind a store only if the store's `allowed_workers` names it, and every
   name in `allowed_workers` must have a binding. A queue has exactly one consumer.
7. **Egress allowlist.**
   - Hosts must be exact lowercase DNS names.
   - Refused: wildcards, IP literals, schemes, local names, and any production host or anything under a
     production zone.
   - The collector's list is `api.github.com` plus the exact artifact storage hosts GitHub publishes at
     `api.github.com/meta` (`domains.actions_inbound.full_domains`, read 2026-12-22):
     `productionresultssa<N>.blob.core.windows.net` for N in 0–19, 30–49 and 100–199. Artifact downloads
     redirect there, to a different host per request, so a smaller list would break downloads. The owner approved
     this on #1605. When GitHub changes the published set, update this list and
     `platform/ci/intelligence/github-download-hosts.v1.json` together.
8. **No public bypass.** `workers_dev` must be the literal `false` on every Worker, so the Access policy on the
   zone route is the only way in.
9. **Secrets by name only.** Names match `INTEL_*`, and there is no field for a value. Production secret names
   such as `CLOUDFLARE_API_TOKEN` cannot be reused.

**Production inventory.**
- The validator reads every tracked `wrangler.toml`, `wrangler.json` and `wrangler.jsonc` outside this folder and
  `node_modules`.
- At the baseline that is 7 files: the api, auth, compliance and web Workers, Pages `platform/wrangler.jsonc`,
  root `wrangler.jsonc` and `playground/apps/api/wrangler.toml`.
- It collects Worker names (all environments), service targets, D1, R2, Vectorize and Queue names, D1, KV and
  Hyperdrive IDs, route hosts, zone names and `http(s)` hosts in `vars`.
- Evidence compares the scanned path set with the named commit's tree and hashes the same bytes it parses.
  A missing, substituted or extra configuration prevents exact attribution.
- Placeholders such as `REPLACE_WITH_*` and all-zero IDs are skipped.
- An empty inventory or an unreadable config is a finding, because separation that cannot be shown is not assumed.

## Threats and controls

| Threat (from #1281's list where it applies) | Control here | Left to |
|---|---|---|
| Cross-tenant or cross-system leak: intelligence reads product data | No binding type reaches another Worker or store; production names and IDs refused; separate account reference | #1606 (token scope), operator account setup |
| Credential theft: an intelligence token reaches production | Separate account; secrets named `INTEL_*` only; no service binding | #1606 (token permissions, TTL) |
| Supply chain or prompt injection via collected artifacts makes the system call out | Egress allowlist: only the collector may call out, only to `api.github.com` and GitHub's published artifact storage hosts, with no wildcard | #1614 (redirect and digest controls) and the collector code |
| Public exposure bypassing Access | `workers_dev` false; one route, on the intelligence zone only | #1606 (Access policy) |
| Accidental deploy by the product pipeline | Folder outside the pnpm workspace and every workflow; no `wrangler.*` here; pinned by tests | #1607 (dry-run planner, no apply path) |
| Audit tampering: a silent pass | Fail closed on malformed input or missing inventory; `passed` only at an exact commit | n/a |
| Runaway cost or retention | n/a | #1608 |

## Assumptions and limits (stated, not hidden)

- **Account separation is a declaration.**
  - The validator cannot see account IDs; by design none is in the repository.
  - That the `intelligence` reference names a different account from production is an operator fact.
  - It is recorded at provisioning time, which needs separate authorization.
- **Bindings are all-or-nothing.**
  - A Cloudflare D1 or R2 binding grants full read and write on that store. Cloudflare has no read-only binding.
  - So `reader` can technically write. Read-only behaviour must be enforced in its code and tested there.
- **Egress is declared, not enforced by the platform.**
  - A standard Worker can `fetch` any host.
  - The allowlist must be enforced by a fetch wrapper in the Worker code, which the collector work (#1595, #1614)
    owns.
  - This spec is the source that wrapper must read.
- **Zones are derived simply.** A host's zone is its last two labels (`api.gefi.io` gives `gefi.io`), which is
  wrong for multi-label public suffixes such as `co.uk`. All production hosts at the baseline sit under `gefi.io`.
- **The inventory sees the repository only.** A production resource created by hand in a dashboard, with no
  wrangler config, is invisible here. The prefix rule is the second line of defence.
- **Not covered:** provisioning, account creation, DNS, Access, tokens and spend. Nothing here was applied, and
  tests ran locally and in CI only.
