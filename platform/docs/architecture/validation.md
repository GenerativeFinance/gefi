# ENG-21 validation evidence

Date: 1 December 2026. Inspected baseline:
`e3b419145fdd96f56a49b83523a7e81fdc571b10` plus this issue's documentation/validator
change. The PR and issue evidence comment identify the exact tested commit.
No application routes, redirects, DNS, deployment or business logic were changed.

Main advanced during this task with dependency remediation (#209). It was
merged without conflicts and the inventory checks were repeated successfully.
The HTTP run used Next 15.5.25 before that merge. A patched-version repeat was
blocked: the host pnpm 11 minimum-release-age policy rejected 33 newly locked
entries (including Rollup 4.69.1), so dependencies were not linked. The policy
was not relaxed. The merge did not change the five page sources or Next routing
configuration; no patched-version HTTP result is claimed.

## Returned artifacts

- [ADR-0001](ADR-0001-canonical-platform.md): language/capability ownership,
  precedence, service disposition, deployment/data/trust boundaries.
- [Service inventory](service-ownership.csv): 49 tracked boundaries, including
  every canonical/Cloudflare/playground leaf workspace and canonical service.
- [Contract inventory](contract-migration.csv): 31 sources, including all 19 old
  OpenAPI documents; explicit authority, conflict, owner and migration task.
- [Source/target URL map](legacy-route-map.csv): 416 generation-qualified routes;
  all 93 root model sources (one research note retired), public content, playground and two archived routers.
  Source paths preserve full original requirements. Targets are existing-partial,
  staged or explicitly retired, never a claim of completed migration.
- [Pending migration tasks/open decisions](migration-tasks.md): seven bounded
  tasks linked to existing engineering/design issues; six unresolved decisions.

## Commands and actual outcomes

From the repository root:

```bash
python3 platform/scripts/validate-architecture.py
# With the canonical Next app running locally:
python3 platform/scripts/validate-architecture.py --http-base http://127.0.0.1:3180
```

**PASS:** tracked source/package/service/old-contract coverage, root-model URLs,
explicit Jekyll URLs/collections, both archived React routers, unique source rows,
existing authority/contract paths, task references, route-file maturity and
machine-readable prompt target. Validator runs with Python standard library;
no archived application dependencies are needed.

**PASS:** in-memory negative coverage checks removed one model row, one auth
OpenAPI row and one canonical API ownership row separately. Each omission was
detected. No source fixture or production state was changed for these checks.

**PASS:** 11 read-only local HTTP checks using the locked Next.js **15.5.25** (pre-security-merge) dev
server. The checks compare status and prohibit migration to a different
path/origin; trailing-slash normalization has an explicit Location assertion.

| Route | Observed status | Meaning |
|---|---|---|
| `/` | 200 | Current canonical page, not marketing feature parity |
| `/models` | 200 | Four-card catalogue, not 92 imported models |
| `/workspace` | 200 | Current prototype screen |
| `/federation` | 200 | Current prototype screen |
| `/privacy` | 200 | Protocol explainer, not legal privacy policy |
| `/app/` | 308 → `/app` | Built-in Next slash normalization |
| `/app` | 404 | No old product-shell port or catch-all redirect |
| `/dashboard/` | 308 → `/dashboard` | Built-in Next slash normalization |
| `/dashboard` | 404 | No old dashboard port |
| `/models/startup-runway-tracker` | 404 | Model detail remains staged |
| `/legal/privacy` | 404 | Legal content migration remains staged |

The first probe incorrectly expected an immediate 404 on `/app/` and
`/dashboard/`. It failed on Next's existing 308 normalization. The validator now
asserts both normalization destinations and final slashless 404s; the repeat
passed. No runtime routing was changed to make the check pass.

**PASS:** JSON parsing of the prompt library and `git diff --check`.
Initial dependencies installed with the frozen lockfile; the post-merge refresh
was blocked as recorded above. This PR makes no independent dependency changes. These are documentation/inventory checks and local development
route observations. A production build, live-host redirect/cutover, API security,
financial/ML experiment, Rust proof or participant-isolation test was **not run**
for this architecture-only change. Existing delivery issues retain those gates.

## Unresolved decisions

D-01 individual maintainers; D-02 production hosts/regions/DNS window;
D-03 canonical identity and account linking; D-04 artifact storage/access/retention;
D-05 generation-specific slug/ID collisions and retirement; D-06 real participant
administration/isolation/transport. See task owners and safe states in the backlog.

## PR #214 merge validation

Main `0043cbc` includes the new Cloudflare auth Worker and accepted Python
service-contract adapter. Merging that tree into the runtime-configuration PR
exposed two inventory omissions. Both boundaries are now listed using the
existing MIG-03/MIG-04 roles and migration decisions; no runtime ownership or
service contract is redefined. The inventory validator passes with 51 boundaries,
31 contracts, 407 source routes, 92 root model pages and five canonical pages.
The earlier 49-boundary observations above remain historical evidence.

The merge keeps main's ES2022 web compiler target for the accepted BigInt
contracts, explicit GEFI_MODE/runtime API configuration, and the warning that
PostgreSQL readiness is not durable MemoryStore persistence. No DNS or production
cutover is performed by resolving these conflicts.
