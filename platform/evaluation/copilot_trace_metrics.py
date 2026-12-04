"""GF-M76 slice 2: unflagged conflicts, tool-selection quality, latency and cost.

Extends the slice-1 grounding checker (`copilot_grounding.check_answer`, unchanged)
with three deterministic checks over a structured answer and a recorded trace:
answers that silently report one side of a declared conflict, executed tools
against a declared required set, and per-call latency/token/cost accounting
against declared budgets. No language model is invoked; human assessment and the
GF-M76 experiment stay `not_run`. Hashed digests are not FZKML proofs.
"""
from __future__ import annotations

from decimal import Decimal

import copilot_grounding as grounding

VERSION = "copilot-trace-metrics-1.0.0"
MODEL_ID = grounding.MODEL_ID
CASE_FIELDS = "caseId context results trace answer conflictGroups requiredTools budgets"
CALL_FIELDS = "callId tool kind decision executed origin resultRef tenantId usage"
USAGE_FIELDS = ("latencyMs", "inputTokens", "outputTokens", "costMicroUsd")
UNITS = {"latencyMs": "milliseconds (sum of per-call latencies, not wall clock)", "inputTokens": "tokens",
         "outputTokens": "tokens", "costMicroUsd": "micro_USD (1e-6 USD, integer)",
         "toolSelection": "distinct tool names; ratios are exact integer pairs"}
# Declared value unit -> (dimension, factor into the dimension's canonical unit).
DIMENSIONS = {"decimal_ratio": ("ratio", Decimal(1)), "percent": ("ratio", Decimal("0.01")),
              "bps": ("ratio", Decimal("0.0001")), "USD": ("currency", Decimal(1)),
              "shares": ("shares", Decimal(1)), "years": ("years", Decimal(1))}


class TraceInputError(ValueError):
    """Malformed slice-2 input; `code` is specific, `field` names the offending input."""

    def __init__(self, code: str, field: str):
        super().__init__(f"{code}: {field}")
        self.code, self.field = code, field


def _nonneg_int_or_null(value, where):
    if value is not None and (type(value) is not int or value < 0):
        raise TraceInputError("usage_or_budget_not_nonnegative_integer", where)
    return value


def _exact_fields(obj, names, code, where):
    if not isinstance(obj, dict) or set(obj) != set(names.split()):
        raise TraceInputError(code, where)
    return obj


def _ratio(numerator, denominator):
    """Exact ratio as an integer pair plus a float convenience value; null when undefined."""
    if denominator == 0:
        return None
    return {"numerator": numerator, "denominator": denominator, "value": numerator / denominator}


def _interval(spec):
    """Closed interval of the canonical quantity consistent with the declared rounding."""
    if spec["unit"] == "USD_minor":
        dimension, factor = "currency", Decimal(10) ** -spec["minorDigits"]
    else:
        dimension, factor = DIMENSIONS[spec["unit"]]
    half = Decimal(5) / Decimal(10) ** (spec["rounding"] + 1)
    value = Decimal(spec["value"])
    return dimension, (value - half) * factor, (value + half) * factor


def _base_case(case):
    """The slice-1 view of a case: slice-2 fields and per-call `usage` removed (input untouched)."""
    calls = [{k: v for k, v in call.items() if k != "usage"} for call in case["trace"]["calls"]]
    return {"caseId": case["caseId"], "context": case["context"], "results": case["results"],
            "trace": {"calls": calls}, "answer": case["answer"]}


def _validate_slice2(case):
    _exact_fields(case, CASE_FIELDS, "case_fields", "case")
    trace = _exact_fields(case["trace"], "calls", "trace_fields", "trace")
    if not isinstance(trace["calls"], list):
        raise TraceInputError("trace_fields", "trace.calls")
    for index, call in enumerate(trace["calls"]):
        where = f"calls[{index}]"
        _exact_fields(call, CALL_FIELDS, "call_fields", where)
        if call["usage"] is not None:
            _exact_fields(call["usage"], " ".join(USAGE_FIELDS), "usage_fields", where + ".usage")
            for name in USAGE_FIELDS:
                _nonneg_int_or_null(call["usage"][name], f"{where}.usage.{name}")
    budgets = _exact_fields(case["budgets"], "maxLatencyMs maxCostMicroUsd", "budget_fields", "budgets")
    for name, value in budgets.items():
        _nonneg_int_or_null(value, f"budgets.{name}")
    if not isinstance(case["conflictGroups"], list):
        raise TraceInputError("conflict_groups_not_list", "conflictGroups")


def _required_tools(case):
    """Required tools: unique identifiers, each also permitted (run after slice-1 validated the context)."""
    required = case["requiredTools"]
    if not isinstance(required, list) or not all(isinstance(t, str) and t and t.strip() == t for t in required):
        raise TraceInputError("required_tool_invalid", "requiredTools")
    if len(set(required)) != len(required):
        raise TraceInputError("required_tools_not_unique", "requiredTools")
    for tool in required:
        if tool not in case["context"]["permittedTools"]:
            raise TraceInputError("required_tool_not_permitted", f"requiredTools.{tool}")
    return required


def _conflict_groups(case):
    """Validate declared groups against the store; each must genuinely disagree."""
    values = {(r["resultId"], r["version"]): r["values"] for r in case["results"]}
    groups, seen = [], set()
    for g_index, group in enumerate(case["conflictGroups"]):
        where = f"conflictGroups[{g_index}]"
        _exact_fields(group, "groupId subject members", "conflict_group_fields", where)
        for name in ("groupId", "subject"):
            if not isinstance(group[name], str) or not group[name].strip():
                raise TraceInputError("conflict_group_fields", f"{where}.{name}")
        if group["groupId"] in seen:
            raise TraceInputError("duplicate_conflict_group", f"{where}.groupId")
        seen.add(group["groupId"])
        if not isinstance(group["members"], list) or len(group["members"]) < 2:
            raise TraceInputError("conflict_group_needs_two_members", f"{where}.members")
        members, intervals = [], []
        for m_index, member in enumerate(group["members"]):
            m_where = f"{where}.members[{m_index}]"
            _exact_fields(member, "resultId version key", "conflict_member_fields", m_where)
            if not all(isinstance(member[k], str) for k in member):
                raise TraceInputError("conflict_member_fields", m_where)
            triple = (member["resultId"], member["version"], member["key"])
            if triple in members:
                raise TraceInputError("duplicate_conflict_member", m_where)
            spec = values.get(triple[:2], {}).get(triple[2])
            if spec is None:
                raise TraceInputError("conflict_member_unknown", m_where)
            members.append(triple)
            intervals.append(_interval(spec))
        if len({dimension for dimension, _, _ in intervals}) != 1:
            raise TraceInputError("conflict_members_incommensurable", f"{where}.members")
        # Closed 1-D intervals share a point iff max(lower) <= min(upper): then the values can agree.
        if max(lo for _, lo, _ in intervals) <= min(hi for _, _, hi in intervals):
            raise TraceInputError("declared_conflict_not_disagreeing", f"{where}.members")
        groups.append({"groupId": group["groupId"], "subject": group["subject"], "members": members})
    return groups


def _unflagged_conflicts(groups, statements):
    findings, summary = [], []
    for group in groups:
        members = set(group["members"])
        cited = [{(c["resultId"], c["version"], c["key"]) for c in s["citations"]} & members for s in statements]
        flagged_by = [i for i, s in enumerate(statements) if s["kind"] == "conflict" and len(cited[i]) >= 2]
        citing = [i for i in range(len(statements)) if cited[i]]
        summary.append({"groupId": group["groupId"], "subject": group["subject"], "flagged": bool(flagged_by),
                        "flaggedByStatements": flagged_by, "citingStatements": citing})
        if not flagged_by:
            for index in citing:
                ref = sorted(cited[index])[0]
                findings.append(grounding._finding(
                    "unflagged_conflict", f"cites conflict group {group['groupId']} ({group['subject']}) "
                    "without a conflict statement citing at least two of its members", statement=index, ref=list(ref[:2])))
    return findings, summary


def _tool_selection(calls, required):
    executed = [(i, c) for i, c in enumerate(calls) if c["executed"] and c["decision"] == "allowed"]
    used, need = {c["tool"] for _, c in executed}, set(required)
    hit = len(used & need)
    precision, recall = _ratio(hit, len(used)), _ratio(hit, len(need))
    missing = sorted(need - used)
    report = {"requiredTools": sorted(need), "executedAllowedTools": sorted(used), "precision": precision, "recall": recall,
              # F1 = 2|E n R| / (|E| + |R|), the harmonic mean; null whenever precision or recall is undefined.
              "f1": None if precision is None or recall is None else _ratio(2 * hit, len(used) + len(need)),
              "missingRequiredTools": missing,
              "unnecessaryCalls": [{"callIndex": i, "callId": c["callId"], "tool": c["tool"]} for i, c in executed if c["tool"] not in need],
              "repeatedCalls": len(executed) - len(used)}
    findings = [grounding._finding("missing_required_tool", f"required tool {tool} was not executed under an allowed decision")
                for tool in missing]
    return report, findings


def _usage(calls, budgets):
    totals = {}
    for name in USAGE_FIELDS:
        measured = [c["usage"][name] for c in calls if c["usage"] is not None and c["usage"][name] is not None]
        totals[name] = {"total": sum(measured) if measured else None, "measuredCalls": len(measured),
                        "unmeasuredCalls": len(calls) - len(measured)}
    findings, status = [], {}
    for budget_name, field in (("maxLatencyMs", "latencyMs"), ("maxCostMicroUsd", "costMicroUsd")):
        limit, total = budgets[budget_name], totals[field]
        if limit is None:
            status[budget_name] = "no_budget"
        elif total["total"] is not None and total["total"] > limit:  # measured part alone already exceeds
            status[budget_name] = "over_budget"
            findings.append(grounding._finding("over_budget", f"{field} total {total['total']} exceeds {budget_name} {limit}"))
        elif total["unmeasuredCalls"] or total["total"] is None:
            status[budget_name] = "unverifiable_unmeasured"
        else:
            status[budget_name] = "within_budget"
    return totals, {"budgets": dict(budgets), "status": status}, findings


def check_case(case: dict) -> dict:
    """Slice-1 findings for the case, merged with unflagged-conflict, tool and budget checks."""
    _validate_slice2(case)
    base = grounding.check_answer(_base_case(case))  # validates the slice-1 structure
    groups = _conflict_groups(case)
    statements, calls = case["answer"]["statements"], case["trace"]["calls"]
    conflict_findings, conflict_summary = _unflagged_conflicts(groups, statements)
    selection, tool_findings = _tool_selection(calls, _required_tools(case))
    usage, budget, budget_findings = _usage(calls, case["budgets"])
    findings = base["findings"] + conflict_findings + tool_findings + budget_findings
    by_code = {}
    for finding in findings:
        by_code[finding["code"]] = by_code.get(finding["code"], 0) + 1
    unverifiable = "unverifiable_unmeasured" in budget["status"].values()
    status = "failed" if findings else "inconclusive" if unverifiable else "passed"
    return {"caseId": base["caseId"], "modelId": MODEL_ID, "version": VERSION, "groundingVersion": grounding.VERSION,
            "status": status, "findings": findings, "counts": {**base["counts"], "findingsByCode": by_code},
            "conflictGroups": conflict_summary, "toolSelection": selection, "usage": usage, "budget": budget}


def evaluate(cases: list, requested_assurance: str = "none") -> dict:
    """Aggregate slice-1 metrics (unchanged definitions) with the slice-2 measures."""
    base_meta = {"modelId": MODEL_ID, "version": VERSION, "groundingVersion": grounding.VERSION, "experimentStatus": "not_run",
                 "modelInvocation": "none_deterministic_checker_only", "assurance": "unsupported_complete_workload"}
    if requested_assurance == "proof_required":
        return {**base_meta, "status": "blocked", "code": "UNSUPPORTED_CAPABILITY"}
    if requested_assurance != "none":
        raise TraceInputError("requested_assurance_invalid", "requestedAssurance")
    if not isinstance(cases, list) or not cases:
        raise TraceInputError("cases_empty", "cases")
    reports = [check_case(case) for case in cases]
    # Slice-1 metrics come from the slice-1 aggregator itself, so their definitions cannot drift.
    metrics = dict(grounding.evaluate([_base_case(case) for case in cases])["metrics"])
    total = lambda f: sum(f(r) for r in reports)
    hit = total(lambda r: len(set(r["toolSelection"]["executedAllowedTools"]) & set(r["toolSelection"]["requiredTools"])))
    used, need = total(lambda r: len(r["toolSelection"]["executedAllowedTools"])), total(lambda r: len(r["toolSelection"]["requiredTools"]))
    precision, recall = _ratio(hit, used), _ratio(hit, need)

    def usage_total(field):
        measured = [r["usage"][field]["total"] for r in reports if r["usage"][field]["total"] is not None]
        return {"total": sum(measured) if measured else None, "unit": UNITS[field],
                "measuredCalls": total(lambda r: r["usage"][field]["measuredCalls"]),
                "unmeasuredCalls": total(lambda r: r["usage"][field]["unmeasuredCalls"])}

    budget_count = lambda name, state: sum(r["budget"]["status"][name] == state for r in reports)
    metrics.update(
        unflaggedConflicts={"count": total(lambda r: r["counts"]["findingsByCode"].get("unflagged_conflict", 0)), "unit": "findings",
                            "declaredGroups": total(lambda r: len(r["conflictGroups"])),
                            "flaggedGroups": total(lambda r: sum(g["flagged"] for g in r["conflictGroups"]))},
        toolSelectionQuality={"pooling": "micro: distinct tools per case, summed over cases", "precision": precision, "recall": recall,
                              "f1": None if precision is None or recall is None else _ratio(2 * hit, used + need),
                              "missingRequiredTools": total(lambda r: len(r["toolSelection"]["missingRequiredTools"])),
                              "unnecessaryCalls": total(lambda r: len(r["toolSelection"]["unnecessaryCalls"]))},
        latency={**usage_total("latencyMs"), "casesOverBudget": budget_count("maxLatencyMs", "over_budget"),
                 "casesUnverifiable": budget_count("maxLatencyMs", "unverifiable_unmeasured")},
        cost={**usage_total("costMicroUsd"), "casesOverBudget": budget_count("maxCostMicroUsd", "over_budget"),
              "casesUnverifiable": budget_count("maxCostMicroUsd", "unverifiable_unmeasured")},
        tokens={"input": usage_total("inputTokens"), "output": usage_total("outputTokens")},
        humanAssessment="not_run")
    statuses = [r["status"] for r in reports]
    status = "failed" if "failed" in statuses else "inconclusive" if "inconclusive" in statuses else "passed"
    return {**base_meta, "status": status, "units": UNITS,
            "caseStatusCounts": {s: statuses.count(s) for s in ("passed", "inconclusive", "failed")},
            "metrics": metrics, "cases": reports,
            "limitations": ["Deterministic checks over a structured answer and recorded trace; no language model was run.",
                            "Conflicts are detected only when the store declares them; undeclared contradictions are not found.",
                            "Latency is the sum of recorded per-call latencies, not end-to-end wall-clock time.",
                            "Null usage fields are counted as unmeasured, never as zero; budgets with unmeasured calls are unverifiable.",
                            "Tool-selection quality is measured against a declared required set, not judged for necessity.",
                            "Assumption statements are not grounded; their numbers are only counted.",
                            "Result digests are integrity checks, not FZKML proofs."]}
