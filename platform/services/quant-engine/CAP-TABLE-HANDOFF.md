# GF-M34 numerical handoff — cap-table-1.0.0

Refs #147. `gefi_quant.cap_table.cap_table` replays a bounded pure simulation:
single common class, whole shares, no treasury stock. Issued equals outstanding
in this explicit policy. Opening options include vested and unvested shares;
known fully diluted shares = outstanding + all unexercised options + unallocated
pool. Every view names its denominator. Unresolved instrument IDs/kinds are
retained and prevent a complete fully diluted claim or a priced financing.
Preferred rights, warrants and convertible terms are not guessed.

All fixture fields are required; dates, currency, precision and minor-unit money
follow #65. Shares are canonical nonnegative int64 integer strings. There are at
most 1,000 positions, awards, events and unresolved instruments each. Events are
ordered from opening through as-of date. An exact duplicate ID/content is ignored
idempotently; reuse with different content fails. Inputs are never mutated, so
the simulation does not commit or replace an approved source register.

Transfers require sufficient sender shares. Grants consume the explicit pool.
Vesting cannot exceed unvested shares; exercise consumes vested awards, issues
common shares and records exact strike cash. Cancellation specifies both total
and vested shares and whether shares return to the pool. Splits scale every
share balance and inversely scale strikes; fractional shares or fractional minor
strikes block. These are declared arithmetic rules, not jurisdiction templates.

A priced round explicitly supplies pre-money, positive investment, added pool
shares and pre/post-money pool timing. The pricing basis includes all existing
common/options/unallocated pool. A pre-money top-up enters that pricing
denominator before calculating price; a post-money top-up enters afterwards.
New shares = investment / exact price. Fractional issuance blocks rather than
rounding away ownership. Post-money = pre-money + investment. The trace includes
exact price, issuance, pool timing and calculated share residuals per event.
The top-up is a declared share count, not an inferred target percentage.

Three hand-reconciled replay fixtures distinguish pre/post-money top-ups and a
grant/transfer/exercise/cancellation/split chain. Five collected methods verify
full ownership partitions, every event residual, duplicate replay, conflicts,+unvested exercises, oversold transfers, unresolved terms and immutable input.
`cap-table-observed.json` records full actual outputs, tested source and Python
environment; share/money tolerance is zero. The stack collects 38 methods.

This is partial numerical evidence. GF-M34 remains `not_run`, legal validity and
complete-workload assurance are unsupported, and access logging/authorized ledger
commit is not implemented here. Session 01 owns API/persistence, Session 02
registry/results and Session 05 presentation. Adapters must keep known-only
denominators distinct from complete ownership. #81/#73/#67 remain gates.
