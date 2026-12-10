# GF-M07 retained liquidity evidence

This readback verifies the two original attempts in [#735](https://github.com/GenerativeFinance/gefi/pull/735) at archive revision `19b59f022c5660dc5833fed7d9d730d509faa04b`. It uses the shared experiment-plan, metric and outcome evaluator. It binds the exact protocol, two reports, runner, generator and liquidity producer to [byte-level SHA-256 pins](../ci/gfm07-liquidity-evidence-pins.json). It checks the recorded training and holdout identities against the pins without regenerating populations or bootstrapping the holdout.

The readback checks both stage identities, scenario choices made on the training grid, metric and confidence interval consistency, and the registered firm and class denominators. It independently recomputes balanced accuracy from each retained confusion matrix. The confidence interval bounds are the retained firm-bootstrap bounds and are protected by the exact attempt digest. Each reported criterion and overall outcome is checked with the shared evaluator. The original bytes and both outcomes belong to #735.

| Attempt | Held out | Observed failures | Ladder / baseline scenario | Ladder minus baseline balanced accuracy | Firm-bootstrap 95% interval | Outcome |
| --- | ---: | ---: | --- | ---: | --- | --- |
| Development 1 | 600 | 157 | S3-elevated / S4-severe | +0.052968 | [0.015501, 0.091694] | passed |
| Final 1 | 600 | 152 | S4-severe / S4-severe | +0.012218 | [−0.016711, 0.044100] | inconclusive |

The exact result is in [archived-attempts.json](results/gfm07-liquidity-readback/archived-attempts.json). [#691](https://github.com/GenerativeFinance/gefi/pull/691) supplies separate deterministic deposit-runoff sensitivity under named assumptions. GF-M07 compares a synthetic 30-day cash-survival flag with a survival-ratio baseline. Neither is a regulatory liquidity-ratio test.

**Regulatory blocker `approved_jurisdiction_rule_pack_required`.** LCR and NSFR are both unavailable. A reviewed, approved, effective-dated jurisdiction pack must define the applicable liquid-asset eligibility and caps, the 30-day LCR flow treatment, and the NSFR available/required stable-funding factors and maturity treatment. Regulatory acceptance also needs permitted, mapped institutional balances. The readback provides no durable admission or authorized product activation.

## Reproduce

From the repository root, run the focused tests with the existing API workspace's TypeScript executor.

```sh
cd platform
pnpm --filter @gefi/api exec tsx --test \
  ../../ci/tests/gfm07-liquidity-evidence.test.mts ../../ci/tests/registered-studies.test.mts
cd ..
```

Before #735 lands, export the archive from its pinned Git revision into an isolated directory. This retrieves six files and executes only the readback.

```sh
git fetch origin refs/pull/735/head
archive=$(mktemp -d)
git archive 19b59f022c5660dc5833fed7d9d730d509faa04b \
  platform/evaluation/protocols/gfm07-liquidity-early-warning-v1.json \
  platform/evaluation/results/gfm07-liquidity-early-warning \
  platform/evaluation/gfm07_liquidity_experiment.py \
  platform/evaluation/synthetic_liquidity_firms_dgp.py \
  platform/services/quant-engine/gefi_quant/liquidity_stress.py | tar -x -C "$archive"
cd platform
pnpm --filter @gefi/api exec tsx ../../ci/gfm07-liquidity-evidence.mts "$archive/platform" > "$archive/readback.json"
cmp "$archive/readback.json" evaluation/results/gfm07-liquidity-readback/archived-attempts.json
```

Once all pinned files are in the working tree, omit the archive argument to read them there. Missing artifacts fail closed. The test suite uses small synthetic fixtures so its negative cases also run before #735 lands.
