// #94: every page template in the canonical route tree is owned by one design issue.
//
// The 4 December 2026 coverage table (issue #94, comment 7411988769, route inventory at 5315326e)
// listed 49 templates. Templates added since are mapped here to the design issue that owns their
// area. The rule is applied in this order:
//   1. "pr-reference": the introducing PR referenced a design module issue for this route.
//   2. "nearest-covered-route": otherwise, the issue of the nearest ancestor route in the 4 December table.
// `sourceIssue` is the product or model issue the introducing PR worked on, when it named one.
// Templates added by open PRs are listed separately so they stay mapped when those PRs merge.

export type TemplateArea = "public" | "workspace" | "service";

/** Design module issues: #94 (shared brief), #95–#112 (modules), #328 (public pages), #1259 (evidence-status board, G11), #1260 (run-record board, G11) and #1261 (venture round pack board, G11). */
export const DESIGN_ISSUES: readonly number[] = [94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 328, 1259, 1260, 1261];

export interface CoveredTemplate {
  /** Page file relative to platform/apps/web/src/app. */
  file: string;
  designIssue: number;
}

export interface MappedTemplate extends CoveredTemplate {
  basis: "pr-reference" | "nearest-covered-route";
  /** For "nearest-covered-route": the ancestor template from the 4 December table. */
  parent?: string;
  /** Issue the introducing PR referenced, when not the design issue itself. */
  sourceIssue?: number;
  /** PR that introduced the template (merged) or proposes it (pending). */
  pr: number;
}

const groupArea: Record<string, TemplateArea> = { "(public)": "public", "(workspace)": "workspace", "(services)": "service" };

/** "(workspace)/models/[slug]/page.tsx" → "/models/[slug]". */
export function templateOf(file: string): string {
  const segments = file.split("/").slice(1, -1);
  return "/" + segments.join("/");
}

export function areaOf(file: string): TemplateArea {
  const area = groupArea[file.split("/")[0]];
  if (!area) throw new Error(`No route group for ${file}`);
  return area;
}

const ws = (route: string, designIssue: number): CoveredTemplate => ({ file: `(workspace)${route}/page.tsx`, designIssue });
const pub = (route: string, designIssue: number): CoveredTemplate => ({ file: `(public)${route === "/" ? "" : route}/page.tsx`, designIssue });
const svc = (route: string, designIssue: number): CoveredTemplate => ({ file: `(services)${route}/page.tsx`, designIssue });

/** The 49 templates of the 4 December 2026 table, with the design issue it gave each. */
export const DECEMBER_4_TEMPLATES: readonly CoveredTemplate[] = [
  pub("/", 328), pub("/about", 328), pub("/contact", 328), pub("/explore/models", 328),
  pub("/explore/models/[slug]", 328), pub("/explore/models/cash-flow-runway", 328), pub("/legal", 328),
  pub("/pricing", 328), pub("/privacy", 328), pub("/resources", 111), pub("/resources/methods/runway-calculation", 111),
  pub("/use-cases/forecast-cash-runway", 328),
  ws("/home", 95), ws("/onboarding", 95), ws("/programme", 94), ws("/integration-review", 112), ws("/design-system", 96),
  ws("/models", 97), ws("/models/[slug]", 97), ws("/models/[slug]/compare", 97), ws("/models/[slug]/versions/[versionId]", 97),
  ws("/models/builder", 97), ws("/scenarios", 99), ws("/scenarios/observed", 99), ws("/data", 100), ws("/data/rights", 100),
  ws("/evidence", 101), ws("/evidence/proof-profile", 101), ws("/federations", 102), ws("/evaluation", 103),
  ws("/evaluation/owner-reference", 103), ws("/evaluation/runway-reference", 103), ws("/evidence/experiment", 103),
  ws("/reviews", 98), ws("/reviews/record", 104), ws("/governance", 104), ws("/deployments", 105), ws("/deployments/jobs", 105),
  ws("/marketplace", 106), ws("/portfolio", 107), ws("/reports", 108), ws("/reports/cash-receipt", 108),
  ws("/collaboration", 109), ws("/funding", 110), ws("/learn", 111), ws("/admin", 112),
  svc("/workspace", 97), svc("/workspace/access", 95), svc("/federation", 102),
];

const near = (file: string, parent: string, designIssue: number, pr: number, sourceIssue?: number): MappedTemplate =>
  ({ file, designIssue, basis: "nearest-covered-route", parent, pr, ...(sourceIssue ? { sourceIssue } : {}) });
const named = (file: string, designIssue: number, pr: number, sourceIssue?: number): MappedTemplate =>
  ({ file, designIssue, basis: "pr-reference", pr, ...(sourceIssue ? { sourceIssue } : {}) });

/** Templates on main that the 4 December table did not list. */
export const ADDED_TEMPLATES: readonly MappedTemplate[] = [
  near("(public)/resources/guides/[slug]/page.tsx", "/resources", 111, 685),
  near("(public)/resources/methods/accretion-dilution/page.tsx", "/resources", 111, 674, 135),
  near("(public)/resources/methods/credit-oracle/page.tsx", "/resources", 111, 673, 119),
  near("(public)/resources/methods/portfolio-optimiser/page.tsx", "/resources", 111, 748, 115),
  near("(public)/resources/methods/real-options-valuation/page.tsx", "/resources", 111, 746, 133),
  near("(public)/use-cases/page.tsx", "/", 328, 683),
  near("(public)/use-cases/[slug]/page.tsx", "/", 328, 683),
  near("(services)/workspace/models/page.tsx", "/workspace", 97, 489, 82),
  named("(workspace)/reviews/bundle/page.tsx", 98, 2003, 1295),
  // #1261 board (#1855), built by #1294.
  named("(workspace)/venture-round-pack/page.tsx", 1261, 2007, 1294),
  // #1260 board (#1844), built by #1292.
  named("(services)/workspace/runs/page.tsx", 1260, 1993, 1292),
  named("(workspace)/data/provider-proposals/page.tsx", 100, 947),
  named("(workspace)/data/connector-recovery/page.tsx", 100, 1119), // merged 10 Dec (c97f38c7)
  near("(workspace)/evaluation/allowance-bridge/page.tsx", "/evaluation", 103, 904, 193),
  near("(workspace)/evaluation/calendar-reference/page.tsx", "/evaluation", 103, 923, 175),
  near("(workspace)/evaluation/debt-maturities/page.tsx", "/evaluation", 103, 903, 160),
  named("(workspace)/evaluation/evidence/page.tsx", 103, 445),
  near("(workspace)/evaluation/fx-reference/page.tsx", "/evaluation", 103, 922, 174),
  near("(workspace)/evaluation/growth-equity-reference/page.tsx", "/evaluation", 103, 893, 142),
  near("(workspace)/evaluation/infrastructure-reference/page.tsx", "/evaluation", 103, 900, 155),
  near("(workspace)/evaluation/quoting-reference/page.tsx", "/evaluation", 103, 924, 177),
  near("(workspace)/evaluation/recapitalization-reference/page.tsx", "/evaluation", 103, 805, 140),
  near("(workspace)/evaluation/startup-funding/page.tsx", "/evaluation", 103, 807, 144),
  near("(workspace)/evidence/execution/page.tsx", "/evidence", 101, 928, 185),
  named("(workspace)/evidence/operation/page.tsx", 105, 572),
  named("(workspace)/marketplace/compare/page.tsx", 106, 836),
  near("(workspace)/models/[slug]/results/page.tsx", "/models/[slug]", 97, 806, 156),
  near("(workspace)/models/claim-fraud-vision/screening/page.tsx", "/models", 97, 996, 125),
  near("(workspace)/models/fraud-graph/alert-history/page.tsx", "/models", 97, 995, 123),
  near("(workspace)/models/re-acquisition-underwriter/refinance/page.tsx", "/models", 97, 908, 158),
  near("(workspace)/reports/disclosure-lineage/page.tsx", "/reports", 108, 905, 192),
  near("(workspace)/reports/documents/page.tsx", "/reports", 108, 942, 189),
  near("(workspace)/reports/scenario-narratives/page.tsx", "/reports", 108, 804, 191),
  near("(workspace)/reports/trade-document-evidence/page.tsx", "/reports", 108, 950, 126),
  near("(workspace)/reviews/cash/page.tsx", "/reviews", 98, 428, 88),
  named("(workspace)/reviews/operation/page.tsx", 105, 572),
  // #1259 board (G11-S01, proposed in PR #1342 as a pending row); built by #1280 PR 1 (PR #1485), which moves the row here.
  named("(public)/resources/evidence-labels/page.tsx", 1259, 1485, 1280),
  named("(public)/publications/page.tsx", 111, 2025, 1534),
  named("(public)/publications/[id]/page.tsx", 111, 2025, 1534),
  named("(public)/publications/[id]/[revision]/page.tsx", 111, 2025, 1534),
  near("(public)/resources/model-guides/page.tsx", "/resources", 111, 2023, 1533),
  near("(public)/resources/model-guides/[version]/page.tsx", "/resources", 111, 2023, 1533),
  near("(services)/workspace/personal/page.tsx", "/workspace", 97, 2111, 1256), // My workspace: proposed personal scope, not offered by any deployment
  near("(services)/workspace/access/settings/page.tsx", "/workspace/access", 95, 2111, 1276),
  named("(workspace)/admin/ai-tokens/page.tsx", 112, 2276, 1255),
];

/**
 * The 17 templates the 9 December coordinator note counted beyond the 4 December table at main
 * 8ff9ab76 (66 templates: 18 public, 44 workspace, 4 service). All are in ADDED_TEMPLATES; the
 * other 15 entries there were added to main after 8ff9ab76.
 */
export const COORDINATOR_17_AT_8FF9AB76: readonly string[] = [
  "(public)/resources/guides/[slug]/page.tsx", "(public)/resources/methods/accretion-dilution/page.tsx",
  "(public)/resources/methods/credit-oracle/page.tsx", "(public)/resources/methods/real-options-valuation/page.tsx",
  "(public)/use-cases/page.tsx", "(public)/use-cases/[slug]/page.tsx", "(services)/workspace/models/page.tsx",
  "(workspace)/evaluation/allowance-bridge/page.tsx", "(workspace)/evaluation/debt-maturities/page.tsx",
  "(workspace)/evaluation/evidence/page.tsx", "(workspace)/evaluation/recapitalization-reference/page.tsx",
  "(workspace)/evidence/operation/page.tsx", "(workspace)/models/[slug]/results/page.tsx",
  "(workspace)/reports/disclosure-lineage/page.tsx", "(workspace)/reports/scenario-narratives/page.tsx",
  "(workspace)/reviews/cash/page.tsx", "(workspace)/reviews/operation/page.tsx",
];

/** Draft PR that proposes the G07 board templates. */
const G07_PR = 1591;

/** Templates proposed by open PRs (9–10 December 2026). Each may or may not exist on a given revision. */
export const PENDING_TEMPLATES: readonly MappedTemplate[] = [
  near("(workspace)/admin/access/page.tsx", "/admin", 112, 2212, 1517),
  near("(workspace)/funding/applications/page.tsx", "/funding", 110, 2214, 1571),
  near("(workspace)/funding/awards/page.tsx", "/funding", 110, 2214, 2275),
  near("(workspace)/funding/sponsored/page.tsx", "/funding", 110, 2214, 2283),
  near("(workspace)/governance/controls/page.tsx", "/governance", 104, 2215, 1555),
  near("(workspace)/admin/activity/exports/page.tsx", "/admin", 112, 2218, 1557),
  near("(workspace)/data/uploads/page.tsx", "/data", 100, 2205, 1536),
  near("(workspace)/data/setup/page.tsx", "/data", 100, 2245, 1536),
  near("(workspace)/data/cash-plan/page.tsx", "/data", 100, 2240, 1536),
  near("(workspace)/reports/institutional/page.tsx", "/reports", 108, 2048, 1551),
  near("(public)/sign-in/page.tsx", "/", 328, 1205),
  near("(public)/join/page.tsx", "/", 328, 2143, 1276),
  near("(services)/workspace/access/sign-in/page.tsx", "/workspace/access", 95, 1416),
  near("(services)/workspace/access/project/page.tsx", "/workspace/access", 95, 2134, 1276),
  near("(services)/workspace/access/people/page.tsx", "/workspace/access", 95, 2144, 1276),
  near("(services)/workspace/model-uses/page.tsx", "/workspace", 97, 2146, 1543),
  near("(services)/workspace/backtests/page.tsx", "/workspace", 97, 2057, 1549),
  named("(workspace)/(evidence-missing)/evidence/[...missing]/page.tsx", 101, 1416),
  named("(services)/workspace/invitation/page.tsx", 95, 1884, 1276), // G11-S35 invitation, board only
  named("(workspace)/models/[slug]/[...view]/page.tsx", 97, 2152),
  near("(workspace)/governance/vendor-cases/page.tsx", "/governance", 104, 952, 122),
  named("(workspace)/evaluation/ranking-backtest/page.tsx", 103, 949, 179),
  near("(workspace)/evaluation/momentum-reference/page.tsx", "/evaluation", 103, 927, 180),
  near("(workspace)/evaluation/factor-reference/page.tsx", "/evaluation", 103, 926, 179),
  near("(workspace)/evaluation/project-finance-reference/page.tsx", "/evaluation", 103, 898, 154),
  near("(workspace)/evaluation/liquidity-stress/page.tsx", "/evaluation", 103, 771, 120),
  near("(services)/workspace/datasets/page.tsx", "/workspace", 97, 814, 85),
  near("(services)/workspace/jobs/page.tsx", "/workspace", 97, 814, 85),
  near("(public)/resources/methods/strategy-construction-engine/page.tsx", "/resources", 111, 789, 187),
  near("(public)/resources/methods/reversal-detector/page.tsx", "/resources", 111, 744, 166),
  near("(public)/explore/models/securitization-modeler/page.tsx", "/explore/models", 328, 741, 162),
  // Proposed on 10 December 2026; each introducing PR references the design issue.
  named("(workspace)/evaluation/model-classes/page.tsx", 103, 1112),
  named("(workspace)/admin/activity/page.tsx", 112, 1109),
  // G07 marketplace and provider value (platform/docs/design/g01-g10/g07-marketplace.md).
  named("(workspace)/marketplace/developers/page.tsx", 106, G07_PR), // G07-S04 developers
  named("(workspace)/marketplace/developers/[slug]/page.tsx", 106, G07_PR), // G07-S05 developer profile
  named("(workspace)/marketplace/preferences/page.tsx", 106, G07_PR), // G07-S06 suggestion preferences
  named("(workspace)/marketplace/entitlements/page.tsx", 106, G07_PR), // G07-S09 your entitlements
  named("(workspace)/marketplace/entitlements/request/page.tsx", 106, G07_PR), // G07-S08 request an entitlement
  named("(workspace)/marketplace/licences/page.tsx", 106, G07_PR), // G07-S12 licence terms (held)
  named("(workspace)/marketplace/billing/page.tsx", 106, G07_PR), // G07-S14 billing and payouts (held)
  named("(workspace)/data/adoption/page.tsx", 100, G07_PR), // G07-S10 adoption and coverage
  named("(workspace)/data/statements/page.tsx", 100, G07_PR), // G07-S11 usage and revenue statement
  named("(workspace)/data/feeds/page.tsx", 100, G07_PR), // G07-S13 data feeds (held)
  named("(workspace)/data/provider/page.tsx", 100, 1415), // G03-S01 provider profile
  named("(workspace)/data/connections/page.tsx", 100, 1415), // G01-S12 connections
  named("(workspace)/data/sharing/page.tsx", 100, 1415), // G03-S07 sharing method cards
  named("(workspace)/data/sharing/methods/page.tsx", 101, 1415), // G03-S08 what each method needs
  named("(workspace)/data/sharing/aggregate-preview/page.tsx", 100, 1415), // G03-S09 aggregate preview
  named("(workspace)/data/sharing/grant/page.tsx", 100, 1415, 85), // G03-S10 draft grant
  named("(workspace)/data/sharing/review/page.tsx", 100, 1415, 85), // G03-S11 save and review
  named("(workspace)/data/sharing/submission/page.tsx", 100, 1415, 85), // G03-S12 submission answers
  named("(workspace)/data/sharing/grants/page.tsx", 100, 1415, 85), // G03-S15 grants, refusals and revocation
  named("(workspace)/data/usage/page.tsx", 100, 1415, 85), // G03-S16 downstream usage
  named("(workspace)/data/market-data/page.tsx", 100, 1415, 85), // G03-S17 licensed market data (held)
  named("(workspace)/governance/audits/page.tsx", 104, 1586), // G06-S02 audit queue
  named("(workspace)/governance/audits/new/page.tsx", 104, 1586), // G06-S03 start or assign an audit
  named("(workspace)/governance/audits/AUD-0061/page.tsx", 98, 1586), // G06-S04 model audit
  named("(workspace)/governance/audits/AUD-0062/page.tsx", 104, 1586), // G06-S05 dataset audit
  named("(workspace)/governance/audits/AUD-0062/evidence/page.tsx", 104, 1586), // G06-S06 evidence requests
  named("(workspace)/governance/issues/page.tsx", 104, 1586), // G06-S07 issues
  named("(workspace)/governance/issues/ISS-0032/page.tsx", 104, 1586), // G06-S08 resolve and close
  named("(workspace)/governance/standards/page.tsx", 104, 1586), // G06-S09 standards and policies
  named("(workspace)/governance/communications/page.tsx", 104, 1586), // G06-S10 case communications
  named("(workspace)/governance/roles/page.tsx", 112, 1586), // G06-S11 review roles
  named("(workspace)/governance/analytics/page.tsx", 104, 1586), // G06-S13 review workload and outcomes
  named("(workspace)/governance/external/page.tsx", 104, 1586, 83), // G06-S14 external access and submissions (held)
  named("(workspace)/design-system/outcome-summary/page.tsx", 96, 1588), // G10-S02 outcome summary
  named("(workspace)/design-system/exact-values/page.tsx", 96, 1588), // G10-S03 exact values table and chart
  named("(workspace)/design-system/scope-and-provenance/page.tsx", 96, 1588), // G10-S04 scope and provenance
  named("(workspace)/design-system/row-actions/page.tsx", 96, 1588), // G10-S05 row actions
  named("(workspace)/design-system/navigation/page.tsx", 96, 1588), // G10-S06 workspace navigation
  named("(workspace)/design-system/error-summary/page.tsx", 96, 1588), // G10-S07 error summary
  named("(workspace)/design-system/retry/page.tsx", 96, 1588), // G10-S08 retry with context kept
  named("(workspace)/design-system/sharing-method/page.tsx", 96, 1588), // G10-S09 sharing method card
  named("(workspace)/design-system/held-decision/page.tsx", 96, 1588), // G10-S10 held decision panel
  named("(workspace)/learn/keyboard-and-touch/page.tsx", 96, 1588), // G10-S11 keyboard and touch
  named("(workspace)/design-system/motion/page.tsx", 96, 1588), // G10-S12 motion
  named("(workspace)/design-system/states/page.tsx", 96, 1588), // G10-S13 state matrix
  named("(workspace)/design-system/checks/page.tsx", 96, 1588), // G10-S14 what was checked
  // Test-only recovery route for the workspace error boundary (GF-P14); mapped so it is owned if it ships.
  named("(workspace)/programme/recovery-check/page.tsx", 94, 1095),
  // #1513 issue design references: one page per Claude Design issue, under the design system (#96).
  named("(workspace)/issue-designs/page.tsx", 96, 1580, 1513),
  named("(workspace)/issue-designs/[issue]/page.tsx", 96, 1580, 1513),
  // G08 · Reports and collaboration (platform/docs/design/g01-g10/g08-reports.md), board issue #94.
  named("(workspace)/reports/saved/page.tsx", 108, 1592),
  named("(workspace)/reports/saved/RPT-0021/page.tsx", 108, 1592),
  named("(workspace)/reports/templates/page.tsx", 108, 1592),
  named("(workspace)/reports/saved/RPT-0021/audience/page.tsx", 108, 1592),
  named("(workspace)/reports/saved/RPT-0021/schedule/page.tsx", 108, 1592),
  named("(workspace)/reports/saved/RPT-0021/deliveries/page.tsx", 108, 1592),
  named("(workspace)/reports/saved/RPT-0021/deliveries/[deliveryId]/revoke/page.tsx", 108, 1592),
  named("(workspace)/collaboration/invitations/page.tsx", 109, 1592),
  named("(workspace)/collaboration/tasks/page.tsx", 109, 1592),
  named("(workspace)/collaboration/discussions/RUN-2292/page.tsx", 109, 1592),
  named("(workspace)/collaboration/return/page.tsx", 109, 1592),
  // G04 investor paper portfolio board (#107), proposed on 19 December 2026.
  named("(workspace)/portfolio/watchlist/page.tsx", 107, 1615),
  named("(workspace)/portfolio/transactions/page.tsx", 107, 1615),
  named("(workspace)/portfolio/orders/page.tsx", 107, 1615),
  named("(workspace)/portfolio/performance/page.tsx", 107, 1615),
  named("(workspace)/portfolio/performance/attribution/page.tsx", 107, 1615),
  named("(workspace)/portfolio/risk/page.tsx", 107, 1615),
  named("(workspace)/portfolio/allocations/page.tsx", 107, 1615),
  named("(workspace)/portfolio/insights/page.tsx", 107, 1615),
  named("(workspace)/portfolio/bots/page.tsx", 107, 1615),
  named("(workspace)/portfolio/live/page.tsx", 107, 1615),
  // G05 · Developer work board (#94), proposed 19 December 2026.
  named("(workspace)/home/developer/page.tsx", 95, 1589),
  named("(workspace)/models/mine/page.tsx", 97, 1589),
  named("(workspace)/models/mine/versions/page.tsx", 97, 1589),
  named("(workspace)/models/builder/draft/page.tsx", 97, 1589),
  named("(workspace)/evaluation/data-coverage/page.tsx", 103, 1589),
  named("(workspace)/deployments/jobs/new/page.tsx", 105, 1589),
  named("(workspace)/deployments/jobs/mine/page.tsx", 105, 1589),
  named("(workspace)/evaluation/benchmark/page.tsx", 103, 1589),
  named("(workspace)/reviews/approval-request/page.tsx", 98, 1589),
  named("(workspace)/deployments/release/page.tsx", 105, 1589),
  named("(workspace)/deployments/environments/page.tsx", 105, 1589),
  named("(workspace)/deployments/production/page.tsx", 105, 1589),
  named("(workspace)/deployments/monitoring/page.tsx", 105, 1589),
  named("(workspace)/collaboration/assignments/page.tsx", 109, 1589),
  // G09 funding and learning decisions (PR #1587): funding screens under #110's design issue, learning under #111.
  named("(workspace)/funding/requests/page.tsx", 110, 1587),
  named("(workspace)/funding/collection/page.tsx", 110, 1587),
  named("(workspace)/funding/payouts/page.tsx", 110, 1587),
  named("(workspace)/funding/investment/page.tsx", 110, 1587),
  named("(workspace)/learn/cash-timing/page.tsx", 111, 2028, 1532),
  named("(workspace)/learn/paths/page.tsx", 111, 1587),
  named("(workspace)/learn/certificates/page.tsx", 111, 1587),
  named("(workspace)/community/groups/page.tsx", 111, 1587, 25),
];

/** Design issue for a page file, or null when the file is not mapped. */
export function designIssueFor(file: string): number | null {
  return [...DECEMBER_4_TEMPLATES, ...ADDED_TEMPLATES, ...PENDING_TEMPLATES].find((t) => t.file === file)?.designIssue ?? null;
}
