# #89 reviewable delivery policy, not activated protection

The proposal in ci/delivery-policy.proposal.json preserves #209 security checks,
#211 service contracts and the active #69/#70 ownership boundaries. No ruleset,
branch protection, bypass grant or deployment setting has been changed.

Platform / Required is declared in the new workflow but has not been observed on
a real GitHub PR here. Activating it now would violate #89's prerequisite. The
candidate assessor has controlled passing/failing cases for current SHA, actual
check status/app, ambiguity, approvals, stale/self/later-rejected reviews, failed,
canceled, skipped, neutral, pending and missing checks. These are local fixtures,
not a claim that main rejects a real failing PR. The reviewer roster is unknown;
one proposed independent approval must not be activated until a normal valid PR
can demonstrably land. Never weaken existing controls to accommodate this draft.

Activation requires authenticated read of current rulesets, main protection and
bypasses, exact observed check names/app identities, captured rollback state,
reviewed policy, controlled valid/invalid PR checks and post-change readback.
GitHub publishing/configuration access remains unavailable in this session, so
these are explicit blockers. Emergency changes require a named authorized owner,
incident reason, time boundary, audit trail, follow-up and restoration/readback.

# #93 release prerequisites

Do not activate a release/deploy path until #59 durable storage, #67 observed CI,
#60 maintained dependency disposition, #69 approved runtime configuration,
#83 financial validation and #92 recovery/monitoring are accepted. #69/#70 work
must be integrated by their owners, not overwritten here. PR #216's reported
native prototype is not complete genuine-verifier acceptance or restore evidence.

Required exact-candidate package: source SHA, built artifact/configuration digests,
runtime/toolchain identities, signed/otherwise authenticated release manifest,
mandatory experiment results for those exact bytes, advisory dispositions,
trusted statement/key-context proof receipts where required, migration/restore
results, prior accepted rollback target and audit continuity. Publication, deployed
service state and financial-use approval remain separate records. Smoke checks
must expose actual release identity and reject memory/demo/stub fallbacks.

The existing release-readiness runner intentionally exits 1 with blockers. No
production activation, restore success, rollback success, CI URL or release
approval is inferred from local tests. A failed-rollout/recovery test and actual
environment smoke observations are still required from the owning workstreams.
