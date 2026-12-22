# Blocked-decision map and operator handoff, 15 December 2026

Refs #57, #1250, #1251, #1254, #1255, #1256, #1257, #1258, #90, #1291. Prepared 15 December
2026 (S01) against `main` at `49803a8932c1f57b92a8af2047cb36ede35c4fba` and live GitHub state
(GET only, read between 15:00 and 15:30 UTC). Companion to `acceptance-ledger-2026-12-15.md`
and the register `decisions.md`, which stays the single place where a decision's status is
recorded. This file decides nothing and records no answer.

**State on 15 December 2026 (day 1 of #1250).** #1254, #1255, #1256, #1257 and #1258 have
**0 comments**: no owner answer exists. #1251's only comment (15:27 UTC) is a session's note on
draft PR #1459, not an owner approval. Every row of `decisions.md` is `open`. The only
default that may apply today is the #1255 part 2 partner-results-store row (2d), whose default
#1255 says "applies from day 1". Every other default is a recommendation until its date, and on
that date it is recorded as "default applied, not decided", never as an answer or an approval.

## Decider roles

| Role | Who it is | Who it is not |
|---|---|---|
| Founder | The founder, answering on the decision issue | Any session or bot account |
| Owner with counsel | The repository owner, after advice from qualified legal counsel | A session summarising law |
| Repository owner | The account that owns `GenerativeFinance/gefi` | A maintainer session |
| Operator | A person with the console, OAuth client or secret-store access the step needs | A session, even with a token |
| Independent human | A person who neither created the work nor requested the review (#1258 row 4 proposal) | Any AI session, including another account or model |

## The map

"Blocks" lists issues whose `state:blocked` label was checked live today (B), or issues that
are `state:ready` but name the decision as an input (R). PRs are open unless marked.

| ID | Decision (row in `decisions.md`) | Decider | Answer by | Default (not decided) | Can apply today | Blocks: issues | Blocks: PRs | Operator or human action |
|---|---|---|---|---|---|---|---|---|
| 1254-Q1 | Contracting entity (1254-1) | Owner with counsel | 29 Dec 2026 | None until the first paid design partner; register before any payment, customer data, data-provider contract or creator payout | No | #1257 (B), #1251 proposals (R), #1256 row 5 (R) | #1350 (card) | Owner answers on #1254 |
| 1254-Q2 | Jurisdictions (1254-2) | Owner with counsel | 29 Dec 2026 | Home jurisdiction only; EU or UK only on counsel's advice | No | #1257 (B), #1256 row 5 (R) | #1350 | Owner answers on #1254 |
| 1254-Q3 | Regulated-activity stance (1254-3) | Owner with counsel | 29 Dec 2026 | Research and technology provider only | No | #1291 (B), #1288 (R) | #1340 (cites #1254) | Owner answers on #1254 |
| 1254-Q4 | Certification wording (1254-4) | Owner with counsel | 29 Dec 2026 | "Not certified" on every row; self-assessment row removed | No (#1288 may ship "Not certified" now and cite #1254, per #1254's own dependencies) | #1291 PR 2 (B), #1288 (R) | #1340 (cites #1254 Q4) | Owner answers on #1254 |
| 1254-Q5 | GF-M77 to GF-M80 narrative outputs (1254-5) | Owner with counsel | 29 Dec 2026 | Drafts for qualified review | No | #1251 template (R), #328 (R) | — | Owner answers on #1254 |
| 1254-Q6 | Counsel review (1254-6) | Owner with counsel | 29 Dec 2026 | The #1251 template before any signature; public legal texts before the first paid user | No | #1251 proposals (R), phase 4 of #1250 | — | **Card B**: counsel reviews the pilot template |
| 1255-P1 | Part 1: workflow, persona, wording, labels, catalogue, model owners, next workflow (1255-1a to 1g) | Founder | 24 Dec 2026 | Venture round pack (GF-M32 with GF-M38 runway, GF-M31 in the suite); analyst with a different reviewer; catalogue closed at GF-M92; fund next | No | #1278 (B), #1279 (B), #1261 (B), #1293 (B), #1294 (B), #1259 (B), #1289 label (R) | #1418 (accountability `owner` left unassigned pending 1255-1f) | Founder answers on #1255 |
| 1255-P2 | Part 2: pilot route, prices and rewards, marketplace gate (1255-2a to 2c) | Founder with legal | 28 Jan 2027 | Fixed-fee pilot invoiced off-platform; private prices, no trials, no creator rewards; marketplace closed 12 months | No | #1233 (B), #106 (B), #90 (B), #1251 proposals (R) | — | Founder answers on #1255 |
| 1255-2d | Part 2: partner-results store (1255-2d) | Founder with legal | 28 Jan 2027 | Private store outside the repository; the repository holds protocol, template and schema; #1250 shows counts only | **Yes, from 15 Dec 2026** | #1251 results (R) | — | **Card D**: record "default applied, not decided" on #1250; owner keeps any results outside the repository |
| 1255-P3 | Part 3: roles and origin words, design closing rule, August queue and PDFs (1255-3a to 3c) | Repository owner | 29 Dec 2026 | Roles analyst, reviewer, owner; four origin words; exported board plus field-to-source table; archive the queue and PDFs | No | #1259 (B), #1291 PR 2 (B), #1295 (B), #98 (B), #108 (B) | #1350 | Owner answers on #1255 |
| 1256-D15 | Hosting, identity and MFA, verifier, session issuer (1256-1 to 1256-4) | Owner | 29 Dec 2026 | Web on Pages, API and PostgreSQL in one managed region; Google OIDC with enforced MFA; `gefi-auth` Worker with an issuer allowlist; `apps/web` issues sessions | No | #1271 (B), #1272 (B), #1273 (B), #1283 (B), #1284 (B), #1291 (B), #61 (R, `state:in-progress`) | #1332 (draft), #1420 | **Card A**: MFA claim check (needed to know whether the identity default can enforce MFA) |
| 1256-D45 | Region, tenancy, record bytes, rate-limit store, secret store (1256-5 to 1256-9) | Owner | 28 Jan 2027 | One region in the #1254 jurisdiction; per-organisation deployments with RLS anyway; PostgreSQL bytes; limiter in the API; region secret manager | No | #1274 (B), #1253 (B), #1283 (B), #1284 (B), #1282 (R) | #1360 (draft), #1406 (draft), #1305 (draft) | Owner answers on #1256 |
| 1257-1..6 | Data classes, retention, first source, source-term routing, language models, federation (1257-1 to 1257-6) | Owner with counsel | 28 Jan 2027 (issue `state:blocked` until #1254 settles) | Synthetic, fictional or public data only before "go"; no customer data to any third-party model; ECB only when needed; federation deferred | No | #1252 merge (B), #1253 (B), #78 (B), #90 (B), #1293 (B), #1284 (B), #63 and #64 (R) | — | Counsel reviews each routed source (row 4); owner answers on #1257 |
| 1258-1..6 | Thresholds, retrospective access, review scopes, "independent", backtest engine, demo service (1258-1 to 1258-6) | Owner | 29 Dec 2026 | Per-protocol preregistered thresholds; registered retrospective access; four review scopes, live refused; independent is a separate authorized person; own the bias-control layer; keep the labelled demo | No | #1262 PR 2 (B), #1264 (B), #1268 (B), #1269 (B), #1270 (B), #98 (B), #1271 (B) | — | Owner answers on #1258 |
| 1258-7..9 | Gate approver, rollback holder, external test (1258-7 to 1258-9) | Owner | 29 Dec 2026 | Founder and an external security reviewer; the owner holds rollback, each use logged; external penetration test of staging first | No | #1287 (B), #1282 (R) | #1338 (no-go packet), #1305 | **Card G**: owner engages an external reviewer and tester (independent humans) by month 4 |
| 1251-A | Owner approval of a named protocol revision (#1251 criterion 6) | Repository owner | Before the first partner test (phase 4 entry, 28 Feb 2027) | None; there is no default | No | Phase 4 of #1250; #1251 stays open | — | **Card E**: owner approves `workflow-test-protocol.md` at a named commit |
| 90-1 | Reward payment operation, approver, disputes, rail; no reward cap or payout amount decided | Repository owner (with legal for any payout) | No date set | None for 90-1; 1255-2b proposes "no creator rewards" from 28 Jan 2027 | No | #90 (B), #106 (B) | #1422 (refusal-boundary tests only; payout stays closed) | Owner answers on #90 |
| D-01 | Individual maintainers and CODEOWNERS | Repository maintainer | No date set | Do not invent accounts or approvers | No | Live module ownership | — | Maintainer answers; 1255-1f covers pack models only |
| D-02 | Hosts, region, DNS window, rollback authority | Owner | Via 1256-1 (29 Dec) and 1256-5 (28 Jan) | As 1256-1, 1256-5, 1258-8 | No | As 1256-D15 and 1256-D45 | — | Settled through #1256 |
| D-03 | Canonical identity provider, subject linking, audiences | Owner | Via 1256-2 to 1256-4 (29 Dec) | As 1256-2 to 1256-4 | No | As 1256-D15 | #1332 | Settled through #1256; Card A |
| D-04 | Artifact backend, regions, retention | Owner | Via 1256-7 and 1257-2 (28 Jan) | PostgreSQL for now | No | #1253 (B) | — | Settled through #1256 and #1257 |
| D-05 | Slug and id collisions, retired features | Owner | No date set | Before aliases | No | Registry aliases | — | Owner answers when aliases are proposed |
| D-06 | Participant administration, transport, non-collusion | Owner | No date set (deferred by the 1257-6 proposal) | Before a real-data pilot | No | #63, #64 (R), #78 (B) | #1422 | None until a consortium gate opens |
| CF-1 | Does a deployed Cloudflare Worker named `gefi` (root Jekyll preview) exist? | Operator | Before #1291 PR 2 opens | Not a decision; a fact | — | #1291 PR 2 (B) | — | **Card C**: Cloudflare read-only check |
| OA | Owner actions in #1250: two partners (29 Dec), incident contact (13 Jan 2027), staging credentials (12 Feb 2027), tester (month 4) | Owner or operator | As listed | None | No | #1251 counts, #1282 `security.txt` (draft #1305), #1284 (B), #1287 (B) | #1305 | Owner records each privately; only counts or roles on GitHub |

D-01 to D-06 were checked against `decisions.md` on `main` and the issues it cites: no newer
answer exists, so all six stay `open`.

## Dependencies

```mermaid
flowchart LR
  subgraph today["Can apply on 15 Dec 2026"]
    S2d["1255-2d results store<br/>default from day 1"]
  end
  subgraph d10["Answer by 24 Dec 2026 (founder)"]
    P1["1255 part 1<br/>workflow, labels, owners"]
  end
  subgraph d15["Answer by 29 Dec 2026"]
    Q["1254 Q1-Q6<br/>owner with counsel"]
    P3["1255 part 3<br/>repository owner"]
    H15["1256 rows 1-4<br/>owner"]
    G["1258 rows 1-9<br/>owner"]
  end
  subgraph d45["Answer by 28 Jan 2027"]
    P2["1255 part 2 a-c<br/>founder with legal"]
    H45["1256 rows 5-9<br/>owner"]
    DATA["1257 rows 1-6<br/>owner with counsel"]
  end
  subgraph people["Operator and human actions"]
    MFA["Card A: MFA claim check<br/>operator"]
    CNS["Card B: counsel reviews<br/>pilot template"]
    CF["Card C: Worker gefi check<br/>operator"]
    APR["Card E: protocol approval<br/>owner"]
    EXT["Card G: external reviewer<br/>and tester"]
  end
  Q --> DATA
  Q --> I1291["issue 1291 PR 2"]
  Q --> CNS
  P3 --> I1291
  H15 --> I1291
  CF --> I1291
  P3 --> I1259["issue 1259"] --> I1260["issue 1260"]
  P1 --> I1259
  P1 --> I1278["issue 1278"] --> I1279["issue 1279"]
  P1 --> I1279
  P1 --> I1293["issue 1293"]
  MFA --> H15
  H15 --> I1272["issue 1272"] --> I1273["issue 1273"]
  H15 --> I1271["issue 1271"]
  H15 --> I1283["issue 1283"] --> I1284["issue 1284"]
  H45 --> I1274["issue 1274"]
  H45 --> I1283
  DATA --> I1252["issue 1252 merge"] --> I1253["issue 1253"]
  G --> I1262["issue 1262 PR 2"] --> I1264["issue 1264"]
  G --> I1268["issue 1268"] --> I1269["issue 1269"]
  G --> I1287["issue 1287 P0 gate"]
  EXT --> I1287
  I1253 --> I1287
  I1274 --> I1287
  I1284 --> I1287
  P2 --> I1233["issue 1233"]
  S2d --> I1251["issue 1251 results"]
  CNS --> PROP["pilot proposals<br/>(phase 4)"]
  APR --> TESTS["partner tests<br/>(phase 4)"]
  P2 --> PROP
```

## Operator and human cards

Each card is for a person. No AI session runs any of them, and a session's summary of one is
not the record. Post only what each card says to post: no tokens, keys, account ids, names,
email addresses or legal documents.

### Card A. ADR-0002 section 11: which assurance claims the ID token carries

For the owner or an operator, by 29 December 2026. Full text: `ADR-0002-deployment-and-identity.md`
section 11. The line it cites (`platform/apps/web/src/lib/google-session.ts` L123, the end of the
token check) is unchanged between `7ea8ec55` and `49803a89`.

1. Use a non-production Google OAuth client and a test account of the kind partners will use,
   with two-step verification on.
2. Run the web app locally at a named commit and sign in once at `/sign-in`.
3. Temporarily, in the server process only, right after L123 of `google-session.ts`, log only:

   ```ts
   console.log({ amr: payload.amr ?? null, acr: payload.acr ?? null, auth_time: typeof payload.auth_time });
   ```

   Never log the token, `sub`, `email` or any other claim. Do not commit the line.
4. Repeat with two-step verification off on the same account. Remove the log line.
5. Post on #1256:

   ```text
   ADR-0002 section 11 MFA claim check
   Date: <YYYY-MM-DD>. Commit: <40-character SHA>. Account kind: <consumer Google account | managed domain account>.
   Two-step verification on:  { amr: <value>, acr: <value>, auth_time: "<type>" }
   Two-step verification off: { amr: <value>, acr: <value>, auth_time: "<type>" }
   Outcome: <claims differ: option (i) can enforce MFA | MFA claim not available: option (i) cannot enforce MFA by token>
   ```

### Card B. Counsel review of the pilot template (#1254 Q6, #1251 criterion 5)

For the owner to arrange and counsel to perform, before any proposal is sent.

1. Counsel reads `platform/docs/commercial/pilot-template.md` at commit
   `f2bae523d65b5263490e48ef0b49432f621b581a` (its current revision on `main`), with
   `workflow-test-protocol.md` and `partner-results.schema.json` at the same commit. If draft
   PR #1459 has merged by then, review its merge commit instead.
2. The owner opens a PR that fills the section 9 row of the template: template revision (that
   commit), reviewer **role** (not name), review date, outcome, changes required.
3. The owner posts on #1251:

   ```text
   Counsel review of the pilot template
   Template revision: <commit>. Reviewer role: <e.g. external commercial counsel>. Date: <YYYY-MM-DD>.
   Outcome: <approved | approved with changes | not approved>. Changes: <PR link, or none>.
   ```

   Until then the template's status stays "not reviewed by counsel" and the proposal record
   cannot leave `drafted`.

### Card C. Is a Cloudflare Worker named `gefi` deployed? (#1291 PR 2 precondition)

For an operator with read access to the Cloudflare account. Read-only; change nothing.

1. In the Cloudflare dashboard, open Workers & Pages and look for a Worker named exactly `gefi`
   (the root `wrangler.jsonc` defines it for a local Jekyll preview; the canonical site is the
   Pages project in `platform/wrangler.jsonc`). Alternatively, with a read-only API token:

   ```bash
   curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
     "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts" \
     | jq -r '.result[].id' | grep -x gefi || echo "no Worker named gefi"
   ```

2. Post on #1291, without the account id or token:

   ```text
   Cloudflare check for #1291 PR 2: a Worker named `gefi` <exists, last deployed YYYY-MM-DD | does not exist>.
   Checked <YYYY-MM-DD> by <role>. Nothing was changed.
   ```

   If it exists, retiring it is part of the #1256 hosting row (1256-1) and needs that answer
   or its default first; it is not done by the check.

### Card D. Record the one default that applies today (#1255 row 2d)

For the coordinator to post on #1250 on or after 15 December 2026, only if #1255 still has no
answer at the time of posting (re-check its comments first). Then update row 1255-2d in
`decisions.md` to `default applied, not decided` with a link to that comment.

```text
Default applied, not decided: #1255 part 2, row 2d (partner-results store).
As of <YYYY-MM-DD HH:MM UTC>, #1255 has no answer from the founder with legal. #1255 says the store
default applies from day 1 (15 December 2026). From today, partner, test and proposal records are kept
in a private store outside this repository; the repository holds only the protocol, the template, the
schema and its test, and this tracker shows counts only. This is a default, not a decision: the answer
is still due by 28 January 2027, and a different answer re-plans only #1251. No store, partner or result
exists yet.
```

The same form, with its own row and date, is used for every other row on its date (24 December,
29 December, 28 January) if no answer exists then. None of those may be posted today.

### Card E. Owner approval of the workflow-test protocol (#1251 criterion 6)

For the repository owner, before the first partner test. No default exists.

```text
Protocol approval for #1251
I approve platform/docs/commercial/workflow-test-protocol.md at commit <40-character SHA> for partner
tests. Conditions: <none | list>.
```

The current revision on `main` is `f2bae523d65b5263490e48ef0b49432f621b581a`. Draft PR #1459
(open) revises the protocol, the template and the schema; if it merges, approve its merge commit
instead. A later edit to the file needs a new approval naming the new commit.

### Card F. Answering a decision issue

For the founder, the owner or the owner with counsel. Answer on the decision issue itself
(#1254 to #1258), one comment per part, with the row ids used in `decisions.md`:

```text
Answer for <issue> <part or rows>, <YYYY-MM-DD>
<row id>: <option letter or text>. <one-line reason, optional>
...
Counsel consulted: <yes, role | not applicable>.
```

The options and consequences are in the issue bodies; draft decision cards are in open PR
#1350 (unmerged). A session then copies the answer into `decisions.md` with the comment link.

### Card G. Independent people the plan needs

- **External security reviewer and gate approver** (#1258 row 7) and **external penetration
  tester** (#1258 row 9): the owner engages them by month 4; #1287 cannot record "go" without them.
- **Independent reviewer** of a result (#1258 row 4, #1264): a separate authorized person who
  neither created the run nor requested the review.
- **Second engineer** (#1250 phase 6; #1270 is only an AI-session rehearsal): a person.
- **Design partners** (#1251): people the owner recruits; nothing about them enters the
  repository.

## Not approvals

No AI session's work counts as an owner answer, an approval, independent review, counsel
review, operator acceptance or an external test. That includes this file, the decision cards,
the 14 and 15 December ledgers, ADR-0002 and any review a session posts on a PR, whichever
account or model produced it. A merged session document is a proposal on `main`, not a
decision: ADR-0002 merged on 15 December 2026 with status "Proposed" and remains undecided.
A default recorded on its date is "default applied, not decided". Where this map says a person
must act, the criterion stays open until that person's own record exists on the issue.

## Re-check before acting

```bash
for n in 1251 1254 1255 1256 1257 1258 90 1291; do
  gh api "repos/GenerativeFinance/gefi/issues/$n" --jq '"#\(.number) comments=\(.comments) labels=\([.labels[].name]|join(","))"'
done
```

Any comment newer than 15 Dec 2026 15:30 UTC on these issues must be read before a row here is
used.
