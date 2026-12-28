"""GF-M03 filing-sentiment-evaluation-2.1.0: count each filing and each span once.

2.0.0 adds the publication cutoff to the 1.0.0 metrics. Both count a repeated filing twice, drop repeated spans
without saying so, and ignore spans predicted for a filing marked abstained. Those inputs are refused here; for any
other input the scores are those of 2.0.0.
"""
from .cash import NumericalError
from .filing_sentiment_evaluation_200 import evaluate_spans as score_documents

VERSION = "filing-sentiment-evaluation-2.1.0"


def evaluate_spans(request):
    result = score_documents(request)  # validates every field before the checks below read them
    seen = set()
    for i, doc in enumerate(request["documents"]):
        if doc["filingId"] in seen:
            raise NumericalError("DUPLICATE_FILING", f"documents.{i}.filingId")
        seen.add(doc["filingId"])
        if doc["abstained"] and doc["predicted"]:
            raise NumericalError("ABSTAINED_WITH_SPANS", f"documents.{i}.predicted")
        for side in ("predicted", "gold"):
            spans = [(s["sectionId"], s["start"], s["end"], s["label"]) for s in doc[side]]
            if len(set(spans)) != len(spans):
                raise NumericalError("DUPLICATE_SPAN", f"documents.{i}.{side}")
    return {**result, "evaluationVersion": VERSION}
