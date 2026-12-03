# Numerical receipt status for catalogue consumers

The financial workflow retains `receipt-status-projection.json` beside its normal
summary and immutable study receipts. The projection uses the existing catalogue
definitions, manifest repository and authorized evidence export. It exposes public
receipt digests and sizes without raw output bytes, private identifiers or result
URIs. Its source revision identifies the exact checkout that produced it.

Use `models[].catalogueExperimentStatus` for the registered experiment state and
`studies[].status` for the corresponding partial numerical study. A study may
retain linked failed and inconclusive attempts alongside successful attempts.
`catalogueAvailability` and `declaredCapabilities` describe the registry entry. `unavailableCapabilities` identifies absent declared capabilities and their registry reason.
Consume Session 01's current authorized capability and governance records for
execution, approvals and access. This projection reports operational execution as
`not_assessed` and preserves study proof/privacy status as recorded.
