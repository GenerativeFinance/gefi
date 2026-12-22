"""Independent funding check for a paper replay's ordered working bids."""
from dataclasses import dataclass
from typing import Iterable, Literal


@dataclass(frozen=True)
class BidEvent:
    kind: Literal["post", "fill", "cancel_request", "cancel_confirmed"]
    quote_id: str
    quantity: int = 0
    price_minor: int = 0


@dataclass(frozen=True)
class BidFunding:
    cash_minor: int
    reserved_minor: int
    rejected_quote: str | None = None
    shortfall_minor: int = 0

    @property
    def free_minor(self) -> int:
        return self.cash_minor - self.reserved_minor


@dataclass
class _WorkingBid:
    remaining: int
    unit_cost_minor: int
    cancel_pending: bool = False


def _require_nonnegative_integer(value: int, name: str) -> None:
    if type(value) is not int or value < 0:
        raise ValueError(f"{name} must be a nonnegative integer")


def check_bid_funding(
    opening_cash_minor: int, fee_per_unit_minor: int, events: Iterable[BidEvent]
) -> BidFunding:
    """Stop at the first unfunded post and return the preceding funding state.

    Amounts are exact minor units of one declared currency. Fills use the bid
    price and fixed fee per unit. The supplied event order must come from the
    paper replay and confirmation source. No external funding enters the check.
    """
    _require_nonnegative_integer(opening_cash_minor, "opening cash")
    _require_nonnegative_integer(fee_per_unit_minor, "per-unit fee")
    cash = opening_cash_minor
    reserved = 0
    working: dict[str, _WorkingBid] = {}
    seen: set[str] = set()
    for event in events:
        if not isinstance(event.quote_id, str) or not event.quote_id.strip():
            raise ValueError("quote identity is required")
        _require_nonnegative_integer(event.quantity, "quantity")
        _require_nonnegative_integer(event.price_minor, "price")
        if event.kind == "post":
            if event.quote_id in seen or event.quantity == 0 or event.price_minor == 0:
                raise ValueError("a post needs a unique quote, positive quantity and positive price")
            unit_cost = event.price_minor + fee_per_unit_minor
            required = event.quantity * unit_cost
            if required > cash - reserved:
                return BidFunding(cash, reserved, event.quote_id, required - (cash - reserved))
            working[event.quote_id] = _WorkingBid(event.quantity, unit_cost)
            seen.add(event.quote_id)
            reserved += required
            continue
        bid = working.get(event.quote_id)
        if bid is None or event.price_minor != 0:
            raise ValueError("lifecycle event must refer to a working quote and omit price")
        if event.kind == "fill":
            if not 0 < event.quantity <= bid.remaining:
                raise ValueError("fill quantity must fit the working quote")
            cost = event.quantity * bid.unit_cost_minor
            cash -= cost
            reserved -= cost
            bid.remaining -= event.quantity
            if bid.remaining == 0:
                del working[event.quote_id]
        elif event.quantity != 0:
            raise ValueError("cancellation must omit quantity")
        elif event.kind == "cancel_request" and not bid.cancel_pending:
            bid.cancel_pending = True
        elif event.kind == "cancel_confirmed" and bid.cancel_pending:
            reserved -= bid.remaining * bid.unit_cost_minor
            del working[event.quote_id]
        else:
            raise ValueError("invalid cancellation sequence")
    return BidFunding(cash, reserved)
