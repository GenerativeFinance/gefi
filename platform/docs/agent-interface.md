# Interface for financial agents (MCP)

**Status:** tested against PostgreSQL with the official protocol client and invented institutions. **It is off.** An operator turns it on with
`GEFI_AGENT_INTERFACE=enabled`. No deployment sets this, and whether to offer it to customers is an owner decision.

`POST /v1/mcp` serves the Model Context Protocol, revision 2026-07-28, and older clients from the same tool list. It uses the official
`@modelcontextprotocol/server` package.

## What an agent can do

An agent acts as the signed-in person and never as itself. Each tool call goes back through the API route that the web app uses, with the
person's own credentials. That route checks identity, session, role, project permission, request limit and idempotency, and it writes its
usual audit event. The interface adds no permission and reads no stored data itself.

| Tools | Effect |
|---|---|
| `list_projects`, `list_models`, `list_project_models`, `get_model_contract`, `get_run`, `list_jobs`, `list_cash_contexts`, `list_cash_runs`, `get_cash_run`, `explain_first_shortfall`, `get_proposed_change` | Read only |
| `run_model`, `project_cash` | Run an active model and store the result |
| `propose_model`, `propose_assumption` | Store a proposal with the source `mcp`. Nothing changes until another person approves it |

**No tool approves, applies, reviews, publishes, spends, or changes access.** Add a tool in `AGENT_TOOLS` (`apps/api/src/agent-routes.ts`),
and give it one existing route.

## Limits

- One request holds one message of at most 512 KiB. Batches, streams and subscriptions are refused. A result over 1 MiB is refused.
- Every message counts once against the person's request limit. A run or a proposal counts a second time, on its own route.
- Access ends with the session, the membership or the project grant. The next call is refused.
- A browser page on another site is refused by its `Origin`.
- Text inside a result can come from a customer's file. The server tells the agent that it is data, but the agent may still follow it.
  This is why a proposal needs a second person.

## Receipts

Each tool call leaves one receipt, an audit event of kind `agent.tool.called` with the subject type `tool_call`. Only the person who made
the call sees it in `GET /v1/audit`; an owner does not. The receipt names the tool, whether it reads or changes, the route, its HTTP status,
and two SHA-256 digests: one of the tool input as JSON and one of the result text. **It keeps no input or result.** The agent receives the
same receipt, with its audit id, in the result's `_meta["gefi/receipt"]`.

`GET /v1/agent/receipts` returns the caller's own receipts, newest first, at most 100, with `truncated` when older ones exist. Any member
may call it, and it returns no one else's. **Administration → Activity** lists them under "Your agent activity".

If the receipt cannot be stored, the agent gets `agent_receipt_unavailable` and no result. A change has by then already run on its own
route and left that route's audit event. Sending the same idempotency key again returns it with a receipt and changes nothing more.

## Daily budget

Apart from the person's request limit, agents may make at most **500 tool calls and 20 changes a day for each person** (`DEFAULT_AGENT_BUDGET`, provisional
until an operator sets limits from observed use). A change also counts as a call. The day is the UTC day. The count comes from the person's stored
receipts, so it holds across restarts and processes.

The check runs before the route. A call over budget gets `agent_budget_exhausted` with the limits, the counts and `resetsAt`, runs nothing and
leaves no receipt. If the count cannot be read, the answer is `agent_budget_unavailable` and nothing runs. Calls that arrive at the same moment can
each pass the check, so the limit can be passed by the number of calls in flight. `GET /v1/agent/receipts` and the screen show today's use.

## Not done

- Credentials for an agent alone, with fewer rights than the person. Today it holds all the rights that the tools above can use.
- Sign-in discovery. The client must be given the person's token and, for a Google sign-in, the session id in `X-GeFi-Session`.
- Paging past the newest 100 receipts.
