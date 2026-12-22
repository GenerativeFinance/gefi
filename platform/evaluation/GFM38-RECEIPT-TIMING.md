# GF-M38 conditional receipt timing

The registered GF-M38-RT study samples entire three-month delay blocks from 96 mature synthetic training cohorts. A visible stable/strained condition selects the matching training blocks. The pooled bootstrap uses all mature blocks. The due-date baseline assumes zero delay. Each cohort runs its own invoice values, due dates and monthly costs through the unchanged `runway-1.0.0` calculator. Invoices settling at or after the horizon remain pending. Every dated running balance and the identity between invoices, posted cash and pending receipts are counted.

The protocol was published at `d3dfc1a4`. Development and final attempts are retained separately. On all 64 final cohorts, mean monthly CRPS was 11,207.55 minor units for due dates, 6,665.27 for pooling and 3,545.73 for conditioning. The paired 95% cohort-bootstrap interval for conditional minus due-date CRPS was [−10,438.14, −5,056.42]. Cash-floor Brier scores were 0.18750, 0.08041 and 0.01976. The conditional nominal 80% interval covered 98.44%, with a mean width of 22,580.35 minor units, so observed coverage was conservative on this invented population. The pooled sample produced more different cash paths on average (7.97 versus 6.38). Status passed the registered criteria. [Protocol](protocols/gfm38-receipt-timing-v1.json) · [Final attempt](results/gfm38-receipt-timing/final-attempt-1.json)

From `platform/`, run:

```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm38_receipt_timing.py -v
timeout 60 python evaluation/gfm38_receipt_timing.py final /fresh/path/attempt.json
```

The conditional dependence is present by construction. The conditional result assumes the stable/strained label is correct at every origin; it does not show that such a label can be obtained, or how the forecast performs when the label is wrong. Real invoice timestamps, customer-level holdouts, source rights and independent calibration remain necessary for broader use. Project execution and alert delivery stay with their existing owners. No earlier benchmark or attempt was modified.
