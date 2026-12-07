"""Bind the contractual tariff path to dated concession cash flows."""

from .cash import NumericalError, day, integer
from .infrastructure import infrastructure
from .reference_common import blocked, fields, metadata
from .tariff_escalation import tariff_escalation


VERSION = "infrastructure-indexed-tariffs-1.0.0"


def infrastructure_indexed_tariffs(config):
    fields(config, "concession tariffs tariffPeriodStarts dataClass requestedAssurance", "indexedInfrastructure")
    meta = metadata(config, "GF-M43", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if config["dataClass"] not in ("synthetic", "historical", "live"):
        raise NumericalError("TARIFF_DATA_CLASS", "dataClass")
    concession, tariffs = config["concession"], config["tariffs"]
    fields(tariffs, "currency minorDigits periodCount baseTariffMinorPerUnit baseCapMinorPerUnit capEscalation escalation index deflator discretionary", "tariffs")
    project = concession.get("project") if isinstance(concession, dict) else None
    if not isinstance(project, dict) or any(project.get(key) != tariffs[key] for key in ("currency", "minorDigits")):
        raise NumericalError("TARIFF_PROJECT_MONEY_CONTEXT", "tariffs")
    periods, quantities, bindings = project.get("periods"), concession.get("operatingDrivers"), config["tariffPeriodStarts"]
    count = integer(tariffs["periodCount"], 1, 120, "periodCount")
    if any(not isinstance(items, list) or len(items) != count for items in (periods, quantities, bindings)):
        raise NumericalError("TARIFF_CONCESSION_PERIOD_BINDING", "tariffPeriodStarts")
    starts = []
    for supplied, period, volume in zip(bindings, periods, quantities):
        if not isinstance(period, dict) or period.get("startDate") != supplied:
            raise NumericalError("TARIFF_CONCESSION_PERIOD_BINDING", "tariffPeriodStarts")
        start = day(supplied, "tariffPeriodStarts")
        if day(period.get("endExclusive"), "endExclusive") <= start:
            raise NumericalError("TARIFF_CONCESSION_PERIOD_BINDING", "endExclusive")
        starts.append(start)
        fields(volume, "fullPeriodUnits utilizationPpm", "operatingDrivers")

    terms = {**tariffs, "requestedAssurance": "none"}
    publications = {}
    escalation = tariffs["escalation"]
    if isinstance(escalation, dict) and escalation.get("type") == "indexed":
        if not isinstance(tariffs["index"], list) or not 1 <= len(tariffs["index"]) <= 256:
            raise NumericalError("INDEX_LIMIT", "index")
        terms["index"] = []
        for index in tariffs["index"]:
            fields(index, "offset value sourceId availableDate", "index")
            offset = integer(index["offset"], -120, 240, "index.offset")
            if offset in publications:
                raise NumericalError("INDEX_DOMAIN", "index.offset")
            publications[offset] = day(index["availableDate"], "index.availableDate")
            terms["index"].append({key: index[key] for key in ("offset", "value", "sourceId")})
        lag = integer(escalation.get("lagPeriods"), 0, 24, "lagPeriods")
        for ordinal, start in enumerate(starts[1:], 1):
            for offset in (ordinal - lag - 1, ordinal - lag):
                if offset not in publications:
                    raise NumericalError("INDEX_UNAVAILABLE", f"index.offset {offset}")
                if publications[offset] >= start:
                    raise NumericalError("INDEX_NOT_AVAILABLE_BEFORE_PERIOD", f"index.offset {offset}")

    tariff_result = tariff_escalation(terms)
    drivers = [{**volume, **price} for volume, price in zip(quantities, tariff_result["infrastructureDriverTariffs"])]
    financed = infrastructure({**concession, "operatingDrivers": drivers})
    used = {row["startDate"] for row in financed["projectFinance"]["periods"]}
    return {
        **meta,
        "currency": project["currency"],
        "minorDigits": project["minorDigits"],
        "computationStatus": financed["computationStatus"],
        "dataClass": config["dataClass"],
        "indexAvailability": [{"offset": offset, "availableDate": observed.isoformat()}
                              for offset, observed in sorted(publications.items())],
        "tariffPeriodBinding": [{"periodIndex": index, "startDate": start.isoformat(),
                                 "includedInProjectFinance": start.isoformat() in used}
                                for index, start in enumerate(starts)],
        "tariff": tariff_result,
        "concession": financed,
    }
