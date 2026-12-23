"""Candidate GF-M83 revision with point-in-time opening-date validation."""

from .cash import NumericalError, day
from .deposit_behavior import deposit_behavior as _baseline
from .grounding import gid
from .reference_common import fields

VERSION = "deposit-behavior-1.0.1"


def deposit_behavior(config: dict) -> dict:
    """Refuse an impossible balance in the in-cutoff account panel."""
    fields(
        config,
        "requestedAssurance currency minorDigits informationCutoff balanceReferenceDate "
        "surgeDefinitionId retentionHorizonsDays segments rateObservations accounts",
        "depositBehavior",
    )
    if config["requestedAssurance"] == "none":
        _check_opening_dates(config)
    return {**_baseline(config), "modelVersion": VERSION}


def _check_opening_dates(config: dict) -> None:
    cutoff = day(config["informationCutoff"], "informationCutoff")
    accounts = config["accounts"]
    if not isinstance(accounts, list) or len(accounts) > 50000:
        raise NumericalError("ACCOUNT_LIMIT", "accounts")
    for account in accounts:
        fields(account, "id segment openDate exit snapshots", "account")
        identity = gid(account["id"], "account.id")
        opened = day(account["openDate"], f"{identity}.openDate")
        if opened > cutoff:
            continue
        snapshots = account["snapshots"]
        if not isinstance(snapshots, list) or len(snapshots) > 400:
            raise NumericalError("SNAPSHOT_LIMIT", identity)
        date_field = f"{identity}.snapshot.date"
        for snapshot in snapshots:
            fields(snapshot, "date balanceMinor surgeMinor", "snapshot")
            if day(snapshot["date"], date_field) < opened:
                raise NumericalError("SNAPSHOT_BEFORE_OPEN", date_field)
