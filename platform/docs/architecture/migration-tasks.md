# Migration tasks and unresolved decisions

Pending tasks under [#70](https://github.com/GenerativeFinance/gefi/issues/70).
Owners are module roles; individual assignments remain D-01. Existing delivery
issues are reused, not replaced by a competing backlog. All UI targets are in
`platform/apps/web`; all product control APIs in `platform/apps/api`.

| Task | Owner / existing delivery issues | Required change and exit evidence | Rollback |
|---|---|---|---|
| MIG-01 | Product UI / Registry; #81/#82/#94–#112 | Import 92 model sources with stable IDs/slugs into capability registry; replace four hardcoded cards; implement detail and connected workspace routes. Review each mapped app/dashboard requirement with its design module. Preserve units, role context, empty/error/demo states. Test coverage, access, URL/query/fragment and keyboard/responsive journeys. Live data requires #58/#59/#62. | Retain historical sources and reviewed routing manifest; never roll back data through page redirects |
| MIG-02 | Product UI / Editorial / Deployment; #94/#111/#93 | Port marketing/blog/research/help/legal pages. Keep `/legal/privacy` distinct from `/privacy` protocol explainer. Review assurance claims, dates, licenses and admin/debug/email-preview retirement. Before changing root Wrangler/`.replit`, approve source-host/DNS manifest and retained/redirected/removed route checks. | Prior immutable static release, DNS/routing manifest and explicit window; no token forwarding |
| MIG-03 | Control API / Persistence / Governance / Participants; #58/#59/#61/#63/#64/#66/#68/#71/#76–#79/#83–#85/#90 | Adapt useful Cloudflare primitives per service inventory. Explicit tenant/organization and ID migration; separate stores until snapshot/digest reconciliation and restart/restore tests. Provider errors stay errors, stub success disabled for real workflows. TS acceptance and Python training share one ledger. Return user/service/cross-tenant matrix and isolated participant evidence. PR #210 does not authenticate canonical endpoints automatically. | Freeze writes, reconcile operation IDs and restore authoritative snapshot; never merge independently mutated ledgers |
| MIG-04 | Shared contracts / Finance / Proof adapters; #62/#65/#72–#75/#80 | Resolve every contract inventory conflict; freeze old YAML as requirements. Enumerate actual handlers; publish one versioned error, identity, job, SSE, idempotency and evidence contract. Complete/generate canonical OpenAPI; TS/Python/Rust serialization, unit/null/finite and invalid/replay/wrong-version cases. | Explicit compatibility period/versioned adapters; no reinterpretation of old results |
| MIG-05 | Control API / Product UI; #58/#66/#72/#73/#84/#96 | Move useful old mock/sessionStorage/stub-client fixtures into coherent explicit demo mode. Never fabricate success after a failed live request. Validate all consumers and distinguish offline, forbidden, failed, demo and durable receipts. Preserve useful envelope/SSE requirements through MIG-04. | Explicit demo mode, never automatic live-to-sample fallback |
| MIG-06 | Deployment; #67/#69/#89/#93 | Initial existing Node API/Next runtime; fix Docker contexts and config gates before promotion. Canonical CI must check its own workspace; older Cloudflare/playground checks are maintenance only. Exact-artifact build, restart/migration/restore/auth and release evidence before retiring workflows/hosts. | Immutable releases and tested data compatibility |
| MIG-07 | Product UI / Shared contracts; #62/#81/#94/#111/#112 | Review every archived/playground route and original requirement. Shared slugs (e.g. `portfolio-optimiser`) do not establish identity. Explicit dynamic ID lookups before URLs; historical catch-all is not a planned product page. Extract components/tokens into canonical shell; no archived runtime installation/deployment is required. Record collision/retirement and staged targets before redirects. | Preserve generation-qualified source identity and manifests |

Each `#N` refers to `https://github.com/GenerativeFinance/gefi/issues/N`.
A route alias alone does not complete its source feature. Features with no
accepted canonical contract stay staged; this backlog does not authorize live
trading, payments, external communications or production data migration.

## Open decisions

| ID | Decision / accountable role | Gate and safe state |
|---|---|---|
| D-01 | Assign individual maintainers/CODEOWNERS — repository maintainer | Before accepting live module ownership; do not invent GitHub accounts/approvers |
| D-02 | Web/API hosts, region, DNS window and rollback authority — Deployment | Before MIG-02/06 promotion; no DNS/redirect changes here |
| D-03 | Canonical identity provider, subject linking and service audiences — Identity/Shared contracts (#58/#61/#62) | Canonical demo auth remains a blocker; no silent transitional-provider reuse or email-based account merging |
| D-04 | Artifact backend/regions, access, retention and digest migration — Persistence/Deployment (#59/#68/#72/#93) | No assumed object existence or download authorization |
| D-05 | Slug/ID collisions and intentionally retired features — Registry/Product UI (#81/MIG-07) | Before aliases; source generation remains part of identity |
| D-06 | Participant administration, transport and non-collusion assumptions — Participants/Security (#79) | Before real-data pilot; multi-client demos are not independent institutions |
