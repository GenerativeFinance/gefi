# GeFi threat model (moved)

The maintained threat model is [`platform/docs/threat-model.md`](../../docs/threat-model.md).

This folder held a copy of that document from the first platform commit
(`f19124d7`, 10 September 2026). The copy was never updated and nothing linked
to it. Its "Public claim language" stated a tracked (ε,δ)-differential privacy
guarantee and secure-aggregation protection of individual updates. Neither is
established today (#64). The duplicate was replaced with this pointer so the
two cannot drift again.

The current public claim is the one the API serves as `privacyClaim`, also
exported as `PUBLIC_PRIVACY_CLAIM` from `@gefi/schemas`:

> Ordinary private aggregation, enforced differential privacy and full-workload
> proof assurance are unavailable. Explicit reference/demo outputs do not
> establish those guarantees.
