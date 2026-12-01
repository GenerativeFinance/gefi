"""GeFi quantitative calculation service (Phase 2).

FastAPI + NumPy (Polars/DuckDB optional). Called by the Workers control plane
for forecasting / Monte Carlo — not for FL crypto.
"""

from __future__ import annotations

import math
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal

import numpy as np
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

app = FastAPI(title="gefi-quant-engine", version="0.1.0")


class Assumption(BaseModel):
    key: str
    value: float | str | bool
    unit: Literal["currency", "percentage", "months", "count", "ratio"]


class CalculationRequest(BaseModel):
    modelId: str
    scenarioId: str
    assumptions: List[Assumption]


_REQUIRED_ASSUMPTIONS = {
    "cash_on_hand": ("currency", 0.0),
    "monthly_burn": ("currency", 0.0),
    "monthly_revenue": ("currency", 0.0),
    "revenue_growth_mom": ("percentage", -1.0),
    "revenue_vol": ("percentage", 0.0),
}


def _demo_inputs(model_id: str, req: CalculationRequest) -> dict[str, float]:
    if os.environ.get("GEFI_MODE") != "demo":
        raise HTTPException(409, detail={
            "error": "exact_cash_context_required",
            "replacement": "/v1/financial/cash-runs",
        })
    if model_id != req.modelId:
        raise HTTPException(400, detail={"error": "model_id_mismatch"})
    assumptions: dict[str, Assumption] = {}
    issues: list[str] = []
    for assumption in req.assumptions:
        if assumption.key in assumptions:
            issues.append(f"duplicate assumption: {assumption.key}")
        assumptions[assumption.key] = assumption

    values = {}
    for key, (unit, minimum) in _REQUIRED_ASSUMPTIONS.items():
        entry = assumptions.get(key)
        if entry is None:
            issues.append(f"missing required assumption: {key}")
            continue
        if entry.unit != unit:
            issues.append(f"{key} must use unit {unit}")
        if type(entry.value) is not float or not math.isfinite(entry.value) or entry.value < minimum:
            issues.append(f"{key} must be a finite number greater than or equal to {minimum:g}")
        else:
            values[key] = entry.value
    if issues:
        raise HTTPException(400, detail={"error": "invalid_demo_cash_assumptions", "issues": issues})
    return values


@app.get("/health")
def health() -> Dict[str, str]:
    return {"ok": "true", "service": "gefi-quant-engine"}


@app.post("/v1/models/{model_id}/calculations")
def calculate(model_id: str, req: CalculationRequest, response: Response) -> Dict[str, Any]:
    inputs = _demo_inputs(model_id, req)
    cash = inputs["cash_on_hand"]
    burn = inputs["monthly_burn"]
    revenue = inputs["monthly_revenue"]
    growth = inputs["revenue_growth_mom"]
    vol = inputs["revenue_vol"]

    # Monte Carlo revenue paths (simple GBM-style noise on growth)
    rng = np.random.default_rng(42)
    paths = 256
    months = 24
    terminal = np.zeros(paths)
    for p in range(paths):
        bal = cash
        rev = revenue
        for month in range(months):
            if month:
                shock = 1.0 + growth + float(rng.normal(0, vol))
                rev = max(0.0, rev * shock)
            bal = bal - burn + rev
        terminal[p] = bal

    net = burn - revenue
    runway = cash / net if net > 0 else None
    if not np.isfinite(terminal).all() or (runway is not None and not math.isfinite(runway)):
        raise HTTPException(422, detail={"error": "invalid_demo_cash_result"})
    percentiles = np.percentile(terminal, [5, 50, 95])
    if not np.isfinite(percentiles).all():
        raise HTTPException(422, detail={"error": "invalid_demo_cash_result"})
    response.headers["X-GeFi-Calculation-Mode"] = "legacy_demo"
    return {
        "calculationId": str(uuid.uuid4()),
        "modelId": model_id,
        "scenarioId": req.scenarioId,
        "version": 1,
        "engine": "python",
        "metrics": {
            "runway_months": None if runway is None else round(runway, 1),
            "mc_p05_cash": float(percentiles[0]),
            "mc_p50_cash": float(percentiles[1]),
            "mc_p95_cash": float(percentiles[2]),
        },
        "warnings": [],
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/v1/models/{model_id}/validations")
def validate(model_id: str, req: CalculationRequest, response: Response) -> Dict[str, Any]:
    _demo_inputs(model_id, req)
    response.headers["X-GeFi-Calculation-Mode"] = "legacy_demo"
    return {"modelId": model_id, "warnings": []}
