# Decision request · 23 December 2026

This page asks for every answer still missing on #1254 to #1258: 4 open questions.
It decides nothing. Status is kept only in [`decisions.md`](decisions.md),
and the options with their consequences are in [`decision-cards/`](decision-cards/).

Answer on the issue, by row number. The open rows need counsel as well as the owner, so accepting a
default is not enough by itself. Group 2 lists what the owner has decided but only a person can
complete.

If no answer comes, a default may be recorded on or after its date as "default applied, not
decided". That is not approval, and it cannot sign a contract, spend money or authorise a test.

## 1. Legal decisions: need the owner with counsel

| Row | Question | Proposed default | Default from |
|---|---|---|---|
| 1257-3 | First public source | ECB, only when a chosen workflow needs it | 28 Jan 2027 |
| 1257-4 | Source terms | Counsel reviews each source | 28 Jan 2027 |
| 1257-5 | Language models | At most one provider, for public and synthetic data only | 28 Jan 2027 |
| 1257-6 | Federation and privacy claims | Deferred until a buyer-backed consortium exists | 28 Jan 2027 |

## 2. Decided by the owner, still waiting for a person

| Row | What the owner decided on 23 and 24 December 2026 | What is still needed |
|---|---|---|
| 1254-1 to 1254-6 | The proposed defaults for the entity, jurisdictions, regulated activity, certification wording, narrative outputs and the timing of counsel review | Counsel's review of all six; which jurisdiction is "home"; the pilot template's review before any signature |
| 1257-1, 1257-2 | Synthetic, fictional or public data only before "go"; afterwards, project life plus 90 days, or an earlier deletion request | Counsel's review of both, and of the retention table (#1253) |
| 1255-2a to 1255-2d | A fixed pilot fee invoiced off-platform; private prices, no trials and no creator rewards; the marketplace closed for 12 months; partner results in a private store | Legal review of all four; the pilot fee; a private store and who may use it, chosen outside this repository; the date the 12 months start |
| 1256-1 | Web on Pages; API, workers and PostgreSQL in one managed region | The cost and an explicit approval to spend. Staging is on Google Cloud, Frankfurt; production has no provider or region yet |
| 1256-5 to 1256-9 | Production in the home jurisdiction; one deployment per organisation with row-level security; record bytes in PostgreSQL; rate limits in the API; secrets split between the region and Cloudflare | The name of the home jurisdiction (1254-2), which fixes the production region |
| 1258-7 | The founder and an external security reviewer approve the gate | The reviewer's name |
| 1258-9 | An external penetration test of staging before real data | A tester, a written scope, a budget and a staging system |

No date starts a penetration test. It needs a chosen tester, a written scope and a staging system,
and none of them exists yet.

## Actions only a person can take

- Run one Google sign-in and report whether the ID token carries `amr` or `acr`. The answer to 1256-2
  depends on it. Report only yes or no for each claim; never post the token.
- Name an engineer outside this programme for the reproductions in #1270 and #1565. An AI session on
  another account does not count.
- Choose the design partners for #1251.
