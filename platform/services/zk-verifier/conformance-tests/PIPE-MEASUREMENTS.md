# Native supervisor pipe observations — #80

The Linux supervisor records `ipcMeasurement` on each completed setup
(`worker_ready`) and job observation. It counts bytes actually returned by the
parent's successful `read` and `write` calls, including each four-byte frame
prefix. Each operation resets its own counters, so setup and preceding jobs
are not charged to a later operation. An unavailable worker has a null
measurement, rather than a measured zero.

Partial I/O before a deadline, cancellation, invalid response or child death
remains in that job's observation, recorded before kill/reap and replacement.
A successful parent write means the kernel accepted bytes; it does not alone
establish worker consumption or successful execution. Reads count only consumed
bytes: an oversized length prefix does not count its unconsumed declared body.
Failed setup exchanges, child stderr, kernel buffering/overhead and unrelated
transport are outside this measurement. The existing 64-record observation ring
can evict history; its sequence/gap reporting still applies.

The meter retains counts only. It exports no keys, witnesses, statements or
payload contents. The existing private pipe format and accepted cryptographic
serializer are unchanged. HTTP message measurements remain separately scoped
in `README.md`; these are different edges and different executed workflows,
so their historical totals must not be added into a fabricated single run.

Three Rust calibration methods exercise an actual Unix stream pair, partial
consumption/EOF, nonblocking errors and reset, and a controlled short write
followed by failure. The existing required Linux gate additionally reconciles
exact frame lengths for genuine prove/verify and fresh-key recovery, setup
handshakes and an actual oversized worker response. These assertions extend
existing cases; they do not inflate the named 39-case matrix. Missing Linux or
native support still fails the required gate. Session02 owns canonical CI.

The required Linux report also retains `hardware.json`: reported guest CPU
model/vendor/family/stepping, logical CPU count, scheduler affinity count and
guest memory, plus explicitly scoped visible cgroup-v2 values. Missing fields
stay null; `max` is not converted into zero or an enforced cap. These are guest
observations, not physical-host attestation or proof of effective ancestor
cgroup limits. Three parser calibrations cover stated values, absent/malformed
fields and unlimited values; the required hosted run supplies actual hardware.

```sh
cargo +1.91.1 test --release --locked \
  --manifest-path platform/services/zk-verifier/Cargo.toml --lib --bin gefi-zk-verifier
python3 platform/services/zk-verifier/resource-conformance/run.py \
  --toolchain 1.91.1 --expected-source "$(git rev-parse HEAD)" --out /tmp/fresh-pipe-gate
```

This closes one missing observation, not #80. Serialized resident key/parameter
sizes remain unavailable at the pinned upstream boundary; no export or alternate
encoding is introduced. Observed RSS, per-process virtual-address enforcement,
resident-key lifetime CPU, and unavailable per-job CPU/cost remain distinct.
Receipts still say `numeric_statement_only` / `applicationBinding:not_proven`.
No application acceptance, production privacy, private packet protection or
financial quality is established by these counts.
