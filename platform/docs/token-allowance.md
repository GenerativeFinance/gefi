# Monthly AI tokens, bought credits and usage history

**Status:** a tested record with invented numbers. It holds no price and charges nobody. No model provider is approved or connected
([#1257](https://github.com/GenerativeFinance/gefi/issues/1257)), so nothing uses tokens yet, and an organisation without an allowance gets none.

| Step | Rule |
|---|---|
| Reserve | Before a model is called, for the most that the call may use. The same operation begins once |
| Order | This month's allowance first, then the bought credit that expires first |
| Settle | The tokens that the provider reported. What was held and not used becomes free. Use beyond the hold is counted and shown |
| No report | A call that failed or reported nothing keeps its tokens held and is listed as unsettled, because nobody knows what it used |
| Release | Only when the provider was never called |
| Month | Calendar month, UTC. A past month never changes, and unused tokens end with it |

The record is the organisation's audit chain, so no table was added. Use it through `metered()` in `apps/api/src/token-allowance.ts`, which
reserves, calls once and settles.

## Who can do what

| Action | Who | How |
|---|---|---|
| Set the allowance, add or take back a credit | GeFi's operator | `apps/api/src/token-allowance-cli.ts` |
| Read usage by member, project and model | Owner, admin | `GET /v1/usage/tokens?month=YYYY-MM` |
| Reserve tokens | A member with access to the project | Inside the API only. There is no route |

No route changes an allowance or a credit, so an institution cannot raise its own.

## Needs the owner

The recorded answers are private prices, no trials, and a fixed fee invoiced outside the platform
([#1255](https://github.com/GenerativeFinance/gefi/issues/1255)). These points are not in them. The right column is what the code does today:

| Question | Today |
|---|---|
| Tokens per month for each plan | None set |
| Do unused monthly tokens carry over? | No |
| Do bought credits expire? | Only if the operator gives a date |
| Can credits be used without a monthly allowance? | Only once an allowance is set. It may be 0 |
| What happens to unsettled tokens after some time? | They stay held until the operator settles them |
| Do input and output tokens count the same? | Yes |
| What happens at the limit? | New calls are refused. Nothing is billed for more |

## Not done

- A Stripe subscription does not set an allowance, and buying credits online does not exist.
- No page shows this yet.
- The operator command cannot settle an unsettled operation yet.
