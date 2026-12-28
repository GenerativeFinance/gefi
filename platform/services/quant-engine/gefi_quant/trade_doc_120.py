"""GF-M13 trade-doc-recon-1.2.0: version 1.1.0, but a number such as 0,500 is left to a person.

Version 1.1.0 takes every comma for a thousands separator, so it reads "0,500 KG" as 500 kg and accepts it. No group of
thousands begins with zero: the comma is more likely a decimal comma, and the value is then a thousand times too large.
Here an amount or quantity with a comma whose first group begins with zero is `unparseable` and is not used in a check.
"""
from copy import deepcopy
import re

from .reference_common import metadata
from .trade_doc_110 import reconcile_documents as reconcile_documents_110
from .trade_doc_recon import FIELD_KINDS, MODEL, RULES

VERSION = "trade-doc-recon-1.2.0"
ZERO_GROUP = re.compile(r"(?<![0-9,.])0[0-9]*,")
RULES_1_2 = {**RULES, "zeroGroup": "an amount or quantity with a comma whose first group begins with 0, such as 0,500, is unparseable: "
                                   "no group of thousands begins with zero"}


def _doubtful(c):
    """(document index, field index) of each such number. Any other shape error is left to version 1.1.0."""
    for i, document in enumerate(c["documents"] if isinstance(c["documents"], list) else ()):
        rows = document.get("fields") if isinstance(document, dict) else None
        for j, row in enumerate(rows if isinstance(rows, list) else ()):
            if (isinstance(row, dict) and isinstance(row.get("field"), str) and FIELD_KINDS.get(row["field"]) in ("money", "quantity")
                    and isinstance(row.get("rawValue"), str) and ZERO_GROUP.search(row["rawValue"])):
                yield i, j


def reconcile_documents(c):
    """Compare supplied document fields. A doubtful number is hidden from the 1.1.0 rules, and its text is put back into the answer."""
    places = list(_doubtful(c)) if isinstance(c, dict) and "documents" in c else []
    hidden = deepcopy(c) if places else c
    for i, j in places:
        # The length stays the same, so a text that is too long is still refused.
        hidden["documents"][i]["fields"][j]["rawValue"] = "?" * len(c["documents"][i]["fields"][j]["rawValue"])
    result = {**reconcile_documents_110(hidden), "modelVersion": VERSION}
    if places:
        result["configurationSha256"] = metadata(c, MODEL, VERSION)["configurationSha256"]
    if result["computationStatus"] == "blocked":
        return result
    texts = {(c["documents"][i]["documentId"], c["documents"][i]["fields"][j]["field"]): c["documents"][i]["fields"][j]["rawValue"] for i, j in places}
    return {**result, "rules": dict(RULES_1_2),
            "fields": [{**row, "rawValue": texts.get((row["documentId"], row["field"]), row["rawValue"])} for row in result["fields"]]}
