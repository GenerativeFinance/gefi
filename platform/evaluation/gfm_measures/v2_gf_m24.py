"""GF-M24 measures of version 1.1.0 (protocol gfm_protocols/v2.GF-M24.json).

The earned share is added up here from the dates, and the payouts are calculated again from the proceeds of the LBO.
"""
import copy
from fractions import Fraction as F
from itertools import permutations

from gefi_quant.cash import NumericalError
from gefi_quant.mbo import mbo
import gfm_experiments as gfm
from gfm_experiments import cases_of, metric, rational

WHOLE = 1_000_000
ONLY_NEW = ('modelVersion', 'vestingAsOfDate', 'vestingSchedule')


def exit_day(data):
    deal = data['transaction']
    return deal['debt']['periods'][deal['exitPeriodCount'] - 1]['endExclusive']


def earned(data):
    return sum(row['awardPpm'] for row in data['vestingSchedule'] if row['vestDate'] <= exit_day(data))


def schedule_is_right(data, out):
    rows = [{**row, 'vestedAtExit': row['vestDate'] <= exit_day(data)} for row in sorted(data['vestingSchedule'], key=lambda row: row['vestDate'])]
    return (out['vestedPpm'], out['vestingAsOfDate'], out['vestingSchedule']) == (earned(data), exit_day(data), rows)


def payouts_are_right(data, out):
    proceeds = int(out['lbo']['equityProceedsMinor'])
    sponsor, managers = int(data['sponsorCashMinor']), int(data['managementCashMinor']) + int(data['managementRolloverMinor'])
    bonus = F(max(0, proceeds - int(data['incentiveHurdleMinor']))) * F(data['incentivePoolPpm'], WHOLE) * F(earned(data), WHOLE)
    rest = proceeds - bonus
    exact = {'sponsor': rest * F(sponsor, sponsor + managers), 'managementCommon': rest * F(managers, sponsor + managers), 'managementIncentive': bonus}
    posted = {name: int(value) for name, value in out['stakeholderPayouts'].items()}
    return ({name: rational(value) for name, value in out['exactPayoutsMinor'].items()} == exact and posted.keys() == exact.keys()
            and sum(posted.values()) == proceeds and all(abs(posted[name] - exact[name]) < 1 for name in exact))


def same_as_before(data, out):
    old = {**copy.deepcopy(data), 'vestedPpm': earned(data)}
    del old['vestingSchedule']
    try:
        before = mbo(old)
    except NumericalError:
        return False
    return {k: v for k, v in out.items() if k not in ONLY_NEW} == {k: v for k, v in before.items() if k != 'modelVersion'}


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    points = [(case['input'], observed[case['id']]) for case in spec['cases']]
    base = cases_of(spec, {'half-vested-incentive'})['half-vested-incentive']

    def execute(data):
        out = run(data)
        points.append((data, out))
        return out

    def with_share(data):
        """The grid of v1 gives an earned share. Here it is awarded before the exit, and the rest after it."""
        data = copy.deepcopy(data)
        share = data.pop('vestedPpm')
        data['vestingSchedule'] = [{'vestDate': day, 'awardPpm': part} for day, part in (('2026-12-31', share), ('2027-06-30', WHOLE - share)) if part]
        return execute(data)

    dates, more = grid['vestingDates'], {}
    for first, second in permutations(dates['dates'], 2):
        for part in dates['firstAwardPpm']:
            more[f'grid-point-{len(more)}'] = {**copy.deepcopy(base), 'vestingSchedule': [{'vestDate': first, 'awardPpm': part}, {'vestDate': second, 'awardPpm': WHOLE - part}]}
    # The criteria of v1 hold for the new grid points too, so its code gets them as further cases.
    further = {**spec, 'cases': [*spec['cases'], *({'id': name, 'input': data} for name, data in more.items())]}
    kept = gfm.gf_m24(protocol, further, with_share, {**observed, **{name: execute(data) for name, data in more.items()}})
    answered = [(data, out) for data, out in points if 'vestedPpm' in out]
    computed = [(data, out) for data, out in answered if out['computationStatus'] == 'computed']
    return [*kept,
            metric('vesting-recompute-mismatch-count', sum(not schedule_is_right(*point) for point in answered), 'executions', len(answered)),
            metric('payout-recompute-mismatch-count', sum(not payouts_are_right(*point) for point in computed), 'executions', len(computed)),
            metric('earlier-version-difference-count', sum(not same_as_before(*point) for point in answered), 'executions', len(answered)),
            metric('earned-share-levels', len({out['vestedPpm'] for _, out in computed}), 'levels', len(computed))]
