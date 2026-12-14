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

[Canonical collection readback and missing lane requirements](CI-HANDOFF.md).

From a committed checkout, build the explicit preflight candidate as documented
in [CREDENTIAL-PREFLIGHT.md](CREDENTIAL-PREFLIGHT.md), then run:

```sh
GEFI_PACKET_PYTHON=python3.13 bash \
  platform/services/secure-aggregation/packet-transport/qualify_v2.sh \
  --allow-unreviewed-upstream \
  --native-profile gefi.upstream-hpke-preflight-candidate.v1 \
  --bin /path/to/exact-preflight-binaries --out /tmp/new-required-packet-run
```

The command runs all 32 Python methods, then the full native matrix (17 cases
when first published; 18 with `strict-chain-refusal` and 19 with
`strict-server-refusal`, both below). A missing, substituted or incorrectly identified backend fails the
required pilot; no skip/fallback or partial case selection is supplied by the
example. Unit collection alone does not execute the native pilot. The runner
still requires explicit consent to use unreviewed upstream code. S02 owns
canonical collection and profile promotion; shared CI is unchanged here.

## Executed evidence

At implementation `176f1b38a978279339f05d6a06822ffe9207f336`, the full native
matrix passed **17/17, zero skips**, under actual CPython 3.13.18/OpenSSL 3.5.10
on macOS 26.5.2 arm64. The 32 Python methods pass separately under both
CPython 3.11.14/OpenSSL 3.5.4 and 3.13.18/OpenSSL 3.5.10. These are per-runtime
counts, not one larger suite. Seven exported public receipts independently
reverify with the exact native binary.

The release matches the independent `36 / 4 = 9` reference. Outbound application
observations count 101,475 bytes sent and 19,131 received over 18 connections,
once per outbound edge, excluding TLS/certificate/TCP overhead. Its 17 role/
bridge processes have a maximum observed process RSS of 26,820,608 bytes and
maximum observed role lifetime of 7.52 seconds. These are local observations,
not enforced bounds, per-job CPU, total process-tree RSS or cost measurements.
Brief component tests ran on the same host; no native build ran concurrently.

The threshold-failure case retains nine upstream observer rows and no release;
post-release restart retains all fourteen observer rows unchanged. Revocation
before hello refuses at native authority credential validation, with zero
recipient Packet deliveries and valid controls. Those rows have
`accounted_count:0` / `accountant_root:null`: they are not S01 expenditure
accounting. Signed hello and final admission/freeze checks remain distinct.

The required command's missing-backend path exits 2 after the 32 component
methods pass; zero native cases ran and no success report was created. Partial
`--case` selection exits 2. The initial dirty-source test attempt failed five
assertions at the clean-source guard and is retained, not counted as a qualified
32-method run. Actual command-composition evidence is retained separately from
the initial implementation matrix: at `3f7ae6f5441ab465c6fe17475d270b1178f8b79c`,
the one-command gate also passes all 32 methods and 17 genuine native cases,
zero skips, exit 0, with seven independently reverified receipts. See
`required-command/qualification.json` for the exact source identity. The later
shell-only guard also rejects argparse's abbreviated partial selectors.

## Assurance boundaries

This changes transport verification, not the relation or key codec. The opt-in
HPKE/preflight candidate remains FZKML `90c4bc94edbd48db827f4af1bbe33813e01f180a`
plus the separately identified native credential overlay. Upstream review is
not established. The historical `301d56cb` unencrypted stand-in remains a
different profile. The normal numerical verifier stays at `1a8192fb`, public
`fzknum-1.0.0`, `numeric_statement_only` / `applicationBinding:not_proven`.

Actual topology, timings, communication, runtime and results are retained under
`evidence/strict-packet-tls`. Measurements are observations, not new enforced
resource limits. Same-host role processes share UID, kernel, filesystem and
bootstrap operator; they do not isolate hostile code. No independent-host
execution is inferred from a local run; the separate Linux Unix-user/netns
execution is recorded below. No S01 application
acceptance/exposure ledger or privacy sampler is exercised. Production remains
`blocked_sampler_unavailable`; protected enrollment, approved application
receipt/release mapping and upstream review remain owner dependencies.

## Linux Unix-user/netns execution

#596 merged into #591's branch after #591 had already reached main, so its
commits were carried to main by merging that branch head (`c1b983e5`) without
changes. The required command then ran unchanged, at that merge
(`36be27f95ac7ecbbc3b7df3fb012d13e4608ba72`), with `--topology linux-users-netns`.
This is the topology of the merged #505 pilot, described in [README.md](README.md): each role
runs as its own Unix user (`gefi-pk-<role>`) in its own network namespace, with
a 0700 home holding only its own keys. Bridges are the only path between roles.
The pilot never falls back to same-UID mode.

| Item | Result |
| --- | --- |
| Required command exit | 0 |
| Python methods (inside the command, CPython 3.13.18/OpenSSL 3.5.9) | 32/32 |
| Same methods, CPython 3.12.3 and 3.11.18 (OpenSSL 3.0.13), separately | 32/32 each |
| Native cases | 17/17, 0 skips |
| Released cases matching `36 / 4 = 9` | 7/7; each receipt re-verifies with `fzkml-verify` |
| Revoked before admission | refused at native authority credential validation; 0 recipient frames from the revoked client |
| Revoked transport certificate | 0 frames and 0 splices from the revoked client |
| Threshold failure / revoked before freeze | no release; coordinator exits 3 |
| Coordinator restart | admissions retained, cache unchanged, exact release |

Every role certificate in this run was issued by the strict generator, which
checks each chain with `openssl verify -x509_strict` for its declared purposes
before any role starts. Both bridge contexts set `VERIFY_X509_STRICT`. The run
therefore exercises strict mTLS between separate Unix users and namespaces.
In this run the negative strict-chain cases (missing AKI, foreign CA, wrong
purpose or name) were still only the in-process socket-pair tests. The next
section repeats the client-side ones across namespaces. Binaries are the Linux preflight build also used in
[#606](https://github.com/GenerativeFinance/gefi/pull/606): `fzkml-run`
`5c61f1f1…`, `fzkml-verify` `591ffcb4…`; full hashes are in
`evidence/linux-netns-strict/summary.json`.

Limits are unchanged: one trusted host, a shared kernel and clock, a bootstrap
operator that holds every key, unmerged and unreviewed upstream, and no S01
application acceptance, exposure ledger or sampler. Evidence is in
`evidence/linux-netns-strict`.

Reproduce as root on Linux, after building the preflight candidate per
[CREDENTIAL-PREFLIGHT.md](CREDENTIAL-PREFLIGHT.md):

```sh
GEFI_PACKET_PYTHON=python3.13 bash \
  platform/services/secure-aggregation/packet-transport/qualify_v2.sh \
  --allow-unreviewed-upstream \
  --native-profile gefi.upstream-hpke-preflight-candidate.v1 \
  --topology linux-users-netns \
  --bin /path/to/linux-preflight-binaries --out /tmp/strict-linux-run
```

## Strict-chain refusal across namespaces

The native case `strict-chain-refusal` in `pilot_v2.py` starts every role. It
then runs a probe as client-1's own Unix user, inside client-1's network
namespace. The probe dials recipient-1's listener bridge four times:

| Probe certificate | Listener outcome (Linux run) |
| --- | --- |
| Reissued by the real CA from client-1's own key and CSR, same name and `clientAuth`, without an Authority Key Identifier | `tls-refused`: "Missing Authority Key Identifier" |
| Same key and name, real CA, `serverAuth` only | `tls-refused`: "unsuitable certificate purpose" |
| client-1 certificate from a foreign CA | `tls-refused`: "unable to get local issuer certificate" |
| client-1's enrolled certificate (control) | TLS 1.3 completes; refused at the hello layer (`first-frame-not-hello`), nothing spliced |

Every listener record comes from client-1's namespace address (`10.78.0.11`).
No refused probe has an edge identity or byte counts. The case passes only if
the three negatives are refused in the handshake, the missing-AKI refusal names
the missing identifier, and the control reaches the hello layer. The round is
then cancelled without a release.

Only the missing-AKI probe depends on strict validation. With
`VERIFY_X509_STRICT` removed from the server context (a throwaway local commit,
`3706d12b`, not published), that certificate completes TLS. Fingerprint pinning
then stops it as `unenrolled-certificate`, and the case fails. Wrong-purpose and
foreign-CA refusals hold without the strict flag; they are controls for
the default chain and purpose checks.

Results at `d20a3b8a`, with the same Linux preflight binaries:

- `qualify_v2.sh … --topology linux-users-netns`: 32/32 methods, then 18/18
  native cases, 0 skips, exit 0. The seven released cases match `36 / 4 = 9`,
  and each receipt re-verifies.
- The same command in the default `trusted-processes` topology: 18/18, 0 skips.
- The 32 methods also pass separately under CPython 3.12.3 and 3.11.18.

This covers the client-certificate direction; the next section covers the
server direction. Evidence is in `evidence/strict-chain-netns`.

## Strict server-certificate refusal across namespaces

The native case `strict-server-refusal` in `pilot_v2.py` starts every role and
then stops recipient-1's listener bridge. In its place it starts a listener as
recipient-1's own Unix user, in recipient-1's network namespace, on
recipient-1's address and port. client-1's real outbound bridge then dials it
through its local `recipient-1.sock`, three times:

| Listener certificate | client-1 bridge (Linux run) | Bytes at the listener |
| --- | --- | --- |
| recipient-1's own key, name and `serverAuth`, signed by the real CA, **without** an Authority Key Identifier | `dial-failed`: "Missing Authority Key Identifier" | 0, no TLS session |
| Same key and CA, issued for `wrong.packet.gefi.test` | `dial-failed`: "Hostname mismatch" | 0, no TLS session |
| recipient-1's enrolled certificate (control) | `spliced` over TLS 1.3 | the 20 probe bytes |

The case passes only if both negatives fail in the dialing bridge's TLS
verification, with no application byte reaching the listener, and the control
splices. The round is then cancelled without a release.

Only the missing-AKI listener depends on strict validation. With
`VERIFY_X509_STRICT` removed from the client context (a throwaway local commit,
`21028706`, not published), the bridge completes TLS 1.3 with that listener.
Fingerprint pinning then refuses it (`peer-fingerprint-mismatch`) before any
byte is sent, so the case fails on the refusal reason. The wrong-name refusal
holds without the flag; it controls for hostname verification.

Results at `484eaef1`, with the same Linux preflight binaries:

- `qualify_v2.sh … --topology linux-users-netns`: 32/32 methods, then 19/19
  native cases, 0 skips, exit 0. The seven released cases match `36 / 4 = 9`,
  and each receipt re-verifies.
- The same command in the default `trusted-processes` topology: 19/19, 0 skips.
- The 32 methods also pass separately under CPython 3.12.3 and 3.11.18.

Both strict directions are now exercised between separate Unix users and
namespaces. The listener is a stand-in that presents a chosen certificate; it is
not a compromised recipient process. All roles still share one trusted host,
and its operator holds every key. Evidence is in `evidence/strict-server-netns`.
