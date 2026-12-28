"""Provider-integrity fixtures for the replay and experiment entry points (#1238), slice 2.

Continues ``test_provider_integrity_conformance.py`` (slice 1) with its families, vocabulary, cell format and rule: a
changed decision fails here until this table changes with it. This file holds the five families slice 1 left pending on
the GF-M01 and GF-M68 routes, and all seven columns for the twenty other #1237 entry points. Inputs come from the
#1237 adapters (``test_leakage_conformance.py``), so both tables judge the same call. Test code only; every row is
synthetic and no provider is called.

An ``owner`` cell means no rule is declared for that fault. It records what happens today and links the open question
of #1238; it is not a pass. ``missing_observation`` compares the output with and without the row, so ``used`` there
means the output moved without the entry point saying a row was absent.

``handled`` is this slice's third required decision: the entry point declares what it does with the fault (a maximum
age, a coverage count, a named exclusion or a partition) and the output shows it, so ``flagged`` or ``ignored`` meets
it. Whether flagging is enough for a product surface is still #1238's Q3.
"""
from contextlib import contextmanager, nullcontext
from copy import deepcopy
from dataclasses import asdict
from datetime import date, timedelta
import importlib
import json
from pathlib import Path
import sys
from types import ModuleType
import unittest
from unittest import mock

import test_leakage_conformance as leakage
import test_provider_integrity_conformance as slice1
from test_provider_integrity_conformance import (CONTROL, FAMILIES, NA, NOT_APPLICABLE, OWNER, PLATFORM, REFUSE, U,
                                                 keys_and_strings, owner)

HANDLED = 'handled'
SINGLE = 'one decision per call: no earlier origin or vintage in the input to compare against'
YEAR = timedelta(days=365)


def refused(code):
    return 'refused:' + code, REFUSE


def year_before(day):
    return (date.fromisoformat(day) - YEAR).isoformat()


class Route(slice1.Adapter):
    """A #1237 adapter asked the provider-integrity questions. ``inner`` supplies the input, the call and the view."""
    inner_class = None
    pending_only = False     # True where slice 1 already holds the row's other cells

    def __init__(self):
        self.inner = self.inner_class()
        self.name, self.issue = self.inner.name, self.inner.issue

    def base(self):
        return self.inner.base()

    def raw(self, request):
        return self.inner.run(request)

    def is_flagged(self, raw, reference_raw):
        """The output says, in a field of its own, that this input was faulty."""
        return False

    def control(self, base):
        return self.inner.control(base)

    def outcome(self, request, reference_request):
        reference = self.inner.observe(reference_request)
        try:
            observed, raw = self.inner.observe(request), self.raw(request)
        except self.inner.refusals as error:
            return 'refused:' + leakage.code_of(error), None
        if self.is_flagged(raw, self.raw(reference_request)):
            return 'flagged', raw
        return ('ignored' if observed == reference else 'used'), raw


# GF-M01 ---------------------------------------------------------------------------------------------------------
class GFM01(Route):
    pending_only = True

    def edited(self, base, period, vintage, **change):
        out = deepcopy(base)
        out['releases'][leakage.m01_find(base, period, vintage)].update(change)
        return out

    def is_flagged(self, raw, reference_raw):
        return raw['computationStatus'] == 'unavailable' != reference_raw['computationStatus']

    def stale(self, base):
        # Nowcast of 2025Q1 a year later on the same tape: March 2024 is the newest indicator. The estimate is
        # unavailable with or without that row (no month of the target quarter), so the status does not flag its age.
        late = {**deepcopy(base), 'origin': '2025-03-15T00:00:00Z', 'targetPeriod': '2025Q1'}
        return {'reference': leakage.m01_without(late, leakage.m01_find(late, '2024-03', 1)), 'mutated': late}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        out['releases'].append({**out['releases'][leakage.m01_find(base, '2024-02', 2)], 'value': '8'})
        return {'reference': base, 'mutated': out}

    def altered_history(self, base):
        # January was visible at the previous origin; the tape now carries another value under the same vintage.
        base = {**deepcopy(base), 'previousOrigin': '2024-02-20T00:00:00Z'}
        return {'reference': base, 'mutated': self.edited(base, '2024-01', 1, value='8')}

    def missing_observation(self, base):
        # The month count (indicatorMonthsAvailable, observedCells) drops by one; no status or warning names the gap.
        return {'reference': base, 'mutated': leakage.m01_without(base, leakage.m01_find(base, '2024-01', 1))}

    def provider_fallback(self, base):
        at = '2024-03-12T00:00:00Z'
        return {'reference': base, 'mutated': self.edited(base, '2024-02', 2, value='7.4', publishedAt=at), 'marker': at}


class GFM01Direct(GFM01):
    inner_class = leakage.GFM01Direct


class GFM01Calendar(GFM01):
    inner_class = leakage.GFM01Calendar


class GFM01Factor(GFM01):
    inner_class = leakage.GFM01Factor


# GF-M68 ---------------------------------------------------------------------------------------------------------
class GFM68(Route):
    pending_only = True
    not_applicable = {
        'currency_geography': 'prices, estimates and earnings carry no currency or region field to disagree with',
        'altered_history': SINGLE,
    }

    def is_flagged(self, raw, reference_raw):
        return len(raw['excluded']) > len(reference_raw['excluded'])


class GFM68Prepared(GFM68):
    inner_class = leakage.GFM68

    def __init__(self):
        super().__init__()
        self.name = 'GF-M68 prepared (point-in-time) route'

    def stale(self, base):
        # A's window-end close is a year old: same price, observed and published in August 2025.
        out = deepcopy(base)
        row = out['prices'][self.inner.locate(base, 'prices', 'p3-A-end')]
        row['payload']['date'] = year_before(row['payload']['date'])
        row['publishedAt'] = row['availableAt'] = row['payload']['date'] + 'T16:05:00Z'
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.without(base, 'prices', 'p3-A-end')}

    def provider_fallback(self, base):
        out = deepcopy(base)
        row = out['prices'][self.inner.locate(base, 'prices', 'p3-A-end')]
        row['payload']['close'] = '101'
        row['recordId'], row['availableAt'] = 'p3-A-end-substitute', '2026-08-23T09:00:00Z'
        return {'reference': base, 'mutated': out, 'identity': row['recordId'], 'marker': row['availableAt']}


class GFM68Direct(GFM68):
    inner_class = leakage.GFM68

    def __init__(self):
        super().__init__()
        self.name, self.direct = 'GF-M68 direct screen', slice1.GFM68Direct()
        self.inner.run = self.direct.run

    def base(self):
        return self.direct.base()

    def control(self, base):
        return self.direct.control(base)

    def close(self, base, change):
        out = deepcopy(base)
        row = next(p for p in out['prices'] if (p['securityId'], p['date']) == ('A', '2026-08-22'))
        out['prices'].remove(row)
        if change is not None:
            out['prices'] = sorted(out['prices'] + [{**row, **change}], key=lambda p: (p['securityId'], p['date']))
        return out

    def stale(self, base):
        return {'reference': base, 'mutated': self.close(base, {'date': '2025-08-22'})}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.close(base, None)}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.close(base, {'close': '101'}), 'marker': None}


# GF-M67 ---------------------------------------------------------------------------------------------------------
class GFM67(Route):
    inner_class = leakage.GFM67
    not_applicable = {'currency_geography': 'factor values are dimensionless: no currency or region field',
                      'altered_history': SINGLE}

    def raw(self, request):
        periods = list(self.inner.study.configurations(request['protocol'], 'development', request['data'], 'globalWinsor'))
        from gefi_quant.multifactor_ranking import multifactor_ranking
        return multifactor_ranking(periods[self.inner.WINDOW]['config'])

    def is_flagged(self, raw, reference_raw):
        def available(out):
            return next(x['coverage']['available'] for x in out['ranking'] if x['id'] == 'DEV-13')
        return available(raw) < available(reference_raw)

    def only(self, base, **change):
        """DEV-13's value filings reduced to the control filing, then changed."""
        out = deepcopy(base)
        row = deepcopy(out['data']['observations'][self.inner.index(base, self.inner.CONTROL)])
        out['data']['observations'] = [o for o in out['data']['observations']
                                       if (o['securityId'], o['factor']) != ('DEV-13', 'value')] + [{**row, **change}]
        return out

    def stale(self, base):
        # Declared rule: the ranking's maximum age. The filing is excluded and DEV-13's factor coverage drops to 2 of 3.
        return {'reference': self.only(base), 'mutated': self.only(base, periodEnd='2026-01-27', publishedDate='2026-02-01')}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        row = out['data']['observations'][self.inner.index(base, self.inner.CONTROL)]
        out['data']['observations'].append({**row, 'value': '999', 'sourceId': 'second-source'})
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        reference = self.only(base)
        return {'reference': reference, 'mutated': self.inner.without(reference, self.inner.CONTROL)}

    def provider_fallback(self, base):
        out = deepcopy(base)
        row = out['data']['observations'][self.inner.index(base, self.inner.CONTROL)]
        row.update(value='41', sourceId='substitute-feed', publishedDate='2027-02-02')
        return {'reference': base, 'mutated': out, 'identity': 'substitute-feed', 'marker': '2027-02-02'}


# GF-M04 ---------------------------------------------------------------------------------------------------------
class GFM04(Route):
    inner_class = leakage.GFM04
    not_applicable = {'currency_geography': 'every row is the one euro-area AAA curve series: another region is another series key',
                      'altered_history': 'a changed value closes the old row (VALID_TO) and opens another: the export states the vintage'}

    def is_flagged(self, raw, reference_raw):
        return raw['monthsWithCompleteCutoffCurve'] < reference_raw['monthsWithCompleteCutoffCurve']

    def stale(self, base):
        # The month has no curve of its own: the newest one is from March 2019.
        old = leakage.m04_curve('2019-03-29', '2019-04-01T10:00:00Z')
        return {'reference': base, 'mutated': old}

    def conflicting_providers(self, base):
        return {'reference': base, 'mutated': base + [{**base[6], 'OBS_VALUE': '-0.99000'}]}

    def missing_observation(self, base):
        # One tenor of 31 March: the 27 March curve is selected and its date reported, without saying why.
        return {'reference': base, 'mutated': base[:6] + base[7:]}

    def provider_fallback(self, base):
        at = '2020-04-02T09:00:00Z'
        out = deepcopy(base)
        out[6].update(OBS_VALUE='-0.24000', VALID_FROM=at)
        return {'reference': base, 'mutated': out, 'marker': at}


# GF-M05 ---------------------------------------------------------------------------------------------------------
class GFM05(Route):
    inner_class = leakage.GFM05
    not_applicable = {'altered_history': SINGLE}

    def changed(self, base, **observation):
        out = self.inner.without(base, self.inner.REVISION)
        out['vintages'][self.inner.index(out, self.inner.CONTROL)]['observation'].update(observation)
        return out

    @staticmethod
    def licensed(fixture, source):
        """The customs source's own use policy, for a second source: otherwise the policy check withholds it first."""
        policy = next(x for x in fixture['sources'] if x['sourceId'] == 'synthetic-customs')
        fixture['sources'].append({**deepcopy(policy), 'sourceId': source})
        return fixture

    def stale(self, base):
        # The customs report was received a year before the decision, for a voyage of that year.
        out = self.changed(base, departedAt='2023-03-14T01:00:00Z', arrivedAt='2023-03-16T06:00:00Z',
                           receivedAt='2023-03-18T08:00:00Z')
        out['vintages'][self.inner.index(out, self.inner.CONTROL)]['availableAt'] = '2023-03-18T08:00:00Z'
        return {'reference': self.inner.without(self.changed(base), self.inner.CONTROL), 'mutated': out}

    def currency_geography(self, base):
        # The same report for the other corridor's port.
        return {'reference': self.inner.without(self.changed(base), self.inner.CONTROL),
                'mutated': self.changed(base, dischargePort='synthetic-north'), 'probe': self.changed(base)}

    def conflicting_providers(self, base):
        base = self.changed(base)
        out = deepcopy(base)
        copy = deepcopy(out['vintages'][self.inner.index(out, self.inner.CONTROL)])
        copy['vintageId'] = 'south-customs-second-v1'
        copy['observation'].update(recordId='south-customs-second', sourceId='second-customs', quantity='200')
        out['vintages'].append(copy)
        return {'reference': base, 'mutated': self.licensed(out, 'second-customs')}

    def missing_observation(self, base):
        base = self.changed(base)
        return {'reference': base, 'mutated': self.inner.without(base, self.inner.CONTROL)}

    def provider_fallback(self, base):
        at = '2024-03-19T06:00:00Z'
        out = self.changed(base, quantity='150', sourceId='substitute-customs', receivedAt=at)
        out['vintages'][self.inner.index(out, self.inner.CONTROL)]['availableAt'] = at
        return {'reference': self.changed(base), 'mutated': self.licensed(out, 'substitute-customs'),
                'identity': 'substitute-customs', 'marker': at}


# GF-M63 ---------------------------------------------------------------------------------------------------------
class GFM63(Route):
    inner_class = leakage.GFM63
    not_applicable = {'currency_geography': 'quotes carry no currency: the episode declares one for every leg',
                      'altered_history': SINGLE}

    def is_flagged(self, raw, reference_raw):
        return any(row['flags'] for row in raw['entryLiquidity'])

    def near(self, base, **change):
        out = deepcopy(base)
        next(q for q in self.inner.quotes(out) if q['contractId'] == 'NEAR').update(change)
        return out

    def stale(self, base):
        return {'reference': self.inner.without(base), 'mutated': self.near(base, availableAt='2025-01-04T15:59:00Z')}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        quote = next(q for q in self.inner.quotes(base) if q['contractId'] == 'NEAR')
        self.inner.quotes(out).append({**quote, 'bid': '60.00', 'ask': '60.02', 'bidSize': 7, 'askSize': 7, 'sourceId': 'second-source'})
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.without(base)}

    def provider_fallback(self, base):
        at = '2026-01-04T15:30:00Z'
        return {'reference': base, 'mutated': self.near(base, bidSize=60, askSize=60, sourceId='substitute-feed', availableAt=at),
                'identity': 'substitute-feed', 'marker': at}


class GFM63PointInTime(GFM63):
    # The same questions, put to the replay that chooses its quotes by availability first.
    inner_class = leakage.GFM63PointInTime


# GF-M54 ---------------------------------------------------------------------------------------------------------
class GFM54(Route):
    inner_class = leakage.GFM54
    not_applicable = {'currency_geography': 'one price series without a currency or region field', 'altered_history': SINGLE}

    def raw(self, request):
        return self.inner.replay.feature_projection(request[1], self.inner.T, self.inner.data['lookbackBars'])

    def stale(self, base):
        # The decision bar repeats a source bar 40 bars old.
        return {'reference': base, 'mutated': self.inner.edit(base[1], self.inner.T, sourceBar=self.inner.T - 40)}

    def conflicting_providers(self, base):
        out = deepcopy(base[1])
        row = {**deepcopy(out['rows'][self.inner.T]), 'id': 'second-source', 'price': '150.00'}
        self.inner.replay.rehash(row)
        out['rows'].insert(self.inner.T + 1, row)
        return {'reference': base, 'mutated': ('feature', out)}

    def missing_observation(self, base):
        out = deepcopy(base[1])
        del out['rows'][self.inner.T - 1]
        return {'reference': base, 'mutated': ('feature', out)}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.inner.edit(base[1], self.inner.T, price='103.60', uri='fixture://substitute/83'),
                'identity': 'fixture://substitute/83', 'marker': None}


# GF-M52 ---------------------------------------------------------------------------------------------------------
class GFM52(Route):
    inner_class = leakage.GFM52
    not_applicable = {'currency_geography': 'snapshots hold unitless returns: no currency or region field', 'altered_history': SINGLE}

    def stale(self, base):
        # Every snapshot before the inner run is 730 days older, still in order. The first formation (lookback 2) reads
        # the last one before the hole; the reference holds another return there, which no other step reads.
        start, holed = self.inner.window['innerStart'], deepcopy(base)
        for row in holed['rows'][:start]:
            for holder, key in ((row, 'publishedAt'), (row, 'availableAt'), (row['snapshot'], 'date')):
                day = date.fromisoformat(holder[key][:10]) - timedelta(days=730)
                holder[key] = day.isoformat() + holder[key][10:]
            self.inner.replay.rehash(row)

        def change(row):
            row['snapshot']['assets'][0]['returnSincePrior'] = '0.050000'
        return {'reference': self.inner.edited(holed, start - 1, change), 'mutated': holed}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        row = deepcopy(out['rows'][self.inner.last])
        row['id'] += '-second-source'
        row['snapshot']['assets'][0]['returnSincePrior'] = '0.050000'
        self.inner.replay.rehash(row)
        out['rows'].insert(self.inner.last, row)
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        # Asset A1's return absent from one snapshot inside the lookback.
        def change(row):
            row['snapshot']['assets'][0]['returnSincePrior'] = None
        return {'reference': base, 'mutated': self.inner.edited(base, self.inner.last - 2, change)}

    def provider_fallback(self, base):
        at = leakage.plus(base['rows'][self.inner.last]['availableAt'], -1)

        def change(row):
            row['uri'], row['availableAt'] = 'fixture://substitute/71', at
            row['snapshot']['assets'][0]['returnSincePrior'] = '0.004000'
        return {'reference': base, 'mutated': self.inner.edited(base, self.inner.last, change),
                'identity': 'fixture://substitute/71', 'marker': at}


# GF-M53 ---------------------------------------------------------------------------------------------------------
class GFM53(Route):
    inner_class = leakage.GFM53
    not_applicable = {'currency_geography': 'one instrument without a currency or region field', 'altered_history': SINGLE}

    def stale(self, base):
        # The tape stops at row 40 and the decision is taken a year later.
        self.inner.cutoff = '2029-02-10T16:00:01Z'
        late = {**deepcopy(base), 'rows': deepcopy(base['rows'][:self.inner.CUT + 1])}
        return {'reference': self.inner.without(late, self.inner.CUT), 'mutated': late}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        row = deepcopy(out['rows'][self.inner.CUT])
        row['id'] += '-second-source'
        row['bar'] = {**row['bar'], 'close': '123.90'}
        self.inner.replay.rehash(row)
        out['rows'].insert(self.inner.CUT + 1, row)
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.without(base, 30)}

    def provider_fallback(self, base):
        # One second fresher than the cutoff row it replaces, with another close.
        at = '2028-02-10T16:00:00Z'
        bar = {**base['rows'][self.inner.CUT]['bar'], 'close': '124.00'}
        return {'reference': base, 'mutated': self.inner.edited(base, self.inner.CUT, bar=bar, availableAt=at,
                                                                uri='fixture://substitute/40'),
                'identity': 'fixture://substitute/40', 'marker': at}


# GF-M55 ---------------------------------------------------------------------------------------------------------
class GFM55(Route):
    inner_class = leakage.GFM55
    FIRST = 'inflation-2027-12-first'
    not_applicable = {'currency_geography': 'series are named, not located: no currency or region field on a release',
                      'altered_history': SINGLE}

    def is_flagged(self, raw, reference_raw):
        return float(raw['events'][0]['coverage']) < float(reference_raw['events'][0]['coverage'])

    def edited(self, base, **change):
        out = deepcopy(base)
        row = next(x for x in out['releases'] if x['id'] == self.FIRST)
        row.update(change)
        self.inner.replay.rehash(row)
        return out

    def stale(self, base):
        # Decision a year later: the newest inflation release is still December 2027.
        def later(data):
            shifted = dict(self.inner.event)
            for key in ('signalAt', 'tradeAt', 'returnEndAt', 'returnAvailableAt'):
                shifted[key] = shifted[key].replace('2028-', '2029-', 1)
            out = deepcopy(data)
            for kind, clock in (('releases', 'publishedAt'), ('consensus', 'snapshotAt')):
                out[kind] = [x for x in out[kind] if x[clock] < '2028-01-24T12:00:00Z']
            return {**out, '_event': shifted}
        # Declared rule: the release maximum age in the policy. Coverage drops to zero.
        return {'reference': base, 'mutated': later(base)}

    def conflicting_providers(self, base):
        out = deepcopy(base)
        row = {**deepcopy(next(x for x in out['releases'] if x['id'] == self.FIRST)), 'id': 'second-source', 'value': '3.6'}
        self.inner.replay.rehash(row)
        out['releases'].append(row)
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.without(base, self.FIRST, 'inflation-2027-12-revision')}

    def provider_fallback(self, base):
        at = '2028-01-11T09:00:00Z'
        source = {'datasetVersion': 'substitute-calendar', 'uri': 'fixture://substitute/inflation'}
        return {'reference': base, 'mutated': self.edited(base, value='3.2', availableAt=at, source=source),
                'identity': source['datasetVersion'], 'marker': at}


# GF-M51 ---------------------------------------------------------------------------------------------------------
class GFM51(Route):
    inner_class = leakage.GFM51
    not_applicable = {'currency_geography': 'one market without a currency or region field', 'altered_history': SINGLE}

    def stale(self, base):
        # The decision bar is dated a year after the bar before it.
        late = deepcopy(base[:self.inner.T + 1])
        late[-1]['date'] = '2017-12-19'
        return {'reference': base[:self.inner.T], 'mutated': late}

    def conflicting_providers(self, base):
        return {'reference': base, 'mutated': base[:self.inner.T + 1]
                + [{**base[self.inner.T], 'close': '46.119133'}] + base[self.inner.T + 1:]}

    def missing_observation(self, base):
        # Bar 190 is the lookback bar of the decision.
        return {'reference': base, 'mutated': base[:190] + base[191:]}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.inner.closed(base, self.inner.T, 0.8), 'marker': None}


# GF-M02 ---------------------------------------------------------------------------------------------------------
class GFM02(Route):
    inner_class = leakage.GFM02
    not_applicable = {
        'stale': 'returns are addressed by month index without dates: an old observation cannot be told from a new one',
        'currency_geography': 'returns are unitless and carry no currency or region field',
        'conflicting_providers': 'one row per month index: a second value for the same month cannot be expressed',
        'altered_history': SINGLE,
    }

    def outcome(self, request, reference_request):
        try:
            return super().outcome(request, reference_request)
        except TypeError:       # not one of the entry point's refusals: the covariance sum fails on the empty value
            return 'crashed:TypeError', None

    def missing_observation(self, base):
        out = deepcopy(base)
        out[self.inner.T - 1] = [None, *out[self.inner.T - 1][1:]]
        return {'reference': base, 'mutated': out}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.inner.shocked(base, self.inner.T - 1), 'marker': None}


# GF-M61 ---------------------------------------------------------------------------------------------------------
class GFM61(Route):
    inner_class = leakage.GFM61
    not_applicable = {'currency_geography': 'the replay fixes one currency for every deal: a mark carries no currency field',
                      'altered_history': SINGLE}

    def raw(self, request):
        config, _ = self.inner.replay.feature_input(self.inner.protocol, request[1])
        return self.inner.replay.merger_arbitrage(config)

    def is_flagged(self, raw, reference_raw):
        return raw['signalStatus'] == 'suspended' and bool(raw['suspensionReasons'])

    def stale(self, base):
        # Declared rule: maxQuoteAgeDays 3. The signal is suspended with market_quote_stale.
        deal = base['completed']
        return {'reference': ('deal', deal), 'mutated': ('deal', {**deal, 'market': ['2026-02-01', '2026-02-01', '48', '60']})}

    def conflicting_providers(self, base):
        deal = base['completed']
        return {'reference': ('deal', deal), 'mutated': ('deal', {**deal, 'terms': deal['terms'] + [['v1', '2027-01-05', '2027-01-06', '22', '0.5']]})}

    def missing_observation(self, base):
        deal = base['completed']
        return {'reference': ('deal', deal), 'mutated': ('deal', {**deal, 'terms': []})}

    def provider_fallback(self, base):
        # A substitute mark two days old, inside the declared three-day maximum.
        deal = base['completed']
        return {'reference': ('deal', deal), 'mutated': ('deal', {**deal, 'market': ['2027-01-30', '2027-01-30', '47.5', '60']}),
                'marker': '2027-01-30'}


# Entry points added to the #1237 table after slice 2 -----------------------------------------------------------------
class GFM01NamedReplay(Route):
    inner_class = leakage.GFM01NamedReplay
    not_applicable = {'altered_history': SINGLE}

    def last(self, base, **change):
        """The visible 2023Q4 release, changed. The later revision is left out."""
        return [base[0], {**base[1], **change}]

    def stale(self, base):
        # The newest release is for the quarter a year earlier.
        return {'reference': base, 'mutated': [leakage.m01_rel('gdp', '2022Q4', 7, '2023-01-30T00:00:00Z')]}

    def currency_geography(self, base):
        return {'reference': base[:1], 'mutated': self.last(base, geography='EA'), 'probe': self.last(base)}

    def conflicting_providers(self, base):
        return {'reference': base, 'mutated': base + [{**base[1], 'value': '12'}]}

    def missing_observation(self, base):
        # The quarter before it is returned instead. Its period is in the output; nothing says that one is absent.
        return {'reference': base, 'mutated': base[:1] + base[2:]}

    def provider_fallback(self, base):
        at = '2024-02-02T00:00:00Z'
        return {'reference': self.last(base), 'mutated': self.last(base, value='10', publishedAt=at), 'marker': at}


class GFM04CurveInputs(GFM04):
    inner_class = leakage.GFM04CurveInputs

    def is_flagged(self, raw, reference_raw):
        return len(raw['unavailableMonths']) > len(reference_raw['unavailableMonths'])


class GFM09(Route):
    inner_class = leakage.GFM09
    not_applicable = {'currency_geography': 'evidence and incidents carry no currency or region field',
                      'altered_history': 'the replay passes no earlier assessment to compare against'}

    def raw(self, population):
        part = self.inner.study.partition(population, False, self.inner.TRAINING_CUTOFF)
        return self.inner.study.assess(self.inner.protocol, part, self.inner.rules, date.fromisoformat(self.inner.AS_OF))

    def is_flagged(self, raw, reference_raw):
        def current(out):
            return sum(c['status'] == 'current' for v in out['vendors'] for c in v['evidenceFreshness'].values())
        return current(raw) < current(reference_raw)

    def first(self, base, **change):
        return {**base, 'evidence': [{**base['evidence'][0], **change}, *base['evidence'][1:]]}

    def stale(self, base):
        # Declared rule: evidenceMaxAgeDays 400. The score is reported as expired and left out of the composite.
        return {'reference': base, 'mutated': self.first(base, observedOn='2025-03-01')}

    def conflicting_providers(self, base):
        second = {**base['evidence'][0], 'id': 'second-source', 'riskScore': '0.9', 'source': 'second-registry'}
        return {'reference': base, 'mutated': {**base, 'evidence': [*base['evidence'], second]}}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': {**base, 'evidence': base['evidence'][1:]}}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.first(base, riskScore='0.5', source='substitute-registry', observedOn='2026-02-20'),
                'identity': 'substitute-registry', 'marker': '2026-02-20'}


class Int08Regression(Route):
    inner_class = leakage.Int08Regression
    not_applicable = {'currency_geography': 'series are named, not located: no currency or region field',
                      'altered_history': SINGLE}

    def raw(self, request):
        return json.loads(json.dumps(asdict(self.inner.run(request)), default=str))

    def is_flagged(self, raw, reference_raw):
        return len(raw['missing_periods']) > len(reference_raw['missing_periods'])

    def stale(self, base):
        # The same tape at a cutoff a year later: the newest outcome is still April 2024.
        self.inner.CUTOFF = '2025-06-30T12:00:00Z'
        late = {**base, 'rows': base['rows'][:8]}
        return {'reference': self.inner.without_last(late), 'mutated': late}

    def conflicting_providers(self, base):
        return {'reference': base, 'mutated': {**base, 'rows': base['rows'] + [{**base['rows'][7], 'value': 12, 'revision': 'second-source'}]}}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.without_last(base)}

    def provider_fallback(self, base):
        at = '2024-05-12T00:00:00Z'
        return {'reference': base, 'mutated': self.inner.last(value=10, revision='substitute-feed', available_at=at),
                'identity': 'substitute-feed', 'marker': at}


class CreditVintages(Route):
    inner_class = leakage.CreditVintages
    WITHHELD = ('duplicate_facility', 'outcome_unavailable_at_cutoff')
    not_applicable = {'currency_geography': 'loan rows carry no amount, currency or region field', 'altered_history': SINGLE}

    def is_flagged(self, raw, reference_raw):
        return sum(r['status'] in self.WITHHELD for r in raw['records']) > sum(r['status'] in self.WITHHELD for r in reference_raw['records'])

    def one(self, default=None, healthy=None, features=None):
        return self.inner.loan('T', 'train', '2025-01-31', default=default, healthy=healthy, features=features)

    def stale(self, base):
        # The borrower's features were last observed a year before the loan was made.
        return {'reference': self.inner.training(base),
                'mutated': self.inner.training(base, self.one(healthy=('2025-04-30', '2025-05-02'), features='2024-01-31'))}

    def conflicting_providers(self, base):
        # A second source says that the same loan defaulted. Declared rule: every copy is withheld as a duplicate.
        second = self.one(default=('2025-03-01', '2025-03-02'))
        return {'reference': base, 'mutated': self.inner.training(base, base['facilities'][0], second)}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.inner.training(base, self.one())}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.inner.training(base, self.one(healthy=('2025-05-31', '2025-06-02'))),
                'marker': '2025-06-02'}


class MarketReplayWindows(Route):
    inner_class = leakage.MarketReplayWindows
    not_applicable = {'currency_geography': 'account values carry no currency or region field'}

    def is_flagged(self, raw, reference_raw):
        flags = ('missing', 'carried_equity_unexplained', 'incomplete')
        return raw['status'] in flags and reference_raw['status'] not in flags

    def stale(self, base):
        # The replay starts a year after the calibration window ended, instead of directly after it.
        year = YEAR // timedelta(milliseconds=1)
        late = deepcopy(base)
        for window in late['plan']['replay']:
            window['startMs'] += year
            window['endMs'] += year
        fresh = deepcopy(late)
        for key in ('startMs', 'endMs'):
            fresh['plan']['calibration'][0][key] += year
        return {'reference': fresh, 'mutated': late}

    def conflicting_providers(self, base):
        second = {**base['results'][0], 'recordingReceiptId': 'second-source', 'closingEquityMinor': '12000'}
        return {'reference': base, 'mutated': {**base, 'results': base['results'] + [second]}}

    def altered_history(self, base):
        # The second window opened with the 11000 that the first closed with; the first now says 10500.
        base = deepcopy(base)
        base['plan']['replay'][1]['openingMode'] = 'carry_confirmed_positions'
        base['results'][1]['openingPositionReceiptId'] = 'positions-1'
        changed = deepcopy(base)
        changed['results'][0]['closingEquityMinor'] = '10500'
        return {'reference': base, 'mutated': changed}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': {**base, 'results': base['results'][1:]}}

    def provider_fallback(self, base):
        row = {**base['results'][0], 'recordingReceiptId': 'substitute-recording', 'closingEquityMinor': '10900'}
        return {'reference': base, 'mutated': {**base, 'results': [row, base['results'][1]]},
                'identity': 'substitute-recording', 'marker': None}


class OptionFrames(Route):
    inner_class = leakage.OptionFrames
    not_applicable = {'altered_history': SINGLE}

    def is_flagged(self, raw, reference_raw):
        return 'duplicate_contract_quote' in raw['frames'][1]['ivStatuses'].values()

    def holdout(self, base, **change):
        out = deepcopy(base)
        out[1]['quoteInput'].update(change)
        return out

    def quote(self, base, **change):
        return self.holdout(base, quotes=[{**base[1]['quoteInput']['quotes'][0], **change}])

    def stale(self, base):
        # Quotes valued a year before the frame they are filed under.
        return {'reference': base, 'mutated': self.holdout(base, valuationDate='2025-01-01')}

    def currency_geography(self, base):
        # One frame of the same underlying and contract terms is in euros; the others are in dollars.
        return {'reference': base[:1] + base[2:], 'mutated': self.holdout(base, currency='EUR'), 'probe': base}

    def conflicting_providers(self, base):
        first = base[1]['quoteInput']['quotes'][0]
        out = self.holdout(base, quotes=[first, {**first, 'id': 'd', 'sourceId': 'second-book', 'bid': '7', 'ask': '8'}])
        out[1]['displayedContracts'] = {key: {'bid': 1, 'ask': 1} for key in ('c', 'd')}
        return {'reference': base, 'mutated': out}

    def missing_observation(self, base):
        # The 2026 frame. The 2027 frame moves up; nothing says that a year is absent.
        return {'reference': base, 'mutated': base[:1] + base[2:]}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.quote(base, sourceId='substitute-book', bid='5.2'),
                'identity': 'substitute-book', 'marker': None}


class FundedPaper(Route):
    inner_class = leakage.FundedPaper
    not_applicable = {
        'stale': 'time buckets carry no date: an old book cannot be told from a new one',
        'conflicting_providers': 'one book per bucket: a second book for the same bucket cannot be expressed',
        'altered_history': SINGLE,
    }

    def sale(self, base, change):
        out = deepcopy(base)
        change(out['orders'][0]['bookReplay'])
        return out

    def currency_geography(self, base):
        return {'reference': base, 'mutated': self.sale(base, lambda replay: replay['order'].update(currency='EUR'))}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.sale(base, lambda replay: replay.update(book=replay['book'][:3]))}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.inner.base(sale_bid='97'), 'marker': None}


class PaperPortfolio(Route):
    inner_class = leakage.PaperPortfolio
    not_applicable = {'altered_history': 'every valuation is computed from its own snapshot: no earlier reading in the input'}

    def is_flagged(self, raw, reference_raw):
        return bool(raw['valuations'][1]['reasons'])

    def second(self, base, marks=None, **change):
        out = deepcopy(base)
        value = out['valuations'][1]
        value.update(change)
        if marks is not None:
            value['marks'] = marks(value['marks'][0])
        return out

    def stale(self, base):
        # Declared rule: maxMarkAgeDays 0. The valuation is withheld with its reason.
        return {'reference': base, 'mutated': self.second(base, lambda m: [{**m, 'observedOn': '2025-02-03', 'availableOn': '2025-02-03'}])}

    def currency_geography(self, base):
        euros = self.inner.deposit(700)
        euros['currency'] = 'EUR'
        return {'reference': base, 'mutated': self.inner.adding(base, euros), 'probe': self.inner.adding(base, self.inner.deposit(700))}

    def conflicting_providers(self, base):
        return {'reference': base, 'mutated': self.second(base, lambda m: [m, {**m, 'unitPriceMinor': '12000'}])}

    def missing_observation(self, base):
        return {'reference': base, 'mutated': self.second(base, lambda m: [])}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': self.second(base, lambda m: [{**m, 'unitPriceMinor': '11100'}], snapshotId='substitute-snapshot'),
                'identity': 'substitute-snapshot', 'marker': None}


ADAPTERS = (GFM01Direct, GFM01Calendar, GFM01Factor, GFM68Prepared, GFM68Direct, GFM67, GFM04, GFM05, GFM63, GFM63PointInTime, GFM54, GFM52,
            GFM53, GFM55, GFM51, GFM02, GFM61, GFM01NamedReplay, GFM04CurveInputs, GFM09, Int08Regression, CreditVintages,
            MarketReplayWindows, OptionFrames, FundedPaper, PaperPortfolio)


# Table ----------------------------------------------------------------------------------------------------------
FLAGGED, IGNORED = ('flagged', HANDLED), ('ignored', HANDLED)
AGE, SOURCE, SILENT = owner(U, 'Q1'), owner(U, 'Q1'), owner(U, 'Q3')

M01 = {'conflicting_providers': refused('DUPLICATE_VINTAGE'),
       # The tape is the only record: a rewritten January value moves this estimate and the previous origin's alike.
       'altered_history': SILENT,
       'missing_observation': SILENT, 'provider_fallback': SOURCE}
M68 = {'stale': FLAGGED, 'currency_geography': NA, 'altered_history': NA, 'missing_observation': FLAGGED,
       'provider_fallback': SOURCE}

TABLE = {
    # The estimate is unavailable with or without the old month; informationSet.observationsUsed counts it, no field names its age.
    'GF-M01 direct nowcast': {'stale': AGE, **M01},
    'GF-M01 release calendar': {'stale': AGE, **M01},
    # The factor model extrapolates four quarters and completes; only currentQuarterObservedMonths shows zero.
    'GF-M01 factor bridge': {'stale': AGE, **M01},
    'GF-M68 prepared (point-in-time) route': M68,
    'GF-M68 direct screen': M68,
    'GF-M67 ranking walk-forward': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('AMBIGUOUS_OBSERVATION'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'GF-M04 ECB vintages': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('Overlapping_ECB_vintages'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M05 source vintage': {
        # Both rows fall outside the corridor-week being estimated.
        'control': CONTROL, 'stale': IGNORED, 'currency_geography': IGNORED,
        # 200 m3 against 159 m3 for one voyage: the second value is dropped and only mergedDuplicates rises.
        'conflicting_providers': owner(U, 'Q1'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M63 calendar rule replay': {
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA,
        # The later row replaces the earlier one in the quote book.
        'conflicting_providers': owner(U, 'Q1'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'GF-M63 point-in-time replay': {
        # A year-old quote precedes its own trading date, and two quotes available at the same time have no order.
        'control': CONTROL, 'stale': refused('quote_available_before_its_trading_date'), 'currency_geography': NA,
        'conflicting_providers': refused('two_quotes_for_one_contract_became_available_together'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'GF-M54 purged replay': {
        'control': CONTROL, 'stale': refused('shifted_source'), 'currency_geography': NA,
        # Rows are read by position: the first of two rows for one bar wins without a word.
        'conflicting_providers': owner('ignored', 'Q1'),
        'altered_history': NA, 'missing_observation': refused('shifted_source'), 'provider_fallback': SOURCE},
    'GF-M52 nested replay': {
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA,
        'conflicting_providers': refused('source_clock_or_order'), 'altered_history': NA,
        'missing_observation': refused('HELD_RETURN_MISSING'), 'provider_fallback': SOURCE},
    'GF-M53 event replay': {
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA, 'conflicting_providers': refused('source_order'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M55 release replay': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('ambiguous_first_release'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'GF-M51 trend experiment': {
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA, 'conflicting_providers': refused('BAR_ORDER'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M02 portfolio experiment': {
        'control': CONTROL, 'stale': NA, 'currency_geography': NA, 'conflicting_providers': NA, 'altered_history': NA,
        # An empty return stops the covariance sum with a bare TypeError instead of a refusal.
        'missing_observation': owner('crashed:TypeError', 'Q3'), 'provider_fallback': SOURCE},
    'GF-M61 merger availability': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('DUPLICATE_ID'),
        'altered_history': NA, 'missing_observation': refused('no_public_announcement'), 'provider_fallback': SOURCE},
    'GF-M01 named replay baseline': {
        # The baseline reads series and period only. A euro-area row counts as the US one (#1244 owns the direct route's case).
        'control': CONTROL, 'stale': AGE, 'currency_geography': SILENT,
        # Two values under one vintage: the first in the file wins without a word.
        'conflicting_providers': owner('ignored', 'Q1'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M04 curve inputs': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('Overlapping_ECB_vintages'),
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'GF-M09 vendor incident replay': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': NA, 'conflicting_providers': refused('EVIDENCE_DATE_CONFLICT'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'INT-08 as-of regression': {
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA, 'conflicting_providers': refused('ambiguous_visible_vintage'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'Credit vintage admission': {
        # Features must not be later than the loan; nothing limits how old they are.
        'control': CONTROL, 'stale': AGE, 'currency_geography': NA, 'conflicting_providers': FLAGGED,
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'Market replay windows': {
        # A year between calibration and replay is accepted, and the output does not mention it.
        'control': CONTROL, 'stale': owner('ignored', 'Q1'), 'currency_geography': NA,
        'conflicting_providers': refused('REPLAY_OBSERVATION_CONFLICT'), 'altered_history': FLAGGED,
        'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
    'Option replay frames': {
        'control': CONTROL, 'stale': refused('OPTION_REPLAY_CLOCK'), 'currency_geography': SILENT, 'conflicting_providers': FLAGGED,
        'altered_history': NA, 'missing_observation': SILENT, 'provider_fallback': SOURCE},
    'Funded paper replay': {
        'control': CONTROL, 'stale': NA, 'currency_geography': refused('PAPER_CURRENCY_CONTEXT'), 'conflicting_providers': NA,
        'altered_history': NA, 'missing_observation': refused('PAPER_CLOCK_MISMATCH'), 'provider_fallback': SOURCE},
    'Paper portfolio valuations': {
        'control': CONTROL, 'stale': FLAGGED, 'currency_geography': refused('UNKNOWN_CURRENCY'), 'conflicting_providers': refused('DUPLICATE_ROW'),
        'altered_history': NA, 'missing_observation': FLAGGED, 'provider_fallback': SOURCE},
}

# Does the output name the substitute, and show its clock? None: the input has no such field to carry.
EXPOSURE = {
    'GF-M01 direct nowcast': (None, False), 'GF-M01 release calendar': (None, False), 'GF-M01 factor bridge': (None, False),
    'GF-M68 prepared (point-in-time) route': (False, False), 'GF-M68 direct screen': (None, None),
    'GF-M67 ranking walk-forward': (True, False), 'GF-M04 ECB vintages': (None, True), 'GF-M05 source vintage': (True, True),
    'GF-M63 calendar rule replay': (False, False), 'GF-M63 point-in-time replay': (False, False),
    'GF-M54 purged replay': (True, None), 'GF-M52 nested replay': (False, False),
    'GF-M53 event replay': (False, False), 'GF-M55 release replay': (False, False), 'GF-M51 trend experiment': (None, None),
    'GF-M02 portfolio experiment': (None, None), 'GF-M61 merger availability': (None, False),
    'GF-M01 named replay baseline': (None, True), 'GF-M04 curve inputs': (None, True), 'GF-M09 vendor incident replay': (True, True),
    'INT-08 as-of regression': (True, False), 'Credit vintage admission': (None, True), 'Market replay windows': (True, None),
    'Option replay frames': (False, None), 'Funded paper replay': (None, None), 'Paper portfolio valuations': (True, None),
}

# TypeScript twins -------------------------------------------------------------------------------------------------
# packages/calc/src/provider-integrity-twins.test.ts runs both engines on this file and holds the two decisions side by
# side. The inputs are slice 1's own, written out so the two languages cannot drift apart.
TWINS = PLATFORM / 'packages/calc/fixtures/provider-integrity-twins-v1.json'


def twin_vectors():
    rows = []
    for cls in (slice1.Cash, slice1.Runway, slice1.WorkingCapitalPeriod, slice1.WorkingCapitalCollections):
        adapter = cls()
        for family in FAMILIES:
            row = {'entry': adapter.name, 'family': family, 'python': slice1.TABLE[adapter.name][family][0]}
            if row['python'] == NOT_APPLICABLE:
                row['reason'] = adapter.not_applicable[family]
            else:
                spec = getattr(adapter, family)(adapter.base())
                row.update(reference=spec['reference'], mutated=spec['mutated'])
            rows.append(row)
    return {'schema': 'gefi-provider-integrity-twins-v1', 'issue': '#1238', 'rows': rows}


class RouteTableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.issues, cls.observed = {}, {}
        for adapter in ADAPTERS:
            name = adapter().name
            cls.issues[name] = adapter().issue
            # A new adapter per cell: some family inputs move the adapter's own decision clock.
            cls.observed[name] = {family: adapter().decide(family) for family in TABLE[name]}

    def test_current_decisions_match_the_table(self):
        self.assertEqual(sorted(TABLE), sorted(self.observed))
        for entry, decisions in self.observed.items():
            for family, (decision, reason, probe, _) in decisions.items():
                with self.subTest(entry=entry, family=family):
                    self.assertEqual(decision, TABLE[entry][family][0],
                                     f'{entry} / {family}: current decision changed from {TABLE[entry][family][0]!r} to '
                                     f'{decision!r}; update the provider-integrity table in the same change')
                    if decision == NOT_APPLICABLE:
                        self.assertTrue(reason, f'{entry} / {family}: state why the family does not apply')
                    if probe is not None:
                        self.assertEqual(probe, 'used', f'{entry} / {family}: the same row without the fault must be used')

    def test_both_slices_together_cover_every_entry_point_and_family(self):
        for name in leakage.TABLE:
            routes = [e for e in TABLE if e == name or name == 'GF-M68 point-in-time replay' and e.startswith('GF-M68')]
            self.assertTrue(routes, name)
            for entry in routes:
                done = {f for f, cell in slice1.TABLE.get(entry, {}).items() if cell[0] != slice1.NOT_RUN}
                self.assertEqual(done & set(TABLE[entry]), set(), f'{entry}: one table per cell')
                self.assertEqual(done | set(TABLE[entry]), set(FAMILIES), entry)

    def test_required_decisions_and_links(self):
        for entry, row in TABLE.items():
            for family, (current, required, *link) in row.items():
                with self.subTest(entry=entry, family=family):
                    if family == 'control':
                        self.assertEqual((current, required), (U, U))
                    elif current == NOT_APPLICABLE:
                        self.assertEqual((required, link), (NOT_APPLICABLE, []))
                    elif required == OWNER:
                        self.assertIn(link, (['Q1'], ['Q3']))
                    elif required == HANDLED:
                        self.assertIn(current, ('flagged', 'ignored'))
                    else:
                        self.assertEqual(required, REFUSE)
                        self.assertTrue(current.startswith('refused:'))

    def test_fallback_exposure(self):
        found = {}
        for adapter in ADAPTERS:
            route = adapter()
            spec = route.provider_fallback(route.base())
            strings = keys_and_strings({k: v for k, v in route.raw(spec['mutated']).items() if k != 'input'})[1]
            found[route.name] = tuple(None if spec.get(key) is None else spec[key] in strings for key in ('identity', 'marker'))
        self.assertEqual(found, EXPOSURE)

    def test_twin_vectors_are_the_slice_1_inputs(self):
        self.assertEqual(json.loads(TWINS.read_text()), json.loads(json.dumps(twin_vectors())),
                         'regenerate with: python3 test_provider_integrity_routes.py --write-twins')


@contextmanager
def changed_producer(name, old, new):
    """The module ``name`` with one passage replaced, in memory only, for imports made inside the block."""
    real = importlib.import_module(name)
    source = Path(real.__file__).read_text()
    if source.count(old) != 1:
        raise AssertionError(f'{name}: the seeded passage occurs {source.count(old)} times')
    copy = ModuleType(name)
    copy.__dict__.update(__file__=real.__file__, __package__=real.__package__)
    with mock.patch.dict(sys.modules, {name: copy}):
        exec(compile(source.replace(old, new), real.__file__, 'exec'), copy.__dict__)
        yield copy


class SeededFaultTests(unittest.TestCase):
    """A changed input and a changed producer each move the cell. The producer change is a copy in memory; no file is edited."""

    def test_seeded_producer_fault_per_family(self):
        nowcast, repeated = 'gefi_quant.macro_nowcast', "raise NumericalError('DUPLICATE_VINTAGE', f'releases.{i}')"
        seeds = {
            # The maximum quote age is not checked: the old mark has the fresh mark's price, so nothing shows its age.
            'stale': (GFM61, 'gefi_quant.merger_arbitrage', '(cutoff - quote_date).days > max_quote_age', 'False', 'ignored'),
            # The discharge port is taken from the request, not from the report, so another port's cargo counts here.
            'currency_geography': (GFM05, 'gfm05_source_vintage', 'record = vintage["observation"]\n        arrival',
                                   'vintage = {**vintage, "observation": {**vintage["observation"], '
                                   '"dischargePort": partition["dischargePort"]}}\n'
                                   '        record = vintage["observation"]\n        arrival', 'used'),
            # The first of two values for one vintage wins without a word.
            'conflicting_providers': (GFM01Direct, nowcast, repeated, 'continue', 'ignored'),
            # The quarter average reads its last month only, so a rewritten January is not seen.
            'altered_history': (GFM01Direct, nowcast, 'sum(values, F(0)) / len(values), len(values)', 'values[-1], len(values)', 'ignored'),
            # A held asset without a return counts as zero.
            'missing_observation': (GFM52, 'gefi_quant.cross_sectional_reversion',
                                    'raise NumericalError("HELD_RETURN_MISSING", f"{a}@{when[t + 1]}")', 'continue', 'used'),
            # The first vintage is read instead of the latest one, so the substitute is not seen.
            'provider_fallback': (GFM01Direct, nowcast, 'frozen[key] = visible[-1]', 'frozen[key] = visible[0]', 'ignored'),
        }
        self.assertEqual(set(seeds), set(FAMILIES) - {'control'})
        for family, (cls, name, old, new, expected) in seeds.items():
            route = cls()
            spec = getattr(route, family)(route.base())
            with self.subTest(family=family, entry=route.name):
                recorded = TABLE[route.name][family][0]
                self.assertEqual(route.outcome(spec['mutated'], spec['reference'])[0], recorded)
                with changed_producer(name, old, new) as copy:
                    # The merger replay binds its producer when it is imported; the other routes import theirs per call.
                    with (mock.patch.object(route.inner.replay, 'merger_arbitrage', copy.merger_arbitrage)
                          if cls is GFM61 else nullcontext()):
                        found = route.outcome(spec['mutated'], spec['reference'])[0]
                self.assertNotEqual(found, recorded)
                self.assertEqual(found, expected)

    def test_seeded_input_change_per_family(self):
        def without(kind, key):
            def edit(route, request):
                out = deepcopy(request)
                seen = set()
                out[kind] = [x for x in out[kind] if not (key(x) in seen or seen.add(key(x)))]
                return out
            return edit

        def fresh_mark(route, request):
            deal = dict(request[1])
            deal['market'] = [deal['cutoff'], deal['cutoff'], *deal['market'][2:]]
            return (request[0], deal)

        def everywhere(route, request):
            out = deepcopy(request)
            for vintage in out['vintages']:
                if vintage['observation']['recordId'] == 'south-customs':
                    vintage['observation']['dischargePort'] = 'synthetic-south'
            return out

        def january(route, request):
            return route.edited(request, '2024-01', 1, value='5')

        def filled(route, request):
            out = deepcopy(request)
            out[route.inner.T - 1] = [v or 0.0 for v in out[route.inner.T - 1]]
            return out

        def primary(route, request):
            return route.edited(request, '2024-02', 2, value='7', publishedAt='2024-03-10T00:00:00Z')
        seeds = {
            'stale': (GFM61, fresh_mark), 'currency_geography': (GFM05, everywhere),
            'conflicting_providers': (GFM01Direct, without('releases', lambda x: (x['seriesId'], x['period'], x['vintage']))),
            'altered_history': (GFM01Direct, january), 'missing_observation': (GFM02, filled),
            'provider_fallback': (GFM01Calendar, primary),
        }
        self.assertEqual(set(seeds), set(FAMILIES) - {'control'})
        for family, (cls, edit) in seeds.items():
            route = cls()
            spec = getattr(route, family)(route.base())
            with self.subTest(family=family, entry=route.name):
                recorded = TABLE[route.name][family][0]
                self.assertEqual(route.outcome(spec['mutated'], spec['reference'])[0], recorded)
                self.assertNotEqual(route.outcome(edit(route, spec['mutated']), spec['reference'])[0], recorded)


if __name__ == '__main__':
    if '--write-twins' in sys.argv:
        TWINS.write_text(json.dumps(twin_vectors(), indent=1) + '\n')
    else:
        unittest.main()
