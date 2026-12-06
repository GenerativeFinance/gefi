# Workflow communication observations (#80)

`recovery_conformance.py` still executes the normal native binary, independent
admission broker and the existing ten positive/negative/recovery cases. The
measurement helper counts actual HTTP message bytes at two different edges:
client↔verifier and verifier↔broker. It includes status lines, headers and bodies;
the report counts each edge once. No message contents or credentials are stored
by the meter. Per-call client totals reconcile with the whole-edge totals.

This is not a TCP capture or a TLS benchmark. Buffered prefetch, network framing,
failed partial writes, child stdio and unrelated transports are excluded. A
connection sends only bounded byte bodies; file/iterator uploads fail this
measurement profile. Spawn-to-health includes polling and process initialization,
not just cryptographic key generation. The workflow includes readiness and
negative cases; its aggregate latency is not a prove/verify latency benchmark.

The Linux supervisor now records a separate byte-only pipe observation for each
successful setup and attempted job. See [PIPE-MEASUREMENTS.md](PIPE-MEASUREMENTS.md)
for partial-I/O semantics, actual frame reconciliation and the required native
gate. This does not retroactively measure child traffic in older HTTP reports.

At upstream `1a8192fb`, `ResearchSession` keeps its proving and prepared verifying
keys private and exposes their identity digests. Those digests remain in the
actual receipts. Serialized resident-key sizes stay unavailable: no alternate
serialization or key-export API is introduced to fill a measurement cell. Use
separately attributed native supervisor observations for RSS and process limits.
Per-job CPU and cost remain unavailable. None of these measurements establish
application-round binding, private aggregation, DP or financial utility.

Run the real HTTP calibration and the native workflow separately:

```sh
python3.11 -m unittest discover -s platform/services/zk-verifier/conformance-tests -v
python3.11 platform/services/zk-verifier/recovery_conformance.py \
  --binary /absolute/gefi-zk-verifier --out /tmp/fresh-native-workflow \
  --mode research_loopback
```

The calibration has three counted methods: matching actual request/response
counts at both ends of a loopback HTTP exchange; partial consumption without
double counting; and rejection of unavailable/coerced measurements. It needs
loopback permission. Missing native binaries still fail the required executable
gate. Session02 owns canonical collection. This adds no CI or service contract.

Retained `evidence/workflow-message-measurements/` is one supplementary local
repetition on macOS26.5.2 arm64, M3Pro12logical/18GiB, CPython3.11.14. Actual native
binary `023c360a…4773b6` was built with locked Rust1.91.1 at76d858b9; Rust source
and lock are unchanged at the measured8b9cc198. The earlier exact hosted Linux
resource/artifact evidence in #526 remains separate.
