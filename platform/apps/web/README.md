# @gefi/web

Next.js 15 app for the GeFi platform (canonical UI target; legacy Jekyll `app/` is not extended).

```bash
pnpm --filter @gefi/web dev      # http://localhost:3000
pnpm --filter @gefi/web test     # fixture identity checks (node --test)
```

## Route groups

| Group | Routes | Notes |
|---|---|---|
| `(public)` | `/`, `/workspace`, `/federation`, `/privacy` | Existing pages, unchanged. `/workspace` and `/federation` call the control-plane API (`API_BASE`). |
| `(workspace)` | `/home` … `/integration-review` | **M8 Claude Design programme** (issues #94–#112) inside one shared shell. |

## M8 workspace

| Issue | Route |
|---|---|
| #94 brief & IA | `/programme` |
| #95 shell, home, first use | `/home`, `/onboarding` |
| #96 tokens, states, fixtures | `/design-system`, `src/lib/m8/fixtures.ts` |
| #97 registry & Model Builder | `/models`, `/models/builder` |
| #98 AI-assisted review | `/reviews` |
| #99 Scenario Studio | `/scenarios` |
| #100 data workspace | `/data` |
| #102 federation | `/federations` |
| #101 capability matrix & evidence | `/evidence` |
| #103 evaluation & backtesting | `/evaluation` |
| #105 deployment & monitoring | `/deployments` |
| #106 marketplace | `/marketplace` |
| #107 portfolio & paper orders | `/portfolio` |
| #104 governance | `/governance` |
| #108 reports | `/reports` |
| #109 collaboration | `/collaboration` |
| #110 funding & bounties | `/funding` |
| #111 learning & docs | `/learn` |
| #112 admin + integration review | `/admin`, `/integration-review` |

**Truth rules.** Every M8 screen is a labelled prototype on one demo fixture graph (Northwind Analytics / Atlas Runway Plan).
The status strip under the top bar keeps four axes separate: data provenance, computation, verification, environment.
Nothing in this group performs authentication, persistence, proof verification, payments, messaging or live execution.
The demo-view selector changes layout only — it is not authorization.

**What is computed vs static.** `src/lib/m8/fixtures.ts` holds typed status unions, the ASM-0007 assumption set and a
deterministic cash-flow engine; the Model Builder run table is computed from it, and `fixtures.test.mjs` asserts the
figures printed elsewhere (runway 19 months, Dec 2028 cash $1,196,313, PF-01 $108,204.00, …). Other screens are static
markup ported from the design canvas and should be wired to typed adapters as backend contracts land.

Styles for the group live in `src/app/(workspace)/m8.css` and are scoped to `.app`.
