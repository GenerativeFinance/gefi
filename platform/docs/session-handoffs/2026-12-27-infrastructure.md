# Infrastructure and security: state and owner decisions, 27 December 2026

Nothing was deployed, provisioned, bought or approved in this work. No repository setting changed.

## Needs the owner

| Decision | Why it matters | Where |
|---|---|---|
| Who reviews independently | The security gate and #1271 cannot close without a named reviewer | [#1287](https://github.com/GenerativeFinance/gefi/issues/1287), [#1271](https://github.com/GenerativeFinance/gefi/issues/1271) |
| Permission to create the staging project in Google Cloud Frankfurt | The code can be reviewed now. Planning against a real account and creating anything cannot start | [#1283](https://github.com/GenerativeFinance/gefi/issues/1283) |
| A Cloudflare staging account | Storage and API parity is proven on local emulation only | [#1519](https://github.com/GenerativeFinance/gefi/issues/1519) |
| The security mailbox: its address, that it is monitored, and the reply time to promise | `security.txt` names no address until then | [#1282](https://github.com/GenerativeFinance/gefi/issues/1282) |
| Service journeys, deadlines, targets and who responds | Reports exist, but no target or alert channel does | [#1527](https://github.com/GenerativeFinance/gefi/issues/1527) |
| Which country is "home" | The answer of 24 December does not name it. Data location rules need it | [#1254](https://github.com/GenerativeFinance/gefi/issues/1254), [#1520](https://github.com/GenerativeFinance/gefi/issues/1520) |
| What a customer pays when a job is cancelled | A settlement records a cost, not a bill | [#1233](https://github.com/GenerativeFinance/gefi/issues/1233) |
| Tokens per plan, carry-over, expiry of credits, and what happens at the limit | None is set, so an institution gets no AI tokens | [#2231](https://github.com/GenerativeFinance/gefi/pull/2231) |
| Whether resource exhaustion and agent misuse need a row in the gate register | Both threats are written down without one | [#2234](https://github.com/GenerativeFinance/gefi/pull/2234) |
| Whether to offer the agent interface, and with which rights | It is off. An agent holds the rights of the person it acts for | [#2196](https://github.com/GenerativeFinance/gefi/pull/2196) |

## Needs counsel

Counsel has not reviewed the owner's answers on [#1254](https://github.com/GenerativeFinance/gefi/issues/1254),
[#1255](https://github.com/GenerativeFinance/gefi/issues/1255) and [#1257](https://github.com/GenerativeFinance/gefi/issues/1257). The view on
regulated activity is needed before the first paid user.

## Already decided

On 27 December: one admin may both request a compute quote and approve its cap
([#2192](https://github.com/GenerativeFinance/gefi/pull/2192)). On 24 December:

- Request limits: 60 changes a minute per person and 300 per institution (#1524).
- Research and technology provider only: no advice, execution, custody or money movement (#1254).
- Fixed-fee pilots invoiced outside the platform, private prices, and Stripe in test mode only (#1255). No price is set.

## Work in this session

| Pull request | What it does |
|---|---|
| [#2191](https://github.com/GenerativeFinance/gefi/pull/2191) | Fetches the smoke test's database image from another registry when Docker Hub refuses |
| [#2192](https://github.com/GenerativeFinance/gefi/pull/2192) | Stores spending budgets and serves quotes, caps and costs |
| [#2196](https://github.com/GenerativeFinance/gefi/pull/2196) | Serves financial agents over the Model Context Protocol, off by default |
| [#2211](https://github.com/GenerativeFinance/gefi/pull/2211) | Writes a service report from the stored records with a read-only command |
| [#2217](https://github.com/GenerativeFinance/gefi/pull/2217) | Queues requests for one organisation before they take a database connection |
| [#2221](https://github.com/GenerativeFinance/gefi/pull/2221) | Reads the request body, and asks the proof verifier, without holding the organisation's lock |
| [#2226](https://github.com/GenerativeFinance/gefi/pull/2226) | Limits how long a request waits for a lock, a statement or an idle transaction, and answers `503` with a time to retry |
| [#2229](https://github.com/GenerativeFinance/gefi/pull/2229) | Joins #2217, #2221 and #2226 and tests them together under load, as the restricted role. Merging it lands all three |
| [#2231](https://github.com/GenerativeFinance/gefi/pull/2231) | Records monthly AI tokens, bought credits and usage history. No price and no payment |
| [#2233](https://github.com/GenerativeFinance/gefi/pull/2233) | Clears the high advisory in the archived app |
| [#2234](https://github.com/GenerativeFinance/gefi/pull/2234) | Lists the operator credentials that the inventory missed, and adds two threats |
| [#2273](https://github.com/GenerativeFinance/gefi/pull/2273) | Checks approval, data rights and the stored answer again when a funding gap request is repeated |
| [#2276](https://github.com/GenerativeFinance/gefi/pull/2276) | Shows monthly AI token use to administrators. Needs #2231 first |
| [#2282](https://github.com/GenerativeFinance/gefi/pull/2282) | Tests artifact reads and recoveries that overlap a cancellation, a withdrawn right or a lost lease |
| [#2295](https://github.com/GenerativeFinance/gefi/pull/2295) | Runs the job, spending, output, service report and recovery suites as the API's restricted database role |

All of these were merged locally onto `main` at `1d9fd970e` on 28 December without a conflict. The type checks passed, and so did the API,
web, load, route authorization and related PostgreSQL suites. #2154 was not part of that merge and conflicts with #2192, #2196 and #2211.

Work owned by other sessions: jobs, recovery and exit ([#2154](https://github.com/GenerativeFinance/gefi/pull/2154)), temporary and changed access
([#2186](https://github.com/GenerativeFinance/gefi/pull/2186), [#2187](https://github.com/GenerativeFinance/gefi/pull/2187)), and joining by
invitation ([#2143](https://github.com/GenerativeFinance/gefi/pull/2143)). The decisions on ingestion and private knowledge are in the
INT-01 to INT-05 record ([#2133](https://github.com/GenerativeFinance/gefi/pull/2133)).
