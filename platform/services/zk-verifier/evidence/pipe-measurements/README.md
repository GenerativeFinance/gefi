# Executed pipe measurement qualification — Refs #80

## Owner application-boundary recheck

Source `f92e9cdce9175074472882cb480ef229d635a76c` also passed the unchanged
merged #478 contribution suite: **8/8** actual API/PostgreSQL methods, including
validly re-signed substitutions, oversized quorum, changed enrolled key,
immutable acceptance and concurrent duplicates. The current signature credential
is distinct from S01's still-missing project-authorized enrollment/binding.

The unchanged #482 acceptance suite passed **16 primary methods**, followed by
the **one distinct restore method** after an actual task-owned PostgreSQL18.6
restart, pg_dump and pg_restore. Each phase intentionally omits its complement;
those omissions are not counted as passes. These are17 distinct executed cases,
not34 tests and not a zero-skip single-phase report. Raw JSON results and exact
source hashes are in `local/owner-acceptance-source.json` and adjacent files.

Those cases exercise the actual durable coordinator with controlled effect
providers, including upload/proof/publication acknowledgement loss, atomic
acceptance, retry and retained exposure after disclosure. They also exercise a
non-demo enrolled Ed25519 round's rejection of a deterministic stub. They do
**not** supply a genuine application-aggregation positive. The separately
executed23-case numeric service matrix is genuine; its receipt still cannot
complete an application round. S01 owns enrollment, durable state and acceptance;
S02's distinct application receipt and reviewed relation remain prerequisites.

## Exact hardware supplement

Candidate `92d3d03842f4704784e0b545e1e25cd757920daf` adds read-only hardware
reporting; native Rust source/lock are unchanged from `a3d76b68` below.
[Linux run47667821802](https://github.com/GenerativeFinance/gefi/actions/runs/47667821802)
passed **39 native +10 actual executable cases, zero skips**. Archive
`d96f028700bdb14efc6aad544a2937325936411878b4642f8ca0eece57bbdcae`
and all retained receipt hashes were verified; full evidence is in
`hosted-92d3d038`. The normal worker hash remains `a95d12b5…de7bedd`.

Actual reported guest: Intel Xeon Platinum8573C, GenuineIntel family6/model207/
stepping2, x86_64, four logical and four affinity CPUs, 16,759,283,712 bytes
guest memory. Visible cgroup cpuset is0–3; cpu.max and memory.max were
unavailable, not measured zero or inferred limits. The service's separately
enforced RLIMIT_AS remains536,870,912 bytes of per-process virtual address
space, soft/hard CPU10/11seconds per resident key lifetime, setup/job wall
ceilings10seconds each, one active native process and no queued work.

Six Python calibration methods passed: three actual HTTP measurement methods
and three hardware parser/scope methods. This supplementary run is one complete
bounded workflow on a reported guest environment, not physical-host attestation
or a throughput/scalability benchmark. RSS includes the resident key context;
it does not identify a separately serialized key size. Historical measurements
and failures below remain attributed to their original revisions.

Implementation and hosted tested source:
`a3d76b68dec0e8537cfd6833032d7c09272a58d6`, based on current main
`e7e032f64eb2a83017abb9adf0e382b35ff8b0f3`. Upstream remains
FZKML `1a8192fb1552ae4e124ef305841e81f540079d43`, public `fzknum-1.0.0`.

[Actual Linux run 47666257252](https://github.com/GenerativeFinance/gefi/actions/runs/47666257252)
passed **39 native cases and 10 root executable cases, zero skips**. The archive
SHA-256 `6607c73b91b0e3b2af8b01e95a9d0edea7db32350a31973969def40cf8242ec9`
and every retained receipt artifact hash were verified. Full uploaded reports,
command transcripts, proof and statement are retained in `hosted-a3d76b68`.
The normal Linux worker SHA-256 is
`a95d12b53fa8d4c4b8314dffa99f9900abda1c77f8c1bb65a9b3f91e1de7bedd`.
Toolchain/version output and exact enforced limits are in those reports.

The actual initial resident setup read **455 bytes** and wrote zero. The first
genuine prove operation wrote **243 bytes**, read **336**; its verify operation
wrote **457**, read **149**. These include four-byte frame prefixes and observed
JSON/control messages. Existing native cases reconcile those exact lengths,
fresh-key recovery and the oversized-response prefix; case counts are unchanged.
These are tiny public-fixture observations, not a scaling result. Setup sizes
can change with PID length. Parent writes alone do not prove worker consumption.
The report retained 24 job and eight setup observations in that supervisor;
it does not combine all independent supervisor instances into a lifetime total.

Separate local qualification used CPython3.11.14, Rust1.91.1, Node24.22.3,
pnpm10.33.3 and PostgreSQL18.6 on macOS arm64:

- 11 library +4 binary methods passed, including three stream-meter calibrations;
  strict Clippy and formatting passed. Local Linux enforcement is unavailable;
  the hosted run above supplies that evidence.
- The ordinary Rust/HTTP/PostgreSQL route passed **23/23**, zero skips, first on
  the current-main macOS execution boundary and again with the exact committed
  source identity. Forged requests remain paired with a valid admission.
- The real executable/broker sequence passed **10/10**, zero skips; artifacts
  are in `local-executable-a3d76b68`. Its normal binary hash is recorded there.
- Current-main #77 separately passed 45 dashboard methods and 59 actual local
  workerd/D1/R2 checks. #506 is on main; #77 remains closed. #526 is on main;
  #74/#75 remain closed. No UI or Worker implementation changed in this PR.

Retained failures are not passes: the original offline Cargo cache lacked its
Git checkout, Rust1.91.1 initially lacked rustfmt, the first Vitest command used
the unrelated integration config and collected zero cases, and the first meter
method name collided with `Read::bytes`. A subsequent sandboxed Rust run passed
nine library methods but failed two actual loopback methods on permission;
the correctly permitted run passed all methods. Reusing the live test's database
hit its fixed organization slug before any cases ran; recreating only this task's
dedicated database on port57424 produced the retained 23/23 result. Shared
PostgreSQL fixtures were untouched.

`retained.sha256.json` binds this copied evidence. Historical #526/#539 artifacts
remain attributed to their original revisions. New evidence-only publication
commits do not change the executed source identity above; their fresh CI is a
separate observation.

Remaining #80 gaps: resident key/parameter serialization sizes are unavailable
at the accepted upstream boundary; per-job CPU/cost are unavailable. RSS is an
observation; address-space limits are per-process virtual memory; enforced CPU
is resident-key lifetime, including setup. No alternative key export or encoding
is added. Receipt scope remains `numeric_statement_only` /
`applicationBinding:not_proven`; application acceptance belongs to #76, private
packet protection/release integration to #78/#79, and production DP to #64.
