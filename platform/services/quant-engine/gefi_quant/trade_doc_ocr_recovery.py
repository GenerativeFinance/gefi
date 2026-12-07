"""Versioned JSON boundary over the unchanged, previously measured field mapper.

Consumes caller-supplied OCR observations; does not run OCR or verify text truth.
"""
from decimal import Decimal, InvalidOperation
from fractions import Fraction
import re

from .reference_common import fields, metadata, blocked, decimal, NumericalError
from .trade_doc_ocr import capture_fields
from .trade_doc_recon import FIELD_KINDS

VERSION = "trade-doc-ocr-recovery-1.0.0"


def _score(value):
    try:
        score = Decimal(str(value))
    except InvalidOperation:
        return None
    return score if score.is_finite() and 0 <= score <= 1 and abs(score.as_tuple().exponent) <= 400 else None


def capture_review_packet(c):
    fields(c, "lines labels page minConfidence requestedAssurance", "ocrPacket")
    meta = metadata(c, "GF-M13", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    threshold = decimal(c["minConfidence"], "minConfidence")
    if not 0 <= threshold <= 1:
        raise NumericalError("CONFIDENCE_RANGE", "minConfidence")
    if type(c["page"]) is not int or not 1 <= c["page"] <= 1000:
        raise NumericalError("PAGE_RANGE", "page")
    labels = c["labels"]
    if (not isinstance(labels, dict) or not 1 <= len(labels) <= len(FIELD_KINDS)
            or any(not isinstance(k, str) or not re.fullmatch(r"[A-Z][A-Z0-9 /_-]{0,79}", k)
                   or " ".join(k.split()) != k for k in labels)
            or any(not isinstance(v, str) or v not in FIELD_KINDS for v in labels.values())
            or len(set(labels.values())) != len(labels)):
        raise NumericalError("LABEL_MAPPING", "labels")
    if not isinstance(c["lines"], list) or len(c["lines"]) > 1000:
        raise NumericalError("LINE_LIMIT", "lines")
    normalized, raw_scores = [], {}
    for row in c["lines"]:
        if (not isinstance(row, dict) or not set(row) <= {"line", "confidence", "valueBox"}
                or not isinstance(row.get("line"), str) or len(row["line"]) > 8192):
            raise NumericalError("OCR_LINE", "lines")
        value = row.get("confidence")
        if value is not None and (isinstance(value, bool) or not isinstance(value, (str, int, float))
                                  or isinstance(value, str) and len(value) > 64):
            raise NumericalError("OCR_CONFIDENCE", "confidence")
        source_score = _score(value)
        normalized.append({"line": row["line"], "confidence": str(source_score) if source_score is not None else None,
                           "valueBox": row.get("valueBox")})
        label, delimiter, _ = row["line"].partition(":")
        if delimiter:
            raw_scores[" ".join(label.upper().split())] = value
    captured, unresolved = capture_fields(normalized, labels, c["page"])
    reverse = {name: label for label, name in labels.items()}
    result = []
    for field in captured:
        raw = raw_scores.get(reverse[field["field"]])
        score = _score(raw)
        valid = score is not None
        # Compare exact source confidence, never its rounded eight-place display.
        passed = valid and Fraction(score) >= threshold
        compatible = None
        if valid:
            scaled = Fraction(score) * 10**12
            lower = scaled.numerator // scaled.denominator
            compatible = f"{lower // 10**12}.{lower % 10**12:012d}"
        # The existing bundle accepts twelve-place confidence. A conservative
        # projection preserves every supported threshold decision downstream.
        result.append({**field, "confidence": compatible, "displayConfidence": field["confidence"],
                       "sourceConfidence": format(score, "f") if valid else None,
                       "reviewStatus": "confidence_gate_passed" if passed else "review_required",
                       "reviewReasons": [] if passed else ["confidence_unavailable" if not valid else "confidence_below_threshold"]})
    return {**meta, "computationStatus": "completed", "fields": result, "unresolved": unresolved,
            "ocrExecution": "not_run", "exportAction": "not_supported",
            "limitations": ["Caller-declared text, confidence and location; no source or OCR accuracy verification.",
                            "A confidence gate pass is not document acceptance, compliance or export approval."]}
