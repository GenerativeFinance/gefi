# Genuine research regressions (#80)

The required local gate executes the real native adapter tests, with no native
skip. With the pinned wheel it passed **16 methods**; without the wheel in a
second Python 3.11.14 environment it exited 1 and reported
`pinned FZKML native wheel unavailable`. The four backend-independent capability
methods still passed in that negative run; both genuine test classes failed
setup. That negative run is deliberately retained as **failed**, not converted
into successful proof evidence.

```sh
python platform/services/zk-prover/fzkml/required_native_gate.py --output /private/path/new-result
```

Use the freshly built pinned native wheel and upstream Python 3.11.14 profile
from README.md. The POSIX runner enforces 300 seconds wall/CPU and a 16 MiB
per-file child log bound, requires at least 16 methods and the genuine positive
case, and rejects skipped/expected-failure outcomes. It does not impose a memory
limit or prove a service-level resource guarantee. The one-million-byte proof
negative establishes early length rejection before native cryptographic work;
its forbidden-call mock is never used to produce a passing verification result.
Session 02 owns CI wiring; this command is its handoff, not a new parallel CI.

## What the executed cases establish

| Boundary | Actual executed checks | Limit |
|---|---|---|
| GeFi public numeric adapter | Real positive; forged/flipped/invalid/oversized proof bytes; wrong output; wrong independently expected parent weight, input, ordered client batch or count, even with caller-recomputed statement hash; foreign real key/session; changed parameter ID; native result relation-version substitution | Exact public scalar relation only; application identity/roster/policy is not proved |
| Unsupported application context | Tenant, round, roster-root, policy and parent-state fields rejected before setup by existing shared contract | This is unsupported-capability rejection, **not** a successful tenant authorization or stale-policy test |
| GeFi key lifecycle/replay boundary | Restart without ephemeral key unavailable; repeated valid crypto verification succeeds | No GeFi replay admission/accepted-state guarantee |
| Pinned upstream protected relation | Real proofs, output-commitment substitution, valid-proof/wrong-delivered-share, session/parent mismatch, missing availability, equivocation, changed weights, duplicate/omitted contributions, invalid signatures/shares, insufficient/duplicate recipients | Upstream research roles/SQLite, not GeFi's network or database |
| Pinned upstream durability | Concurrent admission gives one winner; reopen preserves one release; stale/new-round evidence rejected; actual child-process exit after reservation and after release commit; lost-delivery retry returns the same release; conflicting disclosure and lost recipient storage rejected | Trusted non-rollbackable local authority; no distributed transport demonstrated |
| Pinned upstream identity/bounds | Reused entity credential, revocation, unavailable recipient, malformed points/scalars, out-of-range inputs, unsupported optimizer/encoding/state | Issuer-attested entity is not personhood; a state-ID mutation is not a policy proof |

The upstream suite was actually run at immutable source
`1a8192fb1552ae4e124ef305841e81f540079d43` with Rust 1.85.1:

```sh
cargo +1.85.1 test --release --locked -p fzkml-core --lib aggregation::tests:: -- --nocapture --test-threads=1
```

Seven methods passed in 174.69 seconds (one method is the crash-worker helper;
the crash test also spawned two children that deliberately exited 77 and 78).
The retained full transcript is the evidence. Tests are upstream code unchanged;
no new proof system, serialization, authority or persistence layer is introduced.
The GeFi public adapter and upstream private protected relation have distinct
statements/keys. Their results must not be combined into a production capability
that neither implements.

## Resources and remaining integration gate

PR #216 retains a genuine 128-byte proof, 92-byte existing canonical statement,
proof/statement digests, local key/parameter identifiers, exact build/wheel
provenance and actual local phase/RSS measurements. PR #219 retains the genuine
protected aggregation report, independent integer reference, binary/report IDs,
phase timing and logical application traffic (including delivery multiplicity).
Those reports describe one tiny scalar fixture per measurement. Private key
material is not retained; public key distribution size and network/TLS/retry
traffic are unmeasured, never represented as zero. Financial utility is not
inferred from proof validity or synthetic accuracy.

Production remains **blocked**: approved durable verification-key policy,
independently trusted tenant/round/roster/policy/parent context, cross-tenant
artifact access, GeFi atomic accepted-state/replay recovery, reviewed protected
protocol and authenticated confidential transport are not integrated by this PR.
Session 01 owns API/DB acceptance and artifact authorization; Session 02 owns the
named-backend/context wire contract and CI. The Rust HTTP boundary stays
unavailable in PR #218. Full #80 and the #79 pilot must remain open until their
integration tests actually run. The next eligible integration slice is to attach
the genuine backend to that approved context/key contract and run Session 01's
live API/transaction cases, not launch a synthetic pilot as if prerequisites passed.
