"""Check the Session 07 frozen model references (GF-M54..GF-M60) against their declared cutoffs.

The carry quote as-of date, the fixed-income settlement date and the first macro signal date are
each case's information cutoff. The reversal, statistical arbitrage, pairs and convertible
references are bar-indexed or dateless synthetic inputs, so they are evaluated at the study date.
The statistical arbitrage, convertible lattice and fixed-income price paths use libm floats, so
those studies re-execute every declared check instead of requiring byte-identical observations.
"""
from datetime import datetime, timedelta

from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

STUDY_DATE = "2026-12-04"
OUTCOME = {"code": "controlled outcome code", "errorCode": "controlled outcome code"}


def _instant(value):
    return value if "T" in value else value + "T00:00:00Z"


def _after(value, seconds):
    moment = datetime.fromisoformat(_instant(value).replace("Z", "+00:00")) + timedelta(seconds=seconds)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def _dateless(case):
    return STUDY_DATE


STUDIES = {
    "reversal-detector-2026-12-04": {
        "experiment": "GF-M54", "producer": "gefi_quant.reversal_detector.reversal_detector",
        "input_digest": "572e6329570dda9a1d5b56ca129ea69a79509088002c2dfbece5eae20ef532f6",
        "archive_digest": "099ffba14732cf94e9cdfa3e86a9c7dfd30a7233ee654cd2d2350de8f634ad87",
        "universe": "Frozen synthetic close series with hand-labelled reversals and supplied probabilities.",
        "costs": "Declared per-trade cost and fill delay from each case.",
        "horizon": "Declared prior and horizon bars per case",
        "baseline": "session07-independent-reversal-hand-reference",
        "cutoff": _dateless, "vintage": lambda c: f'bars{len(c["prices"])}',
        "units": {
            **OUTCOME, "computationStatus": "tagged reversal outcome",
            "evaluation.brierScore": "mean squared probability error",
            "evaluation.overall.cumulativeNetReturn": "fractional net return",
            "evaluation.overall.missedReversals": "count of reversals",
            "evaluation.overall.precision": "fraction of signalled reversals",
            "evaluation.overall.recall": "fraction of labelled reversals",
            "labels.0.bar": "bar index", "labels.0.confirmationBar": "bar index",
            "labels.1.bar": "bar index", "labels.1.confirmationBar": "bar index",
            "partitions.0.usableBars": "count of bars",
            "separation.labelFeatureSeparation": "separation status tag",
            "separation.overlappingTargetWindows": "count of overlapping windows",
            "trainingBaseRate": "fraction of training bars",
        },
    },
    "macro-signal-2026-12-04": {
        "experiment": "GF-M55", "producer": "gefi_quant.macro_signal.macro_signal",
        "input_digest": "9f9f0667e4bb96c907dd6223f923746604de6b59cf451870348561414f9c4961",
        "archive_digest": "3cac4280ff453abc2477842e70336487731366db89e7010113b7b7be4ef8e112",
        "universe": "Frozen synthetic release vintages, consensus snapshots and three asset returns.",
        "costs": "Declared turnover cost from each case.",
        "horizon": "Declared one-day signal-to-trade lag and per-event forward return",
        "baseline": "session07-independent-macro-hand-reference",
        "cutoff": lambda c: c["events"][0]["signalOn"], "vintage": lambda c: c["events"][-1]["signalOn"],
        "units": {
            **OUTCOME,
            "events.0.baselines.simpleSurprise": "fractional net return",
            "events.0.baselines.unchangedExposure": "fractional net return",
            "events.0.informationCoefficient": "rank correlation",
            "events.0.netReturn": "fractional net return",
            "events.0.positions.usd": "fraction of capital",
            "events.0.themeAttribution.growth": "fractional gross return",
            "events.0.themeAttribution.inflation": "fractional gross return",
            "events.1.inputsUsed.1.firstReleaseValue": "series release value",
            "events.1.inputsUsed.1.period": "release period (YYYY-MM)",
            "events.1.netReturn": "fractional net return",
            "summary.signal.total": "count of events",
        },
    },
    "carry-trade-2026-12-04": {
        "experiment": "GF-M56", "producer": "gefi_quant.carry_trade.carry_trade",
        "input_digest": "d78712195bdb8d59c2c3224ed02b3379dd427eb67271d6a5b382c880e13746c9",
        "archive_digest": "4a4ce7d51e5176727fb861fb2f33ab5360f2596563aca896e6f9131002139e3a",
        "universe": "One frozen synthetic AUD/JPY forward quote with two daily marks.",
        "costs": "Declared quote funding and hedge costs from each case.",
        "horizon": "Quoted forward tenor from the quote as-of date",
        "baseline": "session07-independent-carry-hand-reference",
        "cutoff": lambda c: c["quote"]["asOf"], "vintage": lambda c: f'{c["pair"]["base"]}{c["pair"]["quote"]}-{c["quote"]["asOf"]}',
        "units": {
            "code": "controlled outcome code", "computationStatus": "tagged carry outcome",
            "expected.carryQuote": "JPY (quote currency)",
            "leverage": "gross notional over capital",
            "quoteAgeDays": "calendar days",
            "realised.decompositionResidual.numerator": "JPY rational residual numerator",
            "realised.totalNetPnl": "JPY (quote currency)",
            "realised.totalNetPnlMinor": "JPY minor units",
            "scenarios.0.carry": "JPY (quote currency)",
            "scenarios.0.markToMarket": "JPY (quote currency)",
            "scenarios.0.tailLossAtDeclaredZ": "JPY (quote currency)",
        },
    },
    "stat-arb-deterministic-2026-12-04": {
        "experiment": "GF-M57", "producer": "gefi_quant.stat_arb.stat_arb",
        "input_digest": "4977215e8c1529c065bc836cde7a1c2e9327bd260d1be718020f9cd0eb5d8c15",
        "archive_digest": "87f9027c27d4c77dc665a5942da63b7665f46cedbb838a537a6ec3bcad246473",
        "universe": "Frozen six-name synthetic universe with one declared delisting.",
        "costs": "Declared turnover cost and per-bar borrow on short gross.",
        "horizon": "Declared signal bars inside each walk-forward test range",
        "baseline": "session07-independent-stat-arb-hand-reference",
        "cutoff": _dateless, "vintage": lambda c: f'folds{len(c["folds"])}', "exact_archive": False,
        "units": {
            **OUTCOME,
            "folds.0.innerValidation": "bar index range",
            "folds.0.listedNames": "count of names",
            "folds.0.multipleTesting.none.candidates": "count of names",
            "folds.0.outOfSample.delistings": "asset identifiers",
            "folds.0.selectedThreshold": "residual z-score",
            "folds.1.listedNames": "count of names",
            "separation.testRanges": "bar index ranges",
        },
    },
    "pairs-trading-2026-12-04": {
        "experiment": "GF-M58", "producer": "gefi_quant.pairs_trading.pairs_trading",
        "input_digest": "09269f95cfc48535f44d9f0167e96c96fab26260d69b872c8522627d0eaae5a2",
        "archive_digest": "d173d30c1ebbbeb5f0f6fe7ff4d7aa7b3248ad641f75ccdf9a802be5e83fba84",
        "universe": "One frozen synthetic pair with a three-bar residual spike.",
        "costs": "Declared per-unit cost and fill delay from each case.",
        "horizon": "Declared rolling fit window and held-out bar range",
        "baseline": "session07-independent-pairs-hand-reference",
        "cutoff": _dateless, "vintage": lambda c: f'bars{len(c["y"])}',
        "units": {
            **OUTCOME,
            "formation.rejectsUnitRoot": "declared critical value comparison",
            "heldOut.timeInPosition": "fraction of held-out bars",
            "heldOut.trades.0.entryBar": "bar index", "heldOut.trades.0.exitBar": "bar index",
            "heldOut.trades.0.grossPnl": "price units per unit of spread",
            "heldOut.trades.0.hedgeRatio": "units of second leg per unit of first",
        },
    },
    "convertible-arb-2026-12-04": {
        "experiment": "GF-M59", "producer": "gefi_quant.convertible_arb.convertible_arb",
        "input_digest": "087dd73aaf4e12254ff53623700078eef05fefb85fb69d2105b9c9c63949e5f6",
        "archive_digest": "597a6174a640956fee522031904844deaed486f614a4920afe89eb0fe11897ba",
        "universe": "Frozen synthetic convertible bonds at the straight-bond and Black-Scholes limits.",
        "costs": "Declared transaction costs from each case.",
        "horizon": "Bond maturity in years from valuation",
        "baseline": "session07-independent-convertible-hand-reference",
        "cutoff": _dateless, "vintage": lambda c: f'{c["bond"].get("id", "bond")}-steps{c["model"].get("steps")}', "exact_archive": False,
        "units": {
            **OUTCOME,
            "checks.continuity": "consistency check outcome", "checks.treeDelta": "consistency check outcome",
            "equityComponent": "price per bond face", "value": "price per bond face",
        },
    },
    "fixed-income-arb-2026-12-04": {
        "experiment": "GF-M60", "producer": "gefi_quant.fixed_income_arb.fixed_income_arb",
        "input_digest": "1df66f4cfe1aeb5dd60f16bc21f04fea8ff6b4ba434a1e83a95e16661b316bec",
        "archive_digest": "e4a5228b05799e97f0628be63012d404093b2770ede127e9336bce29ae7e4b2a",
        "universe": "Two frozen synthetic fixed-coupon bonds with declared yield paths.",
        "costs": "Declared entry and exit costs in basis points of price, repo and haircuts.",
        "horizon": "Settlement date to the last declared path mark",
        "baseline": "session07-independent-fixed-income-hand-reference",
        "cutoff": lambda c: c["settlement"], "vintage": lambda c: f'{c["long"]["id"]}-{c["short"]["id"]}-{c["settlement"]}',
        "exact_archive": False,
        "units": {
            **OUTCOME,
            "entrySpreadBps": "basis points of yield",
            "legs.long.accruedPer100": "rational price per 100 face",
            "legs.long.dirtyPrice": "price per 100 face",
            "legs.long.nextCoupon": "UTC date", "legs.short.accruedPer100": "rational price per 100 face",
            "legs.short.nextCoupon": "UTC date",
            "paths.0.cashFlows.0.date": "UTC date", "paths.0.cashFlows.0.leg": "hedge leg tag",
            "paths.0.convergence": "convergence status tag", "paths.1.convergence": "convergence status tag",
        },
    },
    "strategy-joint-lots-2026-12-27": {
        "experiment": "GF-M75", "producer": "gefi_quant.strategy_joint_lots.construct_joint_lots",
        "input_digest": "02c8a07a2bc3719fbb0072f04290ee58a61c7db5f04129ae13e638660b6e0bc9",
        "archive_digest": "d55c43cb9319a555548d28a19a5a499c7e6c04920679f15bf84ad95f7dc340fe",
        "universe": "Fifteen frozen synthetic portfolios of one or two assets.",
        "costs": "Declared cost steps by share of the daily volume, and quadratic impact.",
        "horizon": "One decision date and the declared signal period",
        "baseline": "gfm75-joint-lots-hand-reference",
        "cutoff": lambda c: c["construction"]["decisionDate"],
        "vintage": lambda c: f'{"-".join(row["assetId"] for row in c["construction"]["portfolio"]["positions"])}-{c["construction"]["decisionDate"]}',
        "units": {
            **OUTCOME, "computationStatus": "portfolio search outcome", "reason": "portfolio search reason", "targets": "absent proposal",
            **{f"targets.{key}": "shares" for key in ("0.targetShares", "0.tradeShares", "1.targetShares")}, "constraints.residuals.byAsset.0.liquiditySlackShares": "shares",
            **{f"objective.{key}": "rational fraction of the portfolio" for key in ("net", "expectedAlpha", "oneWayTurnover")}, "objective.annualisedVariance": "rational variance per year",
            **{key: "rational minor units of currency" for key in ("costs.costChargedMinor", "objective.postCostCashMinor", "objective.preCostCashMinor", "costs.assets.0.tierCostMinor", "costs.assets.0.impactCostMinor")},
            **{f"search.{key}": "count of position sets" for key in ("candidateCount", "feasibleCandidates", "enumeratedCandidates", "rejections.gross", "rejections.turnover", "rejections.post_cost_cash")},
            "search.domainByAsset.0.includeHeld": "whether an odd holding may stay", "signalEligibility.0.status": "signal status tag",
        },
    },
    "pairs-financing-110-2026-12-27": {
        "experiment": "GF-M58", "producer": "gefi_quant.pairs_financing_110.pairs_financing",
        "input_digest": "86c211c42e7199940ba1fd60f748077ca7c531728faf1e828baaeb69eab76245",
        "archive_digest": "5eca0cccefdf12116d70afbd5bbdcdeda8e2b1e5433135f6a3975df95b093439",
        "universe": "Seventeen frozen synthetic price pairs of 7 to 16 closing prices.",
        "costs": "Declared trading cost, slippage, loan rates and funding rates.",
        "horizon": "Two to eight bars after the formation range",
        "baseline": "gfm58-pairs-financing-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: f'{len(c["signal"]["y"])}-{c["signal"]["lookbackBars"]}-{c["signal"]["fillDelayBars"]}',
        "units": {
            **OUTCOME, "computationStatus": "replay outcome",
            **dict.fromkeys(("decisions.0.action", "trades.0.direction", "trades.0.exitReason", "trades.0.status",), "name of a decision or an outcome"),
            **dict.fromkeys(("decisions.0.hedgeRatio", "formation.hedgeRatio", "relationshipStability.meanHedgeRatio", "trades.0.quantities.x", "trades.0.quantities.y",), "units of a leg for one unit of y"),
            **dict.fromkeys(("decisions.0.zScore",), "standard deviations of the earlier residuals"),
            **dict.fromkeys(("falseDiscovery.controlRejectionRate",), "fraction of the control pairs"),
            **dict.fromkeys(("falseDiscovery.controls.0.adfStatistic", "formation.adfStatistic",), "t value of the residual"),
            **dict.fromkeys(("formation.intercept", "rows.2.netPnl", "rows.3.netPnl", "summary.maxDrawdown", "summary.netPnl", "summary.transactionCost", "summary.turnover", "trades.0.borrowCost", "trades.0.entryCost", "trades.0.entryGrossNotional", "trades.0.exitGrossNotional", "trades.0.exitSlippage", "trades.0.fundingCost", "trades.0.grossPnl",), "whole units of currency"),
            **dict.fromkeys(("formation.rejectsUnitRoot",), "whether the t value is below the supplied limit"),
            **dict.fromkeys(("relationshipStability.decisions", "relationshipStability.decisionsWithoutFit", "trades.0.barsHeld",), "count of bars"),
            **dict.fromkeys(("summary.refusedTrades", "summary.scheduledTrades",), "count of trades"),
            **dict.fromkeys(("trades.0.entryBar", "trades.0.exitBar", "trades.0.scheduledExitBar",), "bar index"),
            **dict.fromkeys(("trades.0.recalledLegs", "trades.0.unavailableBorrowLegs",), "names of the legs without a loan"),
        },
    },
    "vendor-risk-120-2026-12-28": {
        "experiment": "GF-M09", "producer": "gefi_quant.vendor_risk_120.assess_vendors",
        "input_digest": "c688ecd7c16b78402800a917f83b4e8272dd69c550d34ad702b0ae0c7b615f0e",
        "archive_digest": "028597e1ad5d4ba98e15cf952eb02751701414b210a0f03d34061144225ec096",
        "universe": "Twenty frozen lists of three approved made-up vendors and one that is not approved.",
        "costs": "None",
        "horizon": "One assessment on one day",
        "baseline": "gfm09-vendor-hand-reference",
        "cutoff": lambda c: "2026-12-28",
        "vintage": lambda c: c["asOf"],
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("approvedSpendMinor",), "minor units of the stated currency"),
            **dict.fromkeys(("excludedNotApprovedVendors.0", "materialChangeCases.0.vendorId", "mergeCandidates", "mergeCandidates.0.normalizedKey", "mergeCandidates.0.vendorIds.0", "mergeCandidates.0.vendorIds.1", "vendors.0.evidenceFreshness.financial.evidenceId",), "named vendor or report"),
            **dict.fromkeys(("materialChangeCases.0.delta.denominator", "materialChangeCases.0.delta.numerator", "materialChangeCases.0.proposedScore", "mergeCandidates.0.approvedSpendShareIfMerged.denominator", "mergeCandidates.0.approvedSpendShareIfMerged.numerator", "spendConcentrationHhi", "spendConcentrationHhi.denominator", "spendConcentrationHhi.numerator", "vendors.0.components.concentration.contribution.denominator", "vendors.0.components.concentration.contribution.numerator", "vendors.0.components.concentration.score", "vendors.0.components.financial.score", "vendors.0.components.financial.score.denominator", "vendors.0.components.financial.score.numerator", "vendors.0.components.operational.score", "vendors.0.components.operational.score.denominator", "vendors.0.components.operational.score.numerator", "vendors.0.compositeBounds.lower.denominator", "vendors.0.compositeBounds.lower.numerator", "vendors.0.compositeBounds.upper.denominator", "vendors.0.compositeBounds.upper.numerator", "vendors.0.compositeScore.denominator", "vendors.0.compositeScore.numerator", "vendors.0.evidenceFreshness.financial.lastObservedRiskScore.denominator", "vendors.0.evidenceFreshness.financial.lastObservedRiskScore.numerator", "vendors.0.knownIncidentScore.denominator", "vendors.0.knownIncidentScore.numerator", "vendors.0.priorScore.denominator", "vendors.0.priorScore.numerator", "vendors.0.publishedScore.denominator", "vendors.0.publishedScore.numerator", "vendors.1.compositeBounds.lower.denominator", "vendors.1.compositeBounds.lower.numerator", "vendors.1.compositeBounds.upper.denominator", "vendors.1.compositeBounds.upper.numerator", "vendors.1.compositeScore.denominator", "vendors.1.compositeScore.numerator", "vendors.1.publishedScore.denominator", "vendors.1.publishedScore.numerator", "vendors.1.weightCoverage.denominator", "vendors.1.weightCoverage.numerator", "vendors.2.components.concentration.contribution", "vendors.2.compositeBounds.lower.denominator", "vendors.2.compositeBounds.lower.numerator", "vendors.2.compositeBounds.upper.denominator", "vendors.2.compositeBounds.upper.numerator", "vendors.2.compositeScore", "vendors.2.compositeScore.denominator", "vendors.2.compositeScore.numerator", "vendors.2.knownIncidentScore.denominator", "vendors.2.knownIncidentScore.numerator", "vendors.2.publishedScore", "vendors.2.publishedScore.denominator", "vendors.2.publishedScore.numerator",), "fraction from 0 to 1"),
            **dict.fromkeys(("materialChangeCases.0.reasons.0", "mergeCandidates.0.conflict", "mergeCandidates.0.matchedOn", "vendors.0.actions.0", "vendors.0.actions.1", "vendors.0.caseOpened", "vendors.0.components.financial.status", "vendors.0.incidentCoverage.status", "vendors.0.nonCurrentComponents.0", "vendors.0.scoreState", "vendors.1.actions.0", "vendors.1.actions.1", "vendors.1.incidentCoverage.status", "vendors.1.scoreState", "vendors.2.actions.0", "vendors.2.incidentCoverage.status",), "calculation outcome"),
            **dict.fromkeys(("vendors.0.evidenceFreshness.financial.ageDays", "vendors.0.incidentCoverage.ageDays", "vendors.1.incidentCoverage.ageDays",), "days"),
            **dict.fromkeys(("vendors.0.incidentCounts.material", "vendors.0.incidentCounts.minor", "withheld.evidenceReceivedAfterAsOf", "withheld.incidentsReportedAfterAsOf",), "count"),
            **dict.fromkeys(("vendors.0.incidentCoverage.requiredFrom",), "date"),
        },
    },
    "payment-router-hand-2026-12-28": {
        "experiment": "GF-M14", "producer": "gefi_quant.payment_router.recommend_route",
        "input_digest": "0cee5fae0d04956c9e30126c99161d67d3479aad5405d00b06c5df1a300f6459",
        "archive_digest": "0229891ff1c13ebf17f144a38cfce1fc8a7417aa85eebae67bed02e9a1f14a91",
        "universe": "Sixteen frozen synthetic payments with one to four possible steps.",
        "costs": "A fixed fee and a share of the amount for each step, as declared.",
        "horizon": "One payment, from its request to its arrival",
        "baseline": "gfm14-payment-hand-reference",
        "cutoff": lambda c: "2026-12-28",
        "vintage": lambda c: c["payment"]["requestTime"][:10],
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("feasibleRoutes.0.hopCount", "feasibleRoutes.1.rank", "search.candidatesEvaluated", "withheldQuotes.count",), "count"),
            **dict.fromkeys(("feasibleRoutes.1.arrivalTime", "recommendedRoute.arrivalTime", "recommendedRoute.earliestQuoteExpiry", "rejectedRoutes.0.hops.1.startTime",), "time in UTC"),
            **dict.fromkeys(("feasibleRoutes.1.landedAmountMinor", "feasibleRoutes.1.totalCostDestinationMinor.numerator", "recommendedRoute.feesByCurrency.GBP", "recommendedRoute.feesByCurrency.USD", "recommendedRoute.hops.0.amountOutMinor", "recommendedRoute.hops.0.fxRoundingResidualMinor.denominator", "recommendedRoute.hops.0.fxRoundingResidualMinor.numerator", "recommendedRoute.hops.1.feeMinor", "recommendedRoute.hops.1.fxRoundingResidualMinor.denominator", "recommendedRoute.hops.1.fxRoundingResidualMinor.numerator", "recommendedRoute.landedAmountMinor", "recommendedRoute.referenceLandedMinor.numerator", "recommendedRoute.totalCostDestinationMinor.numerator", "rejectedRoutes.0.hops.0.amountOutMinor", "rejectedRoutes.0.hops.0.netMinor",), "minor units of the stated currency"),
            **dict.fromkeys(("feasibleRoutes.1.routeId", "recommendedRoute.routeId", "rejectedRoutes.0.rejectionReasons.0.hopId", "rejectedRoutes.0.routeId", "withheldQuotes.quoteIds.0",), "named route, step or quote"),
            **dict.fromkeys(("recommendedRoute", "rejectedRoutes.0.rejectionReasons.0.reason", "rejectedRoutes.1.rejectionReasons.0.reason", "result", "search.searchExhaustive",), "calculation outcome"),
        },
    },
    "macro-signal-120-2026-12-28": {
        "experiment": "GF-M55", "producer": "gefi_quant.macro_signal_120.macro_signal",
        "input_digest": "7ff5713a3040410fd1ee5eb18984a8a3d6a1936f7882e90b7da190e4f5e4385e",
        "archive_digest": "f207c48b97ff7bed5a5fe194b0525ffaa3c0a4f28dfae8cdb3c3c3cfcf87bf17",
        "universe": "Seventeen frozen synthetic calendars with one or two signals.",
        "costs": "One declared rate on each change of a position.",
        "horizon": "One supplied return after each signal",
        "baseline": "gfm55-macro-hand-reference",
        "cutoff": lambda c: "2026-12-28",
        "vintage": lambda c: c["events"][-1]["signalOn"],
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("events.0.baselines.simpleSurprise", "events.0.baselines.unchangedExposure", "events.0.cost", "events.0.grossExposure", "events.0.grossReturn", "events.0.netExposure", "events.0.netReturn", "events.0.positions.bonds", "events.0.positions.dollar", "events.0.positions.shares", "events.0.themeAttribution.growth", "events.0.themeAttribution.inflation", "events.1.baselines.simpleSurprise", "events.1.netReturn", "events.1.positions.bonds", "events.1.positions.dollar", "events.1.positions.shares", "events.1.turnover", "summary.signal.maxDrawdown", "summary.signal.perEvent.mean", "summary.signal.perEvent.standardError", "summary.signal.total", "summary.simpleSurprise.total", "summary.themeAttribution.growth", "summary.themeAttribution.inflation", "summary.turnover", "summary.unchangedExposure.maxDrawdown", "summary.unchangedExposure.total",), "part of the capital"),
            **dict.fromkeys(("events.0.coverage",), "part of the series"),
            **dict.fromkeys(("events.0.grossScaleFactor",), "ratio"),
            **dict.fromkeys(("events.0.informationCoefficient", "summary.meanInformationCoefficient",), "rank correlation"),
            **dict.fromkeys(("events.0.inputsUsed.0.firstPublishedOn", "events.0.inputsUsed.0.latestVintageOn",), "date"),
            **dict.fromkeys(("events.0.inputsUsed.0.firstReleaseValue",), "unit of the series"),
            **dict.fromkeys(("events.0.inputsUsed.0.period", "events.0.inputsUsed.0.series", "events.0.inputsUsed.1.period",), "named period or series"),
            **dict.fromkeys(("events.0.inputsUsed.0.standardisedSurprise", "events.0.inputsUsed.1.standardisedSurprise", "events.0.themeScores.growth", "events.0.themeScores.inflation",), "scales above the expected number"),
            **dict.fromkeys(("summary.informationCoefficientCount",), "signals"),
        },
    },
    "breakout-freshness-2026-12-28": {
        "experiment": "GF-M53", "producer": "gefi_quant.breakout_freshness.breakout_signals_with_freshness",
        "input_digest": "fef1d74fa8e1e2435ce0dac98a96414b5204b19f1f4606bc5052701fbddc5efc",
        "archive_digest": "2bc18f8afe97f2fb72ee932fa1281474c6d0eacd9b0e3af7fa321869b9a92c3d",
        "universe": "Sixteen frozen synthetic price lists of four to eight days.",
        "costs": "One declared cost for buying and selling.",
        "horizon": "One to three days after a breakout",
        "baseline": "gfm53-breakout-hand-reference",
        "cutoff": lambda c: "2026-12-28",
        "vintage": lambda c: c["decisionDate"],
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("asOf", "dataFreshness.newestBar", "events.0.eventDate", "events.0.outcome.availableAt", "events.0.stateObservedAt", "events.1.eventDate", "events.1.stateObservedAt",), "date"),
            **dict.fromkeys(("dataFreshness.ageDays",), "calendar days"),
            **dict.fromkeys(("dataFreshness.status", "events.0.direction", "events.0.signalState", "events.1.direction", "events.1.signalState", "warnings.0",), "named state"),
            **dict.fromkeys(("events.0.distance", "events.0.outcome.costAdjustedReturn", "events.0.outcome.directionalReturn", "events.0.volumeRatio", "events.1.volumeRatio", "metrics.all.falseBreakoutRate", "metrics.all.meanCostAdjustedReturn", "metrics.all.precision",), "ratio"),
            **dict.fromkeys(("events.0.levelPrice", "events.1.levelPrice",), "price in the unit of the input"),
            **dict.fromkeys(("events.0.outcome",), "later return, or none"),
            **dict.fromkeys(("events.0.volatilityRegimeIndex", "metrics.byVolatilityRegime.0.regimeIndex",), "position among the limits"),
            **dict.fromkeys(("events.0.volumeQualified", "events.1.volumeQualified",), "true, false or not known"),
            **dict.fromkeys(("metrics.all.events", "metrics.all.outcomesObserved", "metrics.all.pending", "metrics.all.resolved", "metrics.byVolatilityRegime.0.events", "metrics.volumeQualified.events", "suppressedDuplicateCrossings",), "breakouts"),
            **dict.fromkeys(("metrics.all.meanConfirmationDelayBars",), "days in the price list"),
        },
    },
    "yield-curve-forecast-hand-2026-12-27": {
        "experiment": "GF-M04", "producer": "gefi_quant.yield_curve_forecast.curve_forecast",
        "input_digest": "959d85f0c6713c4e5fdbe44aa749b55db8951053791fb7e014b11c578c841c48",
        "archive_digest": "ea25c10430d01cf6b228bedd7c40897c332e3c50a268b6bffe3dd47502f10c62",
        "universe": "Fourteen frozen synthetic histories of three to six monthly curves with four terms each.",
        "costs": "None: a forecast of rates without a trade.",
        "horizon": "One, two, six or twelve months after the last curve",
        "baseline": "gfm04-yield-curve-forecast-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: c["informationCutoff"][:10],
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("factors.curvature.forecastPercent", "factors.level.forecastPercent", "factors.slope.forecastPercent", "points.0.forecastRatePercent", "points.0.forwardImpliedRatePercent", "points.0.intervalHighPercent", "points.0.intervalLowPercent", "points.0.unchangedRatePercent", "points.1.forecastRatePercent", "points.1.intervalHighPercent", "points.1.intervalLowPercent", "points.1.unchangedRatePercent", "points.3.forecastRatePercent", "points.3.forwardImpliedRatePercent",), "percent per year"),
            **dict.fromkeys(("factors.curvature.method", "factors.level.method", "factors.slope.method", "interval.status",), "named method or state"),
            **dict.fromkeys(("interval.maturedErrors",), "earlier forecasts"),
            **dict.fromkeys(("originPeriod", "targetPeriod",), "calendar month"),
            **dict.fromkeys(("points.0.changeFromOriginBp", "points.0.originFitResidualBp", "points.2.changeFromOriginBp",), "basis points"),
            **dict.fromkeys(("points.0.forecastDiscountFactor", "points.3.forecastDiscountFactor",), "discount factor"),
        },
    },
    "mortgage-path-hand-2026-12-27": {
        "experiment": "GF-M08", "producer": "gefi_quant.mortgage_dated_path.project_mortgage_path",
        "input_digest": "1e8ffb9657ff5c94e28aa244f27ee1a388f6e497cdd561bce28cb5268b63891e",
        "archive_digest": "de1149f03efb45e428b2db2c96aa55e90188bc961e7e65f3d99d168359174cce",
        "universe": "Ten frozen synthetic loans of 800 to 10,000 dollars with two to four months to run.",
        "costs": "Declared loan rate and loss severity.",
        "horizon": "Two or three months after the balance date",
        "baseline": "gfm08-mortgage-path-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: f'{c["loan"]["vintage"]}-{c["scenario"]["asOfDate"]}',
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("periods.0.cashFlowsMinor.defaultedBalance", "periods.0.cashFlowsMinor.interest", "periods.0.cashFlowsMinor.prepaidPrincipal", "periods.0.cashFlowsMinor.scheduledPrincipal", "periods.0.expectedSurvivingBalanceMinor", "periods.0.investorCashMinor", "periods.0.propertyValueMinor", "periods.1.cashFlowsMinor.interest", "periods.1.cashFlowsMinor.prepaidPrincipal", "periods.1.cashFlowsMinor.scheduledPrincipal", "periods.1.expectedSurvivingBalanceMinor", "periods.1.investorCashMinor", "periods.1.propertyValueMinor", "periods.2.cashFlowsMinor.interest", "periods.2.cashFlowsMinor.scheduledPrincipal", "periods.2.investorCashMinor", "scheduledPaymentMinor", "totalsMinor.defaultedBalance", "totalsMinor.interest", "totalsMinor.loss", "totalsMinor.prepaidPrincipal", "totalsMinor.recovery", "totalsMinor.scheduledPrincipal",), "minor currency units"),
            **dict.fromkeys(("periods.0.defaultHazard", "periods.0.prepayHazard", "periods.1.defaultHazard", "periods.1.prepayHazard", "periods.1.survival", "terminal.cumulativeDefault", "terminal.cumulativePrepay", "terminal.survival",), "probability"),
            **dict.fromkeys(("periods.0.incentivePercentagePoints", "periods.1.incentivePercentagePoints",), "percentage points"),
            **dict.fromkeys(("periods.0.ltv", "periods.1.ltv",), "loan as a part of the house value"),
            **dict.fromkeys(("periods.1.calendarMonth",), "calendar month"),
            **dict.fromkeys(("periods.1.loanAgeMonths", "periods.2.loanAgeMonths",), "months"),
            **dict.fromkeys(("terminal.survivorsMatured",), "true or false"),
        },
    },
    "securitization-120-2026-12-27": {
        "experiment": "GF-M50", "producer": "gefi_quant.securitization_120.model_securitization",
        "input_digest": "753513d3a224e59a35f1c61447148033b159968645a56e0f5882ed25da272a1a",
        "archive_digest": "d3ca26fcbdfcdecc7046e63b18166b9b34866e0632aa82721b09f14b43fc401b",
        "universe": "Fourteen frozen synthetic deals with one or two notes on a pool of 1,000 dollars.",
        "costs": "Declared servicing and trustee fees.",
        "horizon": "One to three payment dates after the closing",
        "baseline": "gfm50-securitization-120-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: f'{c["waterfallVersion"]}-{c["closingDate"]}', "exact_archive": False,
        "units": {
            **OUTCOME, "computationStatus": "calculation outcome",
            **dict.fromkeys(("feeArrearsMinor", "periods.0.diversion.divertedToPrincipalMinor", "periods.0.feesPaidMinor", "periods.0.pool.prepaymentMinor", "periods.0.reserve.closingMinor", "periods.0.reserve.drawMinor", "periods.0.residualMinor", "periods.0.tranches.0.closingBalanceMinor", "periods.0.tranches.0.principalPaidMinor", "periods.0.tranches.1.interestArrearsMinor", "periods.0.tranches.1.interestPaidMinor", "periods.0.tranches.1.principalPaidMinor", "periods.0.tranches.1.writedownMinor", "periods.0.triggerTests.0.numeratorMinor", "periods.1.diversion.divertedToPrincipalMinor", "periods.1.pool.defaultMinor", "periods.1.pool.endingBalanceMinor", "periods.1.pool.prepaymentMinor", "periods.1.pool.recoveryMinor", "periods.1.reserve.depositMinor", "periods.1.reserve.releaseMinor", "periods.1.residualMinor", "periods.1.tranches.0.interestPaidMinor", "periods.1.tranches.0.principalPaidMinor", "periods.1.tranches.1.arrearsPaidMinor", "periods.1.tranches.1.interestPaidMinor", "periods.1.tranches.1.principalPaidMinor", "periods.1.tranches.1.writedownMinor", "periods.1.tranches.1.writedownReimbursedMinor", "periods.2.residualMinor", "periods.2.tranches.1.arrearsPaidMinor", "periods.2.tranches.1.writedownReimbursedMinor", "poolSummary.recoveredDefaultsMinor", "poolSummary.recoveriesBeyondHorizonMinor", "poolSummary.unrecoveredDefaultsMinor", "residualTotalMinor", "tranches.0.closingBalanceMinor", "tranches.1.closingBalanceMinor", "tranches.1.interestShortfallMinor", "tranches.1.principalShortfallMinor",), "minor currency units"),
            **dict.fromkeys(("firstDiversion", "periods.0.diversion",), "diversion of interest, or none"),
            **dict.fromkeys(("firstDiversion.cause", "periods.0.diversion.trancheId",), "name"),
            **dict.fromkeys(("firstDiversion.date",), "payment date"),
            **dict.fromkeys(("periods.0.principalMode", "periods.0.triggerTests.0.state", "periods.1.principalMode", "periods.1.triggerTests.0.state", "periods.2.principalMode", "tranches.0.realisedYield.status",), "state"),
            **dict.fromkeys(("periods.0.triggerTests.0.ratio", "periods.1.triggerTests.0.ratio", "tranches.0.cashMultiple", "tranches.1.cashMultiple",), "exact fraction"),
            **dict.fromkeys(("tranches.0.realisedYield.annualRate",), "fraction a year"),
            **dict.fromkeys(("tranches.0.weightedAverageLifeYears", "tranches.1.weightedAverageLifeYears",), "years"),
            **dict.fromkeys(("tranches.1.realisedYield.reason",), "reason for a missing yield"),
        },
    },
    "stat-arb-hand-2026-12-27": {
        "experiment": "GF-M57", "producer": "gefi_quant.stat_arb_causal.stat_arb_causal",
        "input_digest": "18f6502e03090cd996437deb46e14754fbd1e520426da1a11c1f67ac88218bb2",
        "archive_digest": "7bc3360522f1568c913c492d62f38bccd095740b475d4435b2fd7a0627144a7a",
        "universe": "Twelve frozen synthetic markets whose prices move by 25 or -20 percent in each bar.",
        "costs": "Declared turnover cost, loan rate and funding rate per bar.",
        "horizon": "One test range after the training range",
        "baseline": "gfm57-stat-arb-causal-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: f'{len(c["market"])}-{len(c["assets"])}-{c["signalBars"]}-{c["fillDelayBars"]}', "exact_archive": False,
        "units": {
            **OUTCOME, "computationStatus": "replay outcome",
            **dict.fromkeys(("folds.0.candidateScores.0.validationNetPnl", "folds.0.candidateScores.1.validationNetPnl", "folds.0.rows.1.grossPnl", "folds.0.rows.1.weights.a", "folds.0.rows.2.closingExposuresBeforeUnwind.b", "folds.0.rows.2.grossPnl", "folds.0.rows.2.weights.a", "folds.0.rows.2.weights.b", "folds.0.rows.3.grossPnl", "folds.0.rows.3.rebalanceTurnover", "folds.0.rows.3.weights.a", "folds.0.rows.4.rebalanceTurnover", "folds.0.rows.4.terminalTurnover", "summary.borrowCost", "summary.fundingCost", "summary.grossPnl", "summary.maxDrawdownFractionOfInitialCapital", "summary.netPnlFractionOfInitialCapital", "summary.transactionCost", "summary.turnover",), "fraction of the first capital"),
            **dict.fromkeys(("folds.0.fits.a.alpha", "folds.0.fits.b.residualStd",), "return of one bar"),
            **dict.fromkeys(("folds.0.fits.a.beta",), "return of the asset for one unit of market return"),
            **dict.fromkeys(("folds.0.fits.a.lag1Autocorrelation", "folds.0.fits.slow.lag1Autocorrelation",), "correlation"),
            **dict.fromkeys(("folds.0.fits.a.pValueMeanReversion", "folds.0.fits.slow.pValueMeanReversion",), "approximate probability"),
            **dict.fromkeys(("folds.0.innerFormationNames", "folds.0.outerFormationNames", "folds.0.rows.2.unavailableBorrowIds", "folds.0.rows.3.delistedIds", "folds.0.rows.4.unavailablePriceIds",), "names of assets"),
            **dict.fromkeys(("folds.0.multipleTestingSensitivity.benjamini_hochberg.candidateCount", "folds.0.multipleTestingSensitivity.bonferroni.candidateCount", "folds.0.multipleTestingSensitivity.none.candidateCount",), "count of names"),
            **dict.fromkeys(("folds.0.rows.0.reason", "folds.0.rows.1.reason", "folds.0.rows.2.reason", "folds.0.rows.4.reason",), "reason for an empty basket, or none"),
            **dict.fromkeys(("folds.0.rows.2.decisionBar", "folds.0.rows.2.fillBar",), "bar index"),
            **dict.fromkeys(("folds.0.selectedThreshold",), "standard deviations of the residual"),
            **dict.fromkeys(("summary.annualizedSharpeToZeroIIDDiagnostic",), "ratio of mean to deviation for one year"),
        },
    },
    "paper-book-execution-2026-12-27": {
        "experiment": "GF-M73", "producer": "gefi_quant.paper_book_execution.replay_paper_execution",
        "input_digest": "c10ad593972e822c568a701aae56f48a1c26b2ec2c7eed5b842f065ff43bea91",
        "archive_digest": "3d21a6b299122fcabbe1ad43ea407c3f84f233fd57ddab0fb35190f821f66fd8",
        "universe": "Fifteen frozen synthetic orders on four made-up quotes each.",
        "costs": "Quoted spread, a declared fee and a declared charge for missing shares.",
        "horizon": "Four buckets of 250 milliseconds",
        "baseline": "gfm73-paper-book-hand-reference",
        "cutoff": lambda c: "2026-12-27",
        "vintage": lambda c: f'{c["order"]["side"]}-{c["order"]["quantity"]}-{len(c["book"])}',
        "units": {
            **OUTCOME, "computationStatus": "replay outcome",
            **dict.fromkeys(("runs.0.latencyMs", "runs.1.latencyMs",), "milliseconds"),
            **dict.fromkeys(("runs.0.schedules.supplied.averageFillPriceMinor",), "rational minor units of currency per share"),
            **dict.fromkeys(("runs.0.schedules.supplied.buckets.0.bindingLimits", "runs.0.schedules.supplied.buckets.1.bindingLimits",), "names of the limits that stopped a fill"),
            **dict.fromkeys(("runs.0.schedules.supplied.buckets.0.cancelledIocShares", "runs.0.schedules.supplied.buckets.0.displayedShares", "runs.0.schedules.supplied.buckets.0.filledShares", "runs.0.schedules.supplied.buckets.1.filledShares", "runs.0.schedules.supplied.closingPositionShares", "runs.0.schedules.supplied.expiredInTransitShares", "runs.0.schedules.supplied.filledShares", "runs.0.schedules.supplied.unfilledShares", "runs.0.schedules.twap.schedule", "runs.0.schedules.vwap.schedule", "runs.1.schedules.supplied.expiredInTransitShares", "runs.1.schedules.twap.expiredInTransitShares", "runs.1.schedules.twap.filledShares",), "shares"),
            **dict.fromkeys(("runs.0.schedules.supplied.buckets.0.participation", "runs.0.schedules.supplied.completion",), "rational fraction"),
            **dict.fromkeys(("runs.0.schedules.supplied.completionPenaltyMinor", "runs.0.schedules.supplied.executionShortfallMinor", "runs.0.schedules.supplied.feesMinor", "runs.0.schedules.supplied.grossNotionalMinor", "runs.0.schedules.supplied.marketMovementMinor", "runs.0.schedules.supplied.netCashMinor", "runs.0.schedules.supplied.opportunityCostMinor", "runs.0.schedules.supplied.quotedSpreadCostMinor", "runs.0.schedules.supplied.totalShortfallMinor", "runs.0.schedules.twap.totalShortfallMinor", "runs.1.schedules.supplied.totalShortfallMinor", "runs.1.schedules.twap.completionPenaltyMinor", "runs.1.schedules.twap.opportunityCostMinor", "runs.1.schedules.twap.totalShortfallMinor",), "rational minor units of currency"),
            **dict.fromkeys(("runs.0.schedules.supplied.rewardBps", "runs.0.schedules.supplied.totalShortfallBps", "runs.1.schedules.twap.penalizedCostBps", "runs.1.schedules.twap.rewardBps",), "rational basis points of the order at arrival"),
        },
    },
    "fixed-income-arb-101-2026-12-27": {
        "experiment": "GF-M60", "producer": "gefi_quant.fixed_income_arb_101.fixed_income_arb",
        "input_digest": "9a47d011b3465d808845ca21f3927f4ce96ac1f4eea0cefd84f5e8b4778fee9f",
        "archive_digest": "8d3086f69530b7113d7833d6dee27da8a4efa5fb8fcc83efe87d1efd0814f48d",
        "universe": "Seven frozen synthetic pairs of fixed-coupon bonds with declared yield paths.",
        "costs": "Declared entry and exit costs in basis points of price, repo and haircuts.",
        "horizon": "Settlement date to the last declared path mark",
        "baseline": "gfm60-fixed-income-101-hand-reference",
        "cutoff": lambda c: c["settlement"], "vintage": lambda c: f'{c["long"]["id"]}-{c["short"]["id"]}-{c["settlement"]}',
        "exact_archive": False,
        "units": {
            **OUTCOME, "modelVersion": "model version", "entrySpreadBps": "basis points of yield",
            **{f"paths.{n}.marks.0.spreadBps": "basis points of yield" for n in (0, 1)},
            "legs.long.accruedPer100": "rational price per 100 face", "legs.short.accruedPer100": "rational price per 100 face",
            "legs.long.dirtyPrice": "price per 100 face", "legs.short.lots": "count", "hedge.residualDv01": "currency per basis point",
            "initialMarginDemand": "currency", "paths.0.decomposition.repoFinancing": "currency",
            **{f"paths.{n}.convergence": "convergence status tag" for n in (0, 1, 2, 5)},
        },
    },
}


def _split(profile, study):
    def make(cases):
        protocol = Protocol(
            profile, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
            0, tuple(case["id"] for case in cases), study["universe"], study["costs"], study["horizon"],
            "criterion comparisons", study["baseline"], (0,),
        )
        samples = []
        for case in cases:
            cutoff = _instant(study["cutoff"](case["input"]))
            # The frozen reference is evaluated immediately after its information cutoff.
            samples.append(Sample(case["id"], case["id"], cutoff, cutoff, _after(cutoff, 1), study["vintage"](case["input"]), (0,), 0))
        return study_split(protocol, samples)
    return make


def run_s07_model_reference(profile):
    study = STUDIES[profile]
    return frozen_report(profile, study["input_digest"], study["archive_digest"], study["units"], _split(profile, study),
                         study["experiment"], study["producer"], require_exact_archive=study.get("exact_archive", True))


def run_s07_model_references():
    return [run_s07_model_reference(profile) for profile in STUDIES]
