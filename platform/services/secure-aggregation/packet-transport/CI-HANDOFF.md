# Packet research profile CI handoff

[Issue #78](https://github.com/GenerativeFinance/gefi/issues/78) · Canonical source checked at `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`

## Current collection

**No accepted Packet qualification lane is visible on main.** The workflow, runner and evidence inventories have no selector or result mapping for `gefi.upstream-hpke-preflight-candidate.v1`. I found no S02 approval that would authorize extending an existing lane. Merge of #590 provides the opt-in research candidate and its evidence. The approval and CI collection request is still open. [#590 merged scope](https://github.com/GenerativeFinance/gefi/pull/590) · [Owner handoff](https://github.com/GenerativeFinance/gefi/issues/78#issuecomment-7479262010)

| Existing CI path | What it records |
| --- | --- |
| Canonical Python and Rust lanes | The Python selector collects `isolated-transport/tests`. The Rust lane counts the GeFi service tests. Neither invokes `packet-transport/qualify_v2.sh`. |
| Canonical research tier | The required report expects `synthetic-fedavg-seeds` and `public-contribution-sensitivity`. No Packet profile, native case count or Packet evidence digest is bound. |
| Durable transport Linux/netns | The separate durable job invokes the public mTLS transport checks, with its own result schema and bounded evidence. Its job and archive are a separate collection from Packet qualification. |
| Canonical native evidence assessment | The current inventory covers genuine, resources, admitted artifact, durable job and distribution. There is no Packet result entry. |

The [canonical main run](https://github.com/GenerativeFinance/gefi/actions/runs/47954397936) was checked through the GitHub jobs and artifact inventories. The completed base, financial and Required jobs had no Packet job or artifact. The research job was skipped on that push. [#590’s canonical run](https://github.com/GenerativeFinance/gefi/actions/runs/47678277102) likewise lists the base and Required results. Its [companion durable run](https://github.com/GenerativeFinance/gefi/actions/runs/47678277051) lists the composed worker and its two archives.

[Canonical workflow](../../../../.github/workflows/platform-ci.yml) · [Lane selector](../../../ci/run.py) · [Required results](../../../ci/aggregate.py) · [Native artifact inventory](../../../ci/native_profiles.py) · [Public transport workflow](../../../../.github/workflows/durable-native-job.yml)

## Retained Linux evidence

| Retained run | Executed native cases | Scope |
| --- | --- | --- |
| [First Linux preflight](evidence/linux-netns/preflight/report.json) | 17/17 passed, 0 skipped | #606 on Linux Unix users and network namespaces |
| [Unpatched comparison](evidence/linux-netns/unpatched/report.json) | 16/17 passed, 0 skipped | Retains the original failed pre-admission revocation case |
| [Strict Linux preflight](evidence/linux-netns-strict/report.json) | 17/17 passed, 0 skipped | #615 with strict mTLS |
| [Strict client check](evidence/strict-chain-netns/report.json) | 18/18 passed, 0 skipped | Adds the client-direction certificate case |
| [Strict server check](evidence/strict-server-netns/report.json) | 19/19 passed, 0 skipped | Covers all case identities in the current selector |

The 19-case report identifies profile `gefi.upstream-hpke-preflight-candidate.v1` at source `484eaef123e8dd68c8109ec0e5ab5db78eb84971`. Its five source digests match the checked-out driver, bridge, builder and overlay bytes. The report SHA-256 is `c012da1b5298f8d96df53001fd863cf4007faec526c5ca4ccb7598fbed685701`. The [qualification transcript](evidence/strict-server-netns/required-command-stdout-stderr.txt) shows 32 component methods passed before the native matrix. Its SHA-256 is `0073ff11f7f68efeea8935dd131330c38f112a8325628720a1dbe6d56e87fdda`.

The [receipt verification index](evidence/strict-server-netns/receipt-reverification.json) has SHA-256 `6d18244412de24386d60c425c9ada286dd1f3acc9834bbb6b11c32e6ae4e556a`. All seven retained receipt and anchor hash pairs match the index, which records seven successful verification results and the independent `36 / 4 = 9` aggregate. This was an independent hash readback. The native matrix and receipt verifier were not rerun in this assignment. The observed topology used separate Unix users and namespaces on one trusted host whose operator held the bootstrap keys.

## Required lane after S02 approval

1. Add a separately named `packet-research` opt-in canonical dispatch with a `packet_research` required job when selected. Keep approval of the versioned profile and its evidence mapping with S02. Use a clean checkout of the candidate SHA on an ephemeral Linux runner with the Job's required Unix-user and network-namespace privileges, iproute2 and the documented Python/OpenSSL runtime. Disallow fallback to the same-user topology.
2. Use the existing [GeFi qualification entry point](qualify_v2.sh) with the exact versioned profile, `linux-users-netns`, and owner-provided research binaries with verified provenance. The existing entry point requires explicit research opt-in. Validate its binary and overlay identities against the approved provenance. Run the full matrix, with no case selector or abbreviated selector. The current selection is **32 component methods and 19 native cases**, plus seven release receipt verifications. A missing backend, failed method or case, duplicate case ID, skip, mismatched profile or topology, or missing report fails the selected lane.
3. Record the actual counts separately for each of those three checks, including failures and skips. In the same-run artifact, bind the chosen profile, checkout SHA, source digest, topology, provenance, runtime, and the actual checks to a digest manifest. Hash the raw native report, qualification transcript and receipt-verification index, and retain the referenced public receipt and anchor digests. Publish the evidence under `packet-research-<checkout SHA>` and record the archive digest separately from those file digests. Include only public synthetic evidence.
4. Map that artifact and the result into the canonical required-job assessment for the selected research run. Verify values and file digests from the same run and candidate SHA. A prior Linux transcript or a passing public-transport job supplies no missing qualification result.

After owner approval and provisioning, the proposed selected job uses the existing workspace entry point:

```sh
bash platform/services/secure-aggregation/packet-transport/qualify_v2.sh \
  --allow-unreviewed-upstream \
  --native-profile gefi.upstream-hpke-preflight-candidate.v1 \
  --topology linux-users-netns \
  --bin "$PACKET_RESEARCH_BIN" --out "$PACKET_RESEARCH_OUT"
```

The remaining issue dependency is S02 approval and collection of that specific research profile. S01 still owns project authorization and the application admission/release binding. This documentation establishes neither.

## Focused local checks

Run from `platform/`:

```sh
python3 -m unittest discover -s services/secure-aggregation/packet-transport/tests -v
PYTHONPATH=ci python3 -m unittest discover -s ci/tests -p test_runner.py
PYTHONPATH=ci python3 -m unittest discover -s ci/tests -p test_bounded_checks.py
cargo test --locked --manifest-path services/secure-aggregation/Cargo.toml
```

The local GeFi component checks passed **32/32**. The CI runner and bounded-check suites passed **21/21** and **9/9**. The GeFi Rust service passed **4/4** boundary tests. Component checks and CI normalization do not count as Linux Packet executions.
