# g11 workbench fixture data

`northwind-vc.inputs.json` holds fictional, analyst-entered inputs for the venture round pack
(#1261): Northwind Analytics, project PRJ-014 Atlas Runway Plan. They describe no real company,
round or person, and no dataset is read.

`northwind-vc.json` is generated from those inputs by executing the pinned GF-M32
(`vc-valuation-1.0.0`) and GF-M38 (`runway-1.0.0`) producer functions. Do not edit it by hand.

```bash
cd platform
python3 evaluation/northwind_vc_fixture.py --write   # regenerate after changing the inputs
python3 evaluation/northwind_vc_fixture.py --check   # regenerate in memory; non-zero if the committed bytes differ
```

The file records the input digest, the generating command, each producer's version and pinned
source digests (checked against its declaration before execution), re-execution mismatches and
`outputSha256` over its `results`. Each execution carries `storedRunId: null` and the label
"Fictional record · not a stored run": none is a stored project run. Every grid cell and refusal
case is one execution; nothing is interpolated. `evaluation/tests/test_northwind_vc_fixture.py`
(collected by the `python-evaluation-tests` group of `ci/run.py`) proves regeneration.

## Independent quantitative check

From `platform`, run:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s evaluation/tests -p 'test_northwind_vc*.py' -v
```

The independent check reads the frozen inputs and outputs without importing a
producer. It works backward from the investor's exact target exit proceeds to
price the base and all 12 range-grid cells. The base USD 5m investment seeks
USD 50m at exit. The specified USD 148.5m exit equity and 68% retained stake
give (100/297) required ownership at exit, USD 10.098m post-money and
USD 5.098m pre-money. These are sensitivities under the supplied assumptions.

The cash check independently dates the delayed collections and derives
month-end payments and prorated hiring with Decimal half-to-even arithmetic.
It reconciles every posting and 24 monthly closes. The first policy-floor
breach is 31 October 2028, after the stated 1 July 2028 round. No zero-cash
crossing occurs within the projection. The final USD 623,240.65 balance excludes
USD 394,224.81 of receipts pending beyond the horizon.

When a zero-cash date and a proposed financing date coincide, the existing
comparison treats the runway as reaching that date. Whether funds can cover
obligations that day depends on approved settlement ordering. A model owner
decision is needed before using that comparison as a same-day funding claim.

This check verifies committed synthetic fixtures. The independently authorized
export-only rehearsal and human reproduction remain separate under
[#1270](https://github.com/GenerativeFinance/gefi/issues/1270) and
[#1565](https://github.com/GenerativeFinance/gefi/issues/1565).
