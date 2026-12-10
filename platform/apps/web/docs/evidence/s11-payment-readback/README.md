# Cross-border payment readback · #127

The existing model specification at `/models/cross-border-payment-router` now has a read-only synthetic example, with its executable version still unavailable. The pinned [GF-M14 study](https://github.com/GenerativeFinance/gefi/pull/663) supplies the public synthetic data rights, router and simulator. This uses development-seed training payment `TR-D000-P03` on the USD-to-EUR corridor. A separate projection calls the existing producer once and replays only that route in the simulator. No holdout is generated and no registered attempt is created or overwritten.

| Field | Verified readback |
| --- | --- |
| Quoted fees | EUR 5.78 and USD 17.36 in their own currencies. The page does not add the two currencies. |
| Quote identity | Read at 10:26 UTC and earliest expiry 14:25 UTC on 4 January 2027. Quoted landed amount EUR 1,855.91. |
| Estimated arrival | 18:49 UTC on the same date. The router emits a point estimate from declared hop durations and no interval for this route. |
| Settled outcome supplied | One simulated observation at 18:05 UTC and EUR 1,846.03, with one hidden deduction. This is 44 minutes earlier and EUR 9.88 lower than quoted. |
| Observation withheld | A dedicated URL state retains the exact same quote and estimate across reload. The settlement section shows no observation and contains neither a timestamp nor a landed amount. |
| Source identity | Router `payment-router-1.0.0`, simulator `synthetic-payment-corridor-dgp-1.0.0`, protocol `gfm14-payment-routing-v1`, development seed 14001, and a source link at main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. |

The routing refusal work in [#863](https://github.com/GenerativeFinance/gefi/pull/863) was inspected at `d7fb530e4b46b9e42d349c3dd013fa9415971bff`. The readback only consumes the recorded, feasible development fixture. It does not reinterpret an expired or unavailable candidate as a quote or use either the estimate or missing outcome as settlement. All existing routing, quote decisions and payment execution remain with their owners. The registered protocol and attempt bytes are unchanged.

## Reproduce

From the `platform` directory:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m gfm14_payment_readback_fixture | cmp - apps/web/src/lib/m8/payment-readback-fixture.json
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p 'test_payment*.py'
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p test_gfm14_payment_routing_experiment.py
```

Run the web app in demo mode, then run `WEB_TEST_URL=http://127.0.0.1:3287 node scripts/payment-readback-browser-check.mjs` from `apps/web` with Chromium installed. [Browser observations](browser-observed.json) cover 1440, 1024 and 390 px, with the browser timezone set to America/New_York. Displayed timestamps remained UTC. Keyboard navigation, exact source linking, observation withheld on reload, and return to the same observation passed with no writes or JavaScript page errors. The 35 payment engine tests and 11 registered experiment regression tests passed.

## Remaining issue criteria

The synthetic readback exercises model presentation and provenance. The executable registry version, authorized configuration/snapshot/run/receipt binding, provider quote rights and matched dated fee/settlement outcomes still need owner integration. The synthetic study cannot establish empirical settlement calibration, authenticated quote availability, or live operational utility. The existing research study and its uncertainty retain their original scope.
