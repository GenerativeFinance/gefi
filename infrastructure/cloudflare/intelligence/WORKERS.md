# The intelligence Workers (GEFI-INT-01 and GEFI-INT-03: #1605, #1606, #1607, #1608, #1614, #1618, #1619)

**Status: source only. Nothing is provisioned or deployed, and as shipped every Worker halts or refuses.** The author's
tests are not the independent review that these issues need.

Cloudflare enforces which bindings a Worker holds. It does not enforce where a Worker calls out to, that a reader only
reads, or that a queue delivers once. `workers/` holds the code that does. It has no dependencies.

| File | Role | Reference it must agree with |
|---|---|---|
| `gate.ts` | Run or halt, before any other work | `intel_limits.decide`, on the cases of `shutdown-fixtures.v1.json` |
| `egress.ts` | The only call out: exact hosts of `isolation.v1.json`, `https`, redirects by hand, token to the first host only | `platform/ci/intelligence/collector.py` |
| `envelope.ts` | Signed envelope: shape, key, scope, time, signature | `platform/ci/intelligence/ingest_auth.py`, on `workers/fixtures/ingest-vectors.v1.json` |
| `collector.ts` | Stores redacted bytes under their digest, then queues the signed envelope | `store/blobstore.py`, `intake.py` |
| `indexer.ts` | Consumes the queue; records a verified delivery and its nonce in one D1 batch | `intake.py`, `ingest_queue.py` |
| `access.ts`, `reader.ts` | Verifies the Access token, then returns approved metadata of one project | `identities.v1.json`, `store/rights.py` |

The envelope is the message. A queue message holds at most 128 KB, so the payload waits in R2 quarantine under its digest.

## What each Worker refuses

| Case | Result |
|---|---|
| Kill switch not released; budget not approved; usage missing, stale or over a cap | Halt. The collector stops, the indexer retries the batch without reading it, the reader answers 503 |
| No keyring, or a weak or malformed key | `keyring_invalid`; retried, then dead-lettered |
| Forged, changed, late or out-of-scope envelope; changed or oversized bytes; unknown project | Dead letter at once |
| Nonce already spent on other evidence | `replay`; dead letter, nothing recorded |
| Same evidence again | `duplicate`; acknowledged, no second row |
| Bytes missing, D1 unavailable | Retried; dead-lettered on the fourth attempt |
| Missing or invalid Access token | 403, whatever the path |
| Artifact not approved, a right not granted or not recorded, another project, unknown ID | The same 404 |

An envelope must have been fresh when Cloudflare accepted the message, not when it was consumed, so a paused queue loses nothing.
A dead letter holds a reason and a digest, never content.

## Evidence

- `platform/ci/tests/test_intelligence_workers.py` runs `workers.test.ts` with Node, runs the shared vectors through the Python
  reference, and refuses a receipt made from other files. Node is required: without it the test fails.
- `workers/local_check.mjs` builds each rendered config with `wrangler deploy --dry-run`, then runs the three Workers together
  in the local Workers runtime. Its receipt is `workers/fixtures/local-check-receipt.json`. CI checks the receipt but does not
  repeat the run.

To repeat it, from the repository root, on a clean commit:

```bash
pnpm --dir platform install --frozen-lockfile
```

```bash
PLAN="$(mktemp -d)/plan" && python3 infrastructure/cloudflare/intelligence/intel_plan.py plan --out "$PLAN" && node infrastructure/cloudflare/intelligence/workers/local_check.mjs "$PLAN"
```

## Decisions the owner still has to make

The code refuses until each is made. `intel_plan.py` lists them as pending approvals.

1. **Ingestion key.** The collector signs and the indexer verifies with `INTEL_INGEST_KEYS`. The v1 isolation and identities
   contracts name no such secret, so a v2 has to add it, with who creates and rotates it. The key is shared: a taken-over
   indexer could also sign.
2. **Access keys.** The reader may not call out, so it cannot fetch Access's signing keys. They arrive as the public variable
   `INTEL_ACCESS_KEYS`, with `INTEL_ACCESS_ISSUER`, `INTEL_ACCESS_AUDIENCE` and `INTEL_PROJECT`. Someone must update the keys
   when Access rotates them. Until then the reader refuses everyone.
3. **Processing runtime.** Parsing and redaction exist only in Python (#1616, #1617). The collector has no processing step and
   stops with `processor_unconfigured`.
4. **Collector trigger.** The contract declares no route and no schedule, so nothing starts the collector.
5. **Usage source.** Nothing reports usage or spend yet, so the gate halts.

## Limits

- The local runtime is not Cloudflare's network. Access, routes, rate limits, real retry timing and real D1 limits are untested.
- **Pause delivery before engaging the kill switch**, as the runbook orders. A halted indexer retries every six hours, and
  Cloudflare drops a message after its last retry or after one day.
- JavaScript has one number type, so the gate reads `10.0` as `10`. The Python gate refuses it. The value is within its cap either way.
- The indexer records deliveries. It does not parse them, link them to artifacts or approve anything. A backup covers the
  delivery rows but not bytes still waiting in quarantine.
- A Worker that is itself replaced or compromised can use its bindings freely. Only the separate account and the separate
  Workers limit that.
