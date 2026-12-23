"""The model runs behind the institutional rehearsal (#1513). Every figure is fictional.

One statement is read twice: as first supplied, with every movement ten times too large, and as corrected. Each reading
goes through the upload reconciliation (#1536) and then the funding-gap reference (#1568). The rehearsal in
`institutional-rehearsal.test.ts` reads the output, so it uses real calculations and not invented digests.
"""

import hashlib
import json
from pathlib import Path

from gefi_quant.project_funding_gap import project_funding_gap
import upload_quarantine_reference as upload

HERE = Path(__file__).resolve().parent
CASE = HERE / "fixtures/upload-quarantine/cases.v1.json"
OUTPUT = HERE / "fixtures/institutional-rehearsal/runs.v1.json"
SCOPE = {"projectId": "project-1", "entityId": "entity-1", "scenarioId": "base", "cutoff": "2027-01-31", "currency": "USD", "minorDigits": 2}
PAYROLL, RESERVE = 1_100_000, 100_000


def sha256(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def statement(scale):
    """The baseline upload case as CSV bytes, with its own control totals at the same scale."""
    case = json.loads(CASE.read_text())["cases"][0]

    def scaled(text):
        minor = int(text.replace(",", "").replace(".", "")) * scale
        return f"{minor // 100}.{minor % 100:02d}"

    rows = [case["header"], *([*row[:6], scaled(row[6]), row[7]] for row in case["rows"])]
    usd = dict(case["control"]["currencies"]["USD"])
    usd["closing_cash"] = usd["opening_cash"] + (usd["closing_cash"] - usd["opening_cash"]) * scale
    control = {"rows": len(case["rows"]), "currencies": {"USD": usd}}
    return "".join(",".join(row) + "\n" for row in rows).encode(), case["header"], control


def run(scale):
    raw, header, control = statement(scale)
    profile = upload.Profile(dict(zip(header, upload.FIELDS)), ".", ",", "YYYY-MM-DD", "America/Toronto", ",")
    rows = upload.normalize(upload.read_csv(raw), profile)
    result = upload.reconcile(rows, control)
    # The control repeats the supplier's error, so reconciliation cannot find it. That is why a later correction is needed.
    if result["exceptions"]:
        raise ValueError(result["exceptions"])
    total = {kind: sum(row["minor"] for row in rows if row["type"] == kind) for kind in ("receipt", "disbursement")}
    cash = {"model": "ledger-cash-reference-1", "inputSha256": hashlib.sha256(raw).hexdigest(), "rowsSha256": sha256(rows), "currency": "USD",
            "openingMinor": str(control["currencies"]["USD"]["opening_cash"]), "receiptsMinor": str(total["receipt"]),
            "disbursementsMinor": str(-total["disbursement"]), "closingMinor": str(result["totals"]["USD"]["closing_cash"])}
    cash_run = {**cash, "runSha256": sha256(cash)}
    slices = [{"start": start, "endExclusive": end, "receiptsMinor": "0", "paymentsMinor": str(PAYROLL if start == "2027-02-01" else 0)}
              for start, end in (("2027-02-01", "2027-03-01"), ("2027-03-01", "2027-04-01"), ("2027-04-01", "2027-05-01"), ("2027-05-01", "2027-05-03"))]
    gap = project_funding_gap({
        "datedSource": {**SCOPE, "runId": "cash-13-week", "artifactSha256": cash_run["runSha256"]},
        "monthlySource": {**SCOPE, "runId": "plan-24-month", "artifactSha256": sha256(slices)},
        "start": "2027-02-01", "openingSpendableMinor": cash["closingMinor"], "reserveMinor": str(RESERVE), "monthlySlices": slices,
        "events": [{"id": "payroll", "date": "2027-02-26", "order": 1, "kind": "payment", "state": "due", "restriction": "unrestricted",
                    "instrument": "operating", "amountMinor": str(PAYROLL), "sourceRef": "fictional-payroll"}],
    })
    return {"cashRun": cash_run, "fundingGap": gap}


def runs():
    return {"description": "Fictional output of institutional_rehearsal_runs.py. Do not edit.", "asSupplied": run(10), "corrected": run(1)}


if __name__ == "__main__":
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(json.dumps(runs(), indent=1, sort_keys=True) + "\n")
