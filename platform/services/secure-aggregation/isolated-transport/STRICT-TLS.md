# Strict certificate validation in the transport fixtures — Refs #79 #67

The generated role and grant-service certificate chains lacked explicit CA
signing key usage and leaf authority-key identifiers. With strict X.509
validation, the real coordinator's `Dispatch.call` returned
`dispatch_unavailable` before sending an HTTP request. The retained before run
records verification code85 (missing AKI); OpenSSL also reports code92 (CA key
usage missing). The hostname-negative case was masked by the broken chain.

Issue properly constrained ephemeral CAs, with critical CA/basic constraints and
certificate-signing/CRL key usage, plus subject/authority key identifiers. Leaves
remain non-CA certificates with their existing role purpose and SANs. Both
fixture generators now run strict chain verification before returning a
certificate. Hostname, trust and strict verification flags remain enabled.
Private grant-service keys are explicitly mode0600. This changes test issuance,
not production PKI, trust distribution or revocation policy.

## Actual executions

Tested implementation `cf957f8c43cd216ec85755fdfac5dde01e0d97b8`, base main
`e7e032f64eb2a83017abb9adf0e382b35ff8b0f3`. Before source59fb8dd3 is retained.

- **4/4 strict component cases:** eight role certificate chains; a real TLS1.3
  HTTPS call through the existing `Dispatch.call`; wrong service name (code62);
  foreign CA (code20). Both identity negatives reach zero HTTP handlers, so the
  fixture bearer/body are not delivered. This component uses one process with
  a server thread; it is not the separated-role pilot or a durable grant service.
- **15/15 existing transport methods**, zero skips, including actual TLS date,
  purpose, rotation and old-context cases.
- **26/26 actual separate-process public transport cases**, seven coordinator
  instances and51 participant/recipient invocations. Fixed public128-byte artifact,
  TLS1.3, actual per-edge communication/process observations retained. This is
  neither native proof verification nor numerical aggregation.
- **9/9 actual PostgreSQL transport-grant methods**, zero skips, using real
  coordinator/participant/recipient processes and the existing owner grant route.
  One-attempt delivery/exhaustion, short lease, wrong binding, revoked worker,
  injected send error and SIGKILL before/after send exercise durable outcomes,
  bounded retry and retained one-charge exposure. `handed_off` is still a local
  send observation, not durable confirmation of recipient processing.

Runtime: CPython3.11.14, Python OpenSSL3.5.4, certificate CLI OpenSSL4.1.0,
Node24.22.3, pnpm10.33.3, PostgreSQL18.6, dp-accounting0.6.0 in its separate
locked Python environment; one trusted macOS host. The strict check explicitly
enables `VERIFY_X509_STRICT`. **Additional actual CPython3.13.18/OpenSSL3.5.10 execution** at
`4de3f93bd5df13998dfbb649b5b7b7a3a1cce5bf` passed the same4 strict,15 transport,
26 separate-process public and9 PostgreSQL methods, zero skips in the qualified
runs. Its default verification flags are557088, including strict verification.
The accountant remained in its separate locked Python3.11 environment. Counts
are per runtime, not a combined larger suite. **Linux/netns was not executed
locally.** S02's supported hosted Linux job remains the source for that topology.

The nominal ledger cost2.2141091678455336 is the existing continuous Gaussian/RDP
fixture policy, applied to public synthetic artifact tests. No randomized
mechanism ran here. OpenDP's separately versioned discrete mechanism, protected
unit enrollment and production policy approval remain outside this transport
patch. Production retains `blocked_sampler_unavailable`.

The denied initial sandbox socket run, missing offline package tarball and
abbreviated accountant-source ID are retained as setup failures, not passes.
The source-ID guard rejected the last case beforeAll; its9 unexecuted methods
are not counted. The corrected full-SHA run passed all9. Certificates/private keys and database
files are never retained; public observations and exact source/file hashes are
under `evidence/strict-certificates`.

## Profile and pin boundaries

The public component transports bytes only (`transported_bytes_only_unverified_relation`).
The ordinary numerical verifier remains pinned to upstream
`1a8192fb1552ae4e124ef305841e81f540079d43`, public `fzknum-1.0.0`,
`numeric_statement_only` / `applicationBinding:not_proven`.

The separate #505 native Packet pilot pins
`301d56cbc97da6090a3755f90a954dce71c9e184`. Its169-byte `SealedPacket` is an
**unencrypted stand-in**. Confidentiality is limited to each TLS channel; codec
review and protected aggregation remain unresolved. Its earlier12-case Linux
execution is not replaced by these public-component checks. Its source and pin
are unchanged here. #590's newer HPKE/preflight proposal is a separate unmerged
candidate, not a silent replacement of either pin.

## Executable S02 handoff

From a committed checkout with Python3.11 and OpenSSL:

```sh
python3.11 services/secure-aggregation/isolated-transport/strict_tls_check.py \
  --out /tmp/new-strict-tls-report
python3.11 -m unittest discover \
  -s services/secure-aggregation/isolated-transport/tests -v
bash scripts/test-transport-coordinator.sh
```

Run these from `platform/`. The coordinator script requires the pinned
`TEST_ACCOUNTANT_PYTHON`, `TEST_ACCOUNTANT_ROOT`,
`TEST_ACCOUNTANT_SOURCE_REVISION`; `TEST_TRANSPORT_PYTHON` selects the transport
interpreter. A dedicated `TEST_TRANSPORT_COORDINATOR_DATABASE_URL` ending in
`_test` is wiped, or the existing script starts a disposable postgres container.
Set `GEFI_POSTGRES_REPORT_DIR` and `TEST_TRANSPORT_EVIDENCE_DIR` to retain results.

To reproduce the newer-runtime check, select the exact Python3.13 transport
interpreter with `TEST_TRANSPORT_PYTHON`; keep the accountant on its locked
Python3.11 interpreter and use the full40-character source SHA. The additional
managed runtime and bootstrap hashes are retained; no global tools were changed.

The existing supported Linux/root `scripts/test-transport-netns.sh` also needs
iproute2 and the documented subnet/namespace prerequisites. It exercises real
HTTPS grants and PostgreSQL restart. Shared CI is unchanged; its existing method
counts stay15/9/10. The standalone four-case strict check is explicitly separate
and awaits S02's collection decision. Unit collection alone never establishes
execution of the native #505 pilot, which additionally requires exact upstream
binaries, root Linux users/netns and its own required native gate.
