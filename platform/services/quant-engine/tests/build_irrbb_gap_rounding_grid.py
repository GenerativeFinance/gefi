"""#194: books built to stress the half-even rounding of the irrbb-1.0.0 repricing gap.

The pinned producer rounds each posted gap field (assets, liabilities, gap, cumulative gap) once from its own exact
value, so posted rows need not add up to posted totals. The API reader must accept these outputs and refuse any
single-unit change. This file only builds synthetic inputs and records the pinned producer's outputs for them; it
is not a reference study, not admitted evidence and not an incidence estimate (the grid is chosen to hit ties).

Run from platform/services/quant-engine:  python3 tests/build_irrbb_gap_rounding_grid.py [--check]
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.irrbb import irrbb  # noqa: E402

OUT = QUANT / "tests/irrbb-gap-rounding-observed.json"
DECLARATION = QUANT / "declarations/irrbb-1.0.0.json"
ASSETS = range(10000, 10016)                        # 16 asset principals, minor units
LIABILITIES = (None, 4999, 5000, 5001, 10001, 15003)  # 6 liability choices
TERMS = (2, 3, 4, 6)                                # periods; one bucket edge per period


def instrument(id_, side, kind, notional, term, **extra):
    row = {"id": id_, "side": side, "kind": kind, "notionalMinor": str(notional), "maturityPeriods": term,
           "amortisation": "linear" if kind == "fixed" else ("bullet" if kind == "floating" else None),
           "couponPpm": 0 if kind != "nmd" else None, "spreadPpm": 0 if kind == "floating" else None,
           "replacementSpreadPpm": None, "nmd": None}
    row.update(extra)
    return row


def book(instruments, term, buckets):
    return {"requestedAssurance": "none", "currency": "USD", "minorDigits": 2, "periodsPerYear": 1,
            "niiHorizonPeriods": 1, "balanceSheetTreatment": "run_off", "baseCurvePpm": [0] * term, "floorPpm": None,
            "shocks": [], "gapBucketsPeriods": buckets, "instruments": instruments}


def cases():
    out = []
    for term in TERMS:
        for asset in ASSETS:
            for liability in LIABILITIES:
                rows = [instrument("asset-fixed", "asset", "fixed", asset, term)]
                if liability is not None:
                    rows.append(instrument("liability-fixed", "liability", "fixed", liability, term))
                out.append({"id": f"grid-t{term}-a{asset}-l{liability or 0}", "group": "grid",
                            "input": book(rows, term, list(range(1, term + 1)))})
    # Other instrument kinds and bucket edges that do not align with periods.
    for asset in (10001, 10003):
        nmd = {"ratePpm": 0, "passThroughBeta": "0", "runOffProfile": ["0.333333333333", "0.333333333333", "0.333333333334"]}
        out.append({"id": f"floating-a{asset}", "group": "floating", "input": book(
            [instrument("asset-frn", "asset", "floating", asset, 3), instrument("liability-fixed", "liability", "fixed", 5001, 3)],
            3, [1, 2])})
        out.append({"id": f"nmd-a{asset}", "group": "nmd", "input": book(
            [instrument("asset-fixed", "asset", "fixed", asset, 3), instrument("deposits", "liability", "nmd", 10001, 3, nmd=nmd)],
            3, [1, 2, 3])})
        out.append({"id": f"misaligned-a{asset}", "group": "misaligned", "input": book(
            [instrument("asset-fixed", "asset", "fixed", asset, 6), instrument("liability-fixed", "liability", "fixed", 5001, 6)],
            6, [2, 5])})
    for c in out:
        c["observed"] = irrbb(c["input"])
    return out


def document():
    declaration = json.loads(DECLARATION.read_text())
    return {"purpose": "#194 reader rounding contract; synthetic, not admitted evidence, not an incidence estimate",
            "producer": {"version": declaration["producer"]["version"], "sha256": declaration["producer"]["sha256"]},
            "cases": cases()}


def main():
    producer = sha256((QUANT / "gefi_quant/irrbb.py").read_bytes()).hexdigest()
    if producer != json.loads(DECLARATION.read_text())["producer"]["sha256"]:
        raise SystemExit("irrbb.py does not match its declaration; refusing to record")
    text = json.dumps(document(), separators=(",", ":"), sort_keys=True) + "\n"
    if "--check" in sys.argv:
        raise SystemExit(0 if OUT.read_text() == text else "irrbb-gap-rounding-observed.json is stale")
    OUT.write_text(text)


if __name__ == "__main__":
    main()
