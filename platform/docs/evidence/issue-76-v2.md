# Session 01 verifier-v2 integration evidence

Tested implementation `c2c9149ee82a661b5dc008e8041140bc8de9ff1c`, consuming
Session 02 contract `e3a47a4b1d862352c3fe13f24efaf5a68d5f19fe` without editing its
schemas or v1 serialization. Base is the reconciled #71 stack (`f0ee808`).

All workspace typechecks passed. **288 actual unit/schema tests** and **110 actual
PostgreSQL tests** passed. Ten new database cases exercise independent private
broker authentication, actual public-byte/digest persistence, numeric-only receipt
scope, rebound responses, key changes during preparation/verification, key loss
after a retained pass, changed project/enrollment, revocation/expiry after reconnect,
foreign users, missing transport, response-size bounds and immutable records.
A sixth restored-state comparison retains proof bytes, pending admissions,
revocations and distinct observed/policy outcomes. Another acceptance test proves
that a structurally passed v2 numeric result cannot complete a private round; its
prior conservative disclosure charge remains spent.

V2 provider positives here are **structural fixtures with zero proof bytes**,
not native verification. They exercise the accepted v2 contract and controller
boundaries. Native Session 04 HTTP deployment remains the next live integration.

Separately, actual PR #218 source `aed4422` was checked out without service edits,
built locked with Rust 1.89.0 on Linux, and run at loopback port 18992. The actual
TypeScript client/live suite passed **19 tests** against that Rust process:
valid v1 calls remain false/503/internal_error; invalid versions return 422.
The first build with upstream's 1.85.1 profile failed the HTTP dependency lock's
MSRV requirements; installing 1.89.0 fixed that without changing dependencies.
This establishes real HTTP failure behavior, not genuine proof success.

The real merged #210 identity Worker is now composed with canonical PostgreSQL in
the parent stack, with GitHub HTTP mocked. #61's live identity gate remains open.
Session 03's new #65 exact-money core and Session 02's numerical schema extension
remain adapter inputs; no sample-input fallback or competing calculation engine
was introduced here.

[Types](issue-76-v2-types.txt) · [Unit/schema](issue-76-v2-unit.txt) ·
[PostgreSQL/restore](issue-76-v2-postgres.txt) · [Actual Rust HTTP](issue-76-live-218.txt)
· [Private seam](../verifier-v2-integration.md).

Refs #76/#75. Production private application verification, native v2 positive
transport and enforced sampler/accountant integration remain gates. No issue is
closed and no production deployment is claimed.
