# Live verifier v2 and PostgreSQL broker evidence (#76)

The live suite passed all seven checks with zero skips. The TypeScript suite
was run at `1a3537b1b274a10ca10d03fa91b5c769a1a817eb` against a separately built,
clean Session 04 checkout at `ea761a6183b77dd0c0512994ae5e3e2330c71d8c (PR #231)`. The
locked release build used Rust 1.100.1 and FZKML
`1a8192fb1552ae4e124ef305841e81f540079d43`. The executable SHA-256 was
`7c63654778f1820a50b8c65fdef702fd6d5c4ea98dc703f1aeaf3caddad1e419`.
The fixture ran on Node 24.22.3, pnpm 10.33.3 and PostgreSQL 17.12.
[Vitest transcript](issue-76-v2-native-postgres.txt).

The API client used real loopback HTTP to request the resident key, obtain a
128-byte Groth16 proof and verify it. The Rust process used independent HTTP
to the real Hono broker, which loaded the admission from PostgreSQL. The suite
checked exact proof, statement and context digests, a single persisted successful
receipt across a repository reconnect, and a round that remained `enrolling`
without an accepted application proof. It checked credential separation,
artifact/context mismatches, a native `proof_rejected` persisted after a
controlled fixture bound the proof to a different output, revocation, deadline,
broker outage/recovery and native restart/key loss. The test identity and model
context resolver used synthetic fixtures.

An earlier run expected 422 `key_mismatch` after restart. The pinned service
intentionally uses 503 `key_context_unavailable` when the process-local key ID
has changed. The final run asserts that response from both sides and verifies
that the prior successful and newly blocked receipts coexist.

The verified relation is `numeric_statement_only`, with
`applicationBinding:not_proven`. This evidence covers loopback research mode
with a disposable PostgreSQL database. Production transport, persistent key
management and private application acceptance remain separate gates.

See the [live runner instructions](../verifier-v2-integration.md#live-postgresql-conformance).

## Signed contribution boundary (#75 / #80)

The expanded suite passed all eight checks with zero skips at `9082aaf494d0546157e61522ab372c967d4de853`.
It used the same locked PR #231 Rust executable and PostgreSQL 17.12 fixture
as above. [Expanded transcript](issue-76-v2-native-contribution.txt).

The new case obtains and verifies an actual native proof, then uses the same
round and proof digest in the signed contribution fixture. The existing
validator accepts the correctly signed metadata in a read-only control. After
flipping one bit in the Ed25519 signature, the test sends the contribution over
loopback HTTP to the existing signed update route. The route returns 403
`invalid_contribution`. The API then successfully verifies the same numeric
proof again. PostgreSQL retains one `numeric_statement_only` receipt with
`applicationBinding:not_proven`. The round remains `enrolling`, without a
client update, update commitment, round acceptance operation or `proof_artifact`.
The shared digest correlates the fixture inputs across the two boundaries.

## PR #231 numeric inputs and owner failure classification

The live runner passed 10 checks with zero skips at API source
`2f0d017a191a22c4a9ca6ea9613a012d098706c9` and native PR #231 source
`fde18d3af6104908b679e84e83a5e03d26f21662`. The locked Rust 1.100.1 release
build retained executable SHA-256
`7c63654778f1820a50b8c65fdef702fd6d5c4ea98dc703f1aeaf3caddad1e419` because the
Rust source changes since the previous pin were confined to tests. The runner
used Node 24.22.3, pnpm 10.33.3 and PostgreSQL 17.12.
[Live transcript](issue-76-v2-pr231-owner-live.txt).

For separate controlled output, client count and weight mutations, the API
persisted `statement_mismatch` with the original statement digest. A separate
synthetic admission with a recomputed trusted digest reached the native
verifier and persisted `proof_rejected`. The real numeric proof still passed
in the signed-contribution control, while the bad signature remained rejected
without a contribution, round acceptance or proof artifact. Session 04's
direct HTTP input, timeout and capacity measurements are recorded separately.
[Native capacity evidence](https://github.com/GenerativeFinance/gefi/tree/fde18d3af6104908b679e84e83a5e03d26f21662/platform/services/zk-verifier/evidence/http-input-capacity).

The persistence regression cases also exercised stale passing receipts,
non-2xx error responses bound to a different request and a project-context
change during verification. A fresh rejection remains the current result while
the previous pass remains in history. When application context changes before
commit, PostgreSQL stores `context_mismatch` with the observed numeric pass
in a separate field. API and DB typechecks passed. `test-persistence.sh`
passed 113 checks across its primary and restore phases.
[Persistence transcript](issue-76-v2-owner-persistence-classifications.txt).

## Canonical runtime composition

The locally built Session 04 Rust service at `fde18d3af6104908b679e84e83a5e03d26f21662`
passed 11 required live checks with PostgreSQL 17.12 and the broker composed by
the canonical TypeScript runtime. The owner source and binary SHA are in
[the command transcript](issue-76-v2-canonical-runtime.txt). Current membership
is checked before native key or proof calls, and the immutable expected
application context is checked again before the admission commits. Revoked
membership generated zero outbound calls in the live fixture. Valid native
evidence retains `numeric_statement_only` and `applicationBinding:not_proven`.
A bad contribution signature still produced no accepted contribution or proof artifact.

The deployment runtime still requires an approved project/model context resolver,
service transport and credential provisioning. The live fixture composes those
interfaces explicitly. No public proof-admission endpoint is registered.
