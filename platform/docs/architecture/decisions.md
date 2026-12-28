# Decision register

The single index of owner decisions for `platform/`. A PR that depends on a decision cites
its row here; a decision answered elsewhere is copied here with a link. Other files keep no
second decision table and no copy of a row's status: they cite the row (section 5 lists the
files that do). Session 01 maintains this file; other sessions submit updates to it rather
than starting another register.

Snapshot: 25 December 2026 (day 11 of the plan), `main` at `c7ea6b14`; issue comments read on
25 December (evidence keys in section 1). **All 44 questions in #1254 to #1258 have an owner
answer.** That does not finish them: counsel has not reviewed the six #1254 answers or the six #1257
answers, and legal has not reviewed the four answers to #1255 part 2. No default applies: the one
that did, for the partner-results store (1255-2d) from 15 December 2026, was replaced by the owner's
answer on 24 December.
[`decision-request-2026-12-23.md`](decision-request-2026-12-23.md) lists what the answers still need
from a person.

## How to read and update a row

- **Status** is exactly one of:
  - `open`: no answer recorded, and no default applies yet (its date is in the future, or
    the row has no default);
  - `answered`: the decider's answer is recorded at the linked source;
  - `default applied, not decided`: the row's default date has been reached with no answer,
    and #1250 has a dated entry saying so (link it). A default is never written as an
    answer or an approval, and the decider can still answer; the answer then replaces it;
  - `superseded`: replaced by the row named in the note.
- **Decider** is the role whose answer is still missing. While a row is `open` or
  `default applied, not decided`, that decision is unresolved.
- **Default from** is the first date the default may apply (the issue's own date). Before
  that date the default is a recommendation only. Work that only *prepares* for either
  option may proceed before it. **Answer by** is the date the issue asks for an answer.
- **Evidence** names a key in section 1: what was read, where and when.
- When a row changes, change status, date, evidence and source together, and name any issue
  the change re-plans. Add a change-log line (section 6).
  `platform/ci/tests/test_decision_register.py` checks the status list, the evidence keys,
  that no default is applied before its date, and that an answered #1254 to #1258 row links the
  comment that answers it. An answered row whose decider is the owner *with counsel* also says whether
  counsel has reviewed it: the owner's answer alone does not settle the legal part. A comment on an issue is not an answer: E-1254 to E-1258 lists the issues
  whose comments hold none, and an issue leaves that list when its first answer is recorded.
- Decision cards with the options and their consequences are in
  `platform/docs/architecture/decision-cards/` (#1350, merged 20 December 2026); the
  issues remain the place where the owner answers. Cards carry no status of their own.

## 1. Evidence read on 15, 22 and 23 December 2026

| Key | What was read | Result |
|---|---|---|
| E-1254 to E-1258 | `gh api repos/GenerativeFinance/gefi/issues/N/comments` for N = 1254 to 1258, 25 Dec 2026 | All six rows of #1254 are answered (E-1254A); its other comment is a work claim. All 14 rows of #1255 are answered (E-1255A to E-1255E). All nine rows of #1256 are answered (E-1256A to E-1256D). All six rows of #1257 are answered (E-1257A, E-1257B). All nine rows of #1258 are answered (E-1258A, E-1258B). [An input on a Cloudflare option](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7746283434) on #1256 is not an answer. |
| E-1254A | [#1254 comment 8034925639](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639), 24 Dec 2026 | The owner's answer to all six rows, given in their Session S01 chat and recorded by that session: the proposed defaults, accepted. It says counsel has not reviewed them and that which jurisdiction is "home" was not asked. It registers nothing and approves no spending. |
| E-1255A | [#1255 comment 7973674981](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-7973674981), 23 Dec 2026 | The repository owner's answer to the first row of part 1, given in their Session 06 chat and recorded by that session on their behalf. The comment says the other six rows and parts 2 and 3 were not asked; the catalogue row was answered later (E-1255B). |
| E-1255B | [#1255 comment 8008717545](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8008717545), 23 Dec 2026 | The owner's answer to the catalogue row, given in their Session 10 chat and recorded by that session. The other open rows were not asked. |
| E-1256A | [#1256 comment 7973674579](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579), 23 Dec 2026 | The owner's answer to three day-15 rows, recorded the same way. Hosting was answered later (E-1256B). It changes no configuration, and the test sign-in it depends on has not been run. |
| E-1256B | [#1256 comment 8008708085](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8008708085), 23 Dec 2026 | The owner's answer to the hosting row, recorded by Session 06. All four day-15 rows are answered. The day-45 rows were answered later (E-1256D). |
| E-1256C | [#1256 comment 8033958604](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8033958604), 24 Dec 2026 | The owner's choice of Google Cloud, Frankfurt (`europe-west3`) for staging. It says the production region still depends on #1254, and authorizes no provisioning or spending. |
| E-1256D | [#1256 comment 8041106917](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917), 24 Dec 2026 | The owner's answer to rows 5 to 9, given in their Session S01 chat and recorded by that session: the proposed defaults, accepted. It authorizes no provisioning, spending or deployment, and says the test sign-in and the name of the production region are still open. |
| E-1257A | [#1257 comment 8008719445](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008719445) and [comment 8008887403](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008887403), 23 Dec 2026 | The owner's answer to rows 1 and 2, given in their Session 10 chat. The comments report no counsel review, which #1257 asks for, and say that legal review of the retention table (#1253) is open. Rows 3 to 6 were answered later (E-1257B). |
| E-1257B | [#1257 comment 8067552826](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826), 25 Dec 2026 | The owner's answer to rows 3 to 6, given in their Session S01 chat and recorded by that session: the proposed defaults, accepted. It says counsel has not reviewed them, approves no source, chooses no model provider and approves no spending. |
| E-1258A | [#1258 comment 7973674200](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-7973674200), 23 Dec 2026 | The owner's answer to rows 1 to 4, recorded the same way: the proposed defaults, accepted. Rows 5 to 9 were answered later (E-1258B). |
| E-1258B | [#1258 comment 8008707435](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435), 23 Dec 2026 | The owner's answer to rows 5 to 9, given in their Session 06 chat and recorded by that session: the proposed defaults, accepted. It names no reviewer, commissions no test and approves no spending. |
| E-1255C | [#1255 comment 8028505431](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431), 24 Dec 2026 | The owner's answer to the five remaining rows of part 1, given in their Session 03 chat and recorded by that session. It says all five are decided, not defaulted, and that parts 2 and 3 are still open; part 3 was answered later that day (E-1255D). |
| E-1255D | [#1255 comment 8030643201](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201), 24 Dec 2026 | The owner's answer to all three rows of part 3, given in their Session S01 chat and recorded by that session: the proposed defaults, accepted. It changes nobody's access and archives nothing. Part 2 was answered later that day (E-1255E). |
| E-1255E | [#1255 comment 8035012582](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582), 24 Dec 2026 | The owner's answer to all four rows of part 2, given in their Session S01 chat and recorded by that session: the proposed defaults, accepted. It says legal has not reviewed them, sets no price and approves no spending. |
| E-1255P2 | #1255 body, heading "Part 2. Commercial route and partner-results store (founder with legal; answer by 28 January 2027, day 45; the store default applies from day 1)", and its rule "With no answer by a part's date, work proceeds on its default and #1250 records 'default applied, not decided'" | The store row's default applied from day 1, 15 December 2026, until the owner answered on 24 December (E-1255E). The other three part 2 rows were answered before their default date. |
| E-1250 | `gh api repos/GenerativeFinance/gefi/issues/1250/comments`, 22 Dec 2026, 18:50 UTC | 6 comments. One records an applied default, for 1255-2d (15 Dec 2026): https://github.com/GenerativeFinance/gefi/issues/1250#issuecomment-7740400990. The others are migration numbers, two copies of the #1288 claims sweep, a roadmap handoff and an evidence handoff. None records an answer. |
| E-ADR2 | `ADR-0002-deployment-and-identity.md` on `main`; PR #1351; PR #1420 | ADR-0002 merged on 15 December 2026 (#1351, merge `fa81f526`) with status "Proposed (draft). Not accepted. No row below is decided." Merging it recorded no answer. #1420, a note saying so, merged on 22 December 2026. |
| E-ADR3 | `ADR-0003-bias-control-layer.md` | Drafted 22 December 2026 as a proposal; accepted for rows 1258-5 and 1258-6 on the owner's answer of 23 December 2026 (E-1258B). |
| E-775 | PR #775; #1247; `platform/docs/financial/model-evidence-register.json` | #775 merged on 20 December 2026, so GF-M39 has a routed version. #1247 (GF-M40) is open and GF-M40 has none. |
| E-92 | [#92 comment 7604590565](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7604590565) (10 Dec 2026 23:55 UTC) and [7605470495](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7605470495) (11 Dec 2026 00:35 UTC) | Both exist and record the owner decisions in rows 92-1 to 92-3. |
| E-1265 | [#1265 comment 8029922792](https://github.com/GenerativeFinance/gefi/issues/1265#issuecomment-8029922792) and [comment 8033948499](https://github.com/GenerativeFinance/gefi/issues/1265#issuecomment-8033948499), 24 Dec 2026 | The owner's answers to who may reproduce a stored run by its ID and whether reviewers may replay, given in their Session 02 chat and recorded by that session. |
| E-90 | `gh api repos/GenerativeFinance/gefi/issues/90/comments` | 24 comments; the newest (15 Dec 2026 14:03 UTC) is a work claim. No owner answer on rewards. |
| E-INV | `platform/apps/web/src/lib/site/inventory.ts` L78-L83 at `49803a89` | Unchanged since `7ea8ec55` (no commit touches the file in `7ea8ec55..49803a89`). |
| E-D | `migration-tasks.md` L23-L32 at `7ea8ec55` (moved here by #1349); issues #58, #61, #62, #79, #81 | No owner answer recorded for D-01 to D-06; ADR-0002 is only `Proposed` (E-ADR2). |
| E-PKT | The decision packets in section 4, and issues #167, #168, #185, #1233, #1234 | Each packet says it decides nothing. #1233 and #1234 have 0 comments; the newest comments on #167, #168 and #185 are session claims and checks (9 to 14 Dec 2026), not answers. |

## 2. Research-plan decisions (#1254 to #1258, filed 14 December 2026)

Questions, options and defaults are as written in each issue. Downstream issues are those
each issue names as reading the answer. The plan's work-item ids are aliases: DEC-01 is
#1254, DEC-02 #1255, DEC-03 #1256, DEC-04 #1257 and DEC-05 #1258.

### #1254 · Entity, jurisdictions, regulated activity, certification wording, counsel

Source: <https://github.com/GenerativeFinance/gefi/issues/1254>. Decider: owner with legal
counsel. Answer by and default from: 29 Dec 2026 (day 15).

| Row | Question | Decider | Default from | Proposed default (decided only where the status says answered) | Status | Evidence | Downstream |
|---|---|---|---|---|---|---|---|
| [1254-1](https://github.com/GenerativeFinance/gefi/issues/1254) | Contracting entity | Owner with counsel | 29 Dec 2026 | None until the first paid design partner; register before any payment, customer data, data-provider contract or creator payout | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner. **Counsel review is outstanding** | E-1254A | #1251 template, #1257, #1256 region |
| [1254-2](https://github.com/GenerativeFinance/gefi/issues/1254) | Jurisdictions for paid users and stored data | Owner with counsel | 29 Dec 2026 | Home jurisdiction only; EU or UK only on counsel's advice | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner; which jurisdiction is "home" is not recorded. **Counsel review is outstanding** | E-1254A | #1256 region, #1257 |
| [1254-3](https://github.com/GenerativeFinance/gefi/issues/1254) | Regulated-activity stance | Owner with counsel | 29 Dec 2026 | Research and technology provider only | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner; counsel's view of the perimeter is needed before the first paid user. **Counsel review is outstanding** | E-1254A | #1288, #1291 |
| [1254-4](https://github.com/GenerativeFinance/gefi/issues/1254) | Certification wording | Owner with counsel | 29 Dec 2026 | "Not certified" on every row; self-assessment row removed until a counsel-reviewed record is linked | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner; no audit engagement is recorded. **Counsel review is outstanding** | E-1254A | #1288, #1291 PR 2 |
| [1254-5](https://github.com/GenerativeFinance/gefi/issues/1254) | GF-M77 to GF-M80 narrative outputs | Owner with counsel | 29 Dec 2026 | Drafts for qualified review | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner. **Counsel review is outstanding** | E-1254A | #1251 template, #328 |
| [1254-6](https://github.com/GenerativeFinance/gefi/issues/1254) | Counsel review | Owner with counsel | 29 Dec 2026 | The #1251 pilot template before any signature; public legal texts before the first paid user | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1254#issuecomment-8034925639) by the owner; the template review is `not_run`. **Counsel review is outstanding** | E-1254A | #1251 |

### #1255 · First paid workflow and design-programme rules

Source: <https://github.com/GenerativeFinance/gefi/issues/1255>. Three parts, three
deciders and three dates (E-1255P2).

| Row | Part · question | Decider | Default from | Proposed default (decided only where the status says answered) | Status | Evidence | Downstream |
|---|---|---|---|---|---|---|---|
| [1255-1a](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · First paid workflow | Founder | 24 Dec 2026 (day 10) | Venture round pack: GF-M32 with GF-M38 runway; GF-M31 in the reproduction suite | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-7973674981) | E-1255A | #1278, #1279, #1261, #1294, #1251 |
| [1255-1b](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Persona | Founder | 24 Dec 2026 | Analyst at a VC, private-market or family-office team; a different person reviews | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431) | E-1255C | #1261, #94 brief |
| [1255-1c](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Public wording | Founder | 24 Dec 2026 | #328 wording publicly; R1 wording internal | **answered** 24 Dec 2026: [recorded answer](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431): wording (d) of #328, "financial model results and understandable privacy", in public; R1 wording stays internal | E-1255C | #328, #1288 |
| [1255-1d](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Display labels | Founder | 24 Dec 2026 | The closed label list #1289 implements | **answered** 24 Dec 2026: [recorded answer](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431): one derived, read-only label per model from the closed list #1289 implements; never "GA", "Beta", "available" or "production" | E-1255C | #1289 |
| [1255-1e](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Catalogue | Founder | 24 Dec 2026 | Closed at GF-M92 for 90 days | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8008717545); the 308 proposals of #1541 stay outside the catalogue, whose evidenced total stays 92 | E-1255B | all model lanes |
| [1255-1f](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Model owners | Founder | 24 Dec 2026 | One accountable owner per pack model (#1278) | **answered** 24 Dec 2026: [recorded answer](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431): the repository owner, for GF-M31, GF-M32 and GF-M38; every other model stays "unassigned" | E-1255C | #1278 |
| [1255-1g](https://github.com/GenerativeFinance/gefi/issues/1255) | 1 · Next workflow | Founder | 24 Dec 2026 | Fund (GF-M39 to GF-M40) once #775 merges (merged 20 Dec 2026; GF-M40 still waits on #1247) | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8028505431) | E-1255C, E-775 | #1279 |
| [1255-2a](https://github.com/GenerativeFinance/gefi/issues/1255) | 2 · Pilot route | Founder with legal | 28 Jan 2027 (day 45) | Fixed fee invoiced off-platform, after the #1254 entity trigger | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582) by the owner; no fee is set. **Legal review is outstanding** | E-1255E | #1251, #1233 |
| [1255-2b](https://github.com/GenerativeFinance/gefi/issues/1255) | 2 · Prices, trials, creator rewards | Founder with legal | 28 Jan 2027 | Private prices, no trials, no creator rewards | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582) by the owner; Stripe in test mode only, after a signed pilot. **Legal review is outstanding** | E-1255E | #1233, #90 |
| [1255-2c](https://github.com/GenerativeFinance/gefi/issues/1255) | 2 · Marketplace gate | Founder with legal | 28 Jan 2027 | Closed for 12 months | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582) by the owner; the start date is not recorded. **Legal review is outstanding** | E-1255E | #106 |
| [1255-2d](https://github.com/GenerativeFinance/gefi/issues/1255) | 2 · Partner results store | Founder with legal (answer by 28 Jan 2027) | 15 Dec 2026 (day 1) | Private store outside the repository; the repository holds protocol, template and schema; #1250 shows counts | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582) by the owner, replacing the default that applied from 15 Dec 2026. **Legal review is outstanding** | E-1255E, E-1255P2, E-1250 | #1251 |
| [1255-3a](https://github.com/GenerativeFinance/gefi/issues/1255) | 3 · Roles and result-origin words | Repository owner | 29 Dec 2026 (day 15) | Roles analyst, reviewer, owner; origins "First-party run", "Reported", "Synthetic fixture", "Demo" | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201); wording for the boards, not a change to access | E-1255D | #1259, #94 |
| [1255-3b](https://github.com/GenerativeFinance/gefi/issues/1255) | 3 · What closes a design issue | Repository owner | 29 Dec 2026 | Exported board plus a field-to-source table | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201) | E-1255D | #1295, #98, #108 |
| [1255-3c](https://github.com/GenerativeFinance/gefi/issues/1255) | 3 · August queue, Drive PDFs, legacy model fields | Repository owner | 29 Dec 2026 | Archive queue and PDFs; drop risk, jurisdiction and federated fields from new boards | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8030643201); nothing is archived until #1291 PR 2's other preconditions are met | E-1255D | #1291 PR 2 |

**Row 1255-2d was a default from 15 to 24 December 2026.** The [#1250 comment of 15 December](https://github.com/GenerativeFinance/gefi/issues/1250#issuecomment-7740400990)
records that default. The owner then [chose the same rule](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582), so it is now an answer:

- if a design-partner result is ever recorded, it goes only to a private store outside this
  repository, and never into this repository or a public issue;
- this repository holds only the protocol, the template and the schema (#1251, merged in
  #1348); #1250 shows counts only.

The answer creates, names and provisions nothing. When it was recorded no store existed, no partner
was named and no partner result existed.

### #1256 · Hosting, identity, verifier, sessions, region, tenancy, storage (ADR-0002)

Source: <https://github.com/GenerativeFinance/gefi/issues/1256>. Decider: owner. Record:
`ADR-0002-deployment-and-identity.md`, merged on 15 December 2026 as a **proposal**
(E-ADR2). Merging it decided nothing. The owner answered rows 1256-1 to 1256-4 on 23 December
2026 (E-1256A, E-1256B) and rows 1256-5 to 1256-9 on 24 December (E-1256D), and the ADR now says so.

| Row | Question | Decider | Default from | Proposed default (decided only where the status says answered) | Status | Evidence | Downstream |
|---|---|---|---|---|---|---|---|
| [1256-1](https://github.com/GenerativeFinance/gefi/issues/1256) | Hosting | Owner | 29 Dec 2026 | Web on Pages; API, workers and PostgreSQL in one managed region; retire the `gefi-api` and `gefi-compliance` deploy jobs and any deployed root Jekyll Worker `gefi` | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8008708085). It authorizes no provisioning, spending, deployment or Worker deletion. For staging, the region provider is [Google Cloud](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8033958604) | E-1256B, E-1256C, E-ADR2 | #1283, #1284, #1291 PR 2 |
| [1256-2](https://github.com/GenerativeFinance/gefi/issues/1256) | Identity provider and MFA | Owner | 29 Dec 2026 | Google OIDC (#1205) with an enforced MFA value; GitHub OAuth in development only | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579); MFA enforcement stays off until a test sign-in shows whether Google's ID token carries `amr` or `acr`. If it carries neither, the provider becomes a managed one before #1287 | E-1256A, E-ADR2 | #1272, #1273, #61 |
| [1256-3](https://github.com/GenerativeFinance/gefi/issues/1256) | Token verifier | Owner | 29 Dec 2026 | The `gefi-auth` Worker with an issuer allowlist and the MFA check | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579) | E-1256A, E-ADR2 | #1272 |
| [1256-4](https://github.com/GenerativeFinance/gefi/issues/1256) | Session issuer | Owner | 29 Dec 2026 | `apps/web`, as since #1205 | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-7973674579) | E-1256A, E-ADR2 | #1273 |
| [1256-5](https://github.com/GenerativeFinance/gefi/issues/1256) | Region | Owner | 28 Jan 2027 | One region in the #1254 jurisdiction | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917), unless the first partners need another. This is the production rule; the region has no name until the home jurisdiction does (1254-2). Staging is [Google Cloud Frankfurt](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8033958604) | E-1256C, E-1256D, E-ADR2 | #1284 |
| [1256-6](https://github.com/GenerativeFinance/gefi/issues/1256) | Tenancy | Owner | 28 Jan 2027 | Per-organisation deployments for pilots, row-level security enforced anyway | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917) | E-1256D, E-ADR2 | #1274 |
| [1256-7](https://github.com/GenerativeFinance/gefi/issues/1256) | Record bytes | Owner | 28 Jan 2027 | PostgreSQL for now | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917) | E-1256D, E-ADR2 | #1253 |
| [1256-8](https://github.com/GenerativeFinance/gefi/issues/1256) | Rate-limit store | Owner | 28 Jan 2027 | The Node API, keyed by verified subject | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917) | E-1256D, E-ADR2 | held headers-and-limits item |
| [1256-9](https://github.com/GenerativeFinance/gefi/issues/1256) | Secret store | Owner | 28 Jan 2027 | The region's secret manager for the API and database; Cloudflare secrets for Pages and `gefi-auth` | **answered** 24 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1256#issuecomment-8041106917); for staging that is Google's Secret Manager. It creates no store and approves no spending | E-1256D, E-ADR2 | #1282, #1283 |

### #1257 · Data classes, sources, language models, federation

Source: <https://github.com/GenerativeFinance/gefi/issues/1257>. Decider: owner with
counsel. Answer by and default from: 28 Jan 2027 (day 45). The issue was filed as
`state:blocked` until #1254 is settled; the owner answered #1254 on 24 December 2026 (E-1254A).

| Row | Question | Decider | Default from | Proposed default (decided only where the status says answered) | Status | Evidence | Downstream |
|---|---|---|---|---|---|---|---|
| [1257-1](https://github.com/GenerativeFinance/gefi/issues/1257) | Data held before #1287 "go" | Owner with counsel | 28 Jan 2027 | Synthetic, fictional or public-source data only; classes public, confidential-financial, personal | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008719445) by the owner. **Counsel review is outstanding** | E-1257A | #1252, #1293, #1284, #1251 |
| [1257-2](https://github.com/GenerativeFinance/gefi/issues/1257) | Retention after "go" | Owner with counsel | 28 Jan 2027 | Project life plus grace period, or until deletion | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008719445) by the owner, with a grace period of [90 days](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8008887403) after a project ends; a deletion request takes effect earlier. Digests and audit events are kept. **Counsel review is outstanding** | E-1257A | #1253 |
| [1257-3](https://github.com/GenerativeFinance/gefi/issues/1257) | First public source | Owner with counsel | 28 Jan 2027 | ECB, only when a chosen workflow needs it | **answered** 25 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826) by the owner. **Counsel review is outstanding** | E-1257B | #1252 |
| [1257-4](https://github.com/GenerativeFinance/gefi/issues/1257) | Legal routing of source terms | Owner with counsel | 28 Jan 2027 | Counsel reviews each source; committed records stay meanwhile | **answered** 25 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826) by the owner; no source is approved until counsel approves it. **Counsel review is outstanding** | E-1257B | #1252 |
| [1257-5](https://github.com/GenerativeFinance/gefi/issues/1257) | Language models (the "model-provider policy" that `platform/security/release-gates.json` P1 rows name as owner) | Owner with counsel | 28 Jan 2027 | At most one provider for public and synthetic data only; no customer data to any third-party model | **answered** 25 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826) by the owner; no provider is chosen. **Counsel review is outstanding** | E-1257B | #1256 hosting row; release-gate P1 rows |
| [1257-6](https://github.com/GenerativeFinance/gefi/issues/1257) | Federation and privacy claims | Owner with counsel | 28 Jan 2027 | Deferred behind a buyer-backed consortium gate; #63, #64, #78 keep refusing | **answered** 25 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1257#issuecomment-8067552826) by the owner; no differential-privacy claim until a pilot names a protected unit. **Counsel review is outstanding** | E-1257B | #63, #64, #78, #90 |

### #1258 · Evidence and gate policy (ADR-0003)

Source: <https://github.com/GenerativeFinance/gefi/issues/1258>. Decider: owner. Answer by
and default from: 29 Dec 2026 (day 15).

| Row | Question | Decider | Default from | Proposed default (decided only where the status says answered) | Status | Evidence | Downstream |
|---|---|---|---|---|---|---|---|
| [1258-1](https://github.com/GenerativeFinance/gefi/issues/1258) | Thresholds | Owner | 29 Dec 2026 | Per protocol, fixed before execution with a rationale; exact invariants universal | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-7973674200) | E-1258A | #1268 |
| [1258-2](https://github.com/GenerativeFinance/gefi/issues/1258) | Retrospective access | Owner | 29 Dec 2026 | Allowed only when registered before window data is accessed, logged and prior viewing declared | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-7973674200); an archive marked previously viewed is exploratory only | E-1258A | #1268, #1269 |
| [1258-3](https://github.com/GenerativeFinance/gefi/issues/1258) | Review scopes | Owner | 29 Dec 2026 | `numerical_validation`, `scientific_evaluation`, `research_use`, `paper_use`; live refused | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-7973674200); the last two map to the release stages | E-1258A | #1264, #98 |
| [1258-4](https://github.com/GenerativeFinance/gefi/issues/1258) | "Independent" | Owner | 29 Dec 2026 | A separate authorized person who neither created the run nor requested the review | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-7973674200); no GeFi-run suite is labelled "independently verified" | E-1258A | #1264, #1270 |
| [1258-5](https://github.com/GenerativeFinance/gefi/issues/1258) | Backtest engine (ADR-0003) | Owner | 29 Dec 2026 | Own the bias-control layer over `backtest.py` | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435); a mature engine is tried only if a strategy workflow is chosen | E-1258B, E-ADR3 | ADR-0003 (evidence lane) |
| [1258-6](https://github.com/GenerativeFinance/gefi/issues/1258) | Demo quant service | Owner | 29 Dec 2026 | Keep it, named and labelled as a demo | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435), with no second execution path | E-1258B, E-ADR3 | ADR-0003, #1271 |
| [1258-7](https://github.com/GenerativeFinance/gefi/issues/1258) | Gate approver | Owner | 29 Dec 2026 | The founder and an external security reviewer | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435); the reviewer's written findings are attached. No reviewer is named | E-1258B | #1287 |
| [1258-8](https://github.com/GenerativeFinance/gefi/issues/1258) | Rollback and break-glass holder | Owner | 29 Dec 2026 | The owner; each use logged and reviewed | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435) | E-1258B | #1282, 1256-1 |
| [1258-9](https://github.com/GenerativeFinance/gefi/issues/1258) | External test | Owner | 29 Dec 2026 | External penetration test of staging before real data | **answered** 23 Dec 2026: [as proposed](https://github.com/GenerativeFinance/gefi/issues/1258#issuecomment-8008707435), plus an internal adversarial review after #1272 to #1274. No test is commissioned | E-1258B | #1287 |

Recorded by the plan, not an owner question: one writer for evidence contract v2, #1263
(#1258 "Recorded as decided by this plan").

## 3. Earlier owner decisions

### Migration decisions D-01 to D-06 (moved from `migration-tasks.md`, last changed 1 Dec 2026)

Source: `migration-tasks.md` at
<https://github.com/GenerativeFinance/gefi/blob/7ea8ec55/platform/docs/architecture/migration-tasks.md#L23-L32>
(the table #1349 replaced). Recorded: 1 Dec 2026. None of these rows has a default date.

| Row | Decision | Decider (accountable role) | Default from | Gate and safe state | Status | Evidence | Note |
|---|---|---|---|---|---|---|---|
| D-01 | Individual maintainers and CODEOWNERS | Repository maintainer | none | Before accepting live module ownership; do not invent GitHub accounts or approvers | open | E-D | 1255-1f records model owners for the pack only. |
| D-02 | Web and API hosts, region, DNS window, rollback authority | Deployment | none | Before MIG-02 and MIG-06 promotion; no DNS or redirect changes | open | E-D, E-ADR2 | Asked again as 1256-1, 1256-5 and 1258-8; hosts are 1256-1 and rollback authority is 1258-8 (23 Dec 2026). The region rule is 1256-5 (24 Dec 2026). The production region's name and the DNS window are still open. |
| D-03 | Canonical identity provider, subject linking, service audiences | Identity and shared contracts (#58, #61, #62) | none | As written on 1 Dec 2026: "Canonical demo auth remains a blocker; no silent transitional-provider reuse or email-based account merging" | open | E-D, E-ADR2 | Asked again as 1256-2 to 1256-4. Since #1205 (merged 12 Dec 2026) Google OIDC sign-in exists on `main`; that is implemented code. The owner's decision on the provider, verifier and session issuer is 1256-2 to 1256-4 (23 Dec 2026). Subject linking and service audiences are still open. |
| D-04 | Artifact backend and regions, access, retention, digest migration | Persistence and deployment (#59, #68, #72, #93) | none | No assumed object existence or download authorization | open | E-D | Asked again as 1256-7, answered on 24 Dec 2026 (PostgreSQL for now), and 1257-2, whose retention answer still needs counsel. |
| D-05 | Slug and ID collisions, intentionally retired features | Registry and product UI (#81, MIG-07) | none | Before aliases; source generation remains part of identity | open | E-D | — |
| D-06 | Participant administration, transport, non-collusion assumptions | Participants and security (#79) | none | Before a real-data pilot; multi-client demos are not independent institutions | open | E-D | Deferred by the 1257-6 answer (25 Dec 2026); still open. |

### #92 · Licensing (answered)

Source: <https://github.com/GenerativeFinance/gefi/issues/92>. Decider: owner.

| Row | Decision | Decider | Effective | Status | Evidence | Source and implementation |
|---|---|---|---|---|---|---|
| 92-1 | Apache-2.0 applies to exactly three first-party crates (`zk-verifier`, `service-contracts`, `fzkml-context-gate`) and to nothing else without the owner's written approval | Owner | 10-11 Dec 2026 | answered | E-92 | [#92 comment 7604590565](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7604590565); #656 merged 14 Dec 2026 (`7ea8ec55`) |
| 92-2 | All other first-party software is proprietary, recorded as `LicenseRef-GeFi-Proprietary`; existing grants (node-agent Apache-2.0, `legacy/` MIT) are not revoked | Owner | 10-11 Dec 2026 | answered | E-92 | same comment; [#92 comment 7605470495](https://github.com/GenerativeFinance/gefi/issues/92#issuecomment-7605470495); #1207 merged |
| 92-3 | Copyright holder for GeFi-owned notices; rights intended for assignment to a future entity (none exists) | Owner | 10 Dec 2026 | answered | E-92 | same comment; the entity itself is 1254-1 |
| 92-4 | The 224 component rights decisions | Owner | — | open (all blocked) | E-92 | same comment |

### #1265 · Reproducing a stored run (answered)

Source: <https://github.com/GenerativeFinance/gefi/issues/1265>. Decider: owner.

| Row | Decision | Decider | Effective | Status | Evidence | Source and implementation |
|---|---|---|---|---|---|---|
| 1265-1 | `pnpm evidence:reproduce <run-id>` reproduces approved runs only ([option A](https://github.com/GenerativeFinance/gefi/issues/1265#issuecomment-8014194844)). Replay inside GeFi is unchanged | Owner | 24 Dec 2026 | answered | E-1265 | [#1265 comment 8029922792](https://github.com/GenerativeFinance/gefi/issues/1265#issuecomment-8029922792); built in #1919 and #1932, not yet merged |
| 1265-2 | Pilot reviewers may replay a stored valuation run inside GeFi before they decide, with a grant per project. The `reviewer` role still cannot start a new run | Owner | 24 Dec 2026 | answered | E-1265 | [#1265 comment 8033948499](https://github.com/GenerativeFinance/gefi/issues/1265#issuecomment-8033948499); built in #2074, not yet merged |

### #90 · Contribution reward policy (open)

Source: <https://github.com/GenerativeFinance/gefi/issues/90>.

| Row | Decision | Decider | Default from | Status | Evidence | Source |
|---|---|---|---|---|---|---|
| 90-1 | Reward payment operation, its approver, dispute handling and rail; no reward cap or payout amount has been decided | Owner | none | open: the issue's comments list these as owner decisions still needed | E-90 | [#90 comment 7570624285](https://github.com/GenerativeFinance/gefi/issues/90#issuecomment-7570624285) |
| 90-2 | Creator rewards in the first pilot | Founder with legal | 28 Jan 2027 (as 1255-2b) | **answered** 24 Dec 2026 with 1255-2b: [no creator rewards](https://github.com/GenerativeFinance/gefi/issues/1255#issuecomment-8035012582). **Legal review is outstanding** | E-1255E | #1255 |

### Public model-status overrides in `inventory.ts` (open)

Every public model status is the constant `spec` except hand-set overrides
([`inventory.ts` L78-L83](https://github.com/GenerativeFinance/gefi/blob/49803a8932c1f57b92a8af2047cb36ede35c4fba/platform/apps/web/src/lib/site/inventory.ts#L78-L83)):

| Row | Override | Introduced | Decider | Default from | Status | Evidence |
|---|---|---|---|---|---|---|
| INV-1 | `startup-runway-tracker`: slug `cash-flow-runway`, availability `run`, output "Calculated result" | `f29c20ee`, 3 Dec 2026 (site redesign) | Founder (labels, 1255-1d) | none; 1255-1d (answered 24 Dec 2026) replaces it once #1289 is on the page | open: no owner decision record found; 1255-1d (labels) and #1289 replace hand-set overrides | E-INV |
| INV-2 | `credit-oracle`: availability `sample`, output "Forecast" | `f29c20ee`, 3 Dec 2026 | Founder (labels, 1255-1d) | none; 1255-1d (answered 24 Dec 2026) replaces it once #1289 is on the page | open: as INV-1 | E-INV |
| INV-3 | `vendor-risk-aiops`: output "Calculated result" (rule score, not a forecast) | `546887f5`, 7 Dec 2026 | Founder (labels, 1255-1d) | none; 1255-1d (answered 24 Dec 2026) replaces it once #1289 is on the page | open: a correctness fix with a stated reason, not an owner decision | E-INV |

## 4. Owner decisions prepared in decision packets elsewhere

These packets set out options and decide nothing. The options stay in the packet; the
status lives here. None has a default.

| Row | Decision | Decider | Default from | Status | Evidence | Packet |
|---|---|---|---|---|---|---|
| [PKT-1233](https://github.com/GenerativeFinance/gefi/issues/1233) | Compute metering: where allocation and metering live; billable unit and retry identity; cancellation and late invoice; one usage ledger or two | Owner (commercial route with 1255-2a) | none | open | E-PKT | `platform/docs/decision-packets/1233-compute-metering.md` §3 |
| [PKT-1234](https://github.com/GenerativeFinance/gefi/issues/1234) | Comparable-cohort ratings: priority, the component that computes a rating, `nMin`, interval method, metric and direction | Owner | none | open | E-PKT | `platform/docs/decision-packets/1234-comparable-cohort-contract.md` §5 |
| [PKT-185](https://github.com/GenerativeFinance/gefi/issues/185) | GF-M73 admission route | Repository owner or founder, under the #1258 policy | none ("the #185 issue does not permit a default") | answered: route (a), fixed schedules without training. Owner, 24 Dec 2026, recorded in `platform/services/quant-engine/OWNER-DECISIONS-2026-12-24.md` | E-PKT | `platform/evaluation/GFM73-ADMISSION-ROUTE.md` |
| [PKT-167-168](https://github.com/GenerativeFinance/gefi/issues/168) | GF-M56 accrual-factor successor (questions 1 to 4) and GF-M55 rank-tie and vintage visibility (questions T and V) | Repository owner | none | open: question V only. Questions 1 to 4 (as built in `carry-trade-1.1.0`) and T (option T1) answered by the owner on 24 Dec 2026, recorded in `platform/services/quant-engine/OWNER-DECISIONS-2026-12-24.md` | E-PKT | `platform/services/quant-engine/CARRY-ACCRUAL-AND-MACRO-TIE-DECISION-PACKET.md` |

## 5. Files that cite these rows (no second status)

Checked on 15 December 2026 with
`git grep -n -E "^\|.*(#125[4-8]|D-0[1-6]|125[4-8]-[0-9])"` and `git grep -n "DEC-0[1-6]"`
outside this file, and on PR #1350's branch. Details: `doc-corrections-2026-12-15.md` section 4.

- Cite rows here and keep no status: `platform/docs/design/workbench-brief.md` (1255-1 and
  1255-3 rows); ADR-0002 (1256 rows, D-02 to D-04).
- Still carry a dated 14 December status sentence or column, with a change to cite the rows
  handed to their writer on 15 December 2026: `platform/docs/commercial/workflow-test-protocol.md`
  section 1 (S01 pilot slice) and the decision cards on PR #1350 (S01 cards slice). Until those
  land, this file governs where they differ.
- Name a decision issue as a blocker of their own work, with the work's state rather than the
  decision's: `platform/docs/generative/memo-gf-m77-residual.md`,
  `platform/evaluation/GFM61-TIMELINE-CONSUMER.md`, `platform/docs/operations/staging-execution-cards.md`,
  `platform/docs/operations/release-target-reconciliation.md`,
  `platform/docs/security/platform-threat-model.md`, the quant-engine handoffs.
- Dated snapshots kept as history: `acceptance-ledger-2026-12-14.md`, the session handoffs in
  `platform/docs/session-handoffs/`, `doc-corrections-2026-12-14.md`.

## 6. Change log

| Date | Change | By |
|---|---|---|
| 14 Dec 2026 | Register created; D-01 to D-06 moved from `migration-tasks.md`; #1254 to #1258, #92, #90 and `inventory.ts` overrides indexed. No row answered or defaulted by this change. | S01 (Refs #1291) |
| 15 Dec 2026 | Every row given its decider, default date, status and evidence key; evidence read live (section 1). 1255-2d set to "default applied, not decided" from 15 Dec 2026 under #1255 part 2's day-1 rule; no owner answered it. ADR-0002 recorded as merged as a proposal; 1256 rows stay `open`. Section 4 indexes four decision packets; section 5 lists the files that cite rows. No row answered. | S01 (Refs #1291, #1255) |
| 22 Dec 2026 | Evidence re-read. The issues now have comments, none of them an owner answer, so section 1 lists that per issue and the test no longer relies on "0 comments". #775, #1350 and #1420 recorded as merged. ADR-0003 drafted as a proposal for 1258-5 and 1258-6. No row answered or defaulted. | Refs #1254, #1255, #1258 |
| 23 Dec 2026 | Eight owner answers recorded: 1255-1a, 1256-2 to 1256-4 and 1258-1 to 1258-4, each linked to its comment. ADR-0002 marked accepted for its three answered rows. `decision-request-2026-12-23.md` added for the 35 open rows and 1255-2d. No default applied. | Refs #1255, #1256, #1258 |
| 23 Dec 2026, 23:30 UTC | Nine more owner answers recorded: 1255-1e, 1256-1, 1257-1, 1257-2 and 1258-5 to 1258-9, each linked to its comment. ADR-0003 accepted; ADR-0002 marked accepted for hosting too. The decision request now asks for the 26 open rows. 1257-1 and 1257-2 still need counsel. No default applied. | Refs #1255, #1256, #1257, #1258 |
| 24 Dec 2026 | The five remaining rows of #1255 part 1 recorded as answered: 1255-1b, 1255-1c, 1255-1d, 1255-1f and 1255-1g. The decision request now asks for the 21 open rows. No default applied. | Refs #1255, #1278, #1289 |
| 24 Dec 2026 | Rows 1265-1 and 1265-2 added: only an approved run may be reproduced by its ID, and pilot reviewers may replay inside GeFi. No default applied. | Refs #1265 |
| 24 Dec 2026 | The three rows of #1255 part 3 recorded as answered: 1255-3a, 1255-3b and 1255-3c. The decision request now asks for the 18 open rows. No default applied. | Refs #1255, #1259, #1291, #1295 |
| 24 Dec 2026 | All six rows of #1254 recorded as answered by the owner: 1254-1 to 1254-6. Counsel has not reviewed them, and the home jurisdiction is not recorded. The decision request now asks for the 12 open rows. No default applied. | Refs #1254, #1251, #1257, #1288, #1291 |
| 24 Dec 2026 | The four rows of #1255 part 2 recorded as answered by the owner: 1255-2a to 1255-2d, and row 90-2 with 1255-2b. The answer to 1255-2d replaces the default applied on 15 Dec 2026. Legal has not reviewed them. The decision request now asks for the 9 open rows. | Refs #1255, #90, #106, #1233, #1251 |
| 24 Dec 2026 | Rows 1256-5 to 1256-9 recorded as answered by the owner, and the staging provider and region noted on 1256-1 and 1256-5. ADR-0002 marked accepted for all nine rows. The decision request now asks for the 4 open rows, 1257-3 to 1257-6. No default applied. | Refs #1256, #1274, #1282, #1283, #1284 |
| 24 Dec 2026 | GitHub OAuth removed from the staging and production issuer lists, as row 1256-2 decided. No row changed. | S02 (Refs #1256, #1272) |
| 24 Dec 2026 | Owner answers from a working session recorded for PKT-185 and most of PKT-167-168. They have no issue comment; `platform/services/quant-engine/OWNER-DECISIONS-2026-12-24.md` lists them. No default applied. | Refs #167, #168, #185 |
| 25 Dec 2026 | Rows 1257-3 to 1257-6 recorded as answered by the owner, so all 44 questions have an owner answer. Counsel has not reviewed the #1257 answers. The decision request asks for no more answers and lists what a person still has to do. No default applied. | Refs #1257, #1252, #1253, #63, #64, #78 |
