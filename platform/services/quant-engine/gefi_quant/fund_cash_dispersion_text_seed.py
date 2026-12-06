"""A lossless JSON seed boundary for the existing fund cash dispersion model."""

import re

from .cash import NumericalError, integer
from .fund_cash_dispersion import fund_cash_dispersion
from .reference_common import blocked, fields, metadata

VERSION = "fund-cash-dispersion-1.1.0"
SEED = re.compile(r"0|[1-9][0-9]{0,18}")


def fund_cash_dispersion_text_seed(c):
    """Bind the textual seed in the wire configuration before using the same generator."""
    fields(c, "requestedAssurance base timing", "fundCashDispersion")
    meta = metadata(c, "GF-M39", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    timing = c["timing"]
    fields(timing, "seed scenarioCount investmentDelays distributionDelays quantiles", "timing")
    seed = timing["seed"]
    if not isinstance(seed, str) or not SEED.fullmatch(seed):
        raise NumericalError("INVALID_SEED", "timing.seed")
    parsed = integer(int(seed), 0, 2**63 - 1, "timing.seed")
    result = fund_cash_dispersion({**c, "timing": {**timing, "seed": parsed}})
    return {**result, **meta, "generator": {**result["generator"], "seed": seed}}
