"""Check the frozen venture and corporate finance reference studies of December 2026 against their plans.

Every case is synthetic, with checks derived by hand; no contract, company or holder is real. The arithmetic is exact, so
the whole archived output has to come back unchanged. As for the Session 07 references, every case is evaluated at the
study date.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

STUDY_DATE = "2026-12-04"
RATIO, COUNT = "exact rational ratio", "count"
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
    "cap-table-s04-2026-12-04": {
        "experiment": "GF-M34",
        "producer": "gefi_quant.cap_table.cap_table",
        "input_digest": "a730fbc7d82e13e5763541f74b36390b52fdf502d2eaaed812eb2640111b1cd7",
        "archive_digest": "9aec0d796b34718375ce9f1c2e792bb3c332774be1204f2740daa8e349731c43",
        "universe": "Eight frozen synthetic share ledgers with common shares, options and an option pool.",
        "costs": "No fee or tax. Shares and prices stay exact.",
        "horizon": "One ledger from its opening date to its as-of date per case",
        "baseline": "gfm34-cap-table-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "field": "input rejection field",
            "fullyDilutedStatus": "tagged completeness status", "ownership.0.holder": "holder id", "unresolvedInstrumentCount": COUNT,
            "awards.0.exercisePriceMinorPerShare": "USD minor units per share", "trace.0.priceExactMinorPerShare": "USD minor units per share exact rational",
            "cashRaisedAndExerciseMinor": POSTED_MONEY, "trace.0.postMoneyMinor": POSTED_MONEY,
            **{path: RATIO for path in ("ownership.0.knownFullyDilutedOwnership", "ownership.0.outstandingOwnership", "unallocatedPoolOwnership")},
            **{path: "shares" for path in ("awards.0.shares", "awards.0.vestedShares", "knownFullyDilutedShares", "outstandingShares", "ownershipResidualShares",
                                           "positions.alice", "positions.emp", "positions.founder", "positions.inv", "trace.0.fullyDilutedResidualShares", "unallocatedPoolShares")},
        },
    },
    "follow-on-s04-2026-12-04": {
        "experiment": "GF-M37",
        "producer": "gefi_quant.follow_on.follow_on",
        "input_digest": "ee3b5695361dd7e1a34d7edd564a3d655b22bad806a13f486fcd43068bc34f2c",
        "archive_digest": "67444d9c2d32f11089c0420852111912b21bd6584770c546c89faab8e8edd73c",
        "universe": "Seven frozen synthetic follow-on rounds of one company with one or two exit scenarios.",
        "costs": "No fee or tax. Amounts spent round half to even to one minor unit.",
        "horizon": "One decision date and one exit date per scenario",
        "baseline": "gfm37-follow-on-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "selectedChoices.0.choice": "tagged choice", "feasibleAllocations": COUNT, "objectiveWeightsAreProbabilities": "boolean",
            "committedReserveMinor": POSTED_MONEY, "remainingReserveMinor": POSTED_MONEY, "objectiveExactMinor": EXACT_MONEY,
            "comparisons.0.options.2.scenarios.0.totalProceedsExactMinor": EXACT_MONEY, "comparisons.0.options.2.scenarios.0.incrementalMoic": RATIO,
            "comparisons.0.options.1.concentration": RATIO,
            **{f"comparisons.0.options.{n}.eligible": "boolean" for n in (1, 2)}, **{f"comparisons.0.options.{n}.ownership": RATIO for n in (1, 2)},
            **{f"scenarioRegretExactMinor.{n}.numerator": "USD minor units exact rational numerator" for n in (0, 1)},
        },
    },
    "capital-budgeting-101-2026-12-15": {
        "date": "2026-12-15",
        "experiment": "GF-M41",
        "producer": "gefi_quant.capital_budgeting_101.capital_budget",
        "input_digest": "d3d6462d7bb6aeda594907e7abb8950f98f0fe6467c63c81290763dc4c40a6ef",
        "archive_digest": "5e0c4438c69e85b77ac2de96b7f515f8b2158284aee0a4c82778a3e251823165",
        "universe": "Seven frozen synthetic capital budgets with one or two projects.",
        "costs": "No fee or tax beyond the supplied cash flows. The displayed present value rounds half to even to one minor unit.",
        "horizon": "Cash flows at equal periods from one valuation date per case",
        "baseline": "gfm41-capital-budgeting-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "field": "input rejection field", "projects.0.irr.status": "tagged return status", "selectedProjectIds": "project ids",
            "feasibleSubsetsEvaluated": COUNT, "projects.0.payback.periodIndex": "period index",
            **{f"projects.0.irr.roots.{n}.ratePerPeriod": "ratio per period" for n in (0, 1)},
            **{f"projects.0.profitabilityIndex.{part}": f"exact rational ratio {part}" for part in ("numerator", "denominator")},
            "projects.0.npvExactMinor": EXACT_MONEY, "projects.1.npvExactMinor": EXACT_MONEY, "selectedNpvExactMinor": EXACT_MONEY,
            "projects.0.npvMinor": POSTED_MONEY, "committedCapitalMinor": POSTED_MONEY, "unusedCapitalMinor": POSTED_MONEY,
        },
    },
    "vc-portfolio-s04-2026-12-04": {
        "experiment": "GF-M33",
        "producer": "gefi_quant.vc_portfolio.vc_portfolio",
        "input_digest": "f08a45194cc3774200ca156820797c318c77e65cbde4d436ef79b00c00548659",
        "archive_digest": "ee9330a5358c4fb8c2d11cd46f6e919d81765218a649822f9fe41a7dbd63b32e",
        "universe": "Seven frozen synthetic funds with one or two holdings.",
        "costs": "No fund fee, carry or tax. Amounts in another currency round half to even to one minor unit.",
        "horizon": "One fund from its start date to its as-of date per case",
        "baseline": "gfm33-vc-portfolio-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "field": "input rejection field", "fundingStatus": "tagged funding status", "fxQuoteIdsUsed": "exchange rate ids",
            "positions.0.stale": "boolean", "positions.1.stale": "boolean", "positions.1.markAgeDays": "days", "positions.0.units": "shares",
            **{path: POSTED_MONEY for path in ("cashPoints.2.cashMinor", "cashPoints.4.cashMinor", "cashResidualMinor", "fundCashMinor", "fundNavMinor", "holdingNavMinor", "navResidualMinor",
                                               "positions.0.navMinor", "positions.0.paidInMinor", "sectorNavMinor")},
            **{path: RATIO for path in ("fundMetrics.dpi", "fundMetrics.rvpi", "fundMetrics.tvpi", "fundMetrics.tvpiResidual", "positions.0.metrics.dpi", "positions.0.metrics.tvpi",
                                        "positions.0.ownership", "staleHoldingNavShare")},
        },
    },
    "fund-performance-101-2026-12-27": {
        "date": "2026-12-27",
        "experiment": "GF-M40",
        "producer": "gefi_quant.fund_performance_101.fund_performance",
        "input_digest": "56a70b366d8b55db9c13be7bfd505c3eb01778d58b061a4ed2f187b8e35bcd61",
        "archive_digest": "78b047c80b4c183bfcb7f81579e11f73c972b4c35c6f6662cc883ca6d22426f9",
        "universe": "Seven frozen synthetic funds, each with a gross and a net series of cash flows.",
        "costs": "Fees, expenses and carry are inside the supplied net series and are not calculated.",
        "horizon": "All flows up to one as-of date per case",
        "baseline": "gfm40-fund-performance-hand-reference",
        "units": {
            "errorCode": "controlled outcome code", "field": "input rejection field", "modelVersion": "model version", "benchmark.status": "tagged benchmark status",
            "gross.dpi.reason": "tagged reason", "gross.irr.reason": "tagged reason", "gross.irr.signChanges": COUNT, "gross.markFreshness.ageDays": "days",
            "gross.markFreshness.status": "tagged mark status", "periodAlignment.status": "tagged date status", "periodAlignment.grossOnly": "dates", "periodAlignment.netOnly": "dates",
            **{path: "tagged ratio status" for path in ("gross.dpi.status", "net.tvpi.status")}, **{f"{name}.irr.status": "tagged return status" for name in ("gross", "net")},
            **{path: POSTED_MONEY for path in ("gross.cashDates.3.netAmountMinor", "gross.paidInMinor", "net.paidInMinor")},
            **{f"{name}.{key}.{part}": f"exact rational ratio {part}" for name in ("gross", "net") for key in ("dpi", "rvpi", "tvpi") for part in ("numerator", "denominator")},
        },
    },
}


def run_venture_reference(profile):
    study = STUDIES[profile]
    day = study.get("date", STUDY_DATE)
    cutoff, label_end = day + "T00:00:00Z", day + "T00:00:01Z"

    def split(cases):
        protocol = Protocol(
            profile, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
            0, tuple(case["id"] for case in cases), study["universe"], study["costs"], study["horizon"],
            "criterion comparisons", study["baseline"], (0,),
        )
        samples = [Sample(case["id"], case["id"], cutoff, cutoff, label_end, f"{profile}-frozen", (0,), 0) for case in cases]
        return study_split(protocol, samples)
    return frozen_report(profile, study["input_digest"], study["archive_digest"], study["units"], split, study["experiment"], study["producer"])


def run_venture_references():
    return [run_venture_reference(profile) for profile in STUDIES]
