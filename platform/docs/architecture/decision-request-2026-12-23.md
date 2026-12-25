# Decision request · 23 December 2026

The owner has now answered all 44 questions on #1254 to #1258, so this page asks for no more
answers. It lists what those answers still need from a person. It decides nothing. Status is kept
only in [`decisions.md`](decisions.md), and the options with their consequences are in
[`decision-cards/`](decision-cards/).

An owner's answer is not counsel's review. It cannot sign a contract, spend money or authorise a
test.

## Decided by the owner, still waiting for a person

| Row | What the owner decided on 23 to 25 December 2026 | What is still needed |
|---|---|---|
| 1254-1 to 1254-6 | The proposed defaults for the entity, jurisdictions, regulated activity, certification wording, narrative outputs and the timing of counsel review | Counsel's review of all six; which jurisdiction is "home"; the pilot template's review before any signature |
| 1257-1, 1257-2 | Synthetic, fictional or public data only before "go"; afterwards, project life plus 90 days, or an earlier deletion request | Counsel's review of both, and of the retention table (#1253) |
| 1257-3 to 1257-6 | The ECB as first public source, when a workflow needs it; counsel reviews each source's terms; at most one language-model provider, never for customer data; federation deferred until a buyer-backed consortium exists | Counsel's review of all four, and of each source's terms: ECB, USDA and NOAA now, FRED, ALFRED and SEC EDGAR before any use |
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
