"""Map full-page OCR lines to reviewable trade-document field evidence."""

from decimal import Decimal, InvalidOperation

from .trade_doc_recon import FIELD_KINDS

VERSION = "trade-doc-labeled-ocr-1.0.0"


def _decimal_text(value):
    return format(value.quantize(Decimal("0.00000001")), "f")


def _box(value):
    if not isinstance(value, list) or len(value) != 4:
        return None
    try:
        points = [Decimal(str(x)) for x in value]
    except InvalidOperation:
        return None
    if not all(x.is_finite() and 0 <= x <= 1 for x in points):
        return None
    rounded = [_decimal_text(x) for x in points]
    x0, y0, x1, y1 = map(Decimal, rounded)
    return rounded if x0 < x1 and y0 < y1 else None


def capture_fields(lines, labels, page):
    """Extract uniquely located fields from OCR evidence without using expected values."""
    if type(page) is not int or not 1 <= page <= 1000:
        raise ValueError("Invalid received page position")
    if len(set(labels.values())) != len(labels) or any(name not in FIELD_KINDS for name in labels.values()):
        raise ValueError("Unknown or duplicate trade-document field")
    hits = {label: [] for label in labels}
    for row in lines:
        label, delimiter, raw = row["line"].partition(":")
        label = " ".join(label.upper().split())
        if delimiter and label in hits:
            hits[label].append((raw.strip(), row["confidence"], row["valueBox"]))

    fields = []
    unresolved = {}
    for label, name in labels.items():
        if len(hits[label]) != 1:
            unresolved[name] = "label_ambiguous" if hits[label] else "label_not_located"
            continue
        raw, confidence, value_box = hits[label][0]
        if not raw:
            unresolved[name] = "empty_value"
            continue
        box = _box(value_box)
        if box is None:
            unresolved[name] = "value_box_unavailable"
            continue
        try:
            score = Decimal(str(confidence))
        except InvalidOperation:
            score = Decimal("NaN")
        fields.append({
            "field": name, "rawValue": raw, "source": {"page": page, "bbox": box},
            "confidence": _decimal_text(score) if score.is_finite() and 0 <= score <= 1 else None,
        })
    return fields, unresolved
