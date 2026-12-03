# Session 01 canonical billing returned evidence

Tested implementation: `034e5bab6e5377b9a9ff599bfe66a6447530580a`.
Base: `161d010563a9967147f1600a5b614166965fc312` (#83).

API/dependency types passed; **204 actual unit/schema tests passed**;
**93 actual PostgreSQL tests passed**, including 19 billing cases and five
restored-state comparisons. All 9 ordered migration hashes are retained.

The billing fixture executes real local HTTP/PostgreSQL and HMAC verification.
It calls the existing Cloudflare signature primitive and verifies interoperability
with the canonical Node adapter. Cases cover price/tier/amount/model substitution,
server catalog selection, original receipt reuse and conflicting keys, two
repositories, lost acknowledgements, three injected worker-loss boundaries,
invalid/expired signatures, signed success flags without provider evidence,
concurrent duplicate events, event rebinding, wrong/cheaper price, underpaid
invoice, past-due/canceled/older/contradictory states, license expiry, full refund,
usage/payout/invoice totals, over-refund, refund-before-invoice reconciliation,
tenant/role denial, unknown outcomes after reconnect, missing provider and
membership removal between external creation and completion. SQL rejects a paid
subscription without an accepted receipt and protects original checkout, accepted
events and immutable money history. Catalog mutation through request repositories
is denied. Restore retains exact blocked/accepted events, uncertain operations,
money and license state after PostgreSQL restart.

All provider outcomes are **synthetic fixtures**, retained in an in-process map.
No provider network, sandbox/live charge, production webhook, customer provisioning,
legacy migration or deployment ran. The default configuration returns 503 and
never substitutes a successful stub payment. No financial engine, frontend,
crypto service, shared run/result contract or legacy Cloudflare handler was edited.

Initial failures were fixture mistakes: product assertions counted earlier,
unrelated licenses in the same tenant; they now filter the selected product. A
raw SQL negative test needed an ISO timestamp so it could reach PostgreSQL's
constraint instead of failing in the client parameter encoder. Final checks pass
with the security/conservation assertions intact.

[Types](issue-71-types.txt) · [Full suite](issue-71-unit.txt) ·
[PostgreSQL/recovery/restore](issue-71-postgres.txt) ·
[Boundary and integration requirements](../billing-integrity.md).

Refs #71. Provider bridge, durable revision semantics, server catalog and one-ledger
cutover remain gates; this slice does not close the legacy billing issue.
