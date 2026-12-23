# Aggregation boundary and research fixture (#78)

## Current profile map

The historical sections below retain their original pins and execution scope.
The merged [packet transport pilot](packet-transport/README.md) from #505 now
adds a distinct research profile at upstream `301d56cb`: actual upstream Packet
frames between isolated Linux roles, with TLS-channel confidentiality. Its
169-byte `SealedPacket` remains an unencrypted stand-in, not approved private
packet protection. The numeric verifier stays on `1a8192fb`; the older public
transport component does not silently adopt this separate pin.

[CURRENT-HANDOFF.md](CURRENT-HANDOFF.md) maps the available profiles, fresh
bounded checks, earlier Linux evidence and exact remaining #78/#79 criteria.
Independent hosts are not required by #79, which explicitly permits separate
processes or environments. The explicit [HPKE candidate](packet-transport/V2-CANDIDATE.md) now exercises
upstream115-byte encrypted frames and successful coordinator recovery at a
separate unmerged pin. Packet/key review, approved profile promotion and actual
owner application-release/exposure composition remain concrete gaps.

The Rust HTTP boundary no longer computes XOR/hash-shaped aggregation success.
`POST /v1/secagg/mask` returns HTTP 410, `participant_local_masking_required`,
without extracting a JSON body or processing raw updates/seeds. Participants
must keep witness preparation and secret material inside their authorized
boundary; there is no replacement central masking endpoint.

The legacy `/v1/secagg/aggregate` payload is bounded before any acceptance:
64 KiB body, 1–64 entries, 1–4096 bytes per entry, exact hex decoding, matching
byte dimensions, positive bounded minimum cohort, bounded round identifier and
64 lowercase hex model identifier. Malformed JSON, unknown fields, empty, odd,
invalid, oversized or mismatched encodings return 422. Requests exceeding the
body limit return 413 with `payload_too_large`. Invalid entries are never
discarded and counted. Even structurally valid bytes return 503,
`authorized_numerical_aggregation_unavailable`: bytes alone supply neither an
approved numerical encoding nor participant authorization and proof. Every
response has `ok:false`, zero **accepted** cohort and no aggregate commitment.
Liveness `/health` does not imply backend readiness.

This is deliberately an unavailable production path. It does not implement
credential checking, verified numerical aggregation or atomic acceptance. The
old aggregate failure envelope is retained; no alternate common contract or
canonical statement serializer is added. Session 01 owns enrolled roster,
accepted contributions and durable transactions. Session 02 owns common wire
contracts. #78 remains open for those integrations.

## Selected research candidate

FZKML source `1a8192fb1552ae4e124ef305841e81f540079d43`,
`crates/fzkml-core/src/aggregation/{roles,crypto,durable,demo}.rs` and
`specs/aggregation-v1.json` define the **research candidate**, not an approved
GeFi network protocol. Upstream is Apache-2.0; no source is vendored here.
It uses three ordered scalar clients and three recipients, degree-one Shamir
sharing with Pedersen commitments and two verified release shares. A real
Groth16 BN254 proof binds each client's rounded local SGD transition and output
commitment to the research context. Bounds: one feature/sample/SGD step,
scale 16, inputs in [-32,32], output in [-80,80], no bias/momentum/residual state.
The synthetic independent reference gives updates [10,10,6], weights [1,2,1],
weighted sum 36, denominator 4 and released model 9 (ties-to-even rounding).

The API separates client witness preparation, recipient shares and coordinator
public artifacts. All three availability receipts are required before freeze;
two recipient shares suffice afterwards. The threat assumption is at most one
colluding recipient with an honest-but-curious coordinator, conditioned on the
released clean aggregate. The coordinator learns that aggregate; there is no DP
or personhood guarantee. Private authenticated delivery, trusted issuer and
non-rollbackable authority/storage are assumptions. Fresh local random setup,
the custom Pedersen generator map and composition await independent review;
no production or 128-bit security claim is made.

`research/run_fixture.py` invokes the pinned upstream **fixed public synthetic
fixture**, compares it with an independent `Fraction` reference, and records the
binary/report digests, actual phase times, logical application bytes and waited
child peak RSS. It never accepts witness input or puts an upstream envelope on
a GeFi service boundary. All roles share one native process. The measured
logical bytes exclude TLS, key/context distribution, retries and storage;
network bytes are unknown, not zero. This is not the separated-process pilot
required by #79 and upstream's SQLite is not GeFi's accepted-state transaction.

A mismatch names every differing field with its expected and observed value.
The opt-in `genuine` CI tier builds the binary at the same pin and counts this
single-process fixture through `ci/aggregate_fixture_gate.py`; a missing
binary or a mismatch fails that tier.

Build a clean exact upstream checkout first, with its pinned Rust 1.85.1:

```sh
cargo +1.85.1 build --release --locked -p fzkml-core --bin fzkml-aggregate-demo
```

Then from GeFi, with Python 3.11 (stdlib only for the fixture runner):

```sh
python3 platform/services/secure-aggregation/research/run_fixture.py --upstream /path/to/clean/fzkml --output /private/path/new-fixture
cargo +1.100.1 test --locked --manifest-path platform/services/secure-aggregation/Cargo.toml
cargo +1.100.1 clippy --locked --manifest-path platform/services/secure-aggregation/Cargo.toml --all-targets -- -D warnings
python3 -m unittest discover -s platform/services/fl-coordinator -p 'test_*.py' -v
```

The last command needs NumPy; the executed run used the isolated #64 environment
with Python 3.11.14/NumPy 2.2.6. No Flower/torch/Opacus installation is required.
Four Rust HTTP test methods and four Python boundary methods passed. The HTTP
suite includes mixed valid/invalid entries, empty, dimension mismatch, excessive
counts, oversized body/vector, numeric/unknown fields and malformed JSON.

The Python coordinator/client/Flower scaffolds require explicit `--simulation`
or `simulation=True`, use only public synthetic fixtures, and report no proof,
private aggregation or DP success. The fabricated epsilon/accountant label and
masked-byte claim are removed. The legacy research benchmark also requires `--simulation`; it remains
executable as a public fixture and cannot run as a production path.
An installed Flower package does not establish network isolation. Genuine native
proof artifacts remain in PR #216; context/replay upstream tests are tracked
separately under #80.

## Isolated transport follow-up

[PR236](https://github.com/GenerativeFinance/gefi/pull/236) exercises actual separate
roles over mutual TLS1.3 with public artifact bytes. It does not serialize private
Packet/key material or establish a protected aggregation deployment. The native
codec and durable owner release integration remain explicit #79 blockers.
