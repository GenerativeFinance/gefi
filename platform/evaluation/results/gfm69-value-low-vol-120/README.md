# GF-M69 value and low-volatility screens 1.2.0: the first measurement failed

`first-result.json` is the first run of the registered experiment, made at commit `6649ac13d1a4db55ec5bfd6a7aa363df12605aaa`. It failed one criterion: in 720 of 720 cases, another unit of the amounts changed the result. The other 14 criteria were met.

The cause was in the measuring code, not in the engine. All eight companies of a case shared one record of the later close. To change the unit, the measuring code multiplied that record by 7 once for each company, so eight times. The price was then above the largest price that is allowed, and the engine refused it.

The next version of the measuring code gives every company its own record. The engine, the plan, its criteria and its thresholds did not change.
