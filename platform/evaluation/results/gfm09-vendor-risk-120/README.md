# GF-M09 vendor risk 1.2.0: the first measurement failed

`first-result.json` is the first run of the registered experiment, made at commit `41039ef9db39fcd73299ede717f802d6c136e45d`. It failed: 12 of 70 comparisons of the possible duplicates disagreed. All other criteria were met, with 105 executions.

The cause was in the measuring code, not in the engine. Both sides found the same groups of vendors in every list. The engine lists them by the rule that joins them and then by the name or tax number they share. The measuring code listed them in the order of their first vendor.

The next version of the measuring code sorts its groups in the same way. The engine, the plan, its criteria and its thresholds did not change.
