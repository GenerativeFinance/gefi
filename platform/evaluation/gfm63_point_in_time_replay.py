"""GF-M63 calendar replay on the quotes known at each decision. Refs #175.

`gfm63_calendar_rule_replay` keys quotes by contract, so a revision that arrives after a decision replaces the quote
the decision had. Its retained receipt pins that file by digest, so it stays as it is. This module selects the quotes
first and then runs the same functions.
"""
from copy import deepcopy

import gfm63_calendar_rule_replay as v1


def point_in_time(row):
    """The episode with one quote per contract at each mark: the latest one available when the mark's decision is made.

    A quote that no decision could have used stays only when its contract has no earlier one. The replay then flags the
    action as unavailable and may still use the price as a later, retrospective mark.
    """
    out = deepcopy(row)
    for mark in out['marks']:
        at, offered = v1.instant(mark['eventAt']), {}
        for quote in mark['quotes']:
            available = v1.instant(quote['availableAt'])
            if available.date().isoformat() < mark['date']:
                raise ValueError('quote available before its trading date')
            offered.setdefault(quote['contractId'], []).append((available, quote))
        chosen = []
        for quotes in offered.values():
            known = [item for item in quotes if item[0] <= at]
            when = max(item[0] for item in known) if known else min(item[0] for item in quotes)
            same = [quote for available, quote in quotes if available == when]
            if len(same) > 1:
                raise ValueError('two quotes for one contract became available together')
            chosen.append(same[0])
        # The replay digests its inputs, so the quotes keep the order in which they were listed.
        mark['quotes'] = [quote for quote in mark['quotes'] if any(quote is kept for kept in chosen)]
    return out


def entry_signature(row):
    return v1.entry_signature(point_in_time(row))


def episode(row, call):
    return v1.episode(point_in_time(row), call)
