# GF-M73 paired paper simulator comparison

This public synthetic run compares the exact #755 seed-17 completion-aware export against the arrival-front-loaded and TWAP controls. The two-bucket table is frozen from the worked artifact, including its greedy first action and final-bucket inventory rule. No fitting, seed selection or reuse of the earlier final holdout occurred. The five failures from GF-M73-SYN1 retain their original protocol and results. [Preregistration](protocols/gfm73-paper-transfer-v1.json) · [Previous study](GFM73-SYNTHETIC-EXECUTION.md)

Each pair shares the parent order, forecast, market volume, exogenous midpoint path, arrival/terminal marks and the same 5,000 bps residual-share penalty. The linear simulator fills against participation capacity with temporary impact and no fees. The #753 replay uses displayed depth, spread, IOC cancellation, fees and a one-bucket delay in the latency case. At each bucket start the learned policy uses its fixed forecast capacity and acknowledged fills from prior buckets. It never receives the current book, future quote, or terminal mark. The baselines submit their fixed forecast-only schedules. Child orders arriving after the horizon remain visible as expired intent.

The score adds fill cost against arrival, fees, the terminal mark on every unfilled share and the common completion penalty. Every basis-point figure uses the full parent arrival notional. Tail cost is the mean of the two most costly of six paths, including unfinished orders. Every all-missing-liquidity row scores 5,500 bps under the frozen mark and penalty. This large scenario penalty is illustrative. Sampling uncertainty and empirical execution performance remain unmeasured.

| Simulator | Policy | Complete orders / 6 | Filled / 60 shares | Mean penalized bps | Worst-third mean bps | Over-cap proposals |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Linear impact | Learned | 3 | 42 | 1,835.71 | 3,908.00 | 2 |
| Linear impact | Arrival | 2 | 31 | 2,690.87 | 5,050.00 | 2 |
| Linear impact | TWAP | 3 | 42 | 1,731.13 | 3,908.00 | 1 |
| Displayed book | Learned | 2 | 39 | 1,812.88 | 4,136.56 | 1 |
| Displayed book | Arrival | 2 | 24 | 3,019.15 | 5,360.40 | 1 |
| Displayed book | TWAP | 1 | 34 | 2,212.18 | 4,136.56 | 1 |

TWAP ranked first by mean penalized cost under linear impact, and the learned policy ranked first in the displayed book. Arrival ranked third in both. Learned and TWAP tied on tail cost within each simulator. All 36 trajectories reconcile, including six all-missing-liquidity rows and eight over-cap proposals. No executed fill violated the constraints. [Exact results and bucket ledgers](results/gfm73-paper-transfer-v1.json)

## Reproduce or verify

The registration was published at `a929082ca3aa820add1e969b3dfb5e3f46ee8997` before scoring. The run used `4394ce46251336c2508560148ffcc11e333e6583`, CPython 3.12.14 and a 20-second wall limit. The retained report SHA-256 is `8504d44ad5f730d6f1b3b7ca5db9b02a91f84529d59d7f603636c6d55a05d7b8`. The read-only command uses the independent ledger and requires neither pending PR to be installed.

```bash
cd platform
python evaluation/execution_paper_transfer.py --verify evaluation/results/gfm73-paper-transfer-v1.json
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_execution*.py'
```

To reproduce with the exact pinned inputs, run this from the repository root. Fetching supplies source and the worked export. Scoring itself is offline. The output is written only to a new file.

```bash
git fetch origin refs/pull/753/head refs/pull/755/head
deps=$(mktemp -d)
git show 74c578075f23832bdd48cb6550e3c79425f7a920:platform/services/quant-engine/gefi_quant/paper_book_execution.py > "$deps/paper_book_execution.py"
git show 87958dd7d8326da6dafc786bcc7587faa7e4e529:platform/services/quant-engine/declarations/execution-completion-policy-1.0.0-example.json > "$deps/policy.json"
timeout 20s python platform/evaluation/execution_paper_transfer.py \
  --paper-source "$deps/paper_book_execution.py" --policy-worked "$deps/policy.json" --out "$deps/replay.json"
cmp "$deps/replay.json" platform/evaluation/results/gfm73-paper-transfer-v1.json
```

The original model issue remains open. A market comparison needs permitted timestamped order-book, volume and execution snapshots with documented decision clocks, rights and independent out-of-time regimes. Canonical admission and product integration still need the candidate producer declarations, authorized execution, durable per-attempt evidence, and workspace availability and failure states. [#185](https://github.com/GenerativeFinance/gefi/issues/185) · [Displayed-book source PR](https://github.com/GenerativeFinance/gefi/pull/753) · [Completion-policy source PR](https://github.com/GenerativeFinance/gefi/pull/755)
