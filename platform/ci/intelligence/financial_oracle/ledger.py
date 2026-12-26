"""Independent double-entry and statement-reconciliation oracle: ``gefi.financial-oracle.ledger.v1``.

Standard library only; amounts are ``money.Money`` (integer minor units with currency and scale).

* A chart maps each account to one type: asset, liability, equity, income or expense.
* A journal entry is a list of lines ``(account, Money, side)`` with side ``debit`` or ``credit``
  and a strictly positive amount. It must balance **per currency and scale**; an entry that would
  balance only after an FX conversion is refused. Cross-currency entries use clearing accounts so
  each currency leg balances on its own.
* Every cash line carries an activity (operating, investing or financing); the cash-flow statement
  is built from those tags and must reconcile opening cash plus activities to closing cash.
* Accounting equation per currency: assets = liabilities + equity + (income - expense) before
  closing, and assets = liabilities + equity after ``close_period`` moves the result to retained
  earnings.
* FX revaluation translates foreign-currency monetary balances to the functional currency at an
  explicit closing rate per currency and returns a balanced functional-currency adjustment against
  an unrealised FX account; it refuses (``FX_RATE_REQUIRED``) when any needed rate is missing.
"""

from __future__ import annotations

from fractions import Fraction

from .money import Money, OracleError, convert, in_range

CONTRACT = "gefi.financial-oracle.ledger.v1"
TYPES = ("asset", "liability", "equity", "income", "expense")
DEBIT_NORMAL = {"asset", "expense"}
ACTIVITIES = ("operating", "investing", "financing")


class Ledger:
    def __init__(self, chart: dict[str, str], cash_accounts: set[str], retained_earnings: str):
        for account, kind in chart.items():
            if not isinstance(account, str) or not account or kind not in TYPES:
                raise OracleError("CHART", str(account))
        for account in cash_accounts:
            if chart.get(account) != "asset":
                raise OracleError("CASH_ACCOUNT", account)
        if chart.get(retained_earnings) != "equity":
            raise OracleError("RETAINED_EARNINGS", str(retained_earnings))
        self.chart, self.cash, self.retained = dict(chart), set(cash_accounts), retained_earnings
        self.balances: dict[tuple[str, str, int], int] = {}  # (account, currency, scale) -> debit-positive
        self.cash_flows: dict[tuple[str, int], dict[str, int]] = {}
        self.entries = 0
        self._closed = False

    # -- posting ---------------------------------------------------------------------------------

    def post(self, lines: list[tuple], activity: str | None = None) -> None:
        """Post one entry atomically: validate everything first, then apply."""
        if not isinstance(lines, list) or len(lines) < 2:
            raise OracleError("ENTRY_LINES", "lines")
        net: dict[tuple[str, int], int] = {}
        cash_delta: dict[tuple[str, int], int] = {}
        staged = []
        for line in lines:
            if not isinstance(line, tuple) or len(line) != 3:
                raise OracleError("ENTRY_LINE", "lines")
            account, amount, side = line
            if not isinstance(account, str) or account not in self.chart:
                raise OracleError("UNKNOWN_ACCOUNT", str(account))
            if not isinstance(amount, Money) or amount.minor <= 0:
                raise OracleError("LINE_AMOUNT", account)
            if side not in ("debit", "credit"):
                raise OracleError("LINE_SIDE", account)
            signed = amount.minor if side == "debit" else -amount.minor
            key = (amount.currency, amount.scale)
            net[key] = net.get(key, 0) + signed
            if account in self.cash:
                cash_delta[key] = cash_delta.get(key, 0) + signed
            staged.append(((account, *key), signed))
        unbalanced = sorted(f"{c}/{s}" for (c, s), value in net.items() if value)
        if unbalanced:
            raise OracleError("UNBALANCED", ",".join(unbalanced))
        if any(cash_delta.values()):
            if activity not in ACTIVITIES:
                raise OracleError("UNCLASSIFIED_CASH_MOVEMENT", "activity")
        elif activity is not None and activity not in ACTIVITIES:
            raise OracleError("ACTIVITY", "activity")
        if self._closed:  # the first entry after a close starts a new cash-flow period
            self.cash_flows, self._closed = {}, False
        for key, signed in staged:
            self.balances[key] = self.balances.get(key, 0) + signed
        for key, value in cash_delta.items():
            if value:
                bucket = self.cash_flows.setdefault(key, {a: 0 for a in ACTIVITIES})
                bucket[activity] += value  # type: ignore[index]
        self.entries += 1

    # -- reports ---------------------------------------------------------------------------------

    def trial_balance(self) -> dict[tuple[str, int], dict[str, int]]:
        out: dict[tuple[str, int], dict[str, int]] = {}
        for (account, currency, scale), value in self.balances.items():
            row = out.setdefault((currency, scale), {"debit": 0, "credit": 0})
            row["debit" if value > 0 else "credit"] += abs(value)
        for key, row in out.items():
            if row["debit"] != row["credit"]:  # pragma: no cover - guaranteed by post()
                raise OracleError("TRIAL_BALANCE", f"{key[0]}/{key[1]}")
        return out

    def by_type(self, currency: str, scale: int) -> dict[str, int]:
        """Natural-sign totals per account type (assets and expenses debit-positive, others credit-positive)."""
        totals = {t: 0 for t in TYPES}
        for (account, c, s), value in self.balances.items():
            if (c, s) == (currency, scale):
                kind = self.chart[account]
                totals[kind] += value if kind in DEBIT_NORMAL else -value
        return totals

    def equation_holds(self, currency: str, scale: int) -> bool:
        t = self.by_type(currency, scale)
        return t["asset"] == t["liability"] + t["equity"] + t["income"] - t["expense"]

    def close_period(self) -> None:
        """Move income and expense balances to retained earnings, one balanced entry per currency.

        All currencies close or none does. The cash-flow statement keeps showing the closed period until the next entry.
        """
        before = dict(self.balances), {k: dict(v) for k, v in self.cash_flows.items()}, self.entries, self._closed
        try:
            self._close()
        except OracleError:
            self.balances, self.cash_flows, self.entries, self._closed = before
            raise
        self._closed = True

    def _close(self) -> None:
        self._closed = False  # closing entries belong to the period they close
        for (currency, scale) in sorted({(c, s) for (_, c, s) in self.balances}):
            lines = []
            result = 0
            for (account, c, s), value in sorted(self.balances.items()):
                if (c, s) != (currency, scale) or self.chart[account] not in ("income", "expense") or value == 0:
                    continue
                lines.append((account, Money(c, s, abs(value)), "credit" if value > 0 else "debit"))
                result += value
            if not lines:
                continue
            if result:  # result is debit-positive: negative means a profit, credited to retained earnings
                lines.append((self.retained, Money(currency, scale, abs(result)), "credit" if result < 0 else "debit"))
            self.post(lines)

    def cash_flow_statement(self, currency: str, scale: int, opening_cash: int) -> dict:
        flows = self.cash_flows.get((currency, scale), {a: 0 for a in ACTIVITIES})
        closing = sum(v for (account, c, s), v in self.balances.items() if account in self.cash and (c, s) == (currency, scale))
        computed = opening_cash + sum(flows.values())
        return {"activities": dict(flows), "openingCash": opening_cash, "closingCash": closing,
                "reconciles": computed == closing, "difference": closing - computed}

    def revaluation(self, functional: str, functional_scale: int, rates: dict[str, Fraction], monetary: set[str],
                    fx_account: str, carried: dict[str, int], rounding: str) -> dict:
        """Translate foreign monetary balances at closing ``rates`` (functional units per foreign unit).

        ``carried`` is each monetary account's functional-currency carrying amount before
        revaluation (minor units, debit-positive), as kept in the caller's functional-currency
        books. Returns the translated amounts, the unrealised gain (positive) or loss (negative),
        and one balanced functional-currency adjustment entry for those books. It does not post
        into this multi-currency ledger, whose balances stay in their transaction currencies.

        A carrying amount is required for every open foreign balance; it is never assumed to be
        zero. An account whose foreign balance is settled still releases the amount it carries.
        Rounding applies to the signed amount, so ``floor`` and ``ceiling`` keep their direction.
        """
        if self.chart.get(fx_account) not in ("income", "expense"):
            raise OracleError("FX_ACCOUNT", str(fx_account))
        foreign = {k: v for k, v in sorted(self.balances.items()) if k[0] in monetary and k[1] != functional}
        needed = sorted({c for (_, c, _), value in foreign.items() if value})
        missing = [c for c in needed if c not in rates]
        if missing:
            raise OracleError("FX_RATE_REQUIRED", ",".join(missing))
        for account in sorted({a for (a, _, _), value in foreign.items() if value}):
            if account not in carried:
                raise OracleError("CARRYING_AMOUNT_REQUIRED", account)
        for account in carried:
            if account not in {a for a, _, _ in foreign}:
                raise OracleError("CARRYING_AMOUNT_ACCOUNT", str(account))
            in_range(carried[account], str(account))
        translated: dict[str, int] = {account: 0 for account in carried}
        for (account, currency, scale), value in foreign.items():
            if value == 0:
                continue
            target = convert(Money(currency, scale, value), functional, functional_scale, rates[currency], rounding).minor
            translated[account] = translated.get(account, 0) + target
        lines, total = [], 0
        for account, target in sorted(translated.items()):
            delta = target - carried[account]
            if delta:
                lines.append((account, Money(functional, functional_scale, abs(delta)), "debit" if delta > 0 else "credit"))
                total += delta
        if total:
            lines.append((fx_account, Money(functional, functional_scale, abs(total)), "credit" if total > 0 else "debit"))
        return {"translated": translated, "unrealisedGain": total, "adjustment": lines}
