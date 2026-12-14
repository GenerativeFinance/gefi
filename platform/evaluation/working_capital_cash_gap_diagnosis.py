"""Read-only cash-gap diagnosis for the archived GF-M49-FA development attempt."""

from collections import Counter
from datetime import date
from hashlib import sha256
import json

import synthetic_invoice_dgp as dgp
import working_capital_forecast_experiment as study

DEVELOPMENT = study.RESULTS / "development-attempt-1.json"
PROTOCOL_SHA256 = "f649ba823180d0efaa271f41f752d38d92f8db438490b1d7f7171631f39e32b1"
DEVELOPMENT_SHA256 = "fc072009d871a050cd722fc87e5357bed6a6308211dff93e2f6fb676a71b36b0"
FORECASTS = ("model", "baseline")
FLOWS = ("collections", "payments")


def pinned_json(path, expected_sha256):
    content = path.read_bytes()
    if sha256(content).hexdigest() != expected_sha256:
        raise ValueError(f"retained input digest mismatch: {path.name}")
    return json.loads(content)


def cash_path(opening, collections, payments):
    """Return week-end balances with week zero representing the opening balance."""
    if len(collections) != len(payments):
        raise ValueError("collections and payments must cover the same weeks")
    balances = [opening + sum(collections[:week]) - sum(payments[:week])
                for week in range(len(collections) + 1)]
    trough = min(balances)
    return {
        "balancesMinor": balances,
        "gapMinor": max(0, -trough),
        "firstShortfallWeek": next((week for week, value in enumerate(balances) if value < 0), None),
        "firstTroughWeek": balances.index(trough),
    }


def compare_shortfall(actual, forecast):
    if actual is None:
        return "no_shortfall" if forecast is None else "false_alarm"
    if forecast is None:
        return "missed"
    if forecast == actual:
        return "on_time"
    return "early" if forecast < actual else "late"


def trace_retained_paths(rows, weeks):
    error_total = {method: Counter() for method in FORECASTS}
    timing = {method: Counter() for method in FORECASTS}
    closing_residual = ageing_residual = scheduled_residual = 0
    for row in rows:
        for flow, side in (("collections", "receivables"), ("payments", "payables")):
            status = row["producerStatusMinor"][side]
            ageing_residual = max(ageing_residual, abs(row["openMinor"][side] - sum(map(int, status.values()))))
            scheduled_residual = max(scheduled_residual, abs(sum(row["model"][flow]) - int(status["scheduled"])))
        paths = {}
        for method in ("actual", *FORECASTS):
            flows = row[method]
            collections, payments = (flows[name] for name in FLOWS)
            if len(collections) != weeks or len(payments) != weeks:
                raise ValueError(f"unexpected horizon: {row['id']}")
            path = cash_path(row["openingCashMinor"], collections, payments)
            expected_gap = row["actualCashGapMinor"] if method == "actual" else flows["cashGapMinor"]
            if path["gapMinor"] != expected_gap:
                raise ValueError(f"retained gap mismatch: {row['id']} {method}")
            balances = path["balancesMinor"]
            for previous, closing, collected, paid in zip(balances, balances[1:], collections, payments):
                closing_residual = max(closing_residual, abs(previous + collected - paid - closing))
            paths[method] = path

        for method in FORECASTS:
            paths_actual, paths_forecast = paths["actual"], paths[method]
            gap_error = abs(paths_forecast["gapMinor"] - paths_actual["gapMinor"])
            if gap_error != row[method]["cashGapAbsError"]:
                raise ValueError(f"retained gap error mismatch: {row['id']} {method}")
            error_total[method]["cashGap"] += gap_error
            for flow in FLOWS:
                error_total[method][flow] += sum(abs(f - a) for f, a in zip(row[method][flow], row["actual"][flow]))
            timing[method][compare_shortfall(paths_actual["firstShortfallWeek"], paths_forecast["firstShortfallWeek"])] += 1

    return {
        "accounting": {"rollForwards": len(rows) * weeks * 3, "schedules": len(rows) * 2,
                       "maxClosingResidualMinor": closing_residual, "maxAgeingResidualMinor": ageing_residual,
                       "maxScheduledBucketResidualMinor": scheduled_residual},
        "forecastErrorsMinor": {
            method: {"weeklyCollectionsMae": totals["collections"] / (weeks * len(rows)),
                     "weeklyPaymentsMae": totals["payments"] / (weeks * len(rows)),
                     "cashGapMae": totals["cashGap"] / len(rows),
                     "firstShortfallTiming": timing[method]}
            for method, totals in error_total.items()
        },
    }


def trace_witness(protocol, row):
    selection = protocol["partitions"]["development"]
    # Each entity consumes its RNG stream before the next entity starts. Keeping
    # the registered calendar and stopping at the development prefix preserves their paths.
    data = dgp.generate({**protocol["dgp"], "entities": selection["entityRange"][1]})
    origin = date.fromisoformat(row["origin"]).toordinal()
    if origin not in study.origins_for(data["calendar"], selection["originMonths"]):
        raise ValueError("witness origin outside development")
    entity = next(e for e in data["entities"] if e["id"] == row["entity"])
    weeks = protocol["horizon"]["weeks"]
    opening = row["openingCashMinor"]
    paths = {method: cash_path(opening, *(row[method][flow] for flow in FLOWS))
             for method in ("actual", *FORECASTS)}
    trough = paths["actual"]["firstTroughWeek"]
    components = {}
    for flow, side in (("collections", "receivables"), ("payments", "payables")):
        items, lateness, known_paid = study.known_state(data, entity, origin, side)
        rules = protocol["eligibility"]
        minimum = rules["minReceivablePayments"] if side == "receivables" else rules["minBillPayments"]
        delay, _ = study.trailing_median_delay(lateness, origin, rules["latenessWindowDays"], minimum)
        if delay != row["delayDays"][side]:
            raise ValueError(f"retained delay mismatch: {side}")
        if side == "payables":
            trailing_paid = sum(amount for paid, amount in known_paid if origin - 91 <= paid < origin)
            buffer_weeks = entity["params"]["cashBufferWeeks"]
            if round(buffer_weeks * trailing_paid / 13) != opening:
                raise ValueError("retained opening cash mismatch")
        config, output, forecast = study.model_forecast(items, origin, delay, weeks, side, entity["id"])
        actual = study.actual(items, origin, weeks)
        baseline = study.baseline_forecast(items, origin, weeks)
        if ([actual, forecast, baseline] != [row[m][flow] for m in ("actual", *FORECASTS)]
                or output["amountByStatusMinor"] != row["producerStatusMinor"][side]):
            raise ValueError(f"retained component mismatch: {side}")
        overdue_ids = {item["id"] for item in output["rows"] if item["status"] == "overdue_unresolved"}
        paid_overdue = [0] * weeks
        for original, configured in zip(items, config["invoices"], strict=True):
            paid = original["paid"]
            if configured["id"] in overdue_ids and paid is not None and origin <= paid < origin + 7 * weeks:
                paid_overdue[(paid - origin) // 7] += original["amount"]
        components[flow] = {
            "modelMinusActualThroughTroughMinor": sum(forecast[:trough]) - sum(actual[:trough]),
            "modelMinusActualThroughHorizonMinor": sum(forecast) - sum(actual),
            "openOverdueUnresolvedMinor": int(output["amountByStatusMinor"]["overdue_unresolved"]),
            "actualSettledOverdueByWeekMinor": paid_overdue,
        }

    return {
        "id": row["id"], "regimes": row["regimes"], "delayDays": row["delayDays"],
        "opening": {"cashMinor": opening, "trailingKnownPaidMinor": trailing_paid, "bufferWeeks": buffer_weeks},
        "paths": {method: {**paths[method], **{flow: row[method][flow] for flow in FLOWS}}
                  for method in paths},
        "components": components,
        "modelMinusActualCashAtActualTroughMinor": paths["model"]["balancesMinor"][trough] - paths["actual"]["balancesMinor"][trough],
        "excessGapAbsoluteErrorMinor": row["model"]["cashGapAbsError"] - row["baseline"]["cashGapAbsError"],
    }


def main():
    protocol = pinned_json(study.PROTOCOL, PROTOCOL_SHA256)
    report = pinned_json(DEVELOPMENT, DEVELOPMENT_SHA256)
    rows = report["units"]
    result = trace_retained_paths(rows, protocol["horizon"]["weeks"])
    largest_loss = max(rows, key=lambda row: row["model"]["cashGapAbsError"] - row["baseline"]["cashGapAbsError"])
    result["developmentUnits"] = len(rows)
    result["largestDevelopmentLoss"] = trace_witness(protocol, largest_loss)
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
