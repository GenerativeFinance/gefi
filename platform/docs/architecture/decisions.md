# Decision register

The single index of owner decisions for `platform/`. A PR that depends on a decision cites
its row here; a decision answered elsewhere is copied here with a link. Other files keep no
second decision table (`migration-tasks.md` links here). Session 01 maintains this file;
other sessions submit updates to it rather than starting another register.

Snapshot: 14 December 2026, `main` at `7ea8ec5531817c3022e870ff180d952d09533ff6`. On that
date **no question in #1254 to #1258 has an answer**, and no default has applied: the plan's
day 1 is 15 December 2026, and the first default date is 24 December 2026.

## How to read and update a row

- **Status** is exactly one of:
  - `open`: no answer recorded, and its default date has not passed;
  - `answered`: the decider's answer is recorded at the linked source;
  - `default applied, not decided`: the default date passed with no answer, and #1250 has a
    dated entry saying so (link it). A default is never written as an answer;
  - `superseded`: replaced by the row named in the note.
- **Default from** is the first date the default may apply. Before that date the default is
  a recommendation only. Work that only *prepares* for either option may proceed before it.
- When a row changes, change status, date and source together, and name any issue the
  change re-plans.
- Decision cards with the options and their consequences are in
  `platform/docs/architecture/decision-cards/` (added separately; the issues remain the
  place where the owner answers).

## 1. Research-plan decisions (#1254 to #1258, filed 14 December 2026)

Questions, options and defaults are as written in each issue. Downstream issues are those
each issue names as reading the answer.

### #1254 · Entity, jurisdictions, regulated activity, certification wording, counsel

Decider: owner with legal counsel. Default from: 29 Dec 2026 (day 15).

| Row | Question | Proposed default (not decided) | Status | Downstream |
|---|---|---|---|---|
| 1254-1 | Contracting entity | None until the first paid design partner; register before any payment, customer data, data-provider contract or creator payout | open | #1251 template, #1257, #1256 region |
| 1254-2 | Jurisdictions for paid users and stored data | Home jurisdiction only; EU or UK only on counsel's advice | open | #1256 region, #1257 |
| 1254-3 | Regulated-activity stance | Research and technology provider only | open | #1288, #1291 |
| 1254-4 | Certification wording | "Not certified" on every row; self-assessment row removed until a counsel-reviewed record is linked | open | #1288, #1291 PR 2 |
| 1254-5 | GF-M77 to GF-M80 narrative outputs | Drafts for qualified review | open | #1251 template, #328 |
| 1254-6 | Counsel review | The #1251 pilot template before any signature; public legal texts before the first paid user | open | #1251 |

Source: <https://github.com/GenerativeFinance/gefi/issues/1254>.

### #1255 · First paid workflow and design-programme rules

| Row | Part · question | Decider · default from | Proposed default (not decided) | Status | Downstream |
|---|---|---|---|---|---|
| 1255-1a | 1 · First paid workflow | Founder · 24 Dec 2026 (day 10) | Venture round pack: GF-M32 with GF-M38 runway; GF-M31 in the reproduction suite | open | #1278, #1279, #1261, #1294, #1251 |
| 1255-1b | 1 · Persona | Founder · 24 Dec 2026 | Analyst at a VC, private-market or family-office team; a different person reviews | open | #1261, #94 brief |
| 1255-1c | 1 · Public wording | Founder · 24 Dec 2026 | #328 wording publicly; R1 wording internal | open | #328, #1288 |
| 1255-1d | 1 · Display labels | Founder · 24 Dec 2026 | The closed label list #1289 implements | open | #1289 |
| 1255-1e | 1 · Catalogue | Founder · 24 Dec 2026 | Closed at GF-M92 for 90 days | open | all model lanes |
| 1255-1f | 1 · Model owners | Founder · 24 Dec 2026 | One accountable owner per pack model (#1278) | open | #1278 |
| 1255-1g | 1 · Next workflow | Founder · 24 Dec 2026 | Fund (GF-M39 to GF-M40) once #775 merges | open | #1279 |
| 1255-2a | 2 · Pilot route | Founder with legal · 28 Jan 2027 (day 45) | Fixed fee invoiced off-platform, after the #1254 entity trigger | open | #1251, #1233 |
| 1255-2b | 2 · Prices, trials, creator rewards | Founder with legal · 28 Jan 2027 | Private prices, no trials, no creator rewards | open | #1233, #90 |
| 1255-2c | 2 · Marketplace gate | Founder with legal · 28 Jan 2027 | Closed for 12 months | open | #106 |
| 1255-2d | 2 · Partner results store | Founder with legal · store default from 15 Dec 2026 (day 1), answer by 28 Jan 2027 | Private store outside the repository; the repository holds protocol, template and schema; #1250 shows counts | open | #1251 |
| 1255-3a | 3 · Roles and result-origin words | Repository owner · 29 Dec 2026 (day 15) | Roles analyst, reviewer, owner; origins "First-party run", "Reported", "Synthetic fixture", "Demo" | open | #1259, #94 |
| 1255-3b | 3 · What closes a design issue | Repository owner · 29 Dec 2026 | Exported board plus a field-to-source table | open | #1295, #98, #108 |
| 1255-3c | 3 · August queue, Drive PDFs, legacy model fields | Repository owner · 29 Dec 2026 | Archive queue and PDFs; drop risk, jurisdiction and federated fields from new boards | open | #1291 PR 2 |

Source: <https://github.com/GenerativeFinance/gefi/issues/1255>.

### #1256 · Hosting, identity, verifier, sessions, region, tenancy, storage (ADR-0002)

Decider: owner. Record: `ADR-0002-deployment-and-identity.md` (draft, not accepted).

| Row | Question | Default from | Proposed default (not decided) | Status | Downstream |
|---|---|---|---|---|---|
| 1256-1 | Hosting | 29 Dec 2026 | Web on Pages; API, workers and PostgreSQL in one managed region; retire the `gefi-api` and `gefi-compliance` deploy jobs | open | #1283, #1284, #1291 PR 2 |
| 1256-2 | Identity provider and MFA | 29 Dec 2026 | Google OIDC (#1205) with an enforced MFA value; GitHub OAuth in development only | open | #1272, #1273, #61 |
| 1256-3 | Token verifier | 29 Dec 2026 | The `gefi-auth` Worker with an issuer allowlist and the MFA check | open | #1272 |
| 1256-4 | Session issuer | 29 Dec 2026 | `apps/web`, as since #1205 | open | #1273 |
| 1256-5 | Region | 28 Jan 2027 | One region in the #1254 jurisdiction | open | #1284 |
| 1256-6 | Tenancy | 28 Jan 2027 | Per-organisation deployments for pilots, row-level security enforced anyway | open | #1274 |
| 1256-7 | Record bytes | 28 Jan 2027 | PostgreSQL for now | open | #1253 |
| 1256-8 | Rate-limit store | 28 Jan 2027 | The Node API, keyed by verified subject | open | held headers-and-limits item |
| 1256-9 | Secret store | 28 Jan 2027 | The region's secret manager for the API and database; Cloudflare secrets for Pages and `gefi-auth` | open | #1282, #1283 |

Source: <https://github.com/GenerativeFinance/gefi/issues/1256>.

### #1257 · Data classes, sources, language models, federation

Decider: owner with counsel. Default from: 28 Jan 2027 (day 45). The issue is
`state:blocked` until #1254 is settled.

| Row | Question | Proposed default (not decided) | Status | Downstream |
|---|---|---|---|---|
| 1257-1 | Data held before #1287 "go" | Synthetic, fictional or public-source data only; classes public, confidential-financial, personal | open | #1252, #1293, #1284, #1251 |
| 1257-2 | Retention after "go" | Project life plus grace period, or until deletion | open | #1253 |
| 1257-3 | First public source | ECB, only when a chosen workflow needs it | open | #1252 |
| 1257-4 | Legal routing of source terms | Counsel reviews each source; committed records stay meanwhile | open | #1252 |
| 1257-5 | Language models | At most one provider for public and synthetic data only; no customer data to any third-party model | open | #1256 hosting row |
| 1257-6 | Federation and privacy claims | Deferred behind a buyer-backed consortium gate; #63, #64, #78 keep refusing | open | #63, #64, #78, #90 |

Source: <https://github.com/GenerativeFinance/gefi/issues/1257>.

### #1258 · Evidence and gate policy (ADR-0003)

Decider: owner. Default from: 29 Dec 2026 (day 15).

| Row | Question | Proposed default (not decided) | Status | Downstream |
|---|---|---|---|---|
| 1258-1 | Thresholds | Per protocol, fixed before execution with a rationale; exact invariants universal | open | #1268 |
| 1258-2 | Retrospective access | Allowed only when registered before window data is accessed, logged and prior viewing declared | open | #1268, #1269 |
| 1258-3 | Review scopes | `numerical_validation`, `scientific_evaluation`, `research_use`, `paper_use`; live refused | open | #1264, #98 |
| 1258-4 | "Independent" | A separate authorized person who neither created the run nor requested the review | open | #1264, #1270 |
| 1258-5 | Backtest engine (ADR-0003) | Own the bias-control layer over `backtest.py` | open | ADR-0003 (evidence lane) |
| 1258-6 | Demo quant service | Keep it, named and labelled as a demo | open | #1271 |
| 1258-7 | Gate approver | The founder and an external security reviewer | open | #1287 |
| 1258-8 | Rollback and break-glass holder | The owner; each use logged and reviewed | open | #1282, 1256-1 |
| 1258-9 | External test | External penetration test of staging before real data | open | #1287 |

Recorded by the plan, not an owner question: one writer for evidence contract v2, #1263
(#1258 "Recorded as decided by this plan").

Source: <https://github.com/GenerativeFinance/gefi/issues/1258>.

## 2. Earlier owner decisions

### Migration decisions D-01 to D-06 (moved from `migration-tasks.md`, last changed 1 Dec 2026)

| Row | Decision · accountable role | Gate and safe state | Status | Note |
|---|---|---|---|---|
| D-01 | Individual maintainers and CODEOWNERS · repository maintainer | Before accepting live module ownership; do not invent GitHub accounts or approvers | open | 1255-1f records model owners for the pack only. |
| D-02 | Web and API hosts, region, DNS window, rollback authority · Deployment | Before MIG-02 and MIG-06 promotion; no DNS or redirect changes | open | Asked again as 1256-1, 1256-5 and 1258-8; answered in ADR-0002 when settled. |
| D-03 | Canonical identity provider, subject linking, service audiences · Identity and shared contracts (#58, #61, #62) | As written on 1 Dec 2026: "Canonical demo auth remains a blocker; no silent transitional-provider reuse or email-based account merging" | open | Asked again as 1256-2 to 1256-4. Since #1205 (merged 12 Dec 2026) Google OIDC sign-in exists on `main`; that is implemented code, not an owner decision. |
| D-04 | Artifact backend and regions, access, retention, digest migration · Persistence and deployment (#59, #68, #72, #93) | No assumed object existence or download authorization | open | Asked again as 1256-7 and 1257-2. |
| D-05 | Slug and ID collisions, intentionally retired features · Registry and product UI (#81, MIG-07) | Before aliases; source generation remains part of identity | open | — |
| D-06 | Participant administration, transport, non-collusion assumptions · Participants and security (#79) | Before a real-data pilot; multi-client demos are not independent institutions | open | Deferred by the 1257-6 proposal; still open. |

Source: `migration-tasks.md` at
<https://github.com/GenerativeFinance/gefi/blob/7ea8ec55/platform/docs/architecture/migration-tasks.md#L23-L32>
(the table this PR replaces).

### #92 · Licensing (answered)

| Row | Decision | Date | Status | Source and implementation |
|---|---|---|---|---|
| 92-1 | Apache-2.0 applies to exactly three first-party crates (`zk-verifier`, `service-contracts`, `fzkml-context-gate`) and to nothing else without the owner's written approval | 10-11 Dec 2026 | answered | [#92 comment 7604590565](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7604590565); #656 merged 14 Dec 2026 (`7ea8ec55`) |
| 92-2 | All other first-party software is proprietary, recorded as `LicenseRef-GeFi-Proprietary`; existing grants (node-agent Apache-2.0, `legacy/` MIT) are not revoked | 10-11 Dec 2026 | answered | same comment; [#92 comment 7605470495](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7605470495); #1207 merged |
| 92-3 | Copyright holder for GeFi-owned notices; rights intended for assignment to a future entity (none exists) | 10 Dec 2026 | answered | same comment; the entity itself is 1254-1 |
| 92-4 | The 224 component rights decisions | — | open (all blocked) | same comment |

### #90 · Contribution reward policy (open)

| Row | Decision | Status | Source |
|---|---|---|---|
| 90-1 | Reward payment operation, its approver, dispute handling and rail | open: no owner answer is recorded. The issue's comments list these as owner decisions still needed. No reward cap or payout amount has been decided. | [#90 comment 7570624285](https://github.com/GenerativeFinance/gefi/issues/90#issuecomment-7570624285) |
| 90-2 | Creator rewards in the first pilot | open; proposed default "no creator rewards" (1255-2b) | #1255 |

### Public model-status overrides in `inventory.ts` (open)

Every public model status is the constant `spec` except hand-set overrides
([`inventory.ts` L78-L83](https://github.com/GenerativeFinance/gefi/blob/7ea8ec55/platform/apps/web/src/lib/site/inventory.ts#L78-L83)):

| Row | Override | Introduced | Status |
|---|---|---|---|
| INV-1 | `startup-runway-tracker`: slug `cash-flow-runway`, availability `run`, output "Calculated result" | `f29c20ee`, 3 Dec 2026 (site redesign) | open: no owner decision record found; 1255-1d (labels) and #1289 replace hand-set overrides |
| INV-2 | `credit-oracle`: availability `sample`, output "Forecast" | `f29c20ee`, 3 Dec 2026 | open: as INV-1 |
| INV-3 | `vendor-risk-aiops`: output "Calculated result" (rule score, not a forecast) | `546887f5`, 7 Dec 2026 | open: a correctness fix with a stated reason, not an owner decision |

## 3. Change log

| Date | Change | By |
|---|---|---|
| 14 Dec 2026 | Register created; D-01 to D-06 moved from `migration-tasks.md`; #1254 to #1258, #92, #90 and `inventory.ts` overrides indexed. No row answered or defaulted by this change. | S01 (Refs #1291) |
