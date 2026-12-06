# Strict mutual TLS at the native Packet boundary — Refs #79 #67

The Packet pilot has its own role certificate generator and TLS contexts.
#591 corrects the older public-artifact component; it does not modify these
Packet boundaries. At combined source `2df4182514ff2c3343161cf3d6087293a6e56766`,
all ten Packet role chains failed strict verification: missing leaf AKI (85)
and missing CA signing key usage (92). Both actual bridge contexts left
`VERIFY_X509_STRICT` disabled, including under Python 3.13. An interpreter's
default-context flags do not establish the flags of an explicit `SSLContext`.

The correction adds constrained CA/leaf extensions, verifies each generated
chain for its declared server/client purposes, and enables strict validation
in both Packet bridge contexts. CA and leaf private keys are mode 0600.
TLS 1.3, certificate requirement, hostname verification, certificate fingerprint
allow lists, signed hello-key binding and native authorization remain in force.
This is ephemeral fixture issuance and bridge verification, not production PKI.

Six new actual socket-pair mTLS tests pair a valid exchange with wrong server
name, foreign CA, wrong client purpose and a correctly signed server certificate
missing AKI. Each negative delivers zero application payload. Client and server
strict flags are asserted independently. These component tests share a process
with a server thread; they do not replace the genuine separated-role pilot.

## Executable S02 handoff

From a committed checkout, build the explicit preflight candidate as documented
in [CREDENTIAL-PREFLIGHT.md](CREDENTIAL-PREFLIGHT.md), then run:

```sh
GEFI_PACKET_PYTHON=python3.13 bash \
  platform/services/secure-aggregation/packet-transport/qualify_v2.sh \
  --allow-unreviewed-upstream \
  --native-profile gefi.upstream-hpke-preflight-candidate.v1 \
  --bin /path/to/exact-preflight-binaries --out /tmp/new-required-packet-run
```

The command runs all 32 Python methods, then the existing full 17-case native
matrix. A missing, substituted or incorrectly identified backend fails the
required pilot; no skip/fallback or partial case selection is supplied by the
example. Unit collection alone does not execute the native pilot. The runner
still requires explicit consent to use unreviewed upstream code. S02 owns
canonical collection and profile promotion; shared CI is unchanged here.

## Scope

This changes transport verification, not the relation or key codec. The opt-in
HPKE/preflight candidate remains FZKML `90c4bc94edbd48db827f4af1bbe33813e01f180a`
plus the separately identified native credential overlay. Upstream review is
not established. The historical `301d56cb` unencrypted stand-in remains a
different profile. The normal numerical verifier stays at `1a8192fb`, public
`fzknum-1.0.0`, `numeric_statement_only` / `applicationBinding:not_proven`.

Actual topology, timings, communication, runtime and results are retained under
`evidence/strict-packet-tls`. Measurements are observations, not new enforced
resource limits. Same-host role processes share UID, kernel, filesystem and
bootstrap operator; they do not isolate hostile code. No independent-host or
Linux-netns execution is inferred from a local run. No S01 application
acceptance/exposure ledger or privacy sampler is exercised. Production remains
`blocked_sampler_unavailable`; protected enrollment, approved application
receipt/release mapping and upstream review remain owner dependencies.
