# Authenticated ingestion and replay protection (#1618)

Parent: #1595 (GEFI-INT-03). Contract: `gefi.ci-intel.ingest-envelope.v1`. Status: **sidecar, not wired**. Nothing in
`run.py`, `aggregate.py`, `.github/workflows/*` or the `Platform / Required` check calls this code, and no key exists.

`ingest_auth.py` is standard library only and runs on Python 3.11 or later.

## Where this sits

The isolation spec proposed in #1605/#1667 names `gefi-intel-collector` as the only producer to the
`gefi-intel-ingest` queue and `gefi-intel-indexer` as its only consumer, with D1 for metadata. This envelope is what
the collector would attach and the indexer would verify. The tests use those names as issuer and audience. If the
isolation spec changes them, only configuration changes.

```
collector (#1614) ── sign(fields, key) ──► envelope + payload ──► Verifier.verify(...) ──► queue processor (#1619)
                                                                  │
                                                                  └─ NonceStore (SQLite; D1 in deployment)
```

## Envelope

A JSON object with exactly these fields (unknown, missing or duplicate fields are refused):

| Field | Format |
|---|---|
| `contract` | `gefi.ci-intel.ingest-envelope.v1` |
| `key_id` | `[A-Za-z0-9][A-Za-z0-9._-]{0,63}` |
| `issuer`, `audience`, `project` | `[a-z0-9][a-z0-9.-]{0,62}` |
| `repository` | `owner/name` |
| `revision` | 40 lower-case hex |
| `run_id`, `issued_at`, `expires_at` | integer, 1 ≤ n < 2^53 (booleans and strings are refused) |
| `payload_digest` | `sha256:` and 64 lower-case hex |
| `nonce` | `[A-Za-z0-9_-]{22,64}` (at least 128 bits when random) |
| `signature` | 64 lower-case hex, HMAC-SHA256 |

The signature covers every other field, as `name=value\n` lines in the order of `SIGNED`. Every pattern is anchored
with `\Z` (not `$`), so no value can contain a newline or `=`, and the canonical form cannot be ambiguous. The whole
envelope is at most 4 KiB.

## Verification order

1. Shape, as above.
2. Key known, not revoked, inside `not_before`/`not_after`.
3. `issuer`, `project` and `repository` equal the key's; `audience` equals the verifier's. **Keys are scoped to one
   project**, so cross-project use fails here.
4. Lifetime positive and ≤ `max_lifetime` (300 s); `issued_at` ≤ now + `skew` (60 s); `expires_at` > now − `skew`.
5. HMAC compared with `hmac.compare_digest`.
6. The payload fits the configured limit, at most 4 MiB, and its sha256 equals `payload_digest`.
7. Optional expected revision equals the signed one.
8. Nonce consumed. Last, so a request that fails any earlier check never uses up a nonce.

## Replay store

`NonceStore` keeps `(project, nonce)` as the primary key and inserts inside `BEGIN IMMEDIATE`. Of any number of
concurrent requests carrying the same nonce, across threads and connections, exactly one commits; the rest get
`replay`. `prune(now, skew)` deletes rows whose envelope expired more than `skew` ago. Those envelopes are already
refused as `expired`, so pruning cannot reopen a replay window. A database error is refused (`store_unavailable`),
never treated as success.

## Keys

- Keys come from the caller's keyring. In deployment that keyring is loaded from the secret store named by the
  identity contract (#1606, PR #1669); this module reads no environment variable or file.
- Secrets must be at least 32 bytes. `Key.__repr__` omits the secret, and errors never include a secret or signature.
- **Rotation:** add the new key with a `not_before`, switch the producer, then set `not_after` on the old key.
  Envelopes live at most 5 minutes, so the overlap can be short.
- **Compromise:** mark the key `revoked`. Every envelope it signed is refused from that moment, whatever its expiry.

HMAC means the verifier holds the same secret as the producer. That is acceptable while one producer and one
consumer sit inside one isolated account. If verifiers multiply or move outside it, switch to an asymmetric scheme
(Ed25519). The envelope's `contract` version leaves room for that; it needs a non-stdlib dependency, so it is not
done here.

## Refusal reasons

`keyring_invalid`, `envelope_too_large`, `envelope_invalid`, `duplicate_key`, `field_unknown`, `field_missing`,
`field_format`, `contract_unknown`, `key_unknown`, `key_revoked`, `key_not_valid_now`, `issuer_mismatch`,
`project_mismatch`, `repository_mismatch`, `audience_mismatch`, `issued_in_future`, `expired`, `lifetime_invalid`,
`signature_invalid`, `payload_modified`, `payload_too_large`, `clock_invalid`, `revision_mismatch`, `replay`, `store_unavailable`.

## Operations

- **Recovery:** the nonce table is the only state. If it is lost, refuse all ingestion until `max_lifetime + skew`
  (6 minutes) has passed, then start with an empty table: every envelope that could be replayed has expired by then.
- **Transport limits:** the caller must cap the incoming stream before buffering it and set the verifier limit
  no higher than the queue's limit. Refusals consume no nonce.
- **Durable handoff:** the SQLite composition test exercises parsing, redaction, verification and enqueue in order.
  A deployed adapter still needs a single atomic nonce-and-delivery write, or an inbox in the nonce transaction
  with recoverable dispatch. Otherwise a crash between verification and enqueue can consume a nonce without
  retaining the delivery.
- **Rollback:** delete `ingest_auth.py`, this file and `tests/test_intelligence_ingest_auth.py`. Nothing else imports
  them, and nothing was provisioned.

## Verification

From `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_ingest_auth
```

Keys are synthetic bytes derived from labels in the test file, and time is passed in explicitly. The fixtures cover:
- forged signatures and signatures from the wrong key;
- every signed field changed after signing, with the expected reason for each stated up front;
- a modified payload;
- expired, future and over-long envelopes, and the skew boundaries;
- the wrong audience, cross-project and cross-repository use, and unknown, revoked, expired and not-yet-valid keys;
- the revision binding;
- a sequential replay, and 32 concurrent submissions of one envelope across two store connections (exactly one is
  accepted);
- forged requests not burning nonces, per-project nonce scope, pruning safety and a store failure;
- malformed envelopes and secret hygiene.

## Limitations

- HMAC (shared secret), not asymmetric signatures; see above.
- SQLite locally. D1 offers the same primary-key and transaction semantics, but no D1 test has been run.
- Clock trust: the verifier's `now` is the reference. A verifier whose clock is wrong will refuse valid envelopes or
  accept them up to `skew` late; it never accepts an expired one by more than `skew`.
- No hosted CI run yet, and no independent review.
