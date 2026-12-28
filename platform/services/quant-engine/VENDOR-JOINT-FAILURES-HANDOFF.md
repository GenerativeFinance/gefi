# GF-M09 joint failures

`gefi_quant.vendor_joint_failures.joint_failures` (`vendor-joint-failures-1.0.0`) lists the pairs of vendors or sub-processors whose joint failure disrupts a critical process that neither disrupts alone. Refs #122.

It takes a `vendor-dependencies-1.0.0` graph, which covers one failing party at a time, and a `maxPairs` limit. A service is down when its vendor or any sub-processor beneath it is down. A process is disrupted when every service for one of its requirements is down.

- `pairs` ranks each pair by the critical processes it adds, and also gives those that one of the two already disrupts alone.
- `processes` marks each critical process as `single_point_of_failure`, `fails_with_two` or `survives_any_two`, with its pairs.
- If there are more than `maxPairs` pairs the call is refused; the list is never cut short.

**Check.** On 120 seeded graphs, every pair of parties matches a direct evaluation of the declared records.

**Limits.** Declared graph only, complete outages only. It gives no probability, correlation, capacity or recovery time, and does not list sets of three or more. Vendor scoring and the replay studies are unchanged. It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_vendor_joint_failures.py -v
```
