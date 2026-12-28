"""GF-M74 signal portfolio, version 1.1.0 (#1236).

Version 1.0.0 goes on compounding after a loss of all capital, which short
positions allow, and it compounds periods that overlap. Here a source stops at
the first date that loses all capital, and overlapping periods give no compounded
return. Everything else is version 1.0.0, which stays unchanged.
"""
from datetime import date
from fractions import Fraction as F
import math

from .alt_data_panel import MODEL, signal_portfolio as portfolio_100
from .reference_common import blocked, metadata, ratio

VERSION = 'alt-data-panel-1.1.0'


def _value(r):
    return F(int(r['numerator']), int(r['denominator']))


def _source(c, source, base):
    """The result of one source up to its first loss of all capital."""
    dates, lost = base['dates'], None
    for item in dates:
        if item['netReturn'] is not None and _value(item['netReturn']) <= -1:
            lost = item
            break
    if lost is not None:
        scores = [s for s in source['scores'] if s['date'] <= lost['date']]
        base = portfolio_100({**c, 'sources': [{**source, 'scores': scores}]})['sources'][0]
    used = base['dates']
    overlap = any(a['realisedOn'] is not None and date.fromisoformat(a['realisedOn']) > date.fromisoformat(b['date'])
                  for a, b in zip(used, used[1:]))
    missing = not used or any(item['netReturn'] is None for item in used)
    compounded = None if overlap or missing else math.prod(1 + _value(item['netReturn']) for item in used) - 1
    return {**base, 'status': base['status'] if lost is None else 'capital_exhausted',
            'compoundedNetReturn': None if compounded is None else ratio(compounded),
            'compoundingStatus': ('unavailable_overlapping_periods' if overlap else
                                  'unavailable_missing_returns' if missing else 'computed'),
            'capitalExhaustion': None if lost is None else {
                'signalDate': lost['date'], 'realisedOn': lost['realisedOn'], 'netReturn': lost['netReturn'],
                'datesNotEvaluated': len(dates) - len(used)}}


def signal_portfolio(c):
    result = portfolio_100(c)
    meta = metadata(c, MODEL, VERSION)
    if result['computationStatus'] == 'blocked':
        return blocked(meta)
    sources = [_source(c, source, base) for source, base in zip(c['sources'], result['sources'])]
    exhausted = any(s['status'] == 'capital_exhausted' for s in sources)
    return {**result, **meta, 'computationStatus': 'capital_exhausted' if exhausted else result['computationStatus'],
            'compoundingRule': 'all_dates_available_and_no_overlap_until_the_first_loss_of_all_capital', 'sources': sources}
