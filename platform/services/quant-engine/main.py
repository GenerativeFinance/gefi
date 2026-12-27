"""Demonstration quant service: an unauthenticated runway example, FastAPI + NumPy.

Model runs do not come through here. They use the API's own pinned producers, and this service stays a demo with no
second execution path (#1258 row 6, ADR-0003). The API reads its address only to check that it is up.
"""

from __future__ import annotations

import math
import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.environ.get("GEFI_MODE") != "demo":
        raise RuntimeError("GEFI_MODE=demo is required: the current quant service is an unauthenticated demonstration, not a production job service")
    yield


app = FastAPI(title="gefi-quant-demo", version="0.1.0", lifespan=lifespan)


class Assumption(BaseModel):
    key: str
    value: float | str | bool | None
    unit: Literal["currency", "percentage", "months", "count", "ratio"]


class CalculationRequest(BaseModel):
    modelId: str
    scenarioId: str
    assumptions: List[Assumption]


_INPUTS = {
    "cash_on_hand": (True, 0.0),
    "monthly_burn": (True, 0.0),
    "monthly_revenue": (False, 0.0),
    "revenue_growth_mom": (False, -1.0),
    "revenue_vol": (False, 0.0),
}


def _input(assumptions: List[Assumption], key: str) -> float | None:
    required, minimum = _INPUTS[key]
    item = next((a for a in assumptions if a.key == key), None)
    if item is None:
        if required:
            raise _calculation_error("missing_required_assumption", key)
        return None
    value = item.value
    if type(value) is not float or not math.isfinite(value):
        raise _calculation_error("non_numeric_assumption", key)
    if value < minimum:
        code = "negative_assumption" if minimum == 0 else "assumption_out_of_domain"
        raise _calculation_error(code, key)
    return value


def _calculation_error(code: str, key: str) -> HTTPException:
    return HTTPException(400, detail={"error": "calculation_input_invalid", "code": code, "key": key})


def _finite(value: float, key: str) -> float:
    if not math.isfinite(value):
        raise _calculation_error("calculation_out_of_range", key)
    return value


def _zero_cash_crossing(cash: float, burn: float, revenue: float, growth: float) -> dict:
    if cash == 0:
        return {"status": "reached", "period": 0}
    for period in range(1, 25):
        cash = _finite(cash - burn + revenue, "projection_cash")
        if cash <= 0:
            return {"status": "reached", "period": period}
        if period < 24:
            revenue = _finite(revenue * (1 + growth), "projection_revenue")
    return {"status": "not_reached", "period": None}


@app.get("/health")
def health() -> Dict[str, str]:
    return {"ok": "true", "service": "gefi-quant-demo"}


@app.get("/ready")
def ready() -> Dict[str, Any]:
    # NumPy is the actual local computational dependency; no remote job queue
    # or model store is claimed by this demo process.
    return {"ok": bool(np.isfinite(np.array([1.0, 2.0]).sum())),
            "service": "gefi-quant-demo", "mode": "demo", "productionReady": False}


@app.post("/v1/models/{model_id}/calculations")
def calculate(model_id: str, req: CalculationRequest) -> Dict[str, Any]:
    warnings = []
    inputs = {}
    for key in _INPUTS:
        value = _input(req.assumptions, key)
        if value is None:
            warnings.append(f"assumption {key} not supplied; 0 used")
            value = 0.0
        inputs[key] = value
    cash, burn, revenue = (inputs[key] for key in ("cash_on_hand", "monthly_burn", "monthly_revenue"))
    growth, vol = inputs["revenue_growth_mom"], inputs["revenue_vol"]

    net = burn - revenue
    static_months = None
    if net > 0:
        static_months = _finite(cash / net, "runway_months")
    else:
        warnings.append("runway_months is unbounded under flat net burn")

    # Monte Carlo revenue paths (simple GBM-style noise on growth)
    rng = np.random.default_rng(42)
    paths = 256
    months = 24
    terminal = np.zeros(paths)
    for p in range(paths):
        bal = cash
        rev = revenue
        for _ in range(months):
            shock = 1.0 + growth + float(rng.normal(0, vol))
            rev = max(0.0, _finite(rev * shock, "mc_cash"))
            bal = _finite(bal - burn + rev, "mc_cash")
        terminal[p] = bal

    with np.errstate(over="ignore", invalid="ignore"):
        percentiles = np.percentile(terminal, (5, 50, 95))
    metrics = {"runway_months": None if static_months is None else round(static_months, 1)}
    for key, value in zip(("mc_p05_cash", "mc_p50_cash", "mc_p95_cash"), percentiles):
        metrics[key] = _finite(float(value), key)
    return {
        "calculationId": str(uuid.uuid4()),
        "modelId": model_id,
        "scenarioId": req.scenarioId,
        "version": 2,
        "service": "gefi-quant-demo",
        "mode": "demo",
        "engine": "python",
        "metrics": metrics,
        "runway": {
            "staticEstimate": ({"status": "finite", "months": static_months} if static_months is not None
                               else {"status": "unbounded", "months": None}),
            "zeroCashCrossing": _zero_cash_crossing(cash, burn, revenue, growth),
            "horizonMonths": months,
            "projectionBasis": "deterministic_base_receipt_first_period",
        },
        "simulation": {"seed": 42, "paths": paths, "horizonMonths": months,
                       "receiptTiming": "growth_and_shock_before_first_receipt"},
        "warnings": warnings,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/v1/models/{model_id}/validations")
def validate(model_id: str, req: CalculationRequest) -> Dict[str, Any]:
    warnings = []
    for key in _INPUTS:
        try:
            _input(req.assumptions, key)
        except HTTPException as error:
            code = error.detail["code"].replace("_", " ")
            warnings.append(f"{code}: {key}")
    return {"modelId": model_id, "service": "gefi-quant-demo", "mode": "demo", "warnings": warnings}
