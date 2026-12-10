"""GF-M61 (#173): as-of retrieval of #823's retained merger scenarios, with unavailable sources kept visible.

#921 shows the deal-terms publication timeline in the workspace. This module retrieves the rest of the retained
scenario record as of any date: the retained point-in-time signal and its economics, the market mark, schedule,
supplied forecast, terminal label and Brier scoring row. It reads only the frozen protocol and retained report
(both byte-pinned to the values #823 registered), calls no producer and rescores nothing.

Rules, per deal and as-of date D:

* a source row is shown only if its publishedDate <= D; otherwise it is `{"status": "unavailable", "reason": ...}`;
* the retained signal is shown only if D >= its signal cutoff and the study computed one; a deal the study could
  not signal keeps the study's own reason (for example `no_public_announcement`) at every date;
* the terminal label and scoring row appear only once the label is published (and the scoring row only for
  scored deals); an unscored deal keeps its retained `unscoredReason`;
* an unavailable value is never rendered as a number.

Usage (from platform/): PYTHONPATH=evaluation python3 evaluation/gfm61_scenario_retrieval.py [--write | --verify]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols/gfm61-merger-availability-v1.json"
REPORT = HERE / "results/gfm61-merger-availability-v1.json"
OUTPUT = HERE / "results/gfm61-scenario-retrieval/report.json"
PINS = {"protocol": "6da379fc2d0cc9b8e7ea4ef8502e52df1d3288c4cfdf33cac7b168dbacae6879",
        "report": "14fea334358a814d331eca0d3532bf04b85003d0ab9633ce5549dfd2202e23fc"}


class RetrievalError(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise RetrievalError(code)


def sha(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def load(protocol_path=PROTOCOL, report_path=REPORT):
    for name, path in (("protocol", protocol_path), ("report", report_path)):
        require(path.exists(), f"artifact_missing:{name}")
        require(sha(path.read_bytes()) == PINS[name], f"artifact_digest_mismatch:{name}")
    return json.loads(protocol_path.read_text()), json.loads(report_path.read_text())


def unavailable(reason):
    return {"status": "unavailable", "reason": reason}


def rows(protocol, kind, values):
    return [dict(zip(protocol["rowFormats"][kind], v, strict=True)) for v in values]


def retrieve(protocol, report, deal_id, as_of: str):
    date.fromisoformat(as_of)
    deal = next((d for d in protocol["deals"] if d["id"] == deal_id), None)
    require(deal is not None and deal_id in report["deals"], f"unknown_deal:{deal_id}")
    record = report["deals"][deal_id]
    terms = [t for t in rows(protocol, "terms", deal["terms"]) if t["publishedDate"] <= as_of]
    schedule = [s for s in rows(protocol, "schedule", deal["schedule"]) if s["publishedDate"] <= as_of]
    market = rows(protocol, "market", [deal["market"]])[0]
    forecast = rows(protocol, "forecast", [deal["forecast"]])[0] if deal["forecast"] else None
    terminal = rows(protocol, "terminal", [deal["terminal"]])[0]
    if record["signal"] is None:
        signal = unavailable(record["signalUnavailable"])
    elif as_of < record["signalCutoff"]:
        signal = unavailable("before_signal_cutoff")
    else:
        signal = {"status": "retained", "informationCutoff": record["signalCutoff"], "sha256": record["signalSha256"],
                  "signalStatus": record["signal"]["signalStatus"], "activeTermsId": record["signal"]["activeTermsId"],
                  "spread": record["signal"]["spread"], "economics": record["economics"]}
    labelled = terminal["publishedDate"] <= as_of
    case = next((c for c in report["brier"]["cases"] if c["dealId"] == deal_id), None)
    if not labelled:
        scoring = unavailable("terminal_label_unpublished")
    elif record["unscoredReason"]:
        scoring = unavailable(record["unscoredReason"])
    else:
        require(case is not None, f"scoring_row_missing:{deal_id}")
        scoring = {"status": "retained", **case}
    return {
        "dealId": deal_id, "asOf": as_of, "cohort": record["cohort"],
        "terms": terms or unavailable("no_public_announcement"),
        "schedule": schedule or unavailable("schedule_unpublished"),
        "marketMark": market if market["publishedDate"] <= as_of else unavailable("market_mark_unpublished"),
        "forecast": (forecast if forecast["publishedDate"] <= as_of else unavailable("forecast_unpublished"))
        if forecast else unavailable("no_supplied_forecast"),
        "signal": signal,
        "terminal": terminal if labelled else unavailable("terminal_label_unpublished"),
        "scoring": scoring,
    }


def dates_for(deal, record):
    """Every publication date in the record, plus the day before each, plus the signal cutoff."""
    published = [r[2] for r in deal["terms"]] + [r[0] for r in deal["schedule"]] + [deal["market"][0], deal["terminal"][2]]
    if deal["forecast"]:
        published.append(deal["forecast"][0])
    days = set(published) | {record["signalCutoff"]}
    days |= {(date.fromisoformat(d) - timedelta(days=1)).isoformat() for d in list(days)}
    return sorted(days)


def leaks(protocol, view):
    """Return every field in a retrieval that would be published after its as-of date (must be empty)."""
    as_of, out = view["asOf"], []
    for t in view["terms"] if isinstance(view["terms"], list) else []:
        if t["publishedDate"] > as_of:
            out.append(f"terms:{t['id']}")
    for s in view["schedule"] if isinstance(view["schedule"], list) else []:
        if s["publishedDate"] > as_of:
            out.append("schedule")
    for key in ("marketMark", "forecast", "terminal"):
        if view[key].get("status") != "unavailable" and view[key]["publishedDate"] > as_of:
            out.append(key)
    if view["signal"]["status"] == "retained" and view["signal"]["informationCutoff"] > as_of:
        out.append("signal")
    if view["scoring"]["status"] == "retained" and view["scoring"]["labelPublishedDate"] > as_of:
        out.append("scoring")
    return out


def numeric_unavailable(view):
    """Unavailable entries must carry only status and reason, never a number."""
    bad = []
    for key, value in view.items():
        if isinstance(value, dict) and value.get("status") == "unavailable":
            if set(value) != {"status", "reason"} or not isinstance(value["reason"], str):
                bad.append(key)
    return bad


def audit():
    protocol, report = load()
    views, leaked, numeric = [], [], []
    for deal in protocol["deals"]:
        record = report["deals"][deal["id"]]
        for d in dates_for(deal, record):
            view = retrieve(protocol, report, deal["id"], d)
            leaked += [f"{deal['id']}@{d}:{x}" for x in leaks(protocol, view)]
            numeric += [f"{deal['id']}@{d}:{x}" for x in numeric_unavailable(view)]
            views.append(view)
    require(not leaked, "future_information_leak")
    require(not numeric, "unavailable_rendered_as_value")
    at_label = {d["id"]: retrieve(protocol, report, d["id"], protocol["labelCutoff"]) for d in protocol["deals"]}
    for deal_id, view in at_label.items():
        record = report["deals"][deal_id]
        hidden = view["terminal"].get("status") == "unavailable"
        require(not hidden or record["terminalLabel"] is None
                or record["unscoredReason"] == "terminal_label_after_evaluation_cutoff", f"label_missing:{deal_id}")
        if view["terminal"].get("status") != "unavailable":
            require({k: view["terminal"][k] for k in record["terminalLabel"]} == record["terminalLabel"], f"label_mismatch:{deal_id}")
    scored = sorted(k for k, v in at_label.items() if v["scoring"]["status"] == "retained")
    require(scored == sorted(c["dealId"] for c in report["brier"]["cases"]), "scored_set_mismatch")
    always = sorted(d["id"] for d in protocol["deals"]
                    if all(v["signal"]["status"] == "unavailable" for v in views if v["dealId"] == d["id"]))
    return {
        "scope": "as_of_retrieval_of_retained_scenarios_not_a_new_study", "issue": 173, "sourcePR": 823,
        "artifactSha256": PINS, "studyStatus": report["status"], "empiricalStatus": report["empiricalStatus"],
        "labelCutoff": protocol["labelCutoff"], "deals": len(protocol["deals"]), "retrievals": len(views),
        "futureInformationLeaks": 0, "unavailableRenderedAsValue": 0,
        "scoredAtLabelCutoff": scored,
        "unscoredAtLabelCutoff": {k: v["scoring"]["reason"] for k, v in at_label.items() if v["scoring"]["status"] == "unavailable"},
        "signalUnavailableAtEveryDate": {k: report["deals"][k]["signalUnavailable"] for k in always},
        "views": views,
        "limitations": ["Synthetic deals and sources from #823; no genuine release feed, licence or authorized runtime.",
                        "Retrieval reads retained records only; it does not recompute signals, spreads or Brier scores."],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--deal")
    parser.add_argument("--as-of")
    args = parser.parse_args(argv)
    if args.deal:
        protocol, report = load()
        print(json.dumps(retrieve(protocol, report, args.deal, args.as_of or protocol["labelCutoff"]), indent=1, sort_keys=True))
        return 0
    text = json.dumps(audit(), indent=1, sort_keys=True, allow_nan=False) + "\n"
    if args.write:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(text)
    if args.verify:
        same = OUTPUT.exists() and OUTPUT.read_text() == text
        print(json.dumps({"verified": same, "sha256": sha(text.encode())}))
        return 0 if same else 1
    print(f"sha256={sha(text.encode())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
