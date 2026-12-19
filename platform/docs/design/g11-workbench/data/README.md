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
