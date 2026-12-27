"""Write the GF-M86 stablecoin peg monitor declaration and its worked example (#198).

Run from platform/: PYTHONPATH=services/quant-engine python3 services/quant-engine/tests/build_depeg_declaration.py
"""
from copy import deepcopy

from build_deal_model_declarations import DECLARATIONS, DRAFT, NULL, OWNER, REPRESENTATION, closure, pin, ratio, record, text
from gefi_quant.depeg_monitor import depeg_monitor

NAME = "depeg-monitor-1.0.0"
STUDY = "depeg-monitor-2026-12-04"
STUDIES = "services/quant-engine/tests/reference_studies"
MODULE = "services/quant-engine/gefi_quant/depeg_monitor.py"

ID = {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{1,128}$"}
STAMP = {"type": "string", "format": "date-time", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"}
DATE = {"type": "string", "format": "date", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"}
CURRENCY = {"type": "string", "pattern": "^[A-Z]{3}$"}
COIN = {"type": "string", "pattern": "^[A-Z0-9]{2,11}$"}
# A decimal of zero or more, and one above zero.
DECIMAL = {"type": "string", "pattern": r"^(0|[1-9][0-9]{0,15})(\.[0-9]{1,12})?$"}
ABOVE_ZERO = {"type": "string", "pattern": r"^(?!0(\.0+)?$)(0|[1-9][0-9]{0,15})(\.[0-9]{1,12})?$"}
BOOLEAN = {"type": "boolean"}


def whole(low, high):
    return {"type": "integer", "minimum": low, "maximum": high}


def rows(item, low, high):
    return {"type": "array", "minItems": low, "maxItems": high, "items": item}


def optional(schema):
    return {"oneOf": [NULL, schema]}


TERMS = {"available": BOOLEAN, "gated": BOOLEAN, "feeBps": whole(0, 10000), "minimumTokens": DECIMAL,
         "settlementBusinessDays": whole(0, 365), "sourceId": ID}
KIND = {"enum": ["attestation", "audit"]}
INPUT = record({
    "stablecoin": COIN, "asOf": STAMP,
    "pegHistory": rows(record({"effectiveFrom": STAMP, "pegCurrency": CURRENCY, "referenceValue": ABOVE_ZERO, "sourceId": ID}), 1, 20),
    "fxRates": rows(record({"currency": CURRENCY, "pegCurrency": CURRENCY, "rate": ABOVE_ZERO, "observedAt": STAMP, "sourceId": ID}), 0, 100),
    "quotes": rows(record({"venueId": ID, "observedAt": STAMP, "currency": CURRENCY, "bid": ABOVE_ZERO, "ask": ABOVE_ZERO,
                           "bidDepth": DECIMAL, "askDepth": DECIMAL}), 0, 50),
    "reserveDocuments": rows(record({"documentId": ID, "kind": KIND, "periodEnd": DATE, "publishedAt": STAMP, "sourceId": ID}), 0, 100),
    "redemption": optional(record(TERMS)),
    "policy": record({
        "maxQuoteAgeSeconds": whole(1, 86400), "maxFxAgeSeconds": whole(1, 604800), "maxSpreadBps": whole(1, 10000),
        "minDepthPeg": DECIMAL, "outlierBandBps": whole(1, 10000), "minVenues": whole(1, 50), "warnBps": whole(2, 10000),
        "alertBps": whole(2, 10000), "clearBps": whole(1, 10000), "renotifyAfterSeconds": whole(60, 2592000),
        "maxReserveAgeDays": whole(1, 3650), "reportingMinorDigits": whole(0, 6)}),
    "previousAlert": optional(record({"alertId": ID, "state": {"enum": ["warning", "alert"]}, "openedAt": STAMP, "lastNotifiedAt": STAMP})),
    "requestedAssurance": {"enum": ["none", "proof_required"]},
})

META = {"model": {"const": "GF-M86"}, "modelVersion": {"const": NAME},
        "configurationSha256": {"type": "string", "pattern": "^[a-f0-9]{64}$"}, "experimentStatus": {"const": "not_run"},
        "assurance": {"const": "unsupported_complete_workload"}, "sourceIdentityStatus": {"const": "caller_declared_not_registry_verified"}}
SECONDS = {"type": "integer"}
AGE = {"type": "integer", "minimum": 0}
VENUE = {"venueId": ID, "observedAt": STAMP, "ageSeconds": SECONDS, "quoteCurrency": CURRENCY}
FX = record({"rate": ratio("positive"), "observedAt": STAMP, "sourceId": ID, "ageSeconds": AGE})
PRICED = {"midPeg": ratio("positive"), "spreadBps": ratio("nonnegative"), "depthPeg": ratio("nonnegative")}


def venue(properties, decisions):
    """A quote in the peg currency has no rate, so `fx` is optional."""
    schema = record({**VENUE, **properties, "fx": FX, "decision": {"enum": decisions}})
    schema["required"].remove("fx")
    return schema


UNPRICED = ["excluded_no_fx_rate", "excluded_stale_fx_rate", "excluded_after_cutoff", "excluded_stale_quote", "excluded_crossed_quote"]
RESERVE = {"notYetPublishedAtCutoff": {"type": "array", "maxItems": 100, "items": ID},
           "evidenceNature": {"const": "point_in_time_document_not_continuous_proof_or_redemption_guarantee"}}
MISSING = {"latestDocumentId": NULL, "periodEnd": NULL, "ageDays": NULL}
OBSERVED = {
    "stablecoin": COIN, "asOf": STAMP,
    "peg": record({"pegCurrency": CURRENCY, "referenceValue": ABOVE_ZERO, "effectiveFrom": STAMP, "sourceId": ID}),
    "aggregationPolicy": {"const": "median_of_eligible_venue_mids_then_outlier_band_around_preliminary_median"},
    "venueDecisions": rows({"oneOf": [venue({}, UNPRICED), venue(PRICED, ["eligible", "excluded_wide_spread", "excluded_thin_depth", "excluded_outlier"])]}, 0, 50),
    "eligibleVenueCount": whole(0, 50), "retainedVenueCount": whole(0, 50),
    "reserve": {"oneOf": [
        record({"status": {"const": "missing"}, **MISSING, **RESERVE}),
        record({"status": {"enum": ["fresh", "stale"]}, "latestDocumentId": ID, "kind": KIND, "periodEnd": DATE, "ageDays": AGE,
                "maximumAgeDays": whole(1, 3650), **RESERVE})]},
    "redemption": optional(record({**TERMS, "impaired": BOOLEAN, "signal": {"const": "separate_contractual_terms_not_holder_redemption_guarantee"}})),
    "stressForecast": NULL, "stressForecastStatus": {"const": "not_supplied_observed_prices_only"},
    "detectionMetrics": {"const": "not_run_permitted_labelled_event_data_required"},
}


def decimals(low, high):
    return {"type": "string", "pattern": rf"^-?(0|[1-9][0-9]*)(\.[0-9]{{{low},{high}}})?$"}


LEVEL = {"enum": ["normal", "warning", "alert"]}
OUTPUT = {"oneOf": [
    record({**META, "computationStatus": {"const": "blocked"}, "code": {"const": "UNSUPPORTED_CAPABILITY"}}),
    record({**META, **OBSERVED, "computationStatus": {"const": "insufficient_coverage"}, "deviationBps": NULL,
            "alert": record({"state": {"const": "data_unavailable"}, "action": {"enum": ["data_unavailable", "data_unavailable_alert_held"]},
                             "alertId": optional(ID), "notify": BOOLEAN})}),
    record({**META, **OBSERVED, "computationStatus": {"const": "computed_observed"},
            "aggregateMidPeg": ratio("positive"), "aggregateMidPegDecimal": decimals(8, 8), "deviationBps": ratio("signed"),
            "deviationBpsPosted": decimals(2, 2), "crossVenueDispersionBps": ratio("nonnegative"),
            "crossVenueDispersionBpsPosted": decimals(2, 2), "retainedDepthPeg": ratio("nonnegative"), "retainedDepthPegPosted": decimals(1, 6),
            "freshness": record({"oldestRetainedQuoteAgeSeconds": AGE, "newestRetainedQuoteAgeSeconds": AGE, "maximumQuoteAgeSeconds": whole(1, 86400)}),
            "alert": record({"state": LEVEL, "level": LEVEL,
                             "action": {"enum": ["none", "open", "resolve", "continue_held_by_hysteresis", "escalate", "renotify", "continue_suppressed"]},
                             "alertId": optional(ID), "notify": BOOLEAN,
                             "thresholdsBps": record({"clear": whole(1, 10000), "warn": whole(2, 10000), "alert": whole(2, 10000)})})}),
]}


def declaration():
    return {
        "declaration": "model-version-declaration", "modelDefinitionId": "model-stablecoin-depeg-monitor", "experimentId": "GF-M86", "issue": 198,
        "owner": OWNER,
        "producer": {"version": NAME, "modelVersionId": NAME.replace(".", "_"), "module": "gefi_quant.depeg_monitor",
                     "entry": "gefi_quant.depeg_monitor.depeg_monitor", **pin(MODULE),
                     "dependencies": [pin(path) for path in closure("gefi_quant/depeg_monitor.py")]},
        "evidence": {"registered": {
            "version": "v1", "profile": STUDY, "protocol": pin("evaluation/gfm_protocols/GF-M86.json"),
            "inputs": pin(f"{STUDIES}/{STUDY}-inputs.json"), "observations": pin(f"{STUDIES}/{STUDY}-observed.json"),
            "outcome": "passed", "outcomeMeaning": "The registered experiment checked the arithmetic, exclusions and alert steps on synthetic quotes. It did not measure how well real depegs are found.",
            "execution": "Retained registered result is separate from per-call experimentStatus:not_run; replays do not register new attempts."}},
        "capability": "deterministic", "dataRequirement": "none",
        "units": {
            "prices": "Bid, ask and reference value are decimal strings in the quote currency or the peg currency for one coin.",
            "depth": "bidDepth and askDepth are amounts in the quote currency. minDepthPeg and the depth results are in the peg currency.",
            "deviation": "Deviation and dispersion are in basis points of the reference value: an exact ratio, and a decimal with two places.",
            "counts": "Whole numbers: count of venues, and count of quotes.",
            "time": "Moments are UTC with whole seconds. Ages are in seconds, and the reserve age is in days."},
        "horizon": "One moment, asOf. The result describes the supplied quotes at that moment and forecasts nothing.",
        "rounding": "Ratios are exact. Posted decimals round half to even: the price to 8 places, basis points to 2, and depth to reportingMinorDigits. Alert limits are compared with the exact ratio.",
        "missingValues": "A quote without a usable rate, or that is old, crossed, wide or thin, is left out with its reason. With fewer than minVenues left, the result is insufficient_coverage with deviationBps null. It then never reports a normal state and never resolves an open alert. No reserve document is reported as missing.",
        "permittedUse": ["Compare supplied venue quotes of a stablecoin with its reference value, for research and review."],
        "prohibitedUses": ["Deciding to buy, sell, redeem or hold a stablecoin without independent review, or placing any order.",
                           "Reading a normal state, or a reserve document, as proof of reserves or as a promise that the coin can be redeemed."],
        "limitations": [
            "Quotes, rates, documents and terms are supplied, with source names that nobody checked. The model reads no market, chain or website.",
            "The registered experiment used made-up quotes. The delay in finding a real depeg and the rate of false alerts are not measured.",
            "Each check sees one moment. The previous alert is supplied by the caller, and the model stores and sends no alert.",
            "Depth is the smaller of the two supplied sides at each venue. It is not the price of a large sale.",
            "No stress case, contagion or issuer credit risk is modelled."],
        "proof": "unsupported_complete_workload",
        "errors": {
            "representation": REPRESENTATION,
            "sharedCodes": ["ASSURANCE_POLICY", "INPUT_FIELDS", "INVALID_DATE", "INVALID_ID", "INVALID_INTEGER", "INVALID_JSON_INPUT"],
            "depegMonitorCodes": ["ALERT_CHRONOLOGY", "ALERT_STATE", "DECIMAL_DOMAIN", "DUPLICATE_VENUE", "FX_LIMIT", "INVALID_ASSET", "INVALID_CURRENCY",
                                  "INVALID_DECIMAL", "INVALID_TIMESTAMP", "PEG_HISTORY_LIMIT", "PEG_HISTORY_ORDER", "PEG_NOT_EFFECTIVE", "QUOTE_LIMIT",
                                  "REDEMPTION_TERMS", "RESERVE_DOCUMENT_DATES", "RESERVE_DOCUMENT_KIND", "RESERVE_DOCUMENT_LIMIT"]},
        "inputSchema": {"$schema": DRAFT, **INPUT}, "outputSchema": {"$schema": DRAFT, **OUTPUT},
    }


def example():
    """Four venues with round prices. The euro venue has a rate, and the last quote is too old."""
    def quote(venue_id, seen, currency, bid, ask, depth):
        return {"venueId": venue_id, "observedAt": f"2026-12-01T{seen}Z", "currency": currency, "bid": bid, "ask": ask, "bidDepth": depth, "askDepth": depth}
    return {
        "stablecoin": "DEMO", "asOf": "2026-12-01T12:00:00Z",
        "pegHistory": [{"effectiveFrom": "2025-01-01T00:00:00Z", "pegCurrency": "USD", "referenceValue": "1", "sourceId": "made-up-terms"}],
        "fxRates": [{"currency": "EUR", "pegCurrency": "USD", "rate": "1.25", "observedAt": "2026-12-01T11:58:00Z", "sourceId": "made-up-rate"}],
        "quotes": [quote("north", "11:59:00", "USD", "0.993", "0.995", "400000"), quote("south", "11:59:30", "USD", "0.995", "0.997", "300000"),
                   quote("east", "11:59:40", "EUR", "0.7992", "0.8008", "200000"), quote("west", "11:30:00", "USD", "0.9", "0.902", "900000")],
        "reserveDocuments": [{"documentId": "october", "kind": "attestation", "periodEnd": "2026-10-31", "publishedAt": "2026-11-15T09:00:00Z", "sourceId": "made-up-issuer"}],
        "redemption": {"available": True, "gated": False, "feeBps": 5, "minimumTokens": "100000", "settlementBusinessDays": 2, "sourceId": "made-up-terms"},
        "policy": {"maxQuoteAgeSeconds": 300, "maxFxAgeSeconds": 600, "maxSpreadBps": 50, "minDepthPeg": "100000", "outlierBandBps": 100, "minVenues": 3,
                   "warnBps": 30, "alertBps": 100, "clearBps": 10, "renotifyAfterSeconds": 3600, "maxReserveAgeDays": 45, "reportingMinorDigits": 2},
        "previousAlert": None, "requestedAssurance": "none",
    }


def documents():
    yield f"{NAME}.json", declaration()
    yield f"{NAME}-example.json", {"input": example(), "output": depeg_monitor(deepcopy(example()))}


if __name__ == "__main__":
    for file, document in documents():
        (DECLARATIONS / file).write_text(text(document))
