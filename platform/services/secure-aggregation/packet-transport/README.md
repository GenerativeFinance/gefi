# Private packet transport between isolated roles — #79 (partial)

The [strict Packet TLS correction](STRICT-TLS.md) covers this pilot's separate
certificate generator and both native bridge contexts. Its executable handoff
requires actual native work after the 32-method component gate; #591's older
public-component certificate fix alone does not qualify this boundary.

The historical Linux profile below pins301d56cb. The new explicit
[HPKE candidate](V2-CANDIDATE.md) pins90c4bc94 and adds actual encrypted frames,
typed recipient keys, cached retry and successful coordinator recovery. Its
upstream changes are unmerged/unreviewed. Neither profile is a production
release or a GeFi application-acceptance receipt. The explicit [Rust credential-preflight overlay](CREDENTIAL-PREFLIGHT.md) fixes
the new candidate's known-revoked-before-hello delivery gap; the unpatched failing
profile remains available. All historical outcomes below
remain attributed to301d56cb; they are not current claims about the candidate.

Current-main handoff: [CURRENT-HANDOFF.md](../CURRENT-HANDOFF.md) distinguishes
this upstream-frame research profile from the older public-artifact component,
retains the actual Linux outcomes below, and identifies coordinator recovery,
packet/key review and owner release/exposure composition as remaining gaps.
Separate processes/environments satisfy the issue's topology requirement;
independent hosts are not an additional acceptance prerequisite.

This pilot delivers real upstream FZKML secure-aggregation `Packet`s from each
participant process to each recipient process. The processes run separately,
each in its own network namespace and Unix user. Every hop between roles goes
through mutually authenticated TLS 1.3. The coordinator never sees a packet. A
released round is checked two ways: against a reference computed independently,
and by upstream's receipt verifier.

**This is not a protected production release.** Read the
[limits](#what-this-does-not-claim) before relying on any of it.

## Pin deviation (secure-aggregation packet transport only)

The previous pin, `1a8192fb1552ae4e124ef305841e81f540079d43`, has no packet codec,
and its keys are resident and unexported. That is why
[`../isolated-transport`](../isolated-transport) exits 2 for the protected pilot.
FZKML `301d56cbc97da6090a3755f90a954dce71c9e184` adds the pieces this pilot uses:
- `SealedPacket` (magic `FZKPKT01`);
- persisted Groth16 keys;
- a durable recipient store;
- the `fzkml-run` role processes and the `fzkml-verify` receipt verifier.

**Only this directory** moves to `301d56cb`. The native numeric verifier
(`services/zk-verifier`) and the `fzknum-1.0.0` relation stay on `1a8192fb`.

GeFi adds no codec, serializer, ledger or cryptography. The role processes, wire
messages, packet frame, keys, ledger, release and receipt are all upstream's,
unchanged. `build.sh` refuses any other commit and any modified tree, and it
builds with upstream's `rust-toolchain.toml` (1.85.1) and `Cargo.lock --locked`.

## What GeFi adds around the upstream roles

| Layer | Mechanism |
|---|---|
| Role separation | Each role (authority, coordinator, client-1..3, recipient-1..3) runs as its own Unix user `gefi-pk-<role>`. Each has a mode-0700 home and its own netns on bridge `gefi-pk0`, with no capabilities (`setpriv --inh-caps=-all --bounding-set=-all`). A role's setup copy holds only its own role key. |
| Unix socket isolation | Network namespaces do not isolate Unix sockets, so the separate users and 0700 socket directories are the boundary. A process running as client-1 gets `PermissionError` on the recipient-1, coordinator and authority sockets. |
| Transport | `bridge.py` is the only path between roles. Upstream roles talk to `<peer>.sock` in their own socket directory, and the bridge carries those bytes unchanged over TLS 1.3. It requires client certificates, verifies hostnames and pins each peer to an exact SHA-256 certificate fingerprint. |
| Call-graph allow-list | The only accepted edges are upstream's own call graph: client→coordinator, client→recipient-i, coordinator→authority, coordinator→recipient-i and operator→authority. Clients can never reach the authority, and recipients dial no one. Configurations that widen or narrow this are rejected. |
| Transport↔application identity | A server bridge reads only the first upstream frame, which must be a `hello`. It requires the hello's role and 32-byte key to match the role enrolled for the TLS certificate. Otherwise it refuses with `hello-identity-mismatch` before forwarding anything. |
| Observation | For each connection the bridge records edge, direction, outcome, TLS version, bytes each way, and whether the `FZKPKT01` frame marker crossed (the check works across chunk boundaries). The pilot fails a case if a frame crosses any edge other than client→recipient, or if a coordinator or authority file holds a frame. |

## Cases (all from `evidence/`, upstream binaries from `build.sh`)

| Case | What happens | Rejecting or deciding layer | Result |
|---|---|---|---|
| `release` | 3 clients prove and deliver packets to 3 recipients; operator triggers | — | Released 36/4 → model 9, which equals the independent reference (updates [10,10,6]). `fzkml-verify` accepts the receipt. Before the trigger: 0 aggregate requests, disclosure `none`. Frames are seen only on the 9 client→recipient edges. The bridges refused three probes: an unenrolled certificate (`unenrolled-certificate`), a client-1 attempt to reach the authority (`edge-not-permitted`) and a connection with no certificate (`tls-refused`). A recipient certificate used as a TLS client failed the handshake. |
| `recipient-dropout` | recipient-3 is killed after acks, before the trigger | upstream threshold (2-of-3) | Releases 36/4 → 9 |
| `insufficient-recipients` | only recipient-1 is running | upstream client | Every client gets `role-unavailable`. The operator cancels: `aborted`, disclosure `none` |
| `changed-context` | client-1's manifest round is set to +1 | upstream profile check, local to client-1 | `unsupported-aggregation-model`. client-1 delivers 0 frames; the round stays open with disclosure `none` |
| `role-impersonation` | client-2's host is given client-1's key file | upstream credential check, local | `credential-secret-key`, 0 frames |
| `transport-identity` | client-2's host uses its own TLS certificate but client-1's key, credential and enrollment | GeFi bridge | The coordinator bridge refuses with `hello-identity-mismatch`. 0 frames; disclosure `none` |
| `duplicate-delivery` | client-1 runs a second time after acceptance | upstream recipient | `recipient-equivocation`; the round still releases 36/4 → 9 |
| `authority-restart` | the authority is SIGKILLed after acks and restarted on the same ledger | upstream durable ledger | Releases 36/4 → 9 |
| `insufficient-participants` | only client-1 and client-2 contribute | upstream freeze rule (all three required) | Status shows 01/02 `accepted`, 03 `pending`. After the trigger the coordinator stays waiting: 0 aggregate requests, no release. Cancel: `aborted`, disclosure `none` |
| `recipient-restart` | recipient-2 is SIGKILLed after acks and restarted on its durable store before the trigger | upstream durable recipient | Releases 36/4 → 9, with no `share-unavailable` event, so the restarted recipient's share was used |
| `coordinator-restart` | the coordinator is SIGKILLed after client-1 and client-2 are admitted, then restarted; client-3 contributes; client-1 retries | upstream (fails closed) | The authority ledger keeps all three admissions (`accepted`). The restarted coordinator does not, because it holds them in memory, so it never freezes. client-1's retry carries fresh randomness and is rejected (`recipient-equivocation`). No release; cancel gives `aborted`, disclosure `none`. **Upstream recovery gap**, consistent in both runs |
| `revoked-participant` | the operator withdraws client-3's TLS enrollment before the round | GeFi bridge | client-3's connection is refused `unenrolled-certificate` at the coordinator bridge. It is spliced to no role and sends 0 frames. client-3 gets `role-unavailable` and stays `pending`. Cancel gives `aborted`, disclosure `none` |

All 12 cases passed in two full runs with the `build.sh` binaries; the committed
reports come from the first. Before the last four cases existed, the first eight
also passed in three more runs. No bridge in any of these runs logged a
`hello-unreadable` or `dial-failed` connection
(`evidence/environment-and-repetitions.json`). Every case also checks:
- frame confinement;
- 0700 role homes holding only their own key;
- no error.

Every report records `observerViews`.

## What each role observes

This table comes from the listening bridges' records in `cases/release.json`
(`observerViews`) and from upstream's own code. "Sees" means bytes that reach
the role process.

| Observer | Receives from | Packet frames | What it can learn |
|---|---|---|---|
| recipient-i | client-1..3, coordinator | one per client, addressed to it | Its own share and blind for each client, contribution ids, the aggregate permit, and the accepted list. The frame is **unencrypted** (upstream stand-in), so this is everything the recipient process and anyone with its host access sees. |
| coordinator | client-1..3 | none (upstream refuses `packet-frame-at-coordinator`) | Submissions (contributions, availability acks), aggregate shares returned by recipients, and the released sum |
| authority | coordinator, operator | none | Admissions, freeze, reservation, the shares the coordinator forwards to `Finish`, and the release. Its ledger is the durable record. |
| client-i | (dials only) | — | Its own contribution and acks; status for its own serial only |
| operator | (dials authority only) | — | Full status, cancel, the receipt |
| GeFi bridges | the role's peer edges | carried, not parsed (only the first `hello` is read) | Byte counts and frame-marker presence. A bridge runs as its role's user, so it is inside that role's trust boundary. |

Collusion and trust assumptions are upstream's, from `docs/PROTECTED-AGGREGATION.md`
at the pinned revision:
- at most one colluding recipient;
- an honest-but-curious coordinator;
- one honest, non-rollbackable authority.

Two recipients together can reconstruct an individual contribution, and runtime
checks do not detect that. The released clean sum can reveal a remaining client's
update if the others are known. The host and its root are trusted by every role here.

### Measurements (committed `release` run, one host)

- Setup: 0.66 s. All three clients: 7.1 s, mostly proving.
- From operator trigger to release: 0.55 s. Case wall time: 8.1–24.4 s (coordinator-restart is the longest).
- Each client sends 3,955 bytes per recipient connection and 5,750 bytes to the coordinator. The bridge's per-edge byte counts are in `cases/release.json` (`edges`).
- Max RSS: about 20 MiB for upstream role processes and about 23 MiB for each Python bridge.

## Running

```bash
bash build.sh /path/to/bin
```

```bash
sudo python3 pilot.py --bin /path/to/bin --out /path/to/out
```

```bash
python3 -m unittest discover -s tests -v
```

`pilot.py` needs root: it creates the namespaces, bridge, users and `/srv/gefi-packet-pilot`.
If `fzkml-run` or `fzkml-verify` is missing, it exits 2; a missing native backend fails
the gate and is never a skip. It exits 1 if any case fails. The original unit tests (18) need
no root and no binaries. They cover:
- the allow-list against upstream's call graph;
- bridge configuration validation;
- first-hello parsing limits;
- frame-marker detection;
- the round-half-even reference.

## What this does not claim

- **The packet frame is not encrypted.** Upstream's `SealedPacket` at `301d56cb` is a
  169-byte unencrypted stand-in. `specs/packet-encoding-v1.json` is
  `proposed-pending-review`: HPKE has not been confirmed by a reviewer and DEC-8/DEC-10
  are open (OS-28, upstream #216). Confidentiality here comes **only from the TLS
  channel** of each hop. Each recipient process sees its frames in the clear.
- **The hosts are not independent.** All roles share one kernel, clock, filesystem and
  root. The netns and Unix-user boundaries hold against the roles, not against that
  host's root.
- The upstream release discloses the clean sum (`exposed-clean-sum`). It is not
  differentially private. GeFi's privacy accounting (#64) and Session 01 durable
  admission and release are not wired to this round.
- Protected-unit enrollment, a production sampler and certificate lifecycle
  (rotation and revocation) are out of scope. The certificates are ephemeral and
  issued by a pilot CA.
- Upstream requires all three clients, so client dropout aborts the round rather than
  completing it (`insufficient-participants`).
- A coordinator crash in the middle of a round is not recoverable upstream
  (`coordinator-restart`). It fails closed, but the round has to be cancelled and rerun.
- Revocation is tested only as GeFi withdrawing a TLS enrollment before the round.
  Revoking an upstream credential or issuer (`retired_issuers`), and revoking in the
  middle of a round, are not exercised.
  `changed-context` and `role-impersonation` are rejected locally by upstream's
  profile and credential checks before any frame is sent. They show that nothing
  leaves the client, not that a recipient rejects a frame.
- The fixture is upstream's pilot-a1 profile (3 clients, weights 1/2/1, genesis
  model 8). It is not customer data.

## Files

- `build.sh`: fetches FZKML at exactly `301d56cb` and builds `fzkml-run` and `fzkml-verify`, then writes `provenance.json`.
- `bridge.py`: the per-role mTLS 1.3 bridge, allow-list and hello binding.
- `pilot.py`: the root driver that runs the topology, users, certificates and cases, and writes the reports.
- `tests/test_bridge.py`: the unit tests.
- `evidence/`:
  - `summary.json`;
  - `cases/*.json`, one report per case;
  - `provenance.json`;
  - `environment-and-repetitions.json`;
  - `unit-tests.txt`.

  Keys, certificates and process logs are not committed.
