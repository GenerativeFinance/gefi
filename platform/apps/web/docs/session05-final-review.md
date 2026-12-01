# Session 05 frontend queue pass

Base: #229 `1fa3c7f8db0ef5f542a2520775c7ead0aaa608df`, dependent on
#227 → #226 → #215. Implementation tested:
`6f674be39334c58c269c09cfa731113e05a23e81`.
All implementation changes stay inside `platform/apps/web`; original branch/worktrees,
backend authorization/persistence, shared contracts, numerical engines, native proof
implementations and common CI ownership remain intact.

## Actual final validation

Node24.22.3 / pnpm10.33.3 / macOS arm64 / installed Chrome headless:

- Frozen install, 25 actual web tests, ESLint, typecheck and production build passed.
- 24 responsive module checks (eight categories ×1440/1024/390): catalogue
  no-results/clear/dedup; invalid fee/rebalance proposal; invitation validation;
  exact-run task preview invalidation; funding brief validation/review; guide
  search/open/return; blocked deployment operation; independent account states;
  shared state preview is included in that module suite's categorization.
- All three financial and three dataset/evidence browser journeys passed again.
  Actual financial JSON downloads were parsed, preserving exact run values and
  unrecorded-review labels. Metadata drafts survive in-app version selection.
- All66 route×viewport smoke checks/eight shell interactions passed again. No page
  errors in any browser suite. No real service mutation was performed.
- 21 declared opaque CSS-token contrast pairs passed their 4.5:1 text /3:1
  control-boundary thresholds. This is a scoped relative-luminance calculation,
  not a full rendered WCAG assertion. Control borders now use `--control-border`.
- DESIGN lint: zero errors. Unused semantic palette warnings remain; CSS is the
  canonical runtime source. The separate premium plugin audit runner remains
  unavailable as documented in the preceding slices; no stale pass is asserted.
- Browser testing found an inaccessible exact source-run name; made it explicit
  and reran the module suite. Draft previews freeze their source run, invalidate
  when editing, and move focus into the review section. No native product dialogs.

Actual screen-reader, native-select-popup and browser text-zoom tests remain
outstanding. The prior720px reflow test is an approximation, not actual text zoom.
Screenshot review and semantic browser queries supplement rather than replace AT.

## Queue coverage and acceptance gaps

| Queue / issues | Implemented frontend behavior | Remaining accepted-service / design gap |
|---|---|---|
| #112/#95/#96 | Working shell search, navigation, skip/focus, real parent links, project-scoped demo context, typed Home counts and shared state previews; original false affordances are disabled/plain labels | Authenticated context/roles, actual project creation, full AT/zoom review; some legacy examples remain reference-only |
| #82/#97 | URL-scoped typed demo registry; unsupported/unknown source/model handling; finite sourced inputs, frozen session run/assumption snapshots, fixed graph and source inspection | #58/#59/#81 authenticated durable versioned registry; canonical #65/#66 adapter; actual92-spec capability map and formula editing |
| #99/#103 | Same selected local run, all24 periods, compatible financial comparison, reconciliation and bounded failure recovery | #72/#73/#86/#87 immutable backend execution/evaluation and genuine generative/backtesting results |
| #98/#104/#108 | Source-bound deterministic explanation, exact financial review packet, unsubmitted version-bound decision drafts and actual local JSON report | Configured grounded provider, authenticated #83 decisions/audit, stale server approval and #73 retrievable authorized artifacts; no real sharing/scheduling |
| #88 | Connected local browser journey, exact immutable run lineage, stale input indication and explicit missing-run state after reset | Full authenticated persistence/restart/reopen and canonical API/engine parity remain blocked on #82/#73/#83 prerequisites |
| #100/#101/#102 | Validated pending metadata drafts, exact versions, rights/schema/freshness preflight, quorum/dropout preview, scoped structural evidence inspection | #85 dataset contracts, #63 enrollment, #74/#75 supported contextual proof and #76 acceptance; no upload, approved grant, real federation, DP or verification |
| #105 | Read-only DEP-009 operation/impact preview; actual application blocked | Accepted immutable release/rollback/job-drain policy, #83 review and #93 release services; no endpoint, uptime or action receipt invented |
| #106 | Real local search/class filters over typed descriptors, exact model capability navigation and unsubmitted license-use drafts | Authorized entitlements/prices/terms, version-bound publication, stale/withdrawn service records and #71 billing; no payment or license grant |
| #107 | Derived PF-01 totals and whole-share proposal/fee/residual-cash accounting; invalid-fee recovery; unsubmitted proposal only | Price, account, order/fill/cancel and execution services; no live trading, simulated fills or realized P&L are fabricated |
| #109 | Reviewed invitation drafts and source-bound discussion/remediation drafts; no duplicates or silent run retargeting | Real membership/permission/invitation/revocation, delivery/offline handling and immutable audit events |
| #110 | Proposed task-bounty/R&D brief with amount, deliverable, rights, milestone, reviewer and dispute validation/review | Actual sponsor/contributor/acceptance process, legal terms, commitments/available/paid accounting; no escrow, award or payout |
| #111 | Searchable role/task guides, supported baseline/data/evidence steps, return navigation and explicit session-only read markers | Durable progress, actual events/community services and broader versioned documentation; no certification claim |

No issue is closed by this pass. Existing M8 components/routes/fixture IDs remain
available, with old comps collapsed and explicitly separated from current selection.
Actual service calls remain limited to the original public demo routes, not new M8
mutations. Missing services do not fall back to fixture success.

Next eligible integration: consume the accepted #81/#72/#73 model/run/data contracts
when available, wire the authorized #82 adapter and execute #88's persisted
restart/reopen path with #83 decisions. Keep the public legacy API demo separate
until its authentication/runtime contract is accepted. This pass is not production
readiness or full M8 acceptance; the remaining specific gaps above stay open.
