# GeFi service contracts v1

`v1/service.schema.json` is the published JSON Schema (Draft 7); `v1/openapi.json`
publishes the verifier's HTTP interface (OpenAPI 3.1). The wire version is exactly
`gefi.contracts.v1`. This is a new service contract: deploy the API client and Rust
verifier together. Unversioned and snake_case wire payloads are rejected.

## Scope and adapters

The contract covers client-update and aggregation verification requests/results,
service errors, proof manifests, experiment evidence, integer encodings, and the
bounded `fzknum-1.0.0` public statement. It does not replace every legacy product
schema or define financial model calculations (see #65), participant authentication
(#63), genuine proof verification (#75), or complete experiment governance (#73).

- TypeScript: `packages/schemas/src/service-contracts.ts` exports Zod validators
  and inferred types through `@gefi/schemas`. Requests are validated before fetch;
  untrusted success and error JSON is validated before use. Unknown fields,
  versions/provers, a mismatched proof URI, non-JSON, timeouts and transport errors
  cannot return a successful verification result.
- Python: `services/contracts/gefi_contracts` validates against the same JSON
  Schema with `jsonschema`. The existing prover CLI emits validated camelCase
  manifests, labels its output `deterministic_stub`, and requires a model hash for
  aggregation. Install `services/zk-prover/requirements.txt` before using it.
- Rust: `packages/service-contracts` embeds the schema, validates JSON, then
  deserializes the verifier DTOs with explicit camelCase serde names. The verifier
  returns a versioned `ServiceError` with HTTP 422 for invalid JSON, missing/unknown
  fields or unsupported versions. DTOs must be constructed through validation;
  serde alone does not establish the schema's bounds or version checks.

The TypeScript adapters are conformance-tested against the JSON Schema fixtures;
Python and Rust use the schema directly. Each runtime consumes the exact same
positive and negative fixtures and round-trips accepted JSON. These are structural
validators: a manifest or `status: passed` is not evidence that a proof or experiment
was actually executed. An optional statement does not establish that its digest is
bound to a proof. Downstream verification must enforce that relation.

## Wire rules

All objects reject unknown properties. Required fields must be present. Optional
fields are omitted; `null` is never a substitute. Version and enum matches are
case-sensitive and closed. No field coercion, defaults, field aliases or silent
unknown-field stripping are allowed at the service boundary.

| Value | Encoding and bounds |
| --- | --- |
| `Int64` | Canonical decimal string, -9223372036854775808 through 9223372036854775807 |
| `Uint64` / manifest `sequence` | Canonical decimal string, 0 through 18446744073709551615 |
| Wide integer strings | ASCII digits, optional minus for signed values; no plus, leading zeros, negative zero, whitespace, fractional/exponent notation or JSON numbers |
| Cohort sizes | Mathematical JSON integers, 1 through 4294967295; `3.0` and `3` have the same meaning, booleans do not |
| FZKML public `weight`, `x`, `y` | Signed decimal strings in [-32,32], at scale 16 |
| FZKML public `output` | Signed decimal string in [-80,80] |
| FZKML client counts | JSON integers 1..4; exactly three clients, in declared order |
| Hashes / source revisions | Exactly 64 / 40 lowercase ASCII hexadecimal characters |
| Identifiers | 1..128 ASCII letters, digits, `_` or `-` |
| Artifact locators | At most 2048 ASCII characters; `https://`, `r2://` or `file:///` plus the schema's locator character set; not an authorization to fetch that locator |
| Detail, error message, reason | 1..512 printable ASCII characters; localized UI text is outside this machine envelope |

Wide integers must never be converted to JavaScript `Number`. Counts are bounded
below its exact-integer limit. On-wire JSON itself is not a canonical byte encoding;
property order and the lexical spelling of a mathematical JSON integer are irrelevant.

## Canonical public statement

The upstream reference is [FZKML fzknum-1.0.0](https://github.com/FZKML/fzkml/blob/1a8192fb1552ae4e124ef305841e81f540079d43/specs/NUMERIC-CONTRACT.md).
GeFi supports serialization of this one bounded relation. No general tensor, other
scale, field-element serialization or proof format is implied.

`canonicalStatementBytes` / `canonical_statement_bytes` emits exactly 92 bytes:

| Offset | Type | Value |
| --- | --- | --- |
| 0 | 8 ASCII bytes | `FZKNUM01` |
| 8 | u16 little-endian | features = 1 |
| 10 | u16 little-endian | clients = 3 |
| 12 | u32 little-endian | scale = 16 |
| 16 | i64 little-endian two's complement | common weight |
| 24 + 20i | i64 little-endian | client i x |
| 32 + 20i | i64 little-endian | client i y |
| 40 + 20i | u32 little-endian | client i count |
| 84 | i64 little-endian two's complement | output |

The first 84 bytes match the upstream input format; GeFi appends the declared output.
The GeFi statement digest is SHA-256 over the ASCII bytes `gefi/statement/v1`, a
single zero byte, and those 92 bytes. This is a GeFi statement digest, not the upstream
numeric-contract digest or a proof's field-domain input. `golden.json` holds two
serialization vectors and expected digests; the second is a bounds serialization
case, not a successful arithmetic execution. Schema validation checks syntax and
bounds, not that the declared output satisfies the arithmetic relation.

`roundEvenI64` / `round_even_i64` accepts canonical decimal strings for an i128
numerator and a denominator in 1..i64::MAX. It uses Euclidean division, increments
the floor quotient when above half or exactly half with an odd quotient, then
checks the i64 result. It rejects overflow rather than clipping, saturating or
wrapping. Examples: RNE(-6/4)=-2, RNE(-2/4)=0, RNE(6/4)=2. A real scaled value
uses RNE(16*n/d) at the declared quantization boundary; operations must not move
rounding across other arithmetic boundaries. Exact binary-float/tensor export and
full FZKML circuit support remain the responsibility of the FZKML adapter (#74).

`quantizeFzknum` / `quantize_fzknum` additionally exports an exact rational to
scale 16. Its numerator is an i64 decimal string, its denominator is in
1..i64::MAX, and the real input must be in [-2,2] **before** rounding. The golden
vectors include ±1/32, ±3/32 ties, ±2 bounds, and ±65/32 rejected even though
rounding could put those out-of-range reals back within integer bounds.

The Python prover's existing `gefi/v0/` metadata hash remains a **legacy simulation**
and is not this canonical statement digest. Neither the Rust nor local TypeScript
stub verifies a cryptographic proof: both now use the same explicitly named
simulation rules, instead of Rust reporting `ezkl` merely because a URI contains
that substring. Genuine fail-closed proof verification is tracked in #75.

## Reproduce

From `platform/`, using the pnpm version pinned in `package.json`:

```sh
pnpm install --frozen-lockfile
pnpm --filter @gefi/schemas typecheck
pnpm --filter @gefi/api typecheck
pnpm --filter @gefi/schemas test
pnpm --filter @gefi/api test
python -m pip install -r services/contracts/requirements.txt
PYTHONPATH=services/contracts python -m unittest discover -s services/contracts/tests -v
cargo test --locked --manifest-path packages/service-contracts/Cargo.toml -- --nocapture
cargo test --locked --manifest-path services/zk-verifier/Cargo.toml
cargo run --locked --manifest-path services/zk-verifier/Cargo.toml
# Separate terminal, with the service running:
TEST_ZK_VERIFIER_URL=http://127.0.0.1:8092 pnpm --filter @gefi/api exec vitest run src/zk-verifier.integration.test.ts
```

`.github/workflows/service-contracts.yml` executes these checks and the live
TypeScript-to-Rust HTTP test on pull requests. The live test is intentionally skipped
by the ordinary API suite when `TEST_ZK_VERIFIER_URL` is absent; the dedicated CI step
sets it explicitly. Semantic changes require a new wire version and new vectors;
updating fixtures alone is not a compatibility strategy.
