# Linux Unix-user/netns execution of the HPKE candidates — Refs #63 #78 #79

[CREDENTIAL-PREFLIGHT.md](CREDENTIAL-PREFLIGHT.md) and
[V2-CANDIDATE.md](V2-CANDIDATE.md) qualified both candidates in one macOS
process topology, where every role runs as the same user. `pilot_v2.py`
already had a `linux-users-netns` topology, but nobody had executed it. This
records its first execution.

The run uses the same source, patch and runner as main `2ae51128`. GeFi adds no
code, codec, pin or profile change. Evidence is in
[`evidence/linux-netns`](evidence/linux-netns).

## Topology

One trusted Linux host (kernel 6.18, Python 3.13, mTLS 1.3 bridge). Each role
has its own:
- Unix user;
- mode-0700 home holding only its own role key;
- network namespace on a private bridge.

The reports record:
- `unixUserOrNetworkNamespaceIsolation: true`;
- `sameUid: false`;
- `operatorHoldsBootstrapKeys: true`.

All roles still share this host's kernel, clock, filesystem and root, so these
are not independent hosts.

## Results

| Run | Profile | Cases | Revoked before admission |
|---|---|---|---|
| preflight | `gefi.upstream-hpke-preflight-candidate.v1` | **17/17 passed**, 0 skipped | `revoked-credential` at `native_authority_before_packet_delivery`, **0** recipient frames |
| preflight, repeat | same binaries | **17/17 passed**, 0 skipped | 0 recipient frames |
| unpatched | `gefi.upstream-hpke-candidate.v1` | **16/17**; `revoked-before-admission` fails, as the retained macOS failure does | `revoked-credential` only at submission, **after 3** recipient frames (`native_authority_submission_after_packet_delivery`) |

The paired result is the same as on macOS. The preflight overlay moves the
revoked-credential refusal ahead of packet delivery. Without it, all three
recipients receive the revoked client's frames before admission refuses it.

The following preflight cases release 36/4 → model 9, which equals the
independent reference:
- `release`
- `recipient-dropout`
- `duplicate-delivery`
- `recipient-restart`
- `authority-restart`
- `coordinator-restart` (exact cached replay)
- `postrelease-restart`

`threshold-failure` releases nothing.

All 7 retained receipts re-verify with the built `fzkml-verify`, run with an
empty environment (`preflight/receipt-reverification.json`).

Build and unit checks:
- `build_v2.py --credential-preflight` from clean `90c4bc94` with Rust 1.85.1
  `--locked`.
- 4 native preflight Rust methods pass. The 63 filtered methods are not counted.
- 26 Python methods pass on Python 3.11, 3.12 and 3.13.

The Linux binary hashes differ from the macOS ones. Both are recorded, and no
cross-platform reproducibility is claimed.

## Unchanged limits

- No cryptographic or policy review of upstream `90c4bc94` or the overlay
  (`cryptographicReview: not_established`).
- No production release, no application acceptance, and no DP sampler
  (`blocked_sampler_unavailable`).
- Revocation is committed before the client's hello. Revocation after a
  successful hello and online GeFi identity revocation are still not exercised.
- S02 owns profile review and canonical CI collection. S01 owns enrollment,
  application context and durable admission/release/exposure.

## Reproduce

```bash
python3 build_v2.py --upstream /path/to/fzkml-at-90c4bc94 --out /tmp/pf-bin --credential-preflight
```

```bash
sudo python3 pilot_v2.py --allow-unreviewed-upstream --native-profile gefi.upstream-hpke-preflight-candidate.v1 --topology linux-users-netns --bin /tmp/pf-bin --out /tmp/pf-linux
```

Without Linux and root, `--topology linux-users-netns` refuses to run. It never
falls back to a different topology.
