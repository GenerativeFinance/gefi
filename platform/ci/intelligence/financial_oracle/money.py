"""Independent exact money, rounding and unit oracle: contract ``gefi.financial-oracle.money.v1``.

This module is a *reference*, not a product kernel. It deliberately imports nothing from
``gefi_quant`` or ``@gefi/calc`` so that it can be used to check them. It uses only the
standard library: exact ``fractions.Fraction`` arithmetic, plus a second, separately written
``decimal`` rounding path that tests compare against the rational one.

Contract (all of it is enforced; anything outside raises ``OracleError``):

* An amount is a signed integer count of minor units in the closed int64 range.
* A currency is three uppercase ASCII letters with an explicit ``scale`` (minor digits) 0..6.
  The code is checked for syntax only; it is not an ISO 4217 catalogue.
* Amounts with different currencies never combine. Amounts with the same currency but a
  different scale never combine either: rescaling is an explicit, rounded operation.
* Every rounding names one of ``ROUNDING_MODES``. There is no default rounding mode.
* Floats and bools are refused everywhere a number is accepted.
* Rates carry a unit: ``ppm`` (1e-6), ``bps`` (1e-4), ``percent`` (1e-2) or ``ratio``.
* Currency conversion needs an explicit positive rate quoted as target units per source unit.
"""

from __future__ import annotations

from dataclasses import dataclass
import decimal
from fractions import Fraction
import re

CONTRACT = "gefi.financial-oracle.money.v1"
I64_MIN, I64_MAX = -(2**63), 2**63 - 1
MAX_SCALE = 6

ROUNDING_MODES = (
    "half_even",  # ties to the even neighbour (banker's rounding)
    "half_up",  # ties away from zero
    "half_down",  # ties toward zero
    "floor",  # toward negative infinity
    "ceiling",  # toward positive infinity
    "toward_zero",  # truncation
)

RATE_UNITS = {"ppm": 10**6, "bps": 10**4, "percent": 10**2, "ratio": 1}

_CURRENCY = re.compile(r"[A-Z]{3}")
_MINOR = re.compile(r"0|-?[1-9][0-9]{0,18}")
_DECIMAL = re.compile(r"(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?")


class OracleError(ValueError):
    """A refusal with a stable ``code`` and the ``field`` that caused it."""

    def __init__(self, code: str, field: str):
        self.code, self.field = code, field
        super().__init__(f"{code}: {field}")


def _int(value: object, field: str) -> int:
    if type(value) is not int:
        raise OracleError("NOT_INTEGER", field)
    return value


def _rational(value: object, field: str) -> Fraction:
    if type(value) is int:
        return Fraction(value)
    if type(value) is Fraction:
        return value
    raise OracleError("NOT_EXACT", field)


def in_range(value: int, field: str = "amountMinor") -> int:
    if not I64_MIN <= _int(value, field) <= I64_MAX:
        raise OracleError("OVERFLOW", field)
    return value


def check_mode(mode: object) -> str:
    if mode not in ROUNDING_MODES:
        raise OracleError("ROUNDING_MODE", "rounding")
    return mode  # type: ignore[return-value]


def round_rational(value: Fraction | int, mode: str) -> int:
    """Round an exact rational to an integer under ``mode`` (rational path)."""
    x = _rational(value, "value")
    check_mode(mode)
    floor = x.numerator // x.denominator
    rest = x - floor  # 0 <= rest < 1
    if rest == 0:
        return floor
    ceil = floor + 1
    if mode == "floor":
        return floor
    if mode == "ceiling":
        return ceil
    if mode == "toward_zero":
        return floor if x > 0 else ceil
    half = Fraction(1, 2)
    if rest != half:
        return ceil if rest > half else floor
    if mode == "half_even":
        return floor if floor % 2 == 0 else ceil
    away, toward = (ceil, floor) if x > 0 else (floor, ceil)
    return away if mode == "half_up" else toward


_DECIMAL_MODES = {
    "half_even": decimal.ROUND_HALF_EVEN,
    "half_up": decimal.ROUND_HALF_UP,
    "half_down": decimal.ROUND_HALF_DOWN,
    "floor": decimal.ROUND_FLOOR,
    "ceiling": decimal.ROUND_CEILING,
    "toward_zero": decimal.ROUND_DOWN,
}


def round_decimal(numerator: int, denominator: int, mode: str) -> int:
    """Second, independent rounding path through ``decimal`` (tests compare it with the rational one).

    Precision is ``len(numerator) + len(denominator) + 4`` significant digits. A non-integer
    quotient lies at least ``1/denominator`` from every integer and, unless it is an exact tie,
    at least ``1/(2*denominator)`` from every half-integer. The division error is below
    ``0.5 * 10**-(len(denominator)+4)``, smaller than both gaps, so the rounded quotient sits on
    the same side of every integer and half-integer as the exact one, and a tie (which always
    terminates) is represented exactly.
    """
    _int(numerator, "numerator")
    if _int(denominator, "denominator") <= 0:
        raise OracleError("DENOMINATOR", "denominator")
    check_mode(mode)
    with decimal.localcontext() as context:
        context.prec = len(str(abs(numerator))) + len(str(denominator)) + 4
        context.rounding = decimal.ROUND_HALF_EVEN
        context.Emax, context.Emin = decimal.MAX_EMAX, decimal.MIN_EMIN
        quotient = decimal.Decimal(numerator) / decimal.Decimal(denominator)
        return int(quotient.to_integral_value(rounding=_DECIMAL_MODES[mode]))


def _currency(value: object) -> str:
    if not isinstance(value, str) or not _CURRENCY.fullmatch(value):
        raise OracleError("CURRENCY", "currency")
    return value


def _scale(value: object) -> int:
    if not 0 <= _int(value, "scale") <= MAX_SCALE:
        raise OracleError("SCALE", "scale")
    return value  # type: ignore[return-value]


@dataclass(frozen=True)
class Money:
    currency: str
    scale: int
    minor: int

    def __post_init__(self):
        _currency(self.currency)
        _scale(self.scale)
        in_range(self.minor)

    # Canonical wire form shared with the product kernels: a decimal-integer string of minor units.
    @classmethod
    def parse_minor(cls, text: object, currency: str, scale: int) -> "Money":
        if not isinstance(text, str) or not _MINOR.fullmatch(text):
            raise OracleError("MINOR_SYNTAX", "amountMinor")
        return cls(currency, scale, in_range(int(text)))

    @classmethod
    def parse_decimal(cls, text: object, currency: str, scale: int, rounding: str | None = None) -> "Money":
        """Parse ``-12.345`` style text. Extra digits need an explicit rounding mode."""
        if not isinstance(text, str):
            raise OracleError("DECIMAL_SYNTAX", "amount")
        match = _DECIMAL.fullmatch(text)
        if not match or text == "-0" or text.startswith("-0") and set(text[1:]) <= {"0", "."}:
            raise OracleError("DECIMAL_SYNTAX", "amount")
        sign, whole, fraction = match.groups()
        fraction = fraction or ""
        exact = Fraction(int(whole + fraction), 10 ** len(fraction)) * (-1 if sign else 1)
        scaled = exact * 10 ** _scale(scale)
        if scaled.denominator != 1 and rounding is None:
            raise OracleError("PRECISION_LOSS", "amount")
        mode = "half_even" if rounding is None else rounding
        return cls(currency, scale, in_range(round_rational(scaled, mode)))

    def minor_text(self) -> str:
        return str(self.minor)

    def decimal_text(self) -> str:
        digits = str(abs(self.minor)).zfill(self.scale + 1)
        body = digits if self.scale == 0 else f"{digits[:-self.scale]}.{digits[-self.scale:]}"
        return ("-" if self.minor < 0 else "") + body

    def display(self) -> str:
        """``CUR [-]d.dd`` — the presentation format of the product kernels."""
        return f"{self.currency} {self.decimal_text()}"

    def value(self) -> Fraction:
        return Fraction(self.minor, 10**self.scale)

    def _same(self, other: "Money") -> None:
        if not isinstance(other, Money):
            raise OracleError("NOT_MONEY", "other")
        if other.currency != self.currency:
            raise OracleError("CURRENCY_MISMATCH", "currency")
        if other.scale != self.scale:
            raise OracleError("SCALE_MISMATCH", "scale")

    def add(self, other: "Money") -> "Money":
        self._same(other)
        return Money(self.currency, self.scale, in_range(self.minor + other.minor))

    def subtract(self, other: "Money") -> "Money":
        self._same(other)
        return Money(self.currency, self.scale, in_range(self.minor - other.minor))

    def negate(self) -> "Money":
        return Money(self.currency, self.scale, in_range(-self.minor))

    def multiply(self, factor: Fraction | int, rounding: str) -> "Money":
        exact = self.minor * _rational(factor, "factor")
        return Money(self.currency, self.scale, in_range(round_rational(exact, rounding)))

    def rescale(self, scale: int, rounding: str) -> "Money":
        # The mode is required even when the result is exact, so a caller cannot rely on a default.
        exact = Fraction(self.minor * 10 ** _scale(scale), 10**self.scale)
        return Money(self.currency, scale, in_range(round_rational(exact, rounding)))


def total(amounts: list[Money]) -> Money:
    """Sum one currency. An empty list has no currency and is refused, never treated as zero."""
    if not isinstance(amounts, list) or not amounts:
        raise OracleError("EMPTY_SUM", "amounts")
    result = amounts[0]
    if not isinstance(result, Money):
        raise OracleError("NOT_MONEY", "amounts")
    for item in amounts[1:]:
        result = result.add(item)
    return result


def totals_by_currency(amounts: list[Money]) -> dict[tuple[str, int], Money]:
    """Mixed-currency totals are a mapping keyed by (currency, scale), never one number."""
    out: dict[tuple[str, int], Money] = {}
    for item in amounts:
        if not isinstance(item, Money):
            raise OracleError("NOT_MONEY", "amounts")
        key = (item.currency, item.scale)
        out[key] = out[key].add(item) if key in out else item
    return out


def allocate(amount: Money, weights: list[int]) -> list[Money]:
    """Split ``amount`` in proportion to nonnegative integer ``weights`` and conserve it exactly.

    Largest remainder (Hamilton): each share is floored (for a negative amount the split is
    done on the absolute value and negated), then the leftover minor units go one each to the
    largest fractional remainders; equal remainders go to the lower index.
    """
    if not isinstance(amount, Money):
        raise OracleError("NOT_MONEY", "amount")
    if not isinstance(weights, list) or not weights:
        raise OracleError("WEIGHTS", "weights")
    for w in weights:
        if _int(w, "weights") < 0:
            raise OracleError("NEGATIVE_WEIGHT", "weights")
    weight_total = sum(weights)
    if weight_total == 0:
        raise OracleError("ZERO_WEIGHTS", "weights")
    sign, magnitude = (-1 if amount.minor < 0 else 1), abs(amount.minor)
    exact = [Fraction(magnitude * w, weight_total) for w in weights]
    shares = [e.numerator // e.denominator for e in exact]
    leftover = magnitude - sum(shares)
    order = sorted(range(len(weights)), key=lambda i: (-(exact[i] - shares[i]), i))
    for i in order[:leftover]:
        shares[i] += 1
    result = [Money(amount.currency, amount.scale, sign * s) for s in shares]
    if sum(m.minor for m in result) != amount.minor:  # pragma: no cover - invariant
        raise OracleError("CONSERVATION", "allocate")
    return result


def rate(value: object, unit: object) -> Fraction:
    """A rate in its declared unit as an exact ratio. ``rate(250, "bps") == Fraction(1, 40)``."""
    if unit not in RATE_UNITS:
        raise OracleError("RATE_UNIT", "unit")
    if isinstance(value, str):
        match = _DECIMAL.fullmatch(value)
        if not match:
            raise OracleError("RATE_SYNTAX", "rate")
        sign, whole, fraction = match.groups()
        fraction = fraction or ""
        number = Fraction(int(whole + fraction), 10 ** len(fraction)) * (-1 if sign else 1)
    else:
        number = _rational(value, "rate")
    return number / RATE_UNITS[unit]  # type: ignore[index]


def convert(amount: Money, target_currency: str, target_scale: int, fx_rate: Fraction | int | None, rounding: str) -> Money:
    """Convert with an explicit rate quoted as target major units per one source major unit."""
    if not isinstance(amount, Money):
        raise OracleError("NOT_MONEY", "amount")
    _currency(target_currency)
    _scale(target_scale)
    if fx_rate is None:
        raise OracleError("FX_RATE_REQUIRED", "fxRate")
    quoted = _rational(fx_rate, "fxRate")
    if quoted <= 0:
        raise OracleError("FX_RATE_DOMAIN", "fxRate")
    if target_currency == amount.currency and quoted != 1:
        raise OracleError("FX_SAME_CURRENCY", "fxRate")
    exact = amount.value() * quoted * 10**target_scale
    return Money(target_currency, target_scale, in_range(round_rational(exact, rounding)))
