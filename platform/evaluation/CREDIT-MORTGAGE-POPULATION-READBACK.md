# Retained credit and mortgage population identities

`credit-mortgage-population-readback-1` reconstructs the members and observed labels of each registered GF-M06 (#119) and GF-M08 (#121) final-attempt population. The generators and partition functions are the original versions. The script reads the two retained reports and their result evidence contracts and verifies the protocol and report byte identities, the whole generated dataset digest, the registered outcome and the archived population counts. It performs no fits, predictions, metrics or holdout reuse.

The compact artifact at `results/credit-mortgage-population-readback-1.json` records each partition's member count and SHA-256 over a canonical JSON array. Credit rows carry loan, lender, channel, origination date and binary label and are sorted by loan ID. Mortgage rows carry loan, servicer, vintage, projection start, observed months and nullable event cause and are sorted by loan ID and projection start. The population names preserve distinct origins and explicitly identify the credit in-sample group. Mortgage eligibility includes current status at the projection start. Exclusions, censoring and eligibility stay visible in the denominators.

This is reconstruction evidence for synthetic cohorts. Credit's archived score digest remains an independent identity. Mortgage has no archived row-level prediction digest. A population digest identifies the reconstructed member and observed-label set and does not establish which live scores or artifacts were consumed. S01 still needs to record the authorized snapshot, attempt and accessed population together in the durable execution transaction. S02 can use these identities when admitting the two already-retained results with their registered statuses. S03 needs the admitted result and supported run capability before presenting it as an executable or authorized study.

From the repository root, generate the artifact at a new path and compare its bytes with the committed file.

```bash
PYTHONPATH=platform/evaluation:platform/services/quant-engine python3 \
  platform/evaluation/credit_mortgage_population_readback.py /tmp/credit-mortgage-readback.json
cmp /tmp/credit-mortgage-readback.json platform/evaluation/results/credit-mortgage-population-readback-1.json
```
