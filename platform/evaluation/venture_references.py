"""Check the frozen venture and corporate finance reference studies of 4 December 2026 against their plans.

Every case is synthetic, with checks derived by hand; no contract, company or holder is real. The arithmetic is exact, so
the whole archived output has to come back unchanged. As for the Session 07 references, every case is evaluated at the
study date.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

STUDY_DATE = "2026-12-04"
CUTOFF, LABEL_END = STUDY_DATE + "T00:00:00Z", STUDY_DATE + "T00:00:01Z"
SHARES, EXACT_MONEY, POSTED_MONEY = "shares exact rational", "USD minor units exact rational", "USD posted minor units"
STUDIES = {
    "conversion-s04-2026-12-04": {
        "experiment": "GF-M36",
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
            "instruments.0.amountResidualExactMinor": EXACT_MONEY,
            "instruments.0.accruedInterestMinor": POSTED_MONEY, "instruments.0.conversionAmountMinor": POSTED_MONEY,
        },
    },
    "waterfall-s04-2026-12-04": {
        "experiment": "GF-M35",
        "producer": "gefi_quant.waterfall.distribute_waterfall",
        "input_digest": "22f4e703cc24c14afe09a6636ee987ce013b42d4e732790a7e193e20ddec96e4",
        "archive_digest": "389f812d73e6a2d028acddd7fbf51f43b07ebf0dd7c63573bd8aaf8c20bbdbca",
        "universe": "Eight frozen synthetic sales with common, non-participating and capped participating share classes.",
        "costs": "No debt, fee or tax. The proceeds are what the share classes receive together.",
        "horizon": "One distribution per case",
        "baseline": "gfm35-waterfall-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "field": "input rejection field",
            "classes.1.election": "tagged conversion choice", "classes.1.participationCapMinor": POSTED_MONEY,
            **{f"classes.{n}.payoutMinor": POSTED_MONEY for n in range(3)},
            **{f"classes.{n}.payoutExactMinor": EXACT_MONEY for n in range(2)},
        },
    },
}


def run_venture_reference(profile):
    study = STUDIES[profile]

    def split(cases):
        protocol = Protocol(
            profile, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
            0, tuple(case["id"] for case in cases), study["universe"], study["costs"], study["horizon"],
            "criterion comparisons", study["baseline"], (0,),
        )
        samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{profile}-frozen", (0,), 0) for case in cases]
        return study_split(protocol, samples)
    return frozen_report(profile, study["input_digest"], study["archive_digest"], study["units"], split, study["experiment"], study["producer"])


def run_venture_references():
    return [run_venture_reference(profile) for profile in STUDIES]
