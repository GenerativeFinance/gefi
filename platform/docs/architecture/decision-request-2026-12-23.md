# Decision request · 23 December 2026

This page asks for every answer still missing on #1254 to #1258: 35 open questions, and one where a
default already applies. It decides nothing. Status is kept only in [`decisions.md`](decisions.md),
and the options with their consequences are in [`decision-cards/`](decision-cards/).

Answer on the issue, by row number. "Accept the defaults in group 1" is enough for that group.
Groups 2 to 4 need a named person or a commitment, so accepting a default there is not enough by itself.

If no answer comes, a default may be recorded on or after its date as "default applied, not
decided". That is not approval, and it cannot sign a contract, spend money or authorise a test.

## 1. Product and engineering defaults: the owner can accept these today

| Row | Question | Proposed default | Default from | What it holds up |
|---|---|---|---|---|
| 1255-1b | Who the first workflow is for | An analyst at a VC, private-market or family-office team, with a different person reviewing | 24 Dec 2026 | Design brief #1261 |
| 1255-1c | Public wording | The #328 wording in public; R1 wording internal | 24 Dec 2026 | #328, #1288 |
| 1255-1d | Display labels | The closed label list from #1289, already in code and marked as awaiting this answer | 24 Dec 2026 | #1289 on public pages |
| 1255-1e | Model catalogue | Closed at GF-M92 for 90 days | 24 Dec 2026 | Model lanes |
| 1255-1f | Model owners | One accountable owner for each pack model. **Names are needed**: GF-M31, GF-M32 and GF-M38 have none | 24 Dec 2026 | #1278 |
| 1255-1g | Next workflow | Fund, GF-M39 to GF-M40. GF-M40 waits on #1247 | 24 Dec 2026 | #1279 |
| 1255-3a | Roles and result-origin words | Analyst, reviewer, owner; "First-party run", "Reported", "Synthetic fixture", "Demo" | 29 Dec 2026 | #1259 |
| 1255-3b | What closes a design issue | An exported board and a field-to-source table | 29 Dec 2026 | #1295 |
| 1255-3c | August queue, Drive PDFs, legacy fields | Archive the queue and PDFs; drop the legacy fields from new boards | 29 Dec 2026 | #1291 PR 2 |
| 1256-6 | Tenancy | One deployment per organisation for pilots, with row-level security enforced anyway | 28 Jan 2027 | #1274 |
| 1256-7 | Record bytes | PostgreSQL for now | 28 Jan 2027 | #1253 |
| 1256-8 | Rate-limit store | The Node API, keyed by verified subject | 28 Jan 2027 | Headers and limits |
| 1258-5 | Backtest engine | Own the bias-control layer over `backtest.py` (ADR-0003 draft) | 29 Dec 2026 | ADR-0003 |
| 1258-6 | Demo quant service | Keep it, named and labelled as a demo | 29 Dec 2026 | ADR-0003 |
| 1258-8 | Rollback and break-glass holder | The owner; each use logged and reviewed | 29 Dec 2026 | #1282 |

## 2. Legal decisions: need the owner with counsel

| Row | Question | Proposed default | Default from |
|---|---|---|---|
| 1254-1 | Contracting entity | None until the first paid design partner; register before any payment, customer data, data contract or creator payout | 29 Dec 2026 |
| 1254-2 | Jurisdictions for paid users and stored data | Home jurisdiction only | 29 Dec 2026 |
| 1254-3 | Regulated-activity stance | Research and technology provider only | 29 Dec 2026 |
| 1254-4 | Certification wording | "Not certified" on every row | 29 Dec 2026 |
| 1254-5 | GF-M77 to GF-M80 narrative outputs | Drafts for qualified review | 29 Dec 2026 |
| 1254-6 | Counsel review | The pilot template before any signature; public legal texts before the first paid user | 29 Dec 2026 |
| 1256-5 | Region | One region in the 1254-2 jurisdiction | 28 Jan 2027 |
| 1257-1 | Data held before the #1287 "go" | Synthetic, fictional or public-source data only | 28 Jan 2027 |
| 1257-2 | Retention after "go" | Project life plus a grace period, or until deletion | 28 Jan 2027 |
| 1257-3 | First public source | ECB, only when a chosen workflow needs it | 28 Jan 2027 |
| 1257-4 | Source terms | Counsel reviews each source | 28 Jan 2027 |
| 1257-5 | Language models | At most one provider, for public and synthetic data only | 28 Jan 2027 |
| 1257-6 | Federation and privacy claims | Deferred until a buyer-backed consortium exists | 28 Jan 2027 |

An answer to 1254-2 settles most of 1256-5 and #1257.

## 3. Financial commitments: need the owner's explicit approval to spend or charge

| Row | Question | Proposed default | Default from |
|---|---|---|---|
| 1255-2a | Pilot route | A fixed fee invoiced off-platform, after the 1254-1 entity exists | 28 Jan 2027 |
| 1255-2b | Prices, trials, creator rewards | Private prices, no trials, no creator rewards | 28 Jan 2027 |
| 1255-2c | Marketplace gate | Closed for 12 months | 28 Jan 2027 |
| 1255-2d | Partner-results store | A private store outside this repository. **This default applies since 15 December**, but no store exists; naming or paying for one needs an answer | 15 Dec 2026 |
| 1256-1 | Hosting | Web on Pages; API, workers and PostgreSQL in one managed region. This needs a second, paid provider | 29 Dec 2026 |
| 1256-9 | Secret store | The region's secret manager, with Cloudflare secrets for Pages and `gefi-auth`. Follows 1256-1 | 28 Jan 2027 |

## 4. External people and tests: need the owner to choose and authorise them

| Row | Question | Proposed default | Default from |
|---|---|---|---|
| 1258-7 | Gate approver | The founder and an external security reviewer | 29 Dec 2026 |
| 1258-9 | External test | An external penetration test of staging before real data | 29 Dec 2026 |

No date starts a penetration test. It needs a chosen tester, a written scope and a staging system,
and none of them exists yet.

## Actions only a person can take

- Run one Google sign-in and report whether the ID token carries `amr` or `acr`. The answer to 1256-2
  depends on it. Report only yes or no for each claim; never post the token.
- Name an engineer outside this programme for the reproductions in #1270 and #1565. An AI session on
  another account does not count.
- Choose the design partners for #1251.
