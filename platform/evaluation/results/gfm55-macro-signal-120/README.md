# GF-M55 macro signal 1.2.0: the first measurement failed

`first-result.json` is the first run of the registered experiment, made at commit `4a5c9701409df92350dc93436d2f34bf841a6178`. It failed: 6 of 186 executions that hide later numbers gave another answer. All other criteria were met, with 268 executions.

The cause was in the measuring code, not in the engine. It shortens the input to what was known at a signal. In the quarterly case nothing had come out at the first signal, so the list of releases was empty. The engine refuses an empty list, and the registered plan demands that refusal (`no-releases`). The same case is counted six times, once for each policy and simple rule.

The next version of the measuring code keeps the first release that comes out later when nothing was known yet. The engine must then ignore that release. The engine, the plan, its criteria and its thresholds did not change.
