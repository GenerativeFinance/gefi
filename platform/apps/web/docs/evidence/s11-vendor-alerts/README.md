# Vendor alert policy history · #122

The model specification at `/models/vendor-risk-aiops` shows a read-only alert lifecycle example from the frozen, public synthetic [#821 reviewer fixture](https://github.com/GenerativeFinance/gefi/pull/821) at `e48df393146410b74c2c88ef9d692d7fa728ef09`. That PR contains the exact [#774 identity inventory](https://github.com/GenerativeFinance/gefi/pull/774) at `d2c88a1754cb30c8439f6bb85be991a71f01eb5e`. The original alert assessment is checked against the archived reviewer attempt and links to the existing reference-authorized receipt. The new display fixture is a separate deterministic projection.

| Stage | Recorded observation |
| --- | --- |
| 20 November 2026 | Case `VR-c20feb2d2d52eeec` stays open under `review-rule-3`, threshold 0.40, proposed 9/20 and published 3/20 held. Its incident evidence is `main-material` version `2026-11-06-r1`. |
| Threshold revision | The fixed teaching policy `review-rule-4-example` raises the threshold to 0.50 on 21 November. Applying only that threshold and version to the old observation leaves 9/20 unchanged and removes its risk-review trigger in the counterfactual. The recorded original case remains open and bound to its original policy. |
| 21 November 2026 | The already-fixtured incident `late-reported`, observed 14 November and available 21 November, becomes eligible. Case `VR-d6a98c1e162dd084` opens under the revised rule at proposed 13/20, with the published score still 3/20. It retains both incident citations and the reasons for review. |

Each record displays the policy version, threshold, policy and assessment hashes, and point-in-time evidence versions and dates. The stale cyber record is visible as excluded evidence, and the alias remains separate. Both cases are open with reviewer disposition unrecorded. The threshold change and time advance exercise only the existing producer and the frozen inputs. The owner score method, weights, source records, and incident data are unchanged. The original failed reviewer attempt and inconclusive incident replay are preserved.

## Reproduce

In an isolated branch checkout with locked dependencies, compose the exact pending #821 head for fixture generation and the dependency tests:

```sh
git fetch origin refs/pull/821/head
git merge --no-commit --no-ff e48df393146410b74c2c88ef9d692d7fa728ef09
export PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation:platform/services/quant-engine
python3 -m gfm09_alert_policy_readback | cmp - platform/apps/web/src/lib/m8/vendor-alert-fixture.json
python3 -m unittest discover -s platform/evaluation/tests -p 'test_gfm09*.py'
python3 -m unittest discover -s platform/services/quant-engine/tests -p 'test_vendor*.py'
(cd platform/apps/api && GEFI_TEST_PYTHON="$(command -v python3)" pnpm exec vitest run src/model-results/vendor-review-evidence.test.ts)
git merge --abort
```

From `platform/apps/web`, run `WEB_TEST_URL=http://127.0.0.1:3288 node scripts/vendor-alert-readback-browser-check.mjs` against the local demo server. Observed at `cce1ea502e508409a6777e759fd39a464fd81f78`: fixture regeneration matched byte-for-byte, 12 evaluation tests, 43 vendor tests, and one reference authorization test passed. Chromium at 1440, 1024 and 390 px verified keyboard access, the pinned source link, exact case/policy/evidence binding after reload, and zero writes or browser errors. The browser fixture requires no pending dependency at runtime.

## Outstanding

The shared page demonstrates recorded synthetic policy and evidence identities. Live alert history still requires the authorized durable case/result/receipt reader and recorded independent reviewer dispositions. The model also requires permitted representative incident histories, independent identity and incident labels, and the wider registered evaluation and activation gates. No source acquisition, score change, alert dispatch, or deployment is part of this slice.
