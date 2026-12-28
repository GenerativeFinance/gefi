"""GF-M05 commodity-flow-interface-1.1.0: weekly flows from ship records, where the last record received speaks for its chain.

The input is that of version 1.0.0, which stays unchanged. That version keeps an older record when a revision has no confirmed
arrival yet. A third record then counts beside the first one, so one ship can count twice. Here:
- of a record and its revisions, only the last one received by asOf counts, and only once its arrival is confirmed;
- a supplied factor may not contradict a fixed one, such as 1,000 kg in a tonne;
- dates at the end of the calendar do not stop the calculation.
"""
from datetime import timedelta
from fractions import Fraction as F

from .cash import NumericalError
from .commodity_flow_interface import _week
from .commodity_flows import BUILT_IN, CANONICAL, SOURCE_PRIORITY, converter, week_of
from .forecast_common import choice, number, rows, text, utc
from .reference_common import blocked, fields, identity, integer, metadata, ratio

VERSION = "commodity-flow-interface-1.1.0"
RECORD = "recordId sourceId sourceType vesselId loadPort dischargePort departedAt arrivedAt cargoClass quantity unit revisionOf receivedAt relativeError"


def read_units(c):
    units = c["canonicalUnits"]
    if not isinstance(units, dict) or not 1 <= len(units) <= 20:
        raise NumericalError("INPUT_FIELDS", "canonicalUnits")
    for cargo, unit in units.items():
        identity(cargo, "canonicalUnits")
        choice(unit, CANONICAL, f"canonicalUnits.{cargo}")
    convert = converter(units, c["conversions"])
    for i, row in enumerate(c["conversions"]):
        fixed = F(1) if row["fromUnit"] == row["toUnit"] else BUILT_IN.get((row["fromUnit"], row["toUnit"]))
        if fixed is not None and F(row["factor"]) != fixed:
            raise NumericalError("CONVERSION_CONTRADICTS_DEFINITION", f"conversions.{i}.factor")
    return units, convert


def read_corridors(c):
    names, lanes = [], {}
    for i, row in enumerate(rows(c["corridors"], "corridors", 100, 1)):
        fields(row, "id loadPorts dischargePorts", f"corridors.{i}")
        if identity(row["id"], f"corridors.{i}.id") in names:
            raise NumericalError("DUPLICATE_CORRIDOR", f"corridors.{i}")
        names.append(row["id"])
        ports = [[identity(port, f"corridors.{i}.{key}") for port in rows(row[key], f"corridors.{i}.{key}", 100, 1)] for key in ("loadPorts", "dischargePorts")]
        for lane in ((a, b) for a in ports[0] for b in ports[1]):
            if lane in lanes:
                raise NumericalError("OVERLAPPING_CORRIDOR", f"corridors.{i}")
            lanes[lane] = row["id"]
    return names, lanes


def read_records(c, units, convert):
    records = {}
    for i, row in enumerate(rows(c["observations"], "observations", 100000)):
        at = f"observations.{i}"
        fields(row, RECORD, at)
        if identity(row["recordId"], f"{at}.recordId") in records:
            raise NumericalError("DUPLICATE_RECORD", f"{at}.recordId")
        choice(row["sourceType"], SOURCE_PRIORITY, f"{at}.sourceType")
        for key in ("sourceId", "vesselId", "loadPort", "dischargePort"):
            identity(row[key], f"{at}.{key}")
        if row["cargoClass"] not in units:
            raise NumericalError("UNDECLARED_CARGO_CLASS", f"{at}.cargoClass")
        left, arrived, received = (utc(row[key], f"{at}.{key}") for key in ("departedAt", "arrivedAt", "receivedAt"))
        if arrived < left:
            raise NumericalError("VOYAGE_ORDER", at)
        if received < arrived and row["sourceType"] == "customs":
            raise NumericalError("CUSTOMS_BEFORE_ARRIVAL", f"{at}.receivedAt")
        quantity, method = convert(row["cargoClass"], row["unit"], number(row["quantity"], f"{at}.quantity", 0, 10 ** 12), f"{at}.unit")
        records[row["recordId"]] = {**row, "left": left, "arrived": arrived, "received": received, "amount": quantity, "method": method,
                                    "error": number(row["relativeError"], f"{at}.relativeError", 0, 1)}
    revised = {}
    for name, row in records.items():
        if row["revisionOf"] is None:
            continue
        parent = records.get(identity(row["revisionOf"], f"{name}.revisionOf"))
        if parent is None or parent["received"] >= row["received"] or parent["vesselId"] != row["vesselId"]:
            raise NumericalError("REVISION_CHAIN", name)
        if row["revisionOf"] in revised:
            raise NumericalError("REVISION_FORK", "revisionOf")
        revised[row["revisionOf"]] = name
    return records, revised


def voyages_of(records, tolerance):
    """Records of one ship, corridor and cargo whose voyages overlap are one voyage. Customs speak before AIS, and AIS before satellites."""
    voyages = []
    for row in sorted(records, key=lambda r: (r["vesselId"], r["corridor"], r["cargoClass"], r["left"], r["recordId"])):
        key = row["vesselId"], row["corridor"], row["cargoClass"]
        if voyages and voyages[-1]["key"] == key and row["left"] - voyages[-1]["end"] <= tolerance:
            voyages[-1]["rows"].append(row)
            voyages[-1]["end"] = max(voyages[-1]["end"], row["arrived"])
        else:
            voyages.append({"key": key, "end": row["arrived"], "rows": [row]})
    for voyage in voyages:
        latest = max(row["received"] for row in voyage["rows"])
        best = min(voyage["rows"], key=lambda r: (SOURCE_PRIORITY[r["sourceType"]], latest - r["received"], r["recordId"]))
        yield best, sorted(row["recordId"] for row in voyage["rows"])


def estimate_observed_flows(c):
    fields(c, "asOf canonicalUnits conversions corridors observations coverage weeks minCoverage overlapToleranceHours requestedAssurance", "flows")
    meta = metadata(c, "GF-M05", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    as_of = utc(c["asOf"], "asOf")
    units, convert = read_units(c)
    corridors, lanes = read_corridors(c)
    weeks = [_week(week, f"weeks.{i}") for i, week in enumerate(rows(c["weeks"], "weeks", 520, 1))]
    if len(set(weeks)) != len(weeks):
        raise NumericalError("DUPLICATE_WEEK", "weeks")
    floor = number(c["minCoverage"], "minCoverage", 0, 1)
    tolerance = timedelta(hours=integer(c["overlapToleranceHours"], 0, 240, "overlapToleranceHours"))
    coverage = {}
    for i, row in enumerate(rows(c["coverage"], "coverage", 52000)):
        fields(row, "corridorId week fraction", f"coverage.{i}")
        key = row["corridorId"], _week(row["week"], f"coverage.{i}.week")
        if row["corridorId"] not in corridors or key in coverage:
            raise NumericalError("COVERAGE_KEY", f"coverage.{i}")
        coverage[key] = number(row["fraction"], f"coverage.{i}.fraction", 0, 1)
    records, revised = read_records(c, units, convert)

    counts = dict.fromkeys(("notYetReceived", "supersededRevisions", "unmappedLane", "mergedDuplicates", "provisionalArrival"), 0)
    counted = []
    for name, row in records.items():
        lane = lanes.get((row["loadPort"], row["dischargePort"]))
        if row["received"] > as_of:
            counts["notYetReceived"] += 1
        elif name in revised and records[revised[name]]["received"] <= as_of:
            counts["supersededRevisions"] += 1
        elif row["received"] < row["arrived"]:
            counts["provisionalArrival"] += 1
        elif lane is None:
            counts["unmappedLane"] += 1
        else:
            counted.append({**row, "corridor": lane})
    voyages, inside = [], {}
    for best, names in voyages_of(counted, tolerance):
        counts["mergedDuplicates"] += len(names) - 1
        week = week_of(best["arrived"])
        inside.setdefault((best["corridor"], week, best["cargoClass"]), []).append((best["amount"], best["error"]))
        voyages.append({"voyageId": best["recordId"], "corridor": best["corridor"], "cargoClass": best["cargoClass"], "week": week, "quantity": ratio(best["amount"]),
                        "relativeError": ratio(best["error"]), "source": best["sourceType"], "conversion": best["method"], "mergedRecordIds": names})
    cells = []
    for corridor in corridors:
        for week in weeks:
            share = coverage.get((corridor, week))
            flag = "coverage_unavailable" if share is None else "sufficient" if share >= floor else "insufficient_coverage"
            for cargo in sorted(units):
                found = inside.get((corridor, week, cargo), [])
                observed, error = sum((q for q, _ in found), F(0)), sum((q * e for q, e in found), F(0))
                known = flag == "sufficient"
                cells.append({"corridorId": corridor, "week": week, "cargoClass": cargo, "unit": units[cargo], "coverage": text(share), "coverageFlag": flag,
                              "observedQuantity": text(observed), "voyages": len(found), "estimate": text(observed) if known else None,
                              "interval": {"lower": text(observed - error), "upper": text(observed + error), "method": "linear sum of source-declared relative errors"} if known else None})
    return {**meta, "computationStatus": "completed", "asOf": c["asOf"], "cells": cells, "voyages": voyages, "counts": counts,
            "priceImpact": {"status": "unavailable", "reason": "SEPARATE_VERSIONED_MODEL_REQUIRED"},
            "limitations": ["an estimate is the sum of the records that count: nothing is added for ships that were not seen",
                            "records of one voyage are not added up: one of them gives the quantity",
                            "ships are told apart by the supplied names only"]}
