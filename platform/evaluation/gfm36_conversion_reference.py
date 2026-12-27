"""Check the frozen GF-M36 conversion-s04-2026-12-04 reference study against its plan (#149).

Seven synthetic SAFE and note cases with 21 checks derived by hand. The money is made up and no instrument is a signed one.
The arithmetic is exact, so the whole archived output has to come back unchanged. As for the Session 07 references, every
case is evaluated at the study date.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

PROFILE = "conversion-s04-2026-12-04"
STUDY_DATE = "2026-12-04"
CUTOFF, LABEL_END = STUDY_DATE + "T00:00:00Z", STUDY_DATE + "T00:00:01Z"
SHARES = "shares exact rational"
STUDY = {
    "producer": "gefi_quant.conversion.convert_instruments",
    "input_digest": "33f0a6c000b07b049cf789917a1754c946ded775d83cc9fd85271ff1ebc314ae",
    "archive_digest": "748c4de0cb41e0c37a4009d80c65fa9db42a4b432d52faaff7f73f132e30a58b",
    "universe": "Seven frozen synthetic financings with pre-money and post-money SAFEs and one interest-bearing note.",
    "costs": "No fee or tax. Interest is simple and rounded half to even to one minor unit.",
    "horizon": "One conversion date per case",
    "baseline": "gfm36-conversion-hand-reference",
    "units": {
        "errorCode": "controlled outcome code", "field": "input rejection field",
        "instruments.0.bindingRule": "tagged conversion rule",
        "instruments.0.conversionPriceExactMinorPerShare": "USD minor units per share exact rational",
        "instruments.0.conversionShares": SHARES, "newMoneyShares": SHARES, "postFinancingShares": SHARES, "totalConversionShares": SHARES,
        "instruments.0.amountResidualExactMinor": "USD minor units exact rational",
        "instruments.0.accruedInterestMinor": "USD posted minor units", "instruments.0.conversionAmountMinor": "USD posted minor units",
    },
}


def _split(cases):
    protocol = Protocol(
        PROFILE, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
        0, tuple(case["id"] for case in cases), STUDY["universe"], STUDY["costs"], STUDY["horizon"],
        "criterion comparisons", STUDY["baseline"], (0,),
    )
    samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{PROFILE}-frozen", (0,), 0) for case in cases]
    return study_split(protocol, samples)


def run_gfm36_conversion_reference():
    return frozen_report(PROFILE, STUDY["input_digest"], STUDY["archive_digest"], STUDY["units"], _split, "GF-M36", STUDY["producer"])
