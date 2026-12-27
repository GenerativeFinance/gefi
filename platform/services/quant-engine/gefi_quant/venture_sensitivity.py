"""How an approved venture valuation moves with each of its four assumptions (#1542).

Every row is a full run of the pinned `vc-valuation-1.0.0` with one input replaced; nothing is interpolated or scaled.
A row the model refuses or cannot value stays in the table with its reason.
"""
from __future__ import annotations

import copy
import hashlib
import json

from .cash import NumericalError, checked
from .vc_valuation import vc_valuation

VERSION = "venture-sensitivity-1.0.0"
MAX_ROWS = 100
MODEL_VERSION = "vc-valuation-1.0.0"
INPUT_DEPENDENCY = "vc-valuation-input"
REQUEST = {"schemaVersion", "projectId", "definitionId", "version", "materialSha256", "approvedOnVersion", "reviewerId", "dependencyId", "modelVersion", "inputSha256", "input"}
DRIVERS = ("exitMultiplePpm", "dilutionPpm", "exitDate", "targetPpm")
UNSUPPORTED = ["probability weights or a most likely value", "liquidation preferences, options and convertible notes", "assumptions that move together", "fair value for accounting"]


def input_digest(config):
    return hashlib.sha256(json.dumps(config, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def _changed(config, driver, value):
    changed = copy.deepcopy(config)
    if driver == "dilutionPpm":
        # One figure for each round already in the approved case, so a scenario cannot add or drop a round unnoticed.
        if not isinstance(value, list) or len(value) != len(changed["dilutionRounds"]):
            raise NumericalError("DILUTION_ROUNDS_MISMATCH", driver)
        for row, ppm in zip(changed["dilutionRounds"], value):
            row["dilutionPpm"] = ppm
    elif driver == "targetPpm":
        changed["target"]["valuePpm"] = value
    else:
        changed[driver] = value
    return changed


def venture_sensitivity(config, approved_sha256, changes):
    """`approved_sha256` is the digest of the input that was approved; any other input needs its own approval first."""
    if input_digest(config) != approved_sha256:
        raise NumericalError("INPUT_NOT_APPROVED", "approvedSha256")
    if not isinstance(changes, dict) or set(changes) != set(DRIVERS) or any(not isinstance(rows, list) for rows in changes.values()):
        raise NumericalError("INPUT_FIELDS", "changes")
    if sum(map(len, changes.values())) > MAX_ROWS:
        raise NumericalError("SENSITIVITY_LIMIT", "changes")
    base = vc_valuation(config)
    if base["computationStatus"] != "computed":
        raise NumericalError("BASE_NOT_VALUED", base["reason"])
    # Dilution is left out only where the approved case has no later round to vary.
    if any(not changes[driver] and not (driver == "dilutionPpm" and not config["dilutionRounds"]) for driver in DRIVERS):
        raise NumericalError("INPUT_FIELDS", "changes")
    base_post, tables = int(base["impliedPostMoneyMinor"]), {}
    for driver in DRIVERS:
        rows = []
        for value in changes[driver]:
            row = {"value": copy.deepcopy(value), "status": "refused", "reason": None, "impliedPreMoneyMinor": None, "impliedPostMoneyMinor": None, "changeInPostMoneyMinor": None,
                   "requiredCurrentOwnership": None}
            try:
                result = vc_valuation(_changed(config, driver, value))
            except NumericalError as error:
                row["reason"] = error.code
            else:
                row |= {"status": result["computationStatus"], "reason": result.get("reason"),
                        **{key: result[key] for key in ("impliedPreMoneyMinor", "impliedPostMoneyMinor", "requiredCurrentOwnership")}}
                if result["computationStatus"] == "computed":
                    row["changeInPostMoneyMinor"] = str(checked(int(result["impliedPostMoneyMinor"]) - base_post))
                    if result["feasibility"] != "feasible":
                        row |= {"status": "infeasible", "reason": result["feasibility"]}
            rows.append(row)
        tables[driver] = rows
    annual = config["target"]["kind"] == "annual_rate"
    return {
        "version": VERSION, "model": base["model"], "modelVersion": base["modelVersion"], "inputSha256": approved_sha256, "currency": base["currency"], "minorDigits": base["minorDigits"],
        "base": {key: base[key] for key in ("impliedPreMoneyMinor", "impliedPostMoneyMinor", "requiredCurrentOwnership", "feasibility")}, "tables": tables,
        "assumptions": ["One assumption changes in each row; the others keep their approved value.", "The exit value is the exit metric times the multiple, less net debt, and never below zero.",
                        "The holding period changes the value through the yearly return target." if annual else
                        "The target is a multiple of money, which has no time in it: the holding period does not change the value here."] + ([] if config["dilutionRounds"] else ["The approved case has no later round, so dilution is not varied."]),
        "unsupported": UNSUPPORTED,
    }


def approved_sensitivity(request, changes):
    """Run the sensitivity on the request the definition register returned for an approved version (`approvedInput`).

    The register decided the approval when it made the request; this function checks that the request is for this model and
    that its input is the one named. It cannot see a withdrawal made afterwards.
    """
    if not isinstance(request, dict) or set(request) != REQUEST or request["schemaVersion"] != "gefi.approved-calculation-input.v1":
        raise NumericalError("INPUT_FIELDS", "request")
    if request["dependencyId"] != INPUT_DEPENDENCY or request["modelVersion"] != MODEL_VERSION:
        raise NumericalError("MODEL_NOT_APPROVED", "request")
    result = venture_sensitivity(request["input"], request["inputSha256"], changes)
    return result | {"definition": {key: request[key] for key in ("projectId", "definitionId", "version", "materialSha256", "approvedOnVersion", "reviewerId")}}
