"""Write the declaration of sentiment-signal-1.1.0 and its worked example (GF-M72, #184).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_news_signal_110_declaration.py
"""
from copy import deepcopy
import json

from build_deal_model_declarations import DECLARATIONS, NULL, QUANT, ratio, record, text
from build_venture_declarations import BOOLEAN, declared, either, rows, whole
from gefi_quant.sentiment_signal_110 import VERSION, sentiment_signal

STUDY = "news-signal-110-2026-12-28"
NAME = {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{1,128}$"}
TIME = {"type": "string", "format": "date-time", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"}
DIGEST = {"type": "string", "pattern": "^[0-9a-f]{64}$"}
GROUP = {"type": "string", "pattern": "^cluster:[0-9a-f]{24}$"}
MOOD = {"enum": ["negative", "neutral", "positive"]}
SCORE = {"type": "string", "pattern": r"^-?(0(\.[0-9]{1,12})?|1(\.0{1,12})?)$"}
SHARE = {"type": "string", "pattern": r"^(0\.(?=[0-9]*[1-9])[0-9]{1,12}|1(\.0{1,12})?)$"}
CLASSIFIER = {"classifierId": NAME, "classifierVersion": NAME}
HOURS = whole(1, 8784)

INPUT = record({
    "decisionTime": TIME, "horizonDays": whole(1, 366), "lookbackHours": HOURS, "maxStaleHours": HOURS, "agreementThreshold": SHARE,
    "issuerIds": {**rows(NAME, 1, 100), "uniqueItems": True},
    "documents": rows(record({
        "documentId": NAME, "issuerIds": {**rows(NAME, 1, 100), "uniqueItems": True}, "sourceId": NAME, "kind": {"enum": ["news", "transcript", "licensed_note"]}, "firstPublishedAt": TIME,
        "versions": rows(record({"versionId": NAME, "publishedAt": TIME, "text": {"type": "string", "minLength": 1, "maxLength": 32768}}), 1, 20),
        "license": record({"licensed": BOOLEAN})}), 0, 500),
    "labels": rows(record({"documentId": NAME, "versionId": NAME, "label": MOOD, "score": SCORE, **CLASSIFIER}), 0, 10000),
    "requestedAssurance": {"enum": ["none", "proof_required"]}})


def output_schema():
    example_output = sentiment_signal(example())
    head = {"model": {"const": "GF-M72"}, "modelVersion": {"const": VERSION}, "configurationSha256": DIGEST, "experimentStatus": {"const": "not_run"},
            "assurance": {"const": "unsupported_complete_workload"}, "sourceIdentityStatus": {"const": "caller_declared_not_registry_verified"}}
    count = {"type": "integer", "minimum": 0}
    issuer = {"issuerId": NAME, "horizonDays": whole(1, 366)}
    counts = record(dict.fromkeys(("negative", "neutral", "positive"), count))
    fixed = {key: {"const": example_output[key]} for key in ("inference", "sameTextRule", "units", "permittedUse")}
    names = rows(NAME, 1, 500)
    measured = record({
        **issuer, "clusterCount": whole(1, 500), "status": {"const": "computed_provisional"}, "signal": ratio("signed"), "agreement": ratio("positive"), "labelCounts": counts,
        "majorityLabels": {**rows(MOOD, 1, 3), "uniqueItems": True}, "flags": {**rows({"enum": ["stale", "contradictory"]}, 0, 2), "uniqueItems": True}, "newestClusterFirstPublishedAt": TIME,
        "attribution": rows(record({"clusterId": GROUP, "sourceIds": names, "documentIds": names, "label": MOOD, "score": ratio("signed"), "weight": ratio("positive")}), 1, 500)})
    silent = record({
        **issuer, "clusterCount": {"const": 0}, "status": {"const": "no_sources"}, "signal": NULL, "agreement": NULL, "labelCounts": {"const": {"negative": 0, "neutral": 0, "positive": 0}},
        "majorityLabels": {"const": []}, "flags": {"const": ["no_sources"]}, "newestClusterFirstPublishedAt": NULL, "attribution": {"const": []}})
    computed = record({
        **head, "computationStatus": {"const": "computed_provisional"}, "inference": fixed["inference"], "classifier": either(NULL, record(CLASSIFIER)),
        "decisionTime": TIME, "horizonDays": whole(1, 366), "lookbackHours": HOURS, "maxStaleHours": HOURS, "agreementThreshold": ratio("positive"),
        "sameTextRule": fixed["sameTextRule"], "units": fixed["units"], "permittedUse": fixed["permittedUse"], "signals": rows(either(measured, silent), 1, 100),
        "clusters": rows(record({
            "clusterId": GROUP, "textSha256": DIGEST, "firstPublishedAt": TIME, "representativeDocumentId": NAME, "issuerIds": rows(NAME, 1, 50000), "sourceIds": names,
            "status": {"enum": ["included", "outside_lookback", "missing_representative_label"]},
            "selectedVersions": rows(record({"documentId": NAME, "versionId": NAME, "laterVersionsWithheld": count}), 1, 500)}), 0, 500),
        "excludedDocuments": rows(record({"documentId": NAME, "reason": {"enum": ["unlicensed", "not_yet_published"]}}), 0, 500),
        "labelAudit": record(dict.fromkeys(("supplied", "used", "ignoredNonSelectedVersion", "ignoredExcludedDocument", "ignoredDuplicateMember"), count))})
    refused = record({**head, "computationStatus": {"const": "blocked"}, "code": {"const": "UNSUPPORTED_CAPABILITY"}})
    return {"oneOf": [computed, refused]}


def declaration():
    return declared(
        VERSION, "GF-M72", 184, "model-transformer-sentiment-alpha", "sentiment_signal_110", "sentiment_signal", STUDY,
        "The registered experiment compared made-up reports sign by sign with a separate calculation. It got the same groups of equal texts, signals, agreements, marks, left-out reports and refusals. "
        "A first attempt failed because the engine wrote the year 0001 without its zeros. It is kept. The experiment used no real news and no prices, so it does not show that news predicts anything.",
        INPUT, output_schema(),
        ["AGREEMENT_THRESHOLD_RANGE", "ASSURANCE_POLICY", "DECIMAL_RANGE", "DOCUMENTS_RANGE", "DOCUMENT_KIND", "DUPLICATE_DOCUMENT", "DUPLICATE_LABEL", "DUPLICATE_VERSION", "FIRST_PUBLICATION_MISMATCH", "INVALID_DECIMAL", "INVALID_ID", "INVALID_LABEL",
         "INVALID_TEXT", "INVALID_TIMESTAMP", "ISSUER_IDS", "LABELS_RANGE", "LICENSE_FLAG", "MIXED_CLASSIFIERS", "NON_UTC_TIMESTAMP", "SCORE_RANGE", "UNKNOWN_DOCUMENT", "UNKNOWN_VERSION", "VERSIONS_RANGE", "VERSION_ORDER"],
        units={
            "score": "A number from -1 to 1 that your own classifier gave to a text: -1 is very negative, 1 is very positive. It is not a probability.",
            "signal": "The mean of the scores, from -1 to 1. Each separate text has the same weight.",
            "agreement": "Share of the separate texts with the most frequent label, from 0 to 1.",
            "hours": "lookbackHours and maxStaleHours are hours before decisionTime.",
            "days": "horizonDays are days of 24 hours. They are repeated in the result and change no number.",
            "timestamps": "Times are in UTC, to the second."},
        horizon="One signal for each company at decisionTime. A text counts if its first version came within lookbackHours before that time, both ends included.",
        rounding="Exact fractions. Nothing is rounded.",
        missingValues="A company without a text that counts has no signal, not a signal of 0. A text whose first report has no label is listed and not counted, even when a copy has one.",
        permittedUse=["Sum up supplied labels of news texts by company, for research."],
        prohibitedUses=["Trading or investment decisions on the result alone.", "Using texts without the right to do so.", "Reading the signal as a forecast."],
        limitations=[
            "The model reads no text for its meaning. The labels and scores come from the user.",
            "Of each report, the last version published by decisionTime counts. Later versions are only counted.",
            "Two texts are the same if they are equal in lower case, without punctuation and with one space between words. Percent signs, other symbols, and a point, comma, bracket, slash, colon or minus directly before a digit still count, so +5% and -5% stay apart.",
            "The same news in other words counts as another text.",
            "Whether a text may be used is stated by the user and not checked."])


def example():
    """The first case of the study: six reports, one of them a copy, about three companies."""
    study = json.loads((QUANT / f"tests/reference_studies/{STUDY}-inputs.json").read_text())
    return deepcopy(study["cases"][0]["input"])


VERSIONS = {VERSION: (declaration, example, sentiment_signal)}


def documents():
    yield f"{VERSION}.json", declaration()
    yield f"{VERSION}-example.json", {"input": example(), "output": sentiment_signal(example())}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
