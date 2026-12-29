# Pilot readiness

Work item [#2329](https://github.com/GenerativeFinance/gefi/issues/2329). `scripts/pilot_readiness.py` says which commercial actions of the first pilot are still held, and whose decision each one waits for. It works offline and approves nothing.

```bash
# From platform/, with the Python environment of ci/requirements.lock.
python3 scripts/pilot_readiness.py --as-of 2026-12-28 --checklist /tmp/pilot-checklist.md
python3 scripts/pilot_readiness.py --as-of 2026-12-28 --record /private/pilot-record.json
python3 scripts/pilot_readiness.py --claims
```

Without a record, nothing is decided and all seven actions are held.

## The parts

| File | What it holds |
|---|---|
| [`pilot-readiness-plan.json`](../commercial/pilot-readiness-plan.json) | Which decisions each action needs, who makes them, and the rows of the [decision register](../architecture/decisions.md) they come from. It holds no answer |
| [`pilot-readiness.schema.json`](../commercial/pilot-readiness.schema.json) | The form of a record. It has no field for a name, address, price, tax detail or legal advice |
| A record | What the owner and counsel decided about one pilot. **Keep it in the private store, not in this repository.** Private items are references such as `private:E-001` |

The seven actions are decided one by one: internal rehearsal, partner demonstration, sending a proposal, signing, accepting an off-platform payment, accepting real financial data, and production. An approval names the actions it covers. A signed pilot does not admit data.

## When an approval counts

- It is the latest revision by that reviewer that covers the action. A refusal without a scope covers every action.
- Its dates include today. The last day is not included.
- What the reviewer saw (`terms`) still equals the terms of the record. If the region, the pilot terms or the fee change, the approvals that depend on them stop counting.
- For counsel: the decision register no longer says that the review is outstanding. Update the register first.
- For the security gate: a file in [`gate-reviews`](../security/gate-reviews/README.md) starts with `decision: go`. The record alone is not enough.
- The class of data fits the action. Fictional figures never open an action for real data.

If nothing is missing, the state is `all_decisions_recorded`, and `authorizes` is still `false`. A person acts, not the tool.

## Public claims

`--claims` reads the pricing, privacy, legal and contact pages and the partner documents. It exits with 1 when a sentence conflicts with a recorded decision: a trial, a public price, creator rewards, an open marketplace, payment on the site, advice or trading, a certification, or a review by counsel. `outdated` marks a sentence that treats a decided point as open; it does not fail. The check compares phrases, so a person still reads new text.

## Marketplace

The owner decided that it stays closed for 12 months and did not give a start date. Until `marketplace_hold_start` holds the owner's date, no end is computed. After that date the marketplace is still closed until the owner decides.
