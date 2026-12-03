# Session 05: metadata, readiness and scoped evidence

Base #227: `f7c153d85b4cc26a03df12737e556e6a07aa8dc3`.
Tested implementation: `b5d7129f2a74e50eb6cebf40eb3e3e5c93aa2b95`.
Node24.22.3 / pnpm10.33.3 / macOS arm64 / installed Chrome headless.

Frozen install, 20 actual web tests, lint, typecheck and production build passed.
Three browser journeys at 1440/1024/390 passed: blank metadata validation/focus,
valid unregistered draft, deduplication, exact version navigation with local drafts
retained, metadata-compatible versus blocked execution, unsupported proof policy,
Harbor dropout/quorum, malformed/mismatched/matching-but-unverifiable envelopes,
and explicit missing-local-version recovery after a full navigation/reset.

The existing three financial browser journeys and all 66 shell route×viewport
checks/eight interaction checks also passed; no page errors. A regression exposed
native GET forms resetting browser memory; use Next's installed supported Form
primitive for version/filter navigation instead. Registry applied query is explicit,
active typing is preserved during navigation, and the browser check waits for the
new result rather than asserting the prior screen during the transition.

Pure tests verify temporal/schema/lineage validation, immutable pending metadata,
rights/freshness/currency rejection, unavailable execution despite compatible
metadata, malformed/oversized/mismatched envelopes and rejection of a pasted
verified flag. Structural inspection never authenticates or verifies an artifact.

The four legacy participants are not actually ready: only DS-0102 passes this
prototype metadata profile. DS-0108 is stale and training rights are unconfirmed;
DS-0111 has missing target/currency/purpose mismatches; DS-0115 lacks consent and
is offline. Quorum three therefore remains blocked. The prior FR-118 progress
mock is a labelled collapsed reference, not a successfully executed federation.

No records were uploaded, connector contacted, grant approved, federation started,
privacy mechanism executed or verifier invoked. Auth, #85 immutable dataset APIs,
#63 participant enrollment, #74/#75 contextual proof support and #76 acceptance
remain backend integration requirements. Real evidence retrieval, revocation,
version history, uploads and provider accounting remain unavailable. Actual
screen-reader/text-zoom verification remains outstanding. The plugin static audit
runner remains unavailable as recorded in the preceding slice; project-owned
checks and browser tests completed.
