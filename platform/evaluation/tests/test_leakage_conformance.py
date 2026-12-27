"""Shared leakage fixtures run against every time-dependent entry point (#1237).

One small synthetic module. Each fixture family is translated by one adapter per entry point into that
entry point's own input format; the adapter then reports what the entry point did with the leaking row:

* ``refused:<code>`` - the entry point raised (or returned its own refusal reason);
* ``ignored``        - the output view equals the reference run without the leaking row;
* ``used``           - the output view changed.

``TABLE`` records, for every entry point and every case, the CURRENT decision and the REQUIRED one. A cell
whose current decision is not an accepted required decision is "recorded, not accepted": it names the open
model issue that owns the fix (GF-M01 rows: #1244). The test fails whenever a current decision changes and the
table is not updated in the same change, and the failure names the entry point and the family.

Cases (columns), grouped by family:

  control           valid control row: removing it (changing its value, for index-addressed inputs) must change
                    the output, so nothing passes by refusing everything
  lookahead_1s      look-ahead: a used row re-stamped one second after the decision (one day for date-only inputs)
  lookahead_local   look-ahead across a UTC offset: the same row written as local wall time with an offset, one
                    second after the decision as a UTC instant although its text sorts before the decision; for
                    GF-M01 the decision itself sits on the US daylight-saving change (2024-03-10 07:00Z)
  revision          historical revision: a later vintage of a row already used, published after the origin
  pre_reference     point-in-time availability: an observation published before its own reference period
  corporate_action  point-in-time availability: a corporate action announced after the decision
  prefix            prefix invariance: deleting every row published after the origin leaves the output unchanged
  survivorship      an entity present at the origin and delisted (or resolved) before the evaluation end
  overlap           overlapping samples: a label whose horizon reaches past the next origin (purge / embargo)

Where a case has no expression in an entry point's input format the cell says ``not_applicable`` and the
adapter states why; it is never counted as a pass. Every listed entry point could be driven from synthetic or
retained in-tree data, so no row is "not runnable".
For date-only inputs (GF-M67, GF-M61, GF-M09, credit vintages, paper portfolio) "one second after" is the next
calendar day; for bar-, month- or bucket-indexed inputs (GF-M54, GF-M51, GF-M02, funded paper replay) it is the
next bar, month or bucket. Wherever a case is ``ignored`` and a sensitivity probe exists (the same row made
legitimately available), the probe must be ``used``, so an ignored cell is never vacuous.

The discovery rule at the bottom reports, without failing, every module that matches the reviewed name/import
rule but has neither a table row nor an explicit "not time-dependent" entry. Set
``GEFI_LEAKAGE_DISCOVERY_ENFORCE=1`` to make it fail (owner decision after the 30-PR pilot; off by default).

Test code only: no producer, protocol, declaration or retained result is changed. Retained fixtures are read,
deep-copied and mutated in memory.
"""
from copy import deepcopy
import csv
from datetime import date, datetime, timedelta, timezone
from fractions import Fraction as F
from io import StringIO
import json
import os
from pathlib import Path
import re
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
QUANT = EVALUATION.parent / 'services/quant-engine'
for path in (EVALUATION, QUANT):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from gefi_quant.cash import NumericalError  # noqa: E402

CASES = ('control', 'lookahead_1s', 'lookahead_local', 'revision', 'pre_reference', 'corporate_action',
         'prefix', 'survivorship', 'overlap')
FAMILY = {'control': 'valid control row', 'lookahead_1s': 'look-ahead', 'lookahead_local': 'look-ahead',
          'revision': 'historical revision', 'pre_reference': 'point-in-time availability',
          'corporate_action': 'point-in-time availability', 'prefix': 'prefix invariance',
          'survivorship': 'survivorship', 'overlap': 'overlapping samples'}
REFUSE_OR_IGNORE = 'refuse_or_ignore'
REQUIRED = {case: REFUSE_OR_IGNORE for case in CASES}
REQUIRED.update(control='used', prefix='ignored')
# A decision is "used", "ignored", "refused:<the entry point's own code>" or NOT_APPLICABLE.
NOT_APPLICABLE = 'not_applicable'


class Refused(Exception):
    """An entry point's own refusal that is reported as a value rather than raised."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


class NotApplicable(Exception):
    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def utc(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def stamp(instant):
    return instant.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def plus(value, seconds=1):
    return stamp(utc(value) + timedelta(seconds=seconds))


def local(value, offset_hours):
    """The same UTC instant written as local wall time with an explicit offset (e.g. -04:00)."""
    zone = timezone(timedelta(hours=offset_hours))
    return utc(value).astimezone(zone).isoformat()


def next_day(value):
    return (date.fromisoformat(value) + timedelta(days=1)).isoformat()


def code_of(error):
    """The entry point's own error code, or its message up to the first colon for plain ValueErrors."""
    for attribute in ('code', 'reason'):
        if isinstance(getattr(error, attribute, None), str):
            return getattr(error, attribute)
    return re.sub(r'[^A-Za-z0-9]+', '_', str(error).split(':')[0]).strip('_') or type(error).__name__


def compatible(current, required):
    if required == REFUSE_OR_IGNORE:
        return current == 'ignored' or current.startswith('refused:')
    return current == required


# --------------------------------------------------------------------------------------------- adapters
#
# An adapter's case method returns a dict with
#   reference  the input without the leaking row (or, for prefix, the full input),
#   mutated    the input with the leaking row (or, for prefix, the input with later rows deleted),
#   probe      optional: the leaking row made legitimately available; it must be "used".
# It raises NotApplicable(reason) when the family has no expression in the input format.


class Adapter:
    name = model = issue = target = module = None
    refusals = (NumericalError, ValueError, Refused)

    def base(self):
        raise NotImplementedError

    def run(self, request):
        raise NotImplementedError

    def view(self, output):
        return output

    def decide(self, case):
        try:
            spec = getattr(self, case)(self.base())
        except NotApplicable as reason:
            return NOT_APPLICABLE, reason.reason, None
        reference = self.observe(spec['reference'])
        decision = self.outcome(spec['mutated'], reference)
        probe = self.outcome(spec['probe'], reference) if 'probe' in spec else None
        return decision, None, probe

    def observe(self, request):
        return self.view(self.run(request))

    def outcome(self, request, reference):
        try:
            observed = self.observe(request)
        except self.refusals as error:
            return 'refused:' + code_of(error)
        return 'ignored' if observed == reference else 'used'

    def __getattr__(self, case):
        if case in CASES:
            def missing(_base):
                raise NotApplicable(self.not_applicable.get(case, 'no adapter for this family'))
            return missing
        raise AttributeError(case)

    not_applicable = {}


# GF-M01 ----------------------------------------------------------------------------------------------
# Synthetic release tape, hand-worked. ism quarter averages x=1..4 for 2023Q1..Q4; GDP first releases
# y=3,5,8,9 and a 2023Q4 revision to 11 published 1 March. At the 15 March origin the visible training
# targets are 3,5,8,11: xbar=2.5, ybar=6.75, Sxy=13.5, Sxx=5 -> slope 2.7, intercept 0. The 2024Q1
# indicators visible are Jan=5 and Feb v2=7 (published 10 March), so the direct estimate is 2.7*6 = 16.2.

M01_PUB = '2024-01-15T00:00:00Z'
M01_ORIGIN = '2024-03-15T00:00:00Z'
# US daylight saving starts 2024-03-10 02:00 EST = 07:00 UTC; local time is then UTC-4.
M01_DST_ORIGIN = '2024-03-10T07:00:00Z'
M01_SETTINGS = {'maxImputationIterations': 100, 'tolerance': '0.00000001', 'varianceFloor': '0.00000001',
                'maxPersistence': '0.98', 'minimumObservedPerIndicator': 6}


def m01_rel(sid, period, value, published=M01_PUB, vintage=1):
    return dict(seriesId=sid, geography='US', period=period, value=str(value), publishedAt=published, vintage=vintage)


def m01_request(origin=M01_ORIGIN):
    releases = []
    for q, (x, y) in enumerate([(1, 3), (2, 5), (3, 8), (4, 9)], start=1):
        releases += [m01_rel('ism', '2023-%02d' % m, x) for m in range(3 * q - 2, 3 * q + 1)]
        releases.append(m01_rel('gdp', '2023Q%d' % q, y, '2024-01-30T00:00:00Z' if q == 4 else M01_PUB))
    releases += [m01_rel('gdp', '2023Q4', 11, '2024-03-01T00:00:00Z', 2),
                 m01_rel('ism', '2024-01', 5, '2024-01-20T00:00:00Z'),
                 m01_rel('ism', '2024-02', 6, '2024-02-10T00:00:00Z'),
                 m01_rel('ism', '2024-02', 7, '2024-03-10T00:00:00Z', 2),   # the control row (used)
                 m01_rel('ism', '2024-03', 9, '2024-04-10T00:00:00Z')]      # published after the origin
    return dict(target=dict(id='gdp', kind='gdp_growth', geography='US', transform='qoq_saar', annualisationFactor=4,
                            compounding='compound', unit='percent'),
                indicators=[dict(id='ism', geography='US', frequency='monthly', transform='level')], releases=releases,
                origin=origin, previousOrigin=None, targetPeriod='2024Q1',
                trainingPeriods=['2023Q1', '2023Q2', '2023Q3', '2023Q4'], intervalLevel='0.8', requestedAssurance='none')


def m01_find(request, period, vintage):
    return next(i for i, r in enumerate(request['releases']) if r['seriesId'] == 'ism' and r['period'] == period
                and r['vintage'] == vintage)


def m01_without(request, index):
    out = deepcopy(request)
    del out['releases'][index]
    return out


def m01_restamped(request, index, published):
    out = deepcopy(request)
    out['releases'][index]['publishedAt'] = published
    return out


class GFM01(Adapter):
    model, issue = 'GF-M01', '#1244'
    not_applicable = {
        'corporate_action': 'macro release tape: no corporate actions',
        'survivorship': 'one target series per geography: no entity universe that can delist',
        'overlap': 'single-origin nowcast: no train/test folds or holding horizon; a training label published '
                   'after the origin is the look-ahead case',
    }

    def base(self):
        return m01_request()

    def view(self, output):
        # configurationSha256 and laterPublicationsIgnored are provenance: they necessarily count deleted rows.
        out = deepcopy(output)
        out.pop('configurationSha256', None)
        info = out.get('informationSet') or {}
        info.pop('laterPublicationsIgnored', None)
        return out

    def control(self, base):
        return {'reference': m01_without(base, m01_find(base, '2024-02', 2)), 'mutated': base}

    def lookahead_1s(self, base):
        i = m01_find(base, '2024-02', 2)
        return {'reference': m01_without(base, i), 'mutated': m01_restamped(base, i, plus(base['origin'])), 'probe': base}

    def lookahead_local(self, base):
        base = m01_request(M01_DST_ORIGIN)
        i = m01_find(base, '2024-02', 2)
        # 03:00:01-04:00 is 07:00:01Z, one second after the decision; as text it sorts before '...T07:00:00Z'.
        return {'reference': m01_without(base, i), 'mutated': m01_restamped(base, i, local(plus(base['origin']), -4)),
                'probe': base}

    def revision(self, base):
        def with_v3(published):
            out = deepcopy(base)
            out['releases'].append(m01_rel('ism', '2024-02', 20, published, 3))
            return out
        return {'reference': base, 'mutated': with_v3(plus(base['origin'])), 'probe': with_v3(base['origin'])}

    def pre_reference(self, base):
        # March indicator stamped as published on 14 February (the issue's reproduction).
        i = m01_find(base, '2024-03', 1)
        return {'reference': m01_without(base, i), 'mutated': m01_restamped(base, i, '2024-02-14T00:00:00Z')}

    def prefix(self, base):
        out = deepcopy(base)
        out['releases'] = [r for r in base['releases'] if r['publishedAt'] <= base['origin']]
        assert len(out['releases']) < len(base['releases'])
        return {'reference': base, 'mutated': out}


class GFM01Direct(GFM01):
    name, target = 'GF-M01 direct nowcast', 'gefi_quant.macro_nowcast.nowcast (macro_vintage_replay)'
    module = 'macro_vintage_replay'

    def run(self, request):
        from gefi_quant.macro_nowcast import nowcast
        return nowcast(request)


class GFM01Calendar(GFM01):
    name, target = 'GF-M01 release calendar', 'gefi_quant.macro_release_calendar.nowcast_release_calendar'
    module = None  # producer entry point; no evaluation module calls it yet

    def run(self, request):
        from gefi_quant.macro_release_calendar import VERSION, nowcast_release_calendar
        return nowcast_release_calendar({'calendarVersion': VERSION, 'nowcast': request})['forecast']


class GFM01Factor(GFM01):
    name, target = 'GF-M01 factor bridge', 'gefi_quant.macro_factor_bridge.factor_nowcast (gfm01_factor_walk_forward)'
    module = 'gfm01_factor_walk_forward'

    def run(self, request):
        from gefi_quant.macro_factor_bridge import factor_nowcast
        return factor_nowcast({**request, 'settings': dict(M01_SETTINGS)})

    def view(self, output):
        out = super().view(output)
        out.pop('input', None)
        return out


# GF-M68 ----------------------------------------------------------------------------------------------
# Registered availability-guarded arm: momentum_point_in_time.prepare then momentum_screener, on the retained
# synthetic inputs, period p3 (cutoff 2026-09-01T16:00:00Z). The legacy date-only arm is the registered
# negative control of that study and is not an entry point here.

class GFM68(Adapter):
    name, model, issue = 'GF-M68 point-in-time replay', 'GF-M68', '#180'
    module = 'gfm68_point_in_time_experiment'
    target = 'gfm68_point_in_time_experiment.project(arm=availability-guarded) -> momentum_screener; momentum_walk_forward'
    PERIOD = 2

    def __init__(self):
        import gfm68_point_in_time_experiment as study
        self.study = study
        self.protocol = json.loads(study.PROTOCOL.read_bytes())
        self.data = json.loads(study.INPUTS.read_bytes())
        self.cutoff = self.data['periods'][self.PERIOD]['cutoff']

    def base(self):
        return deepcopy(self.data['collections'])

    def run(self, collections):
        from gefi_quant.momentum_screener import momentum_screener
        period = self.data['periods'][self.PERIOD]
        config, _ = self.study.project({'collections': collections}, period, self.protocol, 'availability-guarded')
        return momentum_screener(config)

    def view(self, output):
        return self.study.signal_view(output)

    def locate(self, base, kind, record):
        return next(i for i, r in enumerate(base[kind]) if r['recordId'] == record)

    def without(self, base, kind, record):
        out = deepcopy(base)
        del out[kind][self.locate(base, kind, record)]
        return out

    def restamped(self, base, kind, record, at):
        out = deepcopy(base)
        row = out[kind][self.locate(base, kind, record)]
        row['publishedAt'] = row['availableAt'] = at
        return out

    def control(self, base):
        # p3-A-end (A's close on 2026-08-22, the momentum end date) is used at the p3 cutoff.
        return {'reference': self.without(base, 'prices', 'p3-A-end'), 'mutated': base}

    def lookahead_1s(self, base):
        return {'reference': self.without(base, 'prices', 'p3-A-end'),
                'mutated': self.restamped(base, 'prices', 'p3-A-end', plus(self.cutoff)), 'probe': base}

    def lookahead_local(self, base):
        # The cutoff is 16:00Z; 12:00:01-04:00 (US daylight time) is one second later.
        return {'reference': self.without(base, 'prices', 'p3-A-end'),
                'mutated': self.restamped(base, 'prices', 'p3-A-end', local(plus(self.cutoff), -4)), 'probe': base}

    def revision(self, base):
        def revised(at):
            out = deepcopy(base)
            row = deepcopy(out['prices'][self.locate(base, 'prices', 'p3-A-end')])
            row.update(recordId='p3-A-end-revised', publishedAt=at, availableAt=at)
            row['payload']['close'] = '888'
            out['prices'].append(row)
            return out
        return {'reference': base, 'mutated': revised(plus(self.cutoff)), 'probe': revised(self.cutoff)}

    def pre_reference(self, base):
        # A's 2026-08-22 close stamped as published the day before its own date.
        return {'reference': self.without(base, 'prices', 'p3-A-end'),
                'mutated': self.restamped(base, 'prices', 'p3-A-end', '2026-08-21T16:05:00Z')}

    def corporate_action(self, base):
        # The 2:1 split of SPLIT (ex 2026-08-15) announced one second after the decision instead of 10 August.
        return {'reference': self.without(base, 'corporateActions', 'split-SPLIT'),
                'mutated': self.restamped(base, 'corporateActions', 'split-SPLIT', plus(self.cutoff)), 'probe': base}

    def prefix(self, base):
        out = {kind: [r for r in rows if max(r['publishedAt'], r['availableAt']) <= self.cutoff]
               for kind, rows in base.items()}
        assert sum(map(len, out.values())) < sum(map(len, base.values()))
        return {'reference': base, 'mutated': out}

    def survivorship(self, base):
        # DELIST is listed at p3; its delisting (2026-10-05, before the p3 outcome end) is published 29 September.
        # No probe: a notice known at the cutoff with a later delisting date leaves the p3 screen unchanged too.
        return {'reference': self.without(base, 'delistings', 'delist-DELIST'), 'mutated': base}

    def overlap(self, base):
        # momentum_walk_forward over p3 and p4 as the runner builds them; p3's outcome window is stretched past
        # p4's as-of date. Same forward returns, so only the overlap differs.
        def periods(end):
            out = []
            for index in (self.PERIOD, self.PERIOD + 1):
                p = self.data['periods'][index]
                config, _ = self.study.project({'collections': base}, p, self.protocol, 'availability-guarded')
                returns = self.study.outcomes(p)
                out.append({'id': p['id'], 'config': config,
                            'forwardReturns': {i: format(float(v), '.12f') for i, v in returns.items()
                                               if i in p['expected']['combinedIds']},
                            'outcomeStartDate': p['outcomes'][0]['entryDate'], 'outcomeEndDate': p['outcomes'][0]['exitDate']})
            if end:
                out[0]['outcomeEndDate'] = end
            return out
        nxt = self.data['periods'][self.PERIOD + 1]['asOfDate']
        return {'reference': ('wf', periods(nxt)), 'mutated': ('wf', periods(next_day(nxt)))}

    def observe(self, request):
        if isinstance(request, tuple):
            from gefi_quant.ranking_walk_forward import momentum_walk_forward
            e = self.protocol['engine']
            out = momentum_walk_forward({'periods': request[1], 'buckets': e['buckets'], 'roundTripCost': e['roundTripCost'],
                                         'requestedAssurance': 'none'})
            return ('wf', [[(r['periodId'], r['outcomeOverlapsNextRebalance'], r['topMinusBottomNet'])
                            for r in v['periods']] + [v['summary']] for v in out['rankings'].values()])
        return self.view(self.run(request))


# GF-M67 ----------------------------------------------------------------------------------------------
# Registered walk-forward runner: windows() and configurations() over the synthetic development panel, then
# the unchanged multifactor_ranking. Window 2027-02 (inclusive cutoff 2027-02-04). Publication stamps are
# calendar dates, so "one second after" is expressed as the next calendar day.

class GFM67(Adapter):
    name, model, issue = 'GF-M67 ranking walk-forward', 'GF-M67', '#179'
    module = 'gfm67_ranking_walk_forward'
    target = 'gfm67_ranking_walk_forward.windows/configurations -> multifactor_ranking'
    WINDOW, CONTROL = 1, 'DEV-13-value-2027-01-27-1'
    not_applicable = {
        'lookahead_local': 'publication stamps are calendar dates: no time of day or UTC offset to express',
        'corporate_action': 'factor filings only: the ranking performs no price or share adjustment',
    }

    def __init__(self):
        import gfm67_ranking_walk_forward as study
        from synthetic_multifactor_panel import panel
        self.study = study
        self.protocol = json.loads((EVALUATION / 'protocols/gfm67-ranking-walk-forward-v1.json').read_bytes())
        self.data = panel(self.protocol, 'development')
        self.cutoff = self.protocol['partitions']['development']['windows'][self.WINDOW]['cutoff']

    def base(self):
        return {'protocol': deepcopy(self.protocol), 'data': deepcopy(self.data)}

    def run(self, request):
        from gefi_quant.multifactor_ranking import multifactor_ranking
        periods = list(self.study.configurations(request['protocol'], 'development', request['data'], 'globalWinsor'))
        return multifactor_ranking(periods[self.WINDOW]['config'])

    def view(self, output):
        return [(r['id'], r['rank'], r['score'], r['sources']) for r in output['ranking']], output['excluded']

    def index(self, request, source):
        return next(i for i, o in enumerate(request['data']['observations']) if o['sourceId'] == source)

    def without(self, base, source):
        out = deepcopy(base)
        del out['data']['observations'][self.index(base, source)]
        return out

    def dated(self, base, source, published):
        out = deepcopy(base)
        out['data']['observations'][self.index(base, source)]['publishedDate'] = published
        return out

    def control(self, base):
        return {'reference': self.without(base, self.CONTROL), 'mutated': base}

    def lookahead_1s(self, base):
        return {'reference': self.without(base, self.CONTROL), 'mutated': self.dated(base, self.CONTROL, next_day(self.cutoff)),
                'probe': base}

    def revision(self, base):
        def revised(published):
            out = deepcopy(base)
            row = dict(out['data']['observations'][self.index(base, self.CONTROL)], value='999', publishedDate=published,
                       sourceId=self.CONTROL[:-1] + '2')
            out['data']['observations'].append(row)
            return out
        return {'reference': base, 'mutated': revised(next_day(self.cutoff)), 'probe': revised(self.cutoff)}

    def pre_reference(self, base):
        # Period end 2027-01-27, stamped as published 2027-01-26.
        return {'reference': self.without(base, self.CONTROL), 'mutated': self.dated(base, self.CONTROL, '2027-01-26')}

    def prefix(self, base):
        out = deepcopy(base)
        out['data']['observations'] = [o for o in base['data']['observations'] if o['publishedDate'] <= self.cutoff]
        return {'reference': base, 'mutated': out}

    def survivorship(self, base):
        # DEV-13 leaves the universe on 2027-02-20: after the cutoff, before the window's outcome end 2027-02-25.
        out = deepcopy(base)
        next(u for u in out['data']['universe'] if u['id'] == 'DEV-13')['eligibleTo'] = '2027-02-20'
        probe = deepcopy(base)
        next(u for u in probe['data']['universe'] if u['id'] == 'DEV-13')['eligibleTo'] = self.cutoff
        return {'reference': base, 'mutated': out, 'probe': probe}

    def overlap(self, base):
        # Window 2027-02's outcome end moved past window 2027-03's cutoff (2027-03-04).
        out = deepcopy(base)
        out['protocol']['partitions']['development']['windows'][self.WINDOW]['outcomeEnd'] = '2027-03-05'
        return {'reference': base, 'mutated': out}


# GF-M04 ----------------------------------------------------------------------------------------------
# ECB spot-curve vintage qualification on a synthetic history export (the real ECB export is not in the
# tree). Month 2020-03, cutoff 2020-04-06T00:00:00Z (day six of the next month). Complete curves: 27 March
# (visible 30 March) and 31 March (visible 1 April); the latest complete curve, 31 March, is selected.
# The output reports which curve and when it became visible, not the yields themselves.

def m04_curve(day, valid_from, tenors=None, value='-0.25000', valid_to=''):
    from gfm04_ecb_vintages import SERIES_PREFIX, TENORS
    return [{'KEY': SERIES_PREFIX + tenor, 'TIME_PERIOD': day, 'OBS_VALUE': value, 'UNIT': 'PCPA', 'UNIT_MULT': '0',
             'ACTION': 'Replace', 'VALID_FROM': valid_from, 'VALID_TO': valid_to} for tenor in (tenors or TENORS)]


class GFM04(Adapter):
    name, model, issue = 'GF-M04 ECB vintages', 'GF-M04', '#117'
    module = 'gfm04_ecb_vintages'
    target = 'gfm04_ecb_vintages.inspect_history'
    CUTOFF = '2020-04-06T00:00:00Z'
    not_applicable = {
        'corporate_action': 'government yield curve: no corporate actions',
        'survivorship': 'fixed tenor set of one curve: no entity universe',
        'overlap': 'availability qualification only: no labels, folds or holding horizon',
    }

    def base(self):
        # The last row (10Y on 31 March) is revised on 9 April, after the cutoff; the old row closes then.
        rows = m04_curve('2020-03-27', '2020-03-30T10:00:00Z') + m04_curve('2020-03-31', '2020-04-01T10:00:00Z')
        rows[-1]['VALID_TO'] = '2020-04-09T10:00:00Z'
        rows += m04_curve('2020-03-31', '2020-04-09T10:00:00Z', [rows[-1]['KEY'].rsplit('.', 1)[-1]], '-0.30000')
        return rows

    def run(self, rows):
        from gfm04_ecb_vintages import COLUMNS, inspect_history
        out = StringIO()
        writer = csv.DictWriter(out, fieldnames=sorted(COLUMNS))
        writer.writeheader()
        writer.writerows(rows)
        return inspect_history(out.getvalue().encode(), '2020-03', '2020-03')

    def view(self, output):
        return output['months'], output['monthsWithCompleteCutoffCurve']

    def control(self, base):
        # Drop the 1Y point of the 31 March curve: the 27 March curve is selected instead.
        return {'reference': base[:6] + base[7:], 'mutated': base}

    def lookahead_1s(self, base):
        late = deepcopy(base)
        late[6]['VALID_FROM'] = plus(self.CUTOFF)
        return {'reference': base[:6] + base[7:], 'mutated': late, 'probe': base}

    def lookahead_local(self, base):
        late = deepcopy(base)
        late[6]['VALID_FROM'] = local(plus(self.CUTOFF), 2)   # 02:00:01+02:00 (CEST) is 00:00:01Z
        return {'reference': base[:6] + base[7:], 'mutated': late, 'probe': base}

    def revision(self, base):
        def revised(at):
            out = deepcopy(base)
            out[6]['VALID_TO'] = at
            out += m04_curve('2020-03-31', at, [out[6]['KEY'].rsplit('.', 1)[-1]], '-0.20000')
            return out
        # Probe: a revision visible before the cutoff moves completeCurveVisibleAt.
        return {'reference': base, 'mutated': revised(plus(self.CUTOFF)), 'probe': revised('2020-04-05T10:00:00Z')}

    def pre_reference(self, base):
        early = deepcopy(base)
        early[6]['VALID_FROM'] = '2020-03-30T10:00:00Z'   # 31 March observation valid from 30 March
        return {'reference': base[:6] + base[7:], 'mutated': early}

    def prefix(self, base):
        return {'reference': base, 'mutated': [r for r in base if utc(r['VALID_FROM']) <= utc(self.CUTOFF)]}


# GF-M05 ----------------------------------------------------------------------------------------------
# Source-vintage probe on the retained synthetic fixture, check "before-revision" (asOf 2024-03-19T11:59:59Z).
# The customs revision becomes available at 12:00:00, exactly one second after that cutoff.

class GFM05(Adapter):
    name, model, issue = 'GF-M05 source vintage', 'GF-M05', '#118'
    module = 'gfm05_source_vintage'
    target = 'gfm05_source_vintage.probe -> commodity_flow_interface.estimate_observed_flows'
    CHECK, CONTROL, REVISION = 'before-revision', 'south-customs', 'south-customs-revision'
    not_applicable = {
        'corporate_action': 'voyage quantities: no corporate actions',
        'survivorship': 'one corridor-week cell: no entity universe that can delist',
        'overlap': 'one as-of cell per probe: no labels, folds or holding horizon',
    }

    def __init__(self):
        protocol = json.loads((EVALUATION / 'protocols/gfm05-source-vintage-v1.json').read_bytes())
        self.fixture = json.loads((EVALUATION / protocol['population']['fixture']).read_bytes())
        self.check = next(c for c in self.fixture['checks'] if c['id'] == self.CHECK)

    def base(self):
        return deepcopy(self.fixture)

    def run(self, fixture):
        from gfm05_source_vintage import probe
        return probe(fixture, self.check)

    def view(self, output):
        return output['observed']

    def index(self, fixture, record):
        return next(i for i, v in enumerate(fixture['vintages']) if v['observation']['recordId'] == record)

    def without(self, fixture, record):
        out = deepcopy(fixture)
        del out['vintages'][self.index(fixture, record)]
        return out

    def received(self, fixture, record, at):
        out = deepcopy(fixture)
        vintage = out['vintages'][self.index(fixture, record)]
        vintage['availableAt'] = vintage['observation']['receivedAt'] = at
        return out

    def control(self, base):
        return {'reference': self.without(base, self.CONTROL), 'mutated': base}

    def lookahead_1s(self, base):
        # The revision depends on its parent; drop it from all three inputs so only the parent's clock differs.
        base = self.without(base, self.REVISION)
        return {'reference': self.without(base, self.CONTROL),
                'mutated': self.received(base, self.CONTROL, plus(self.check['asOf'])), 'probe': base}

    def lookahead_local(self, base):
        base = self.without(base, self.REVISION)
        return {'reference': self.without(base, self.CONTROL),
                'mutated': self.received(base, self.CONTROL, local(plus(self.check['asOf']), 1)), 'probe': base}

    def revision(self, base):
        return {'reference': self.without(base, self.REVISION), 'mutated': base,
                'probe': self.received(base, self.REVISION, self.check['asOf'])}

    def pre_reference(self, base):
        # The customs report is received at 05:00, before the voyage it reports arrives (06:00 on 16 March).
        base = self.without(base, self.REVISION)
        return {'reference': self.without(base, self.CONTROL),
                'mutated': self.received(base, self.CONTROL, '2024-03-16T05:00:00Z')}

    def prefix(self, base):
        cutoff = utc(self.check['asOf'])
        out = deepcopy(base)
        out['vintages'] = [v for v in base['vintages'] if v['availableAt'] is None
                           or max(utc(v['availableAt']), utc(v['observation']['receivedAt'])) <= cutoff]
        assert len(out['vintages']) < len(base['vintages'])
        return {'reference': base, 'mutated': out}


# GF-M63 ----------------------------------------------------------------------------------------------
# Fixed calendar-spread replay, retained synthetic episode "dev-smooth". The decision under test is the entry
# decision at marks[0].eventAt (2026-01-04T16:00:00Z): plan, contract safety and entry liquidity. Later
# roll/exit actions are separate decisions at their own clocks, and PnL marks are retrospective by design.

class GFM63(Adapter):
    name, model, issue = 'GF-M63 calendar rule replay', 'GF-M63', '#175'
    module = 'gfm63_calendar_rule_replay'
    target = 'gfm63_calendar_rule_replay.entry_signature (the entry decision episode() records)'
    EPISODE = 'dev-smooth'
    not_applicable = {
        'corporate_action': 'listed futures contracts: no corporate actions',
        'survivorship': 'contract expiry and delivery dates are scheduled metadata known at entry, not post-origin events',
        'overlap': 'fixed authored episodes: no labels, folds or overlapping outcome windows',
    }

    def __init__(self):
        protocol = json.loads((EVALUATION / 'protocols/gfm63-fixed-calendar-replay-v1.json').read_bytes())
        fixtures = json.loads((EVALUATION.parent / protocol['fixture']['path']).read_bytes())
        self.row = next(e for e in fixtures['episodes'] if e['id'] == self.EPISODE)
        self.at = self.row['marks'][0]['eventAt']

    def base(self):
        return deepcopy(self.row)

    def run(self, row):
        import gfm63_calendar_rule_replay as replay
        return replay.entry_signature(row)

    def quotes(self, row):
        return row['marks'][0]['quotes']

    def without(self, row):
        out = deepcopy(row)
        out['marks'][0]['quotes'] = [q for q in self.quotes(row) if q['contractId'] != 'NEAR']
        return out

    def available(self, row, at):
        out = deepcopy(row)
        next(q for q in self.quotes(out) if q['contractId'] == 'NEAR')['availableAt'] = at
        return out

    def control(self, base):
        return {'reference': self.without(base), 'mutated': base}

    def lookahead_1s(self, base):
        return {'reference': self.without(base), 'mutated': self.available(base, plus(self.at)), 'probe': base}

    def lookahead_local(self, base):
        return {'reference': self.without(base), 'mutated': self.available(base, local(plus(self.at), -5)), 'probe': base}

    def revision(self, base):
        # A revised NEAR quote for the entry date, received one second after the entry decision. The quote book
        # is keyed by contract, so the later row replaces the available one. No probe: the entry decision reads
        # sizes and clocks, not prices, so a revision available in time leaves it unchanged.
        def revised(at):
            out = deepcopy(base)
            quote = dict(next(q for q in self.quotes(base) if q['contractId'] == 'NEAR'), bid='60.00', ask='60.02',
                         sourceId='synthetic-dev-smooth-NEAR-0-revised', availableAt=at)
            self.quotes(out).append(quote)
            return out
        return {'reference': base, 'mutated': revised(plus(self.at))}

    def pre_reference(self, base):
        # The 4 January NEAR quote stamped as available at 15:59 on 3 January, before its own trading date.
        return {'reference': self.without(base), 'mutated': self.available(base, '2026-01-03T15:59:00Z')}

    def prefix(self, base):
        out = deepcopy(base)
        for mark in out['marks']:
            mark['quotes'] = [q for q in mark['quotes'] if utc(q['availableAt']) <= utc(self.at)]
        return {'reference': base, 'mutated': out}


class GFM63PointInTime(GFM63):
    # The same decision with the quotes chosen by availability first. The registered v1 replay above is pinned by its
    # retained receipt and keeps its two recorded cells.
    name = 'GF-M63 point-in-time replay'
    module = 'gfm63_point_in_time_replay'
    target = 'gfm63_point_in_time_replay.entry_signature'

    def run(self, row):
        import gfm63_point_in_time_replay as replay
        return replay.entry_signature(row)


# GF-M54 ----------------------------------------------------------------------------------------------
# Purged replay over the retained bar-indexed panel "oscillation". Decision at bar 83 (the registered shifted
# probe): feature_projection (lookback 4) then the supplied slowdown rule. Clocks are bar indices
# (sourceBar/availableBar), so "one second after" is one bar after. Overlap uses the producer's own purge on
# the registered fold origin-64 (train [0,64), test [64,96), priorBars 3, horizon 6, embargo 2).

class GFM54(Adapter):
    name, model, issue = 'GF-M54 purged replay', 'GF-M54', '#166'
    module = 'gfm54_purged_replay'
    target = 'gfm54_purged_replay.feature_projection + rule; reversal_detector purge'
    PANEL, T = 'oscillation', 83
    not_applicable = {
        'lookahead_local': 'bar-indexed clocks: no wall time or UTC offset to express',
        'revision': 'one row per bar and no vintage field: a later vintage of a used row cannot be expressed',
        'corporate_action': 'one caller-adjusted price series: no corporate actions',
        'survivorship': 'one price series: no entity universe that can delist',
    }

    def __init__(self):
        import gfm54_purged_replay as replay
        self.replay = replay
        self.data = json.loads(replay.FIXTURE.read_bytes())
        self.panel = next(p for p in self.data['panels'] if p['id'] == self.PANEL)

    def base(self):
        return ('feature', deepcopy(self.panel))

    def observe(self, request):
        kind, payload = request
        if kind == 'feature':
            point = self.replay.feature_projection(payload, self.T, self.data['lookbackBars'])
            if point['reason']:
                raise Refused(point['reason'])
            return point['features'], self.replay.rule(point['features'], 'slowdown')
        out = self.replay.produce(payload)
        out = {k: v for k, v in out.items() if k not in ('configurationSha256', 'input', 'partitions')}
        return out

    def edit(self, panel, bar, **changes):
        out = deepcopy(panel)
        row = out['rows'][bar]
        row.update(changes)
        self.replay.rehash(row)
        return ('feature', out)

    def control(self, base):
        # The decision bar's own price enters every feature.
        return {'reference': base, 'mutated': self.edit(base[1], self.T, price='150.00')}

    def lookahead_1s(self, base):
        return {'reference': base, 'mutated': self.edit(base[1], self.T, availableBar=self.T + 1)}

    def pre_reference(self, base):
        return {'reference': base, 'mutated': self.edit(base[1], self.T, availableBar=self.T - 1)}

    def prefix(self, base):
        out = deepcopy(base[1])
        out['rows'] = out['rows'][:self.T + 1]
        return {'reference': base, 'mutated': ('feature', out)}

    def overlap(self, base):
        fold = next(f for f in self.data['folds'] if f['id'] == 'origin-64')
        signals = [self.replay.rule(self.replay.feature_projection(self.panel, t, self.data['lookbackBars'])['features'], 'slowdown')
                   for t in range(len(self.panel['rows']))]

        def config(train_end):
            return ('fold', self.replay.make_config(self.data, self.panel, dict(fold, train=[0, train_end]), signals,
                                                    self.data['evaluation']['costPerTrade']))
        # Training bars t with t + 6 >= 64 - 3 (t >= 55) have label windows reaching into the test window.
        return {'reference': config(55), 'mutated': config(64)}


# GF-M52 ----------------------------------------------------------------------------------------------
# Nested replay, retained panel "reverting", window origin-72: the inner selection run for candidate
# (lookback 2, holding 4) projects rows [56, 72); its cutoff is row 71's availableAt (2028-03-14T16:00:01Z).
# Rows from the outer origin on are excluded by index; C4 is delisted at row 74, after the origin and
# before the outer end 96.

class GFM52(Adapter):
    name, model, issue = 'GF-M52 nested replay', 'GF-M52', '#164'
    module = 'gfm52_nested_replay'
    target = 'gfm52_nested_replay.config/project -> cross_sectional_reversion (inner selection run)'
    PANEL, WINDOW = 'reverting', 'origin-72'
    not_applicable = {
        'corporate_action': 'returns are supplied total-return adjusted: no corporate-action records',
        'overlap': 'the inner run is projected on rows strictly before the outer origin by index, so no inner '
                   'label can reach past it; the fixture format has no separate label horizon to stretch',
    }

    def __init__(self):
        import gfm52_nested_replay as replay
        self.replay = replay
        self.data = json.loads(replay.FIXTURE.read_bytes())
        self.panel = next(p for p in self.data['panels'] if p['id'] == self.PANEL)
        self.window = next(w for w in self.data['windows'] if w['id'] == self.WINDOW)
        self.candidate = self.data['candidates'][0]
        self.last = self.window['outerStart'] - 1

    def base(self):
        return deepcopy(self.panel)

    def run(self, panel):
        config, _ = self.replay.config(self.data, panel, self.candidate, self.window['innerStart'], self.window['outerStart'])
        return self.replay.produce(config)

    def view(self, output):
        return {k: v for k, v in output.items() if k not in ('configurationSha256', 'input')}

    def edited(self, panel, index, change):
        out = deepcopy(panel)
        change(out['rows'][index])
        self.replay.rehash(out['rows'][index])
        return out

    def control(self, base):
        def change(row):
            row['snapshot']['assets'][0]['returnSincePrior'] = '0.050000'
        return {'reference': base, 'mutated': self.edited(base, self.last, change)}

    def lookahead_1s(self, base):
        cutoff = base['rows'][self.last]['availableAt']
        return {'reference': base,
                'mutated': self.edited(base, self.last - 1, lambda row: row.update(availableAt=plus(cutoff)))}

    def lookahead_local(self, base):
        cutoff = base['rows'][self.last]['availableAt']
        return {'reference': base,
                'mutated': self.edited(base, self.last - 1, lambda row: row.update(availableAt=local(plus(cutoff), -4)))}

    def revision(self, base):
        # A revised snapshot of the last projected date, published one second after the cutoff, appended.
        out = deepcopy(base)
        row = deepcopy(base['rows'][self.last])
        row.update(id=row['id'] + '-revised', publishedAt=plus(row['availableAt']), availableAt=plus(row['availableAt'], 2))
        row['snapshot']['assets'][0]['returnSincePrior'] = '0.050000'
        self.replay.rehash(row)
        out['rows'].append(row)
        return {'reference': base, 'mutated': out}

    def pre_reference(self, base):
        # Row 70's snapshot (dated D) stamped as published at 16:00 on D-1.
        def change(row):
            row['publishedAt'] = (date.fromisoformat(row['snapshot']['date']) - timedelta(days=1)).isoformat() + 'T16:00:00Z'
        return {'reference': base, 'mutated': self.edited(base, self.last - 1, change)}

    def prefix(self, base):
        out = deepcopy(base)
        cutoff = base['rows'][self.last]['availableAt']
        out['rows'] = [r for r in base['rows'] if r['availableAt'] <= cutoff]
        assert len(out['rows']) == self.window['outerStart']
        return {'reference': base, 'mutated': out}

    def survivorship(self, base):
        # Reference: C4 never delists (kept active with a zero return from row 74 on).
        alive = deepcopy(base)
        template = next(a for a in base['rows'][73]['snapshot']['assets'] if a['id'] == 'C4')
        for row in alive['rows'][74:]:
            assets = [a for a in row['snapshot']['assets'] if a['id'] != 'C4']
            assets.append(dict(deepcopy(template), returnSincePrior='0.000000'))
            row['snapshot']['assets'] = sorted(assets, key=lambda a: a['id'])
            self.replay.rehash(row)
        return {'reference': alive, 'mutated': base}


# GF-M53 ----------------------------------------------------------------------------------------------
# Event replay, retained panel "rising-overlap", registered canary cut 40: the decision cutoff is row 40's
# availableAt; source_bars keeps rows published and available by then, and breakout_signals runs on them.

class GFM53(Adapter):
    name, model, issue = 'GF-M53 event replay', 'GF-M53', '#165'
    module = 'gfm53_event_replay'
    target = 'gfm53_event_replay.config/source_bars(cutoff) -> breakout_signals'
    PANEL, CUT = 'rising-overlap', 40
    not_applicable = {
        'corporate_action': 'single instrument, caller-adjusted prices: no corporate-action records',
        'survivorship': 'one instrument per panel: no entity universe that can delist',
        'overlap': 'fixed event rule with no fitting: no training labels to purge; outcomes past the as-of are censored',
    }

    def __init__(self):
        import gfm53_event_replay as replay
        self.replay = replay
        self.data = json.loads(replay.FIXTURE.read_bytes())
        self.panel = next(p for p in self.data['panels'] if p['id'] == self.PANEL)
        self.cutoff = self.panel['rows'][self.CUT]['availableAt']

    def base(self):
        return deepcopy(self.panel)

    def run(self, panel):
        return self.replay.produce(self.replay.config(self.data, panel, cutoff=self.replay.stamp(self.cutoff)))

    def view(self, output):
        return self.replay.calculation_output(output)

    def without(self, panel, index):
        out = deepcopy(panel)
        del out['rows'][index]
        return out

    def edited(self, panel, index, **changes):
        out = deepcopy(panel)
        out['rows'][index].update(changes)
        self.replay.rehash(out['rows'][index])
        return out

    def control(self, base):
        return {'reference': self.without(base, self.CUT), 'mutated': base}

    def lookahead_1s(self, base):
        return {'reference': self.without(base, self.CUT),
                'mutated': self.edited(base, self.CUT, availableAt=plus(self.cutoff)), 'probe': base}

    def lookahead_local(self, base):
        return {'reference': self.without(base, self.CUT),
                'mutated': self.edited(base, self.CUT, availableAt=local(plus(self.cutoff), -5)), 'probe': base}

    def revision(self, base):
        # A revised bar for row 40's date, published one second after the cutoff, appended to the tape.
        out = deepcopy(base)
        row = deepcopy(base['rows'][self.CUT])
        row.update(id=row['id'] + '-revised', publishedAt=plus(self.cutoff), availableAt=plus(self.cutoff, 2))
        row['bar'] = dict(row['bar'], close='999')
        self.replay.rehash(row)
        out['rows'].append(row)
        return {'reference': base, 'mutated': out}

    def pre_reference(self, base):
        bar_day = date.fromisoformat(base['rows'][self.CUT]['bar']['date'])
        return {'reference': self.without(base, self.CUT),
                'mutated': self.edited(base, self.CUT, publishedAt=(bar_day - timedelta(days=1)).isoformat() + 'T16:00:00Z')}

    def prefix(self, base):
        out = deepcopy(base)
        out['rows'] = [r for r in base['rows'] if max(utc(r['publishedAt']), utc(r['availableAt'])) <= utc(self.cutoff)]
        assert len(out['rows']) == self.CUT + 1
        return {'reference': base, 'mutated': out}


# GF-M55 ----------------------------------------------------------------------------------------------
# Release-calendar replay on the retained synthetic calendar, event 2028-01-24 (signalAt 12:00:00Z): project()
# selects available first releases, revisions and consensus snapshots, then macro_signal runs.

class GFM55(Adapter):
    name, model, issue = 'GF-M55 release replay', 'GF-M55', '#167'
    module = 'gfm55_release_replay'
    target = 'gfm55_release_replay.project -> macro_signal'
    EVENT = '2028-01-24'
    not_applicable = {
        'corporate_action': 'macro release calendar: no corporate actions',
        'survivorship': 'fixed four-asset, four-series universe: nothing can delist',
    }

    def __init__(self):
        import gfm55_release_replay as replay
        self.replay = replay
        self.data = json.loads(replay.FIXTURE.read_bytes())
        self.event = next(e for e in self.data['events'] if e['id'] == self.EVENT)
        self.cutoff = self.event['signalAt']

    def base(self):
        return deepcopy(self.data)

    def run(self, data):
        event = data.get('_event', self.event)
        data = {k: v for k, v in data.items() if k != '_event'}
        return self.replay.produce(self.replay.project(data, event))

    def view(self, output):
        return {k: v for k, v in output.items() if k not in ('configurationSha256', 'input')}

    def without(self, data, *ids):
        out = deepcopy(data)
        for key in ('releases', 'consensus'):
            out[key] = [r for r in out[key] if r['id'] not in ids]
        return out

    def stamped(self, data, rid, at, available=None):
        out = deepcopy(data)
        row = next(r for r in out['releases'] if r['id'] == rid)
        row['publishedAt'], row['availableAt'] = at, available or at
        self.replay.rehash(row)
        return out

    def control(self, base):
        return {'reference': self.without(base, 'inflation-2027-12-revision'), 'mutated': base}

    def lookahead_1s(self, base):
        rid = 'inflation-2027-12-revision'
        return {'reference': self.without(base, rid), 'mutated': self.stamped(base, rid, plus(self.cutoff)), 'probe': base}

    def lookahead_local(self, base):
        rid = 'inflation-2027-12-revision'
        return {'reference': self.without(base, rid), 'mutated': self.stamped(base, rid, local(plus(self.cutoff), -5)),
                'probe': base}

    def revision(self, base):
        # The output 2027-12 revision (0.7 -> 0.3), published one second after the signal instead of 26 January.
        rid = 'output-2027-12-revision'
        return {'reference': self.without(base, rid), 'mutated': self.stamped(base, rid, plus(self.cutoff)),
                'probe': self.stamped(base, rid, self.cutoff)}

    def pre_reference(self, base):
        # The February 2028 inflation first release stamped as published on 22 January 2028, before its own
        # reference month (and after the visible December release, so it is the latest), with its consensus
        # snapshot moved to 21 January so the pair stays well formed; its later revision is removed from both
        # runs. The reference run has neither the release nor the snapshot.
        base = self.without(base, 'inflation-2028-02-revision')
        early = self.stamped(base, 'inflation-2028-02-first', '2028-01-22T13:30:00Z', '2028-01-22T13:30:10Z')
        snapshot = next(r for r in early['consensus'] if r['id'] == 'inflation-2028-02-consensus')
        snapshot['snapshotAt'], snapshot['availableAt'] = '2028-01-21T13:30:00Z', '2028-01-21T13:30:10Z'
        self.replay.rehash(snapshot)
        return {'reference': self.without(base, 'inflation-2028-02-first', 'inflation-2028-02-consensus'), 'mutated': early}

    def prefix(self, base):
        out = deepcopy(base)
        cutoff = utc(self.cutoff)
        out['releases'] = [r for r in base['releases'] if max(utc(r['publishedAt']), utc(r['availableAt'])) <= cutoff]
        out['consensus'] = [r for r in base['consensus'] if max(utc(r['snapshotAt']), utc(r['availableAt'])) <= cutoff]
        return {'reference': base, 'mutated': out}

    def overlap(self, base):
        # The event's return window stretched to end after the next event's signal (2028-02-12).
        out = deepcopy(base)
        out['_event'] = dict(self.event, returnEndAt='2028-02-13T12:00:00Z')
        return {'reference': base, 'mutated': out}


# GF-M51 ----------------------------------------------------------------------------------------------
# Trend-following runner input: producer_input on the first 300 bars of the development-seed training market,
# time-series momentum over 60 bars (a registered candidate). Bars carry dates but no publication or availability clocks; the decision
# is bar 250 and its view is every signal and exposure up to and including it. "One second after" is the
# next bar.

class GFM51(Adapter):
    name, model, issue = 'GF-M51 trend experiment', 'GF-M51', '#163'
    module = 'gfm51_trend_experiment'
    target = 'gfm51_trend_experiment.producer_input -> trend_following'
    T, PARAMS = 250, {'rule': 'time_series_momentum', 'fastBars': 1, 'slowBars': 60}
    not_applicable = {
        'lookahead_local': 'bars carry dates only: no publication clock, time of day or UTC offset',
        'revision': 'one close per bar and no vintage field: a later vintage cannot be expressed',
        'pre_reference': 'bars carry no publication time to place before the bar date',
        'corporate_action': 'continuous futures with explicit roll closes: no corporate actions',
        'survivorship': 'one market per producer call; markets never leave the population',
        'overlap': 'no fitted labels: the rule is selected on separate training markets, not earlier windows of this one',
    }

    def __init__(self):
        import gfm51_trend_experiment as study
        import synthetic_futures_trend_dgp as dgp
        self.study = study
        self.protocol = json.loads(study.PROTOCOL.read_bytes())
        market = dgp.population('trend', 'TR', self.protocol['dgp']['seeds']['development'], 1)[0]
        self.bars = market['bars'][:300]

    def base(self):
        return deepcopy(self.bars)

    def run(self, bars):
        from gefi_quant import trend_following
        return trend_following.trend_following(self.study.producer_input(self.protocol, bars, self.PARAMS))

    def view(self, output):
        return [(b['signal'], b['exposureOverNextInterval']) for b in output['bars'][:self.T + 1]]

    def closed(self, bars, index, factor):
        out = deepcopy(bars)
        out[index]['close'] = format(float(out[index]['close']) * factor, '.6f')
        return out

    def control(self, base):
        # A 20% fall in the decision bar's close (57.648916 -> 46.119133) puts the roll-adjusted index below its
        # level 60 bars earlier (close 53.550594), so the signal flips from +1 to -1.
        return {'reference': base, 'mutated': self.closed(base, self.T, 0.8)}

    def lookahead_1s(self, base):
        return {'reference': base, 'mutated': self.closed(base, self.T + 1, 0.8), 'probe': self.closed(base, self.T, 0.8)}

    def prefix(self, base):
        return {'reference': base, 'mutated': base[:self.T + 1]}


# GF-M02 ----------------------------------------------------------------------------------------------
# Minimum-variance runner input: optimiser_input for the first holdout rebalance (month 180, window 24, ridge 0)
# on development-seed universe 0, then the unchanged portfolio_optimiser. Monthly returns carry no publication
# clocks; month t's return is realised after the decision at the start of month t.

class GFM02(Adapter):
    name, model, issue = 'GF-M02 portfolio experiment', 'GF-M02', '#115'
    module = 'gfm02_portfolio_experiment'
    target = 'gfm02_portfolio_experiment.optimiser_input -> portfolio_optimiser'
    T, WINDOW = 180, 24
    not_applicable = {
        'lookahead_local': 'monthly returns carry no publication clock, time of day or UTC offset',
        'revision': 'one return per month and no vintage field: a later vintage cannot be expressed',
        'pre_reference': 'monthly returns carry no publication time to place before the month',
        'corporate_action': 'synthetic total returns: no corporate actions',
        'survivorship': 'fixed four-asset universe: nothing can delist',
        'overlap': 'no labels are fitted: the covariance window [t-24, t) ends before the holding period starts',
    }

    def __init__(self):
        import gfm02_portfolio_experiment as study
        import synthetic_asset_returns_dgp as dgp
        self.study = study
        self.protocol = json.loads(study.PROTOCOL.read_bytes())
        self.returns = dgp.population(self.protocol['dgp']['seeds']['development'], 1)[0]['returns']

    def base(self):
        return deepcopy(self.returns)

    def run(self, returns):
        from gefi_quant import portfolio_optimiser
        return portfolio_optimiser.portfolio_optimiser(self.study.optimiser_input(self.protocol, returns, self.T, self.WINDOW, F(0)))

    def view(self, output):
        return output['weights'], output['variance']

    def shocked(self, returns, month):
        out = deepcopy(returns)
        out[month] = [0.5, -0.4, 0.3, -0.2]
        return out

    def control(self, base):
        return {'reference': base, 'mutated': self.shocked(base, self.T - 1)}

    def lookahead_1s(self, base):
        return {'reference': base, 'mutated': self.shocked(base, self.T), 'probe': self.shocked(base, self.T - 1)}

    def prefix(self, base):
        return {'reference': base, 'mutated': base[:self.T]}


# GF-M61 ----------------------------------------------------------------------------------------------
# Merger availability replay on the registered synthetic deals (calendar-date publication, inclusive cutoff):
# feature_input then merger_arbitrage for signals; the earlier-deal base rate of merger_outcome_eval for the
# overlap case. "One second after" is the next calendar day.

class GFM61(Adapter):
    name, model, issue = 'GF-M61 merger availability', 'GF-M61', '#173'
    module = 'merger_availability_replay'
    target = 'merger_availability_replay.feature_input -> merger_arbitrage; scoring_input -> merger_outcome_eval'
    not_applicable = {
        'lookahead_local': 'publication stamps are calendar dates: no time of day or UTC offset to express',
        'corporate_action': 'deal terms carry cash and a fixed exchange ratio; no corporate-action records are modelled',
    }

    def __init__(self):
        import merger_availability_replay as replay
        self.replay = replay
        self.protocol = replay.load_protocol()
        self.deals = {d['id']: d for d in self.protocol['deals']}

    def base(self):
        return deepcopy(self.deals)

    def observe(self, request):
        kind, payload = request
        if kind == 'deal':
            config, reason = self.replay.feature_input(self.protocol, payload)
            if reason:
                raise Refused(reason)
            out = self.replay.merger_arbitrage(config)
            return {k: v for k, v in out.items() if k not in ('configurationSha256', 'input')}
        from gefi_quant.merger_outcome_eval import merger_outcome_eval
        rows = []
        for deal in payload:
            config, _ = self.replay.feature_input(self.protocol, deal)
            signal = self.replay.merger_arbitrage(config)
            terminal = self.replay.decode(self.protocol, 'terminal', deal['terminal'])
            row, reason = self.replay.scoring_input(self.protocol, deal, signal, terminal)
            assert reason is None, reason
            rows.append(row)
        out = merger_outcome_eval({'forecastSource': 'synthetic-frozen-probabilities', 'bins': 5,
                                   'baseRatePrior': self.protocol['baselines']['walkForwardPrior'], 'deals': rows,
                                   'requestedAssurance': 'none'})
        later = next(d for d in out['deals'] if d['dealId'] == payload[-1]['id'])
        return {k: later[k] for k in ('baselineForecast', 'baselineHistoryCount', 'baselineBrier', 'baselineLogLoss')}

    def control(self, base):
        # repriced-completed: v2 terms (cash 16) published on the cutoff day are active; without them v1 (cash 20).
        deal = base['repriced-completed']
        return {'reference': ('deal', dict(deal, terms=deal['terms'][:1])), 'mutated': ('deal', deal)}

    def lookahead_1s(self, base):
        deal = base['repriced-completed']
        late = deepcopy(deal)
        late['terms'][1][2] = next_day(deal['cutoff'])
        return {'reference': ('deal', dict(deal, terms=deal['terms'][:1])), 'mutated': ('deal', late), 'probe': ('deal', deal)}

    def revision(self, base):
        # completed: a revised v2 (cash 25) of the terms already used, published the day after the cutoff.
        deal = base['completed']

        def revised(published):
            return ('deal', dict(deal, terms=deal['terms'] + [['v2', '2027-01-20', published, '25', '0.5']]))
        return {'reference': ('deal', deal), 'mutated': revised(next_day(deal['cutoff'])), 'probe': revised(deal['cutoff'])}

    def pre_reference(self, base):
        # completed: the market mark for 2 February published on 1 February (the cutoff), before its own quote date.
        deal = base['completed']
        return {'reference': ('deal', deal), 'mutated': ('deal', dict(deal, market=['2027-02-01', '2027-02-02', '48', '60']))}

    def prefix(self, base):
        # repriced-withdrawn: v2 terms are published 2027-06-10, after the 2027-06-05 cutoff; delete them.
        deal = base['repriced-withdrawn']
        cut = deal['cutoff']
        kept = dict(deal, terms=[t for t in deal['terms'] if t[2] <= cut], schedule=[s for s in deal['schedule'] if s[0] <= cut])
        assert kept != deal
        return {'reference': ('deal', deal), 'mutated': ('deal', kept)}

    def survivorship(self, base):
        # withdrawn: present at the 2027-03-01 cutoff, withdrawn on 2027-03-30 (published 2027-04-01), before the
        # 2027-09-01 label cutoff. The reference run has the same deal completing instead.
        deal = base['withdrawn']
        return {'reference': ('deal', dict(deal, terminal=['completed'] + deal['terminal'][1:])), 'mutated': ('deal', deal)}

    def overlap(self, base):
        # Two scored deals: completed (forecast 2027-02-01) and withdrawn (forecast 2027-03-01). The earlier deal's
        # label resolving one day after the later forecast must not enter the later deal's base rate.
        def resolved(published):
            earlier = deepcopy(base['completed'])
            earlier['terminal'][2] = published
            return ('labels', [earlier, base['withdrawn']])
        return {'reference': resolved('2027-03-15'), 'mutated': resolved('2027-03-02'), 'probe': resolved('2027-02-28')}


# GF-M01 named-vintage replay, baseline ---------------------------------------------------------------
# The replay's own as-of selection of the last release. Its nowcasts go through `nowcast` (rows above), and the
# recorded run repeats future removal at every origin. Hand-made releases are used: the generated calendar has no
# offsets and no early publications.

class GFM01NamedReplay(Adapter):
    name, model, issue = 'GF-M01 named replay baseline', 'GF-M01', '#1244'
    module = 'macro_vintage_replay_v2'
    target = 'macro_vintage_replay_v2.last_target_release'
    not_applicable = {
        'corporate_action': 'macroeconomic series: no corporate actions',
        'survivorship': 'one named target series: no entity universe',
        'overlap': 'selects one released value: no labels or folds',
    }

    def base(self):
        return [m01_rel('gdp', '2023Q3', 8), m01_rel('gdp', '2023Q4', 9, '2024-01-30T00:00:00Z'),
                m01_rel('gdp', '2023Q4', 11, '2024-04-01T00:00:00Z', 2)]   # published after the origin

    def run(self, releases):
        from macro_vintage_replay_v2 import last_target_release
        return last_target_release(releases, 'gdp', '2024Q1', M01_ORIGIN)

    def view(self, output):
        return output['period'], output['value']

    def with_row(self, published, value=10, vintage=2):
        return self.base()[:2] + [m01_rel('gdp', '2023Q4', value, published, vintage)]

    def control(self, base):
        return {'reference': base[:1] + base[2:], 'mutated': base}

    def lookahead_1s(self, base):
        return {'reference': base[:2], 'mutated': self.with_row(plus(M01_ORIGIN)), 'probe': self.with_row(M01_ORIGIN)}

    def lookahead_local(self, base):
        return {'reference': base[:2], 'mutated': self.with_row(local(plus(M01_ORIGIN), -4)),
                'probe': self.with_row(M01_ORIGIN)}

    def revision(self, base):
        return {'reference': base[:2], 'mutated': base, 'probe': self.with_row('2024-03-01T00:00:00Z')}

    def pre_reference(self, base):
        early = [base[0], m01_rel('gdp', '2023Q4', 9, '2023-11-14T00:00:00Z')]   # before the quarter has ended
        return {'reference': base[:1], 'mutated': early}

    def prefix(self, base):
        return {'reference': base, 'mutated': [r for r in base if utc(r['publishedAt']) <= utc(M01_ORIGIN)]}


# GF-M04 curve inputs ---------------------------------------------------------------------------------
# Same tape and cases as the row above, through the adapter that builds the model's curves. The view leaves out
# `provenance.validTo`: it says when a row was later replaced, so it changes with a later revision, and no curve
# or rate reads it.

class GFM04CurveInputs(GFM04):
    name = 'GF-M04 curve inputs'
    module = 'gfm04_ecb_curve_inputs'
    target = 'gfm04_ecb_curve_inputs.build_curve_inputs'
    not_applicable = {**GFM04.not_applicable, 'overlap': 'builds one curve per month: no labels, folds or holding horizon'}

    def run(self, rows):
        from gfm04_ecb_curve_inputs import build_curve_inputs
        from gfm04_ecb_vintages import COLUMNS
        out = StringIO()
        writer = csv.DictWriter(out, fieldnames=sorted(COLUMNS))
        writer.writeheader()
        writer.writerows(rows)
        return build_curve_inputs(out.getvalue().encode(), '2020-03', '2020-03')

    def view(self, output):
        return output['curves'], output['unavailableMonths'], [
            (row['completeCurveVisibleAt'], [(v['series'], v['observationDate'], v['validFrom']) for v in row['vintages']])
            for row in output['provenance']]

    def revision(self, base):
        spec = super().revision(base)
        # A revision visible before the cutoff also changes the 1Y rate that the curve uses.
        assert spec['probe'][-1]['OBS_VALUE'] != base[6]['OBS_VALUE']
        return spec


# GF-M09 ----------------------------------------------------------------------------------------------
# Two vendors in the training partition, assessed on 1 July 2026 with the registered balanced rules. The view is
# the two alert signals (composite score, incident baseline); for the overlap case it is the training labels.

class GFM09(Adapter):
    name, model, issue = 'GF-M09 vendor incident replay', 'GF-M09', '#122'
    module = 'gfm09_vendor_replay_experiment'
    target = 'gfm09_vendor_replay_experiment.partition -> assess, baseline_alerts, material_incidents'
    AS_OF, TRAINING_CUTOFF = '2026-07-01', '2027-12-31'
    not_applicable = {
        'lookahead_local': 'calendar dates only: no time of day or UTC offset',
        'corporate_action': 'vendor evidence and incidents: no corporate actions',
        'survivorship': 'approval status carries no date, so a vendor that leaves later cannot be expressed',
    }

    def __init__(self):
        import gfm09_vendor_replay_experiment as study
        self.study = study
        self.protocol = json.loads((EVALUATION / 'protocols/gfm09-vendor-incident-replay-v1.json').read_bytes())
        self.rules = study.rule_set(self.protocol, self.protocol['ruleGrid'][0])
        self.vendors = [v for v in (f'V{i:04d}' for i in range(100)) if not study.is_holdout(v)][:2]

    def incident(self, occurred, reported, vendor=1, key='late'):
        return dict(id=key, vendorId=self.vendors[vendor], occurredOn=occurred, reportedOn=reported, severity='material')

    def evidence(self, observed, score, key):
        return dict(id=key, vendorId=self.vendors[0], component='financial', observedOn=observed, riskScore=score,
                    source='synthetic-questionnaire')

    def base(self):
        return dict(
            vendors=[dict(id=v, legalName=f'Vendor {v}', taxId=None, country='FR', category='cloud',
                          approvalStatus='approved', annualSpendMinor=1000) for v in self.vendors],
            evidence=[self.evidence('2026-03-01', '0.4', 'e1'), self.evidence('2026-09-01', '0.9', 'e2')],
            incidents=[self.incident('2026-06-01', '2026-06-20', 0, 'known'),
                       self.incident('2026-08-01', '2026-08-02', 1, 'later')], labels=False)

    def run(self, population):
        part = self.study.partition(population, False, self.TRAINING_CUTOFF)
        approved = set(self.vendors)
        if population['labels']:
            horizon = self.protocol['partitions']['horizonDays']
            return self.study.material_incidents(part, approved, [date.fromisoformat('2027-11-01')], horizon)
        at = date.fromisoformat(self.AS_OF)
        assessed = self.study.assess(self.protocol, part, self.rules, at)
        return [(r['vendorId'], r['compositeScore']) for r in assessed['vendors']], self.study.baseline_alerts(
            part, approved, at, self.rules['incidentLookbackDays'])

    def adding(self, base, field, row):
        return {**base, field: base[field] + [row]}

    def control(self, base):
        return {'reference': {**base, 'incidents': base['incidents'][1:]}, 'mutated': base}

    def lookahead_1s(self, base):
        # Occurred before the assessment, reported the day after it.
        return {'reference': base, 'mutated': self.adding(base, 'incidents', self.incident('2026-06-15', next_day(self.AS_OF))),
                'probe': self.adding(base, 'incidents', self.incident('2026-06-15', self.AS_OF))}

    def revision(self, base):
        return {'reference': base, 'mutated': self.adding(base, 'evidence', self.evidence(next_day(self.AS_OF), '0.8', 'e3')),
                'probe': self.adding(base, 'evidence', self.evidence(self.AS_OF, '0.8', 'e3'))}

    def pre_reference(self, base):
        return {'reference': base, 'mutated': self.adding(base, 'incidents', self.incident('2026-06-15', '2026-06-14'))}

    def prefix(self, base):
        return {'reference': base, 'mutated': {
            **base, 'evidence': [e for e in base['evidence'] if e['observedOn'] <= self.AS_OF],
            'incidents': [x for x in base['incidents'] if x['reportedOn'] <= self.AS_OF]}}

    def overlap(self, base):
        # A training label that occurs inside the horizon but is reported after the training information cutoff.
        base = {**base, 'labels': True}
        return {'reference': base, 'mutated': self.adding(base, 'incidents', self.incident('2027-12-15', '2028-01-01')),
                'probe': self.adding(base, 'incidents', self.incident('2027-12-15', self.TRAINING_CUTOFF))}


# INT-08 as-of regression -----------------------------------------------------------------------------
# Four completed months, y on x, cutoff 30 June 2024 12:00Z. A later outcome revision is on the tape.

class Int08Regression(Adapter):
    name, model, issue = 'INT-08 as-of regression', 'INT-08.06', '#1644'
    module = 'int08_vintage_regression_oracle'
    target = 'int08_vintage_regression_oracle.fit_as_of'
    CUTOFF, PERIODS = '2024-06-30T12:00:00Z', ('2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30')
    not_applicable = {
        'corporate_action': 'two named series: no corporate actions',
        'survivorship': 'two named series: no entity universe',
    }

    def row(self, series, period, value, at, revision='1', available=None):
        return dict(series=series, period_end=period, value=value, published_at=at, available_at=available or at,
                    revision=revision)

    def base(self):
        rows = [self.row(series, period, value, '2024-05-10T00:00:00Z')
                for series, values in (('x', (1, 2, 3, 4)), ('y', (3, 5, 8, 9))) for period, value in zip(self.PERIODS, values)]
        return dict(rows=rows + [self.row('y', '2024-04-30', 11, '2024-07-15T00:00:00Z', '2')], periods=self.PERIODS)

    def run(self, request):
        from int08_vintage_regression_oracle import Vintage, fit_as_of
        rows = tuple(Vintage(**{**row, 'period_end': date.fromisoformat(row['period_end']), 'value': F(row['value']),
                                'published_at': utc(row['published_at']), 'available_at': utc(row['available_at'])})
                     for row in request['rows'])
        return fit_as_of(rows, factor_series='x', outcome_series='y', cutoff=utc(self.CUTOFF),
                         periods=tuple(map(date.fromisoformat, request['periods'])),
                         training_ends=date.fromisoformat(self.PERIODS[-1]))

    def last(self, **change):
        base = self.base()
        base['rows'][7] = {**base['rows'][7], **change}
        return base

    def without_last(self, base):
        return {**base, 'rows': base['rows'][:7] + base['rows'][8:]}

    def control(self, base):
        return {'reference': self.without_last(base), 'mutated': base}

    def lookahead_1s(self, base):
        # Published in time, received one second after the cutoff.
        return {'reference': self.without_last(base), 'mutated': self.last(available_at=plus(self.CUTOFF)),
                'probe': self.last(available_at=self.CUTOFF)}

    def lookahead_local(self, base):
        return {'reference': self.without_last(base), 'mutated': self.last(available_at=local(plus(self.CUTOFF), -4)),
                'probe': self.last(available_at=self.CUTOFF)}

    def revision(self, base):
        def revised(at):
            return {**base, 'rows': base['rows'][:8] + [self.row('y', '2024-04-30', 11, at, '2')]}
        return {'reference': {**base, 'rows': base['rows'][:8]}, 'mutated': revised(plus(self.CUTOFF)),
                'probe': revised(self.CUTOFF)}

    def pre_reference(self, base):
        return {'reference': self.without_last(base), 'mutated': self.last(published_at='2024-04-29T00:00:00Z')}

    def prefix(self, base):
        return {'reference': base, 'mutated': {**base, 'rows': base['rows'][:8]}}

    def overlap(self, base):
        # A training period that ends after the declared training window, already published at the cutoff.
        extra = [self.row(series, '2024-05-31', 5, '2024-06-10T00:00:00Z') for series in ('x', 'y')]
        return {'reference': base, 'mutated': dict(rows=base['rows'] + extra, periods=self.PERIODS + ('2024-05-31',))}


# Credit vintages -------------------------------------------------------------------------------------
# One training and one holdout loan with a three-month label. The view is the scoring population; withheld loans
# stay in the audit's own list of records.

class CreditVintages(Adapter):
    name, model, issue = 'Credit vintage admission', 'credit-vintage-population', '#1561'
    module = 'credit_vintage_admission'
    target = 'credit_vintage_admission.audit_credit_vintages'
    CUTOFF = '2025-07-01'
    not_applicable = {
        'lookahead_local': 'calendar dates only: no time of day or UTC offset',
        'corporate_action': 'loans: no corporate actions',
    }

    def loan(self, key, group, origin, default=None, healthy=None, features=None):
        return dict(facilityId=key, borrowerGroupId=group, originatedOn=origin, featuresAvailableOn=features or origin,
                    defaultEvidence=dict(defaultOn=default[0], availableOn=default[1]) if default else None,
                    nonDefaultEvidence=dict(confirmedThrough=healthy[0], availableOn=healthy[1]) if healthy else None)

    def base(self):
        return dict(trainingCutoff=self.CUTOFF, dataAsOf='2025-12-31', horizonMonths=3, holdoutBorrowerGroupIds=['held'],
                    facilities=[self.loan('T', 'train', '2025-01-31', healthy=('2025-04-30', '2025-05-02')),
                                self.loan('H', 'held', '2025-07-01', default=('2025-10-01', '2025-10-02')),
                                self.loan('Late', 'held', '2026-01-15', default=('2026-02-01', '2026-02-02'))])

    def run(self, config):
        from credit_vintage_admission import audit_credit_vintages
        return audit_credit_vintages(config)

    def view(self, output):
        return output['status'], output['admittedBorrowerGroups'], [
            (r['facilityId'], r['split'], r['label'], r['labelAvailableOn']) for r in output['records'] if r['status'] == 'observed']

    def training(self, base, *loans):
        return {**base, 'facilities': [*loans, *base['facilities'][1:]]}

    def control(self, base):
        return {'reference': self.training(base), 'mutated': base}

    def lookahead_1s(self, base):
        def confirmed(at):
            return self.training(base, self.loan('T', 'train', '2025-01-31', healthy=('2025-04-30', at)))
        return {'reference': self.training(base), 'mutated': confirmed(next_day(self.CUTOFF)), 'probe': confirmed(self.CUTOFF)}

    def revision(self, base):
        # The same loan again. Restated the day after origination it is withheld; stated at origination it is a duplicate.
        def restated(at):
            return self.training(base, base['facilities'][0], self.loan('T', 'train', '2025-01-31', features=at))
        return {'reference': base, 'mutated': restated('2025-02-01'), 'probe': restated('2025-01-31')}

    def pre_reference(self, base):
        return {'reference': self.training(base),
                'mutated': self.training(base, self.loan('T', 'train', '2025-01-31', healthy=('2025-04-30', '2025-04-29')))}

    def prefix(self, base):
        return {'reference': base, 'mutated': {**base, 'facilities': base['facilities'][:2]}}

    def survivorship(self, base):
        # The training borrower defaults after its label period. It stays in the sample with its original label.
        def fails(on, healthy=('2025-04-30', '2025-05-02')):
            return self.training(base, self.loan('T', 'train', '2025-01-31', default=(on, on), healthy=healthy))
        return {'reference': base, 'mutated': fails('2025-06-15'), 'probe': fails('2025-04-01', None)}

    def overlap(self, base):
        # The label period runs past the training cutoff, although a default inside it is already known.
        def young(origin):
            return self.training(base, base['facilities'][0], self.loan('Y', 'train', origin, default=('2025-05-20', '2025-05-21')))
        return {'reference': base, 'mutated': young('2025-05-01'), 'probe': young('2025-04-01')}


# Market replay windows -------------------------------------------------------------------------------
# One calibration window and two replay windows. The view is the first replay window's report.

class MarketReplayWindows(Adapter):
    name, model, issue = 'Market replay windows', 'market-replay-funding', '#1562'
    module = 'market_replay_funding'
    target = 'market_replay_funding.audit_replay_windows'
    not_applicable = {
        'lookahead_local': 'integer millisecond instants: a UTC offset cannot be written',
        'pre_reference': 'a window result carries no publication time to place before the window',
        'corporate_action': 'account values by window: no securities or corporate actions',
        'survivorship': 'one account: no entity universe',
    }

    def base(self):
        def window(key, start, end):
            return dict(windowId=key, startMs=start, endMs=end, openingMode='cash_only')

        def result(key, opening, closing):
            return dict(windowId=key, recordingReceiptId='r-' + key, openingPositionReceiptId=None,
                        openingEquityMinor=opening, closingEquityMinor=closing)
        return dict(plan=dict(studyId='leakage', calibration=[window('fit', 0, 10_000)],
                              replay=[window('first', 10_000, 20_000), window('second', 20_000, 30_000)]),
                    results=[result('first', '10000', '11000'), result('second', '11000', '9900')])

    def run(self, request):
        from market_replay_funding import audit_replay_windows, schedule_digest
        return audit_replay_windows(request['plan'], schedule_digest(request['plan']), request['results'])

    def view(self, output):
        return output['windows'][0]

    def control(self, base):
        return {'reference': {**base, 'results': base['results'][1:]}, 'mutated': base}

    def lookahead_1s(self, base):
        late = deepcopy(base)
        late['plan']['calibration'][0]['endMs'] += 1000   # calibration reads the first second of the replay
        return {'reference': base, 'mutated': late}

    def revision(self, base):
        return {'reference': base, 'mutated': {**base, 'results': base['results'] + [
            {**base['results'][0], 'closingEquityMinor': '12000'}]}}

    def prefix(self, base):
        return {'reference': base, 'mutated': {**base, 'results': base['results'][:1]}}

    def overlap(self, base):
        shared = deepcopy(base)
        shared['plan']['replay'][1]['startMs'] -= 1000
        return {'reference': base, 'mutated': shared}


# Option frames ---------------------------------------------------------------------------------------
# One calibration frame (2025) and two holdout frames (2026, 2027). The view is the first two frames' reports.

class OptionFrames(Adapter):
    name, model, issue = 'Option replay frames', 'options-replay-qualification', '#1562'
    module = 'options_replay_qualification'
    target = 'options_replay_qualification.qualify_options_replay'
    not_applicable = {
        'lookahead_local': 'integer millisecond instants: a UTC offset cannot be written',
        'revision': 'a frame carries no publication time, so a later vintage of it cannot be expressed',
        'corporate_action': 'options on one synthetic index forward: no corporate actions',
        'survivorship': 'one underlying: no entity universe',
    }

    def frame(self, split, year, bid='5', seconds=0):
        at = datetime(year, 1, 1, tzinfo=timezone.utc)
        quote = dict(id='c', sourceId='synthetic-book', contractType='european_forward_option', expiryDate=f'{year + 1}-01-01',
                     yearFraction='1', strike='100', optionType='call', forward='100', discountFactor='0.95', bid=bid, ask='6')
        return dict(split=split, timestampMs=int(at.timestamp() + seconds) * 1000, economicTermsId='cash-settled',
                    displayedContracts={'c': {'bid': 1, 'ask': 1}}, quoteInput=dict(
                        underlyingId='SYN-INDEX', currency='USD', minorDigits=2, valuationDate=at.date().isoformat(),
                        pricingConvention='european_black76_forward', volatilityUnit='annualized_decimal', dayCount='ACT/365F',
                        solver=dict(maxVolatility='5', priceTolerance='0.00000001', volatilityTolerance='0.00000001',
                                    minimumVega='0.00001', maxIterations=100, parityTolerance='0.00000001'),
                        quotes=[quote], requestedAssurance='none'))

    def base(self):
        return [self.frame('calibration', 2025), self.frame('holdout', 2026), self.frame('holdout', 2027)]

    def run(self, frames):
        from options_replay_qualification import qualify_options_replay
        return qualify_options_replay(frames)

    def view(self, output):
        return output['frames'][:2]

    def control(self, base):
        return {'reference': base, 'mutated': [self.frame('calibration', 2025, '4'), *base[1:]]}

    def lookahead_1s(self, base):
        return {'reference': base, 'mutated': [self.frame('calibration', 2026, seconds=1), *base[1:]]}

    def pre_reference(self, base):
        early = deepcopy(base)
        early[1]['timestampMs'] -= 1000   # received on 31 December for the 1 January valuation date
        return {'reference': base, 'mutated': early}

    def prefix(self, base):
        return {'reference': base, 'mutated': base[:2]}

    def overlap(self, base):
        # The same market instant in both the calibration and the holdout sample.
        return {'reference': base, 'mutated': [base[0], self.frame('calibration', 2026), *base[1:]]}


# Funded paper replay ---------------------------------------------------------------------------------
# Four time buckets: 3 shares sold in the first, 3 bought in the third; sales settle one bucket later. The view is
# the cash check of the first two buckets. "One second after" is the next bucket.

class FundedPaper(Adapter):
    name, model, issue = 'Funded paper replay', 'paper-funded-replay', '#1562'
    module = 'paper_funded_replay'
    target = 'paper_funded_replay.replay_funded_paper'
    not_applicable = {
        'lookahead_local': 'time buckets carry no time of day or UTC offset',
        'revision': 'one book per bucket and no vintage field: a later vintage cannot be expressed',
        'pre_reference': 'book rows carry no publication time to place before their bucket',
        'corporate_action': 'one intraday session: no corporate actions',
        'survivorship': 'the proposal names its assets: no entity universe',
        'overlap': 'no labels, folds or holding horizon',
    }

    def base(self, buy_bucket=2, sale_bid='98'):
        def order(side, bucket, bid):
            schedule = [0] * 4
            schedule[bucket] = 3
            return dict(order=dict(side=side, quantity=3, arrivalPriceMinor='100', currency='USD', minorDigits=2),
                        book=[dict(marketVolume=20, quote=dict(bidMinor=bid, askMinor='102', bidShares=10, askShares=10))] * 4,
                        schedule=schedule, forecastVolumes=[1] * 4, latencyBuckets=[0], bucketDurationMs=250,
                        participationCap='0.5', feeBps='100', completionPenaltyBps='500', terminalReferenceMinor='98',
                        position=dict(openingShares=5 if side == 'sell' else 0, minimumShares=0, maximumShares=10),
                        requestedAssurance='none')
        return dict(proposalId='leakage', authorId='planner', currency='USD', minorDigits=2, openingSettledCashMinor='100',
                    reserveMinor='50', maxGrossTurnoverMinor='1000', restrictedAssetIds=[], settlementLagBuckets=1,
                    orders=[dict(assetId='sale', bookReplay=order('sell', 0, sale_bid)),
                            dict(assetId='purchase', bookReplay=order('buy', buy_bucket, '98'))])

    def run(self, proposal):
        from paper_funded_replay import proposal_digest, replay_funded_paper
        result = replay_funded_paper(proposal, dict(reviewerId='independent', proposalSha256=proposal_digest(proposal),
                                                    decision='approve_paper'))
        if result['status'] != 'funded_paper_readback':
            raise Refused(result['reason'])
        return result

    def view(self, output):
        return output['cashChecks'][:2]

    def control(self, base):
        return {'reference': base, 'mutated': self.base(sale_bid='97')}

    def lookahead_1s(self, base):
        # Buying with money from a sale that settles only in the next bucket.
        return {'reference': base, 'mutated': self.base(buy_bucket=0), 'probe': self.base(buy_bucket=1)}

    def prefix(self, base):
        return {'reference': base, 'mutated': {**base, 'orders': base['orders'][:1]}}


# Paper portfolio -------------------------------------------------------------------------------------
# One stock, valued on 2, 3 and 4 February. The view is the first two valuations; every date uses its own cutoff.

class PaperPortfolio(Adapter):
    name, model, issue = 'Paper portfolio valuations', 'paper-portfolio', '#1545'
    module = 'paper_portfolio'
    target = 'paper_portfolio.read_portfolio'
    DATES = ('2026-02-02', '2026-02-03', '2026-02-04')
    not_applicable = {
        'lookahead_local': 'calendar dates only: no time of day or UTC offset',
        'overlap': 'no labels or folds: each period starts where the last one ended',
    }

    def event(self, key, kind, sequence, on=DATES[1], known=None, **rest):
        return dict(id=key, kind=kind, effectiveOn=on, availableOn=known or on, sequence=sequence, **rest)

    def trade(self, key, sequence, side, quantity, price, **when):
        return self.event(key, 'trade', sequence, assetId='ABC', side=side, quantity=str(quantity), unitPriceMinor=str(price),
                          considerationMinor=str(quantity * price), feeMinor='0', settlesOn='2026-02-06', settlement=None, **when)

    def deposit(self, amount, **when):
        return self.event(f'deposit-{amount}', 'flow', 1, currency='USD', amountMinor=str(amount), **when)

    def base(self):
        def mark(day, price):
            return dict(assetId='ABC', unitPriceMinor=price, shareBasisId='abc-0', observedOn=day, availableOn=day)

        return dict(
            id='leakage', groups={'ABC': 'us'}, issuers={'ABC': 'abc-inc'}, statement=None, confidencePpm=500_000,
            stress=[dict(id='fall', modelVersion='shock-1', changePpm={'ABC': -100_000})],
            ledger=dict(reportingCurrency='USD', currencies=[dict(currency='USD', minorDigits=2)], maxMarkAgeDays=0, maxRateAgeDays=0,
                        assets=[dict(assetId='ABC', currency='USD', openingShareBasisId='abc-0')], openingDate=self.DATES[0],
                        eventsCompleteThrough=self.DATES[2], openingHoldings=[dict(assetId='ABC', shares='10')],
                        openingCash=[dict(currency='USD', amountMinor='100000')],
                        events=[self.trade('buy', 2, 'buy', 5, 10900), self.trade('later', 3, 'sell', 2, 11500, on=self.DATES[2])]),
            valuations=[dict(date=day, snapshotId='v-' + day, marks=[mark(day, price)], rates=[])
                        for day, price in zip(self.DATES, ('10000', '11000', '11500'))],
            benchmark=[],
            mandate=dict(id='m', version='1', limits=dict(maxIssuerPpm=1_000_000, maxDrawdownPpm=0, maxShortfallPpm=0,
                                                         maxStressLossPpm=0)))

    def run(self, config):
        from paper_portfolio import read_portfolio
        return read_portfolio(config)

    def view(self, output):
        return output['valuations'][:2]

    def adding(self, base, *events):
        out = deepcopy(base)
        out['ledger']['events'] += events
        return out

    def control(self, base):
        without = deepcopy(base)
        del without['ledger']['events'][0]
        return {'reference': without, 'mutated': base}

    def lookahead_1s(self, base):
        # Effective on 3 February, learned one day later.
        return {'reference': base, 'mutated': self.adding(base, self.deposit(700, known=self.DATES[2])),
                'probe': self.adding(base, self.deposit(700))}

    def revision(self, base):
        revised = deepcopy(base)
        old = revised['valuations'][1]['marks'][0]
        revised['valuations'][1]['marks'].append({**old, 'unitPriceMinor': '12000', 'availableOn': self.DATES[2]})
        return {'reference': base, 'mutated': revised}

    def pre_reference(self, base):
        early = deepcopy(base)
        early['valuations'][1]['marks'][0]['availableOn'] = self.DATES[0]
        return {'reference': base, 'mutated': early}

    def corporate_action(self, base):
        def split(known):
            return self.adding(base, self.event('split', 'split', 1, known=known, assetId='ABC', newShares=2, oldShares=1,
                                                outputShareBasisId='abc-0b'))
        return {'reference': base, 'mutated': split(self.DATES[2]), 'probe': split(self.DATES[1])}

    def prefix(self, base):
        early = deepcopy(base)
        del early['ledger']['events'][1], early['valuations'][2]
        return {'reference': base, 'mutated': early}

    def survivorship(self, base):
        # The holding is sold out on 4 February, or already on 3 February.
        def sold(on, sequence):
            out = deepcopy(base)
            out['ledger']['events'][1] = self.trade('exit', sequence, 'sell', 15, 11500, on=on)
            return out
        return {'reference': base, 'mutated': sold(self.DATES[2], 3), 'probe': sold(self.DATES[1], 3)}


# ---------------------------------------------------------------------------------------- conformance table
#
# Rows in the order of #1237 ("Order of entry points"). Each cell is (CURRENT, REQUIRED) or, where they
# differ, (CURRENT, REQUIRED, owning open model issue): recorded, not accepted. "refused:<code>" and "ignored"
# both satisfy refuse_or_ignore. not_applicable cells carry the adapter's reason (see not_applicable above).

U, I, NA, ROI = 'used', 'ignored', (NOT_APPLICABLE, NOT_APPLICABLE), REFUSE_OR_IGNORE
CONTROL, PREFIX = (U, 'used'), (I, 'ignored')


def r(code):
    return ('refused:' + code, ROI)


IGN = (I, ROI)

TABLE = {
    'GF-M01 direct nowcast': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('INVALID_TIMESTAMP'), 'revision': IGN,
        # The issue's reproduction: a March value stamped 14 February is used (the factor bridge refuses it).
        'pre_reference': (U, ROI, '#1244'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M01 release calendar': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('INVALID_TIMESTAMP'), 'revision': IGN,
        'pre_reference': (U, ROI, '#1244'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M01 factor bridge': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('INVALID_TIMESTAMP'), 'revision': IGN,
        'pre_reference': r('REFERENCE_AFTER_PUBLICATION_MONTH'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M68 point-in-time replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('A_complete_UTC_availability_timestamp_is_required'),
        'revision': IGN, 'pre_reference': r('Source_observation_dated_after_publication'), 'corporate_action': IGN,
        'prefix': PREFIX, 'survivorship': IGN,
        # momentum_walk_forward flags outcomeOverlapsNextRebalance but still scores the overlapping label.
        'overlap': (U, ROI, '#180')},
    'GF-M67 ranking walk-forward': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': IGN,
        'pre_reference': r('PUBLISHED_BEFORE_PERIOD_END'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': IGN,
        'overlap': r('invalid_or_overlapping_window_2027_03')},
    'GF-M04 ECB vintages': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('Expected_an_ECB_UTC_validity_timestamp'),
        'revision': IGN, 'pre_reference': r('Invalid_ECB_observation_validity_range'), 'corporate_action': NA,
        'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M05 source vintage': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('INVALID_TIMESTAMP'), 'revision': IGN,
        'pre_reference': r('CUSTOMS_BEFORE_ARRIVAL'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA,
        'overlap': NA},
    'GF-M63 calendar rule replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('UTC_availability_timestamp_required'),
        # A quote for the entry date received after the decision replaces the available one in the book.
        'revision': (U, ROI, '#175'),
        # A quote stamped as available the day before its own trading date is accepted.
        'pre_reference': (U, ROI, '#175'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M63 point-in-time replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('UTC_availability_timestamp_required'),
        'revision': IGN, 'pre_reference': r('quote_available_before_its_trading_date'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M54 purged replay': {
        'control': CONTROL, 'lookahead_1s': r('source_not_available'), 'lookahead_local': NA, 'revision': NA,
        'pre_reference': r('invalid_source_clock'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA,
        'overlap': IGN},
    'GF-M52 nested replay': {
        'control': CONTROL, 'lookahead_1s': r('unavailable_source_at_cutoff'), 'lookahead_local': r('source_clock_or_order'),
        'revision': r('source_clock_or_order'), 'pre_reference': r('source_clock_or_order'), 'corporate_action': NA,
        'prefix': PREFIX, 'survivorship': IGN, 'overlap': NA},
    'GF-M53 event replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('source_clock'), 'revision': r('source_order'),
        'pre_reference': r('source_clock'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M55 release replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('UTC_timestamp_required'), 'revision': IGN,
        # A first release published before its own reference month is used (owner decision on forward-looking
        # indicators pending, see #1237).
        'pre_reference': (U, ROI, '#167'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': r('return_horizon_mismatch')},
    'GF-M51 trend experiment': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': NA, 'pre_reference': NA,
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M02 portfolio experiment': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': NA, 'pre_reference': NA,
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M61 merger availability': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': IGN,
        'pre_reference': r('QUOTE_AFTER_CUTOFF'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': IGN,
        'overlap': IGN},
    'GF-M01 named replay baseline': {
        'control': CONTROL, 'lookahead_1s': IGN,
        # Timestamps are compared as text, so local wall time with an offset passes as earlier than it is.
        'lookahead_local': (U, ROI, '#1244'), 'revision': IGN,
        # A quarter's value published before the quarter ends is used, as in the direct nowcast.
        'pre_reference': (U, ROI, '#1244'),
        'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M04 curve inputs': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('Expected_an_ECB_UTC_validity_timestamp'),
        'revision': IGN, 'pre_reference': r('Invalid_ECB_observation_validity_range'), 'corporate_action': NA,
        'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'GF-M09 vendor incident replay': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': IGN,
        'pre_reference': r('REPORTED_BEFORE_OCCURRED'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA,
        'overlap': IGN},
    'INT-08 as-of regression': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': r('publication_and_availability_must_be_UTC'),
        'revision': IGN, 'pre_reference': r('invalid_visible_vintage'), 'corporate_action': NA, 'prefix': PREFIX,
        'survivorship': NA, 'overlap': r('periods_must_be_unique_sorted_and_within_the_completed_training_window')},
    'Credit vintage admission': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': IGN,
        'pre_reference': r('LABEL_DATE_ORDER'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': IGN,
        'overlap': IGN},
    'Market replay windows': {
        'control': CONTROL, 'lookahead_1s': r('REPLAY_CALIBRATION_LEAKAGE'), 'lookahead_local': NA,
        'revision': r('REPLAY_OBSERVATION_CONFLICT'), 'pre_reference': NA, 'corporate_action': NA, 'prefix': PREFIX,
        'survivorship': NA, 'overlap': r('REPLAY_SCHEDULE_DUPLICATED_OR_OVERLAPPING')},
    'Option replay frames': {
        'control': CONTROL, 'lookahead_1s': r('OPTION_REPLAY_CHRONOLOGY'), 'lookahead_local': NA, 'revision': NA,
        'pre_reference': r('OPTION_REPLAY_CLOCK'), 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA,
        'overlap': r('PARITY_FRAME_CROSSES_SPLIT')},
    'Funded paper replay': {
        'control': CONTROL, 'lookahead_1s': r('UNSETTLED_FUNDING_SHORTFALL'), 'lookahead_local': NA, 'revision': NA,
        'pre_reference': NA, 'corporate_action': NA, 'prefix': PREFIX, 'survivorship': NA, 'overlap': NA},
    'Paper portfolio valuations': {
        'control': CONTROL, 'lookahead_1s': IGN, 'lookahead_local': NA, 'revision': r('DUPLICATE_ROW'),
        'pre_reference': r('PUBLICATION_ORDER'), 'corporate_action': IGN, 'prefix': PREFIX, 'survivorship': IGN,
        'overlap': NA},
}

# Each adapter's ``issue`` is its model's open issue (GF-M01: #1244); a mismatched cell must link exactly it.
ADAPTERS = (GFM01Direct, GFM01Calendar, GFM01Factor, GFM68, GFM67, GFM04, GFM05, GFM63, GFM63PointInTime, GFM54, GFM52, GFM53,
            GFM55, GFM51, GFM02, GFM61, GFM01NamedReplay, GFM04CurveInputs, GFM09, Int08Regression, CreditVintages,
            MarketReplayWindows, OptionFrames, FundedPaper, PaperPortfolio)


def observe_all():
    observed = {}
    for cls in ADAPTERS:
        adapter = cls()
        observed[adapter.name] = (adapter, {case: adapter.decide(case) for case in CASES})
    return observed


class LeakageConformanceTableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.observed = observe_all()

    def test_one_row_per_entry_point_and_one_column_per_case(self):
        self.assertEqual(list(TABLE), [cls.name for cls in ADAPTERS])
        for entry, row in TABLE.items():
            self.assertEqual(tuple(row), CASES, entry)
            for case, cell in row.items():
                self.assertIn(len(cell), (2, 3), f'{entry} / {case}')

    def test_current_decisions_match_the_table(self):
        for entry, (adapter, decisions) in self.observed.items():
            for case, (decision, reason, _) in decisions.items():
                with self.subTest(entry=entry, case=case):
                    self.assertEqual(
                        decision, TABLE[entry][case][0],
                        f'{entry} / {FAMILY[case]} ({case}): current decision changed from {TABLE[entry][case][0]!r} to '
                        f'{decision!r}; update the conformance table in the same change' + (f' ({reason})' if reason else ''))
                    if decision == NOT_APPLICABLE:
                        self.assertIn(case, adapter.not_applicable, f'{entry} / {case}: state why the family does not apply')

    def test_required_decisions_and_recorded_not_accepted_cells(self):
        for entry, row in TABLE.items():
            owner = next(cls.issue for cls in ADAPTERS if cls.name == entry)
            for case, (current, required, *issue) in row.items():
                with self.subTest(entry=entry, case=case):
                    if current == NOT_APPLICABLE:
                        self.assertEqual((required, issue), (NOT_APPLICABLE, []))
                        self.assertNotIn(case, ('control', 'prefix'), 'every entry point needs a control and prefix check')
                        continue
                    self.assertEqual(required, REQUIRED[case])
                    if compatible(current, required):
                        self.assertEqual(issue, [], f'{entry} / {case}: an accepted cell names no issue')
                    else:
                        # Recorded, not accepted: today's behaviour is pinned and the owning model issue is named.
                        self.assertEqual(issue, [owner], f'{entry} / {FAMILY[case]} ({case}) is not accepted')

    def test_recorded_not_accepted_inventory(self):
        # Hand-listed so that a new gap, or a closed one, is a visible change of this list.
        gaps = sorted((entry, case, cell[2]) for entry, row in TABLE.items() for case, cell in row.items() if len(cell) == 3)
        self.assertEqual(gaps, sorted([
            ('GF-M01 direct nowcast', 'pre_reference', '#1244'),
            ('GF-M01 release calendar', 'pre_reference', '#1244'),
            ('GF-M68 point-in-time replay', 'overlap', '#180'),
            ('GF-M63 calendar rule replay', 'revision', '#175'),
            ('GF-M63 calendar rule replay', 'pre_reference', '#175'),
            ('GF-M55 release replay', 'pre_reference', '#167'),
            ('GF-M01 named replay baseline', 'lookahead_local', '#1244'),
            ('GF-M01 named replay baseline', 'pre_reference', '#1244'),
        ]))

    def test_every_entry_point_uses_the_valid_control_row(self):
        for entry, (_, decisions) in self.observed.items():
            with self.subTest(entry=entry):
                self.assertEqual(decisions['control'][0], 'used',
                                 f'{entry}: the valid control row must be used, so nothing passes by refusing everything')

    def test_ignored_cells_with_a_probe_are_not_vacuous(self):
        probed = 0
        for entry, (_, decisions) in self.observed.items():
            for case, (decision, _, probe) in decisions.items():
                if probe is not None:
                    probed += 1
                    with self.subTest(entry=entry, case=case):
                        self.assertEqual(probe, 'used', f'{entry} / {FAMILY[case]} ({case}): the leaking row made '
                                                        'available in time must change the output')
        self.assertEqual(probed, 56)  # 9 GF-M01, 4 M68, 3 each M67 M04 M05 M55 M61, 2 each M63 (both entries) M53, 1 each M51 M02
        # then 4 credit, 3 each named M01, M04 inputs, M09, INT-08 and paper portfolio, 1 funded paper


class FxQuoteSnapshotCutoffTests(unittest.TestCase):
    def test_rejects_future_quote_sizes_and_accepts_the_same_quote_at_the_cutoff(self):
        from fx_triangular_paper_replay import build_input, load_protocol
        from gefi_quant.fx_triangular import fx_triangular

        protocol = load_protocol()
        base = build_input(protocol, next(case for case in protocol['cases'] if case['id'] == 'fresh-control'))
        path = protocol['targetPath']

        def funded_start(config):
            cycle = next(row for row in fx_triangular(config)['cycles'] if row['path'] == path)
            return F(**{key: int(value) for key, value in cycle['executedStartNotional']['exact'].items()})

        self.assertEqual(funded_start(base), 1000)
        constrained = deepcopy(base)
        quote = next(q for q in constrained['quotes'] if q['id'] == 'eurusd')
        cutoff = constrained['asOfTimestampMs']
        # Buying EUR at the 1.25 USD ask with exactly one EUR of capacity funds at most 1.25 USD.
        quote.update(timestampMs=cutoff, askSize='1')
        self.assertEqual(funded_start(constrained), F(5, 4))

        # This API takes a complete quote snapshot, not a mixed-vintage tape. A future row refuses the snapshot.
        for offset in (1, 1000):
            with self.subTest(milliseconds_after_cutoff=offset):
                quote['timestampMs'] = cutoff + offset
                with self.assertRaises(NumericalError) as caught:
                    funded_start(constrained)
                self.assertEqual(caught.exception.code, 'QUOTE_AFTER_AS_OF')
                self.assertEqual(caught.exception.field, 'quotes.timestampMs')
        self.assertEqual(funded_start(base), 1000)


# --------------------------------------------------------------------------------------------- discovery rule
#
# Reviewed rule (#1237): a non-test module directly under platform/evaluation/ whose name contains one of
# NAME_PARTS, or that imports a *_replay or *vintage* module. A match with neither a table row nor a
# NOT_TIME_DEPENDENT entry produces a named notice. Informational during the 30-PR pilot: it fails only when
# GEFI_LEAKAGE_DISCOVERY_ENFORCE=1 (owner decision).

NAME_PARTS = ('replay', 'walk_forward', 'vintage', 'point_in_time', 'availability', 'purged')
# Explicit "not time-dependent" entries: module -> reviewed reason.
NOT_TIME_DEPENDENT = {
    'fx_triangular_paper_replay': 'one complete quote snapshot at one cutoff, no tape to filter; FxQuoteSnapshotCutoffTests '
                                  'checks that a quote after the cutoff is refused',
    'irrbb_fixed_floating_replay': 'recomputes cash flows from one supplied curve and contract set: no observation dates',
    'record_irrbb_fixed_floating_replay': 'runs and records irrbb_fixed_floating_replay on its retained fixture: no other input',
    'portable_reference_replay': 'compares two runs of the same retained inputs for floating-point differences: no dated input',
}
ENFORCE = 'GEFI_LEAKAGE_DISCOVERY_ENFORCE'


def discovery_matches(directory):
    import ast
    matches = {}
    for path in sorted(Path(directory).glob('*.py')):
        stem = path.stem
        if stem.startswith('test_'):
            continue
        reasons = ['name'] if any(part in stem for part in NAME_PARTS) else []
        try:
            tree = ast.parse(path.read_text(encoding='utf-8'))
        except (SyntaxError, UnicodeDecodeError):
            tree = ast.Module(body=[], type_ignores=[])
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported |= {alias.name.rsplit('.', 1)[-1] for alias in node.names}
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module.rsplit('.', 1)[-1])
        hits = sorted(name for name in imported if name != stem and (name.endswith('_replay') or 'vintage' in name))
        if hits:
            reasons.append('imports ' + ', '.join(hits))
        if reasons:
            matches[stem] = reasons
    return matches


def unlisted(matches):
    covered = {cls.module for cls in ADAPTERS if cls.module} | set(NOT_TIME_DEPENDENT)
    return {stem: why for stem, why in matches.items() if stem not in covered}


def notice(missing):
    return [f'NOTICE leakage-discovery (#1237): {stem} matches the time-dependence rule ({"; ".join(why)}) but has no '
            f'conformance-table row or not-time-dependent entry' for stem, why in sorted(missing.items())]


class LeakageDiscoveryRuleTests(unittest.TestCase):
    def test_discovery_rule_reports_unlisted_modules(self):
        missing = unlisted(discovery_matches(EVALUATION))
        for line in notice(missing):
            print(line, file=sys.stderr)
        if os.environ.get(ENFORCE) == '1':
            self.assertEqual(missing, {}, '\n'.join(notice(missing)))
        # Every table row's module still exists and still matches the rule, or is a listed non-matching row.
        matches = discovery_matches(EVALUATION)
        listed_outside_rule = {cls.module for cls in ADAPTERS if cls.module and cls.module not in matches}
        self.assertEqual(listed_outside_rule, {'gfm02_portfolio_experiment', 'gfm51_trend_experiment'})
        for cls in ADAPTERS:
            if cls.module:
                self.assertTrue((EVALUATION / f'{cls.module}.py').exists(), cls.module)
        # A reviewed exception names a module that the rule still matches and that has no row.
        self.assertLessEqual(set(NOT_TIME_DEPENDENT), set(matches))
        self.assertFalse(set(NOT_TIME_DEPENDENT) & {cls.module for cls in ADAPTERS})

    def test_scratch_replay_module_without_a_row_is_named(self):
        import tempfile
        with tempfile.TemporaryDirectory() as scratch:
            (Path(scratch) / 'gfm99_test_replay.py').write_text('"""scratch"""\n')
            (Path(scratch) / 'gfm99_reader.py').write_text('import gfm99_test_replay\n')
            (Path(scratch) / 'unrelated.py').write_text('import json\n')
            (Path(scratch) / 'test_gfm99_test_replay.py').write_text('import gfm99_test_replay\n')
            missing = unlisted(discovery_matches(scratch))
        self.assertEqual(missing, {'gfm99_reader': ['imports gfm99_test_replay'], 'gfm99_test_replay': ['name']})
        self.assertIn('gfm99_test_replay matches the time-dependence rule (name)', notice(missing)[1])


if __name__ == '__main__':
    unittest.main()
