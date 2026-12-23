"""Closed evidence identities and public audit events for INT-11."""

from copy import deepcopy
import re

from ..canonical import digest

SHA = re.compile(r"[0-9a-f]{40}")
ID = re.compile(r"[a-z0-9][a-z0-9._-]{0,95}")
PATH = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*){0,15}")


class Denied(ValueError):
    """A stable policy finding suitable for a redacted receipt."""


def identify(value, pattern=ID):
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise Denied("invalid_identity")
    return value


def count(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise Denied("invalid_count")
    return value


def path_key(path):
    if not isinstance(path, str) or len(path) > 256 or not PATH.fullmatch(path):
        raise Denied("resource_key_invalid")
    return path


class Audit:
    """Append-only records for the reference process, with no request bytes."""

    def __init__(self):
        self._rows = []

    def append(self, operation, subject, outcome, resource=None):
        body = {"schema": "gefi.int11.audit-event.v1", "seq": len(self._rows) + 1,
                "previous": self._rows[-1]["digest"] if self._rows else None,
                "operation": operation, "subject": subject, "outcome": outcome, "resource": resource}
        self._rows.append({**body, "digest": digest(body)})

    def records(self):
        return deepcopy(self._rows)
