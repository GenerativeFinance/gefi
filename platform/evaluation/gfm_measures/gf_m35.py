"""GF-M35 (#148): sale proceeds shared between share classes, against an exact recomputation by another route.

The engine tries every combination of conversion choices. Here v is the value of one common share. What all classes claim
together at v is a nondecreasing piecewise-linear function, so the v at which they claim exactly the proceeds is found
between its breakpoints, and each choice follows from v. No engine module is imported.
"""
import copy
from fractions import Fraction as F

from gfm_experiments import cases_of, metric, unavailable


def exact(value):
    return F(int(value['numerator']), int(value['denominator']))


def half_even(value):
    whole, rest = divmod(value.numerator, value.denominator)
    twice = 2 * rest
    return whole + (twice > value.denominator or (twice == value.denominator and whole % 2 == 1))


def terms(config):
    rows = []
    for c in config['classes']:
        claim = F(int(c['investedMinor']) * c['preferenceMultiplePpm'], 1_000_000)
        multiple = c['participationCapMultiplePpm']
        cap = None if multiple is None else F(int(c['investedMinor']) * multiple, 1_000_000)
        rows.append({'id': c['id'], 'shares': int(c['asConvertedShares']), 'rank': c['seniority'], 'common': c['kind'] == 'common',
                     'joins': c['kind'] == 'participating', 'may': c['conversionRight'] == 'elect_common',
                     'claim': half_even(claim), 'cap': None if cap is None else half_even(cap),
                     'whole': claim.denominator == 1 and (cap is None or cap.denominator == 1)})
    return rows


def stays(row, v):
    """What a preferred class takes when it keeps its preference and one common share is worth v."""
    taken = row['claim'] + (row['shares'] * v if row['joins'] else 0)
    return taken if row['cap'] is None else min(taken, row['cap'])


def takes(row, v):
    if row['common']:
        return row['shares'] * v
    return max(stays(row, v), row['shares'] * v) if row['may'] else stays(row, v)


def solve(config):
    """{class id: (exact payout, election)}"""
    proceeds, rows = F(int(config['proceedsMinor'])), terms(config)
    names = {True: 'common', False: 'preference'}
    if proceeds <= sum(r['claim'] for r in rows):
        paid, left = {}, proceeds
        for rank in sorted({r['rank'] for r in rows}):
            tier = [r for r in rows if r['rank'] == rank]
            claims = sum(r['claim'] for r in tier)
            given = min(left, claims)
            for r in tier:
                paid[r['id']] = F(given) * r['claim'] / claims if claims else F(0)
            left -= given
        return {r['id']: (paid[r['id']], names[r['common']]) for r in rows}
    points = {F(0)}
    for r in rows:
        if not r['common']:
            limit = r['cap'] if r['joins'] else r['claim']
            if limit is not None:
                points |= {F(limit, r['shares']), F(limit - r['claim'], r['shares'])}

    def excess(v):
        return sum(takes(r, v) for r in rows) - proceeds

    points = sorted(points)
    low = max(p for p in points if excess(p) <= 0)
    high = next((p for p in points if p > low), low + 1)
    v = low - excess(low) * (high - low) / (excess(high) - excess(low))
    return {r['id']: (takes(r, v), 'common' if r['common'] else
                      'converted_common' if r['may'] and r['shares'] * v > stays(r, v) else 'preference') for r in rows}


def whole_units(payouts, total):
    """Largest remainder: every payout rounded down, then one unit each to the largest remainders, ties by id."""
    down = {key: value.numerator // value.denominator for key, value in payouts.items()}
    ranked = sorted((down[key] - value, key) for key, value in payouts.items())
    raised = {key for _, key in ranked[:total - sum(down.values())]}
    return {key: down[key] + (key in raised) for key in payouts}


def scaled(config, k):
    return {**config, 'proceedsMinor': str(int(config['proceedsMinor']) * k),
            'classes': [{**c, 'investedMinor': str(int(c['investedMinor']) * k)} for c in config['classes']]}


def view(out, k=1):
    """Exact payout over k and election per class."""
    if 'errorCode' in out:
        return out['errorCode']
    return {c['classId']: (exact(c['payoutExactMinor']) / k, c['election']) for c in out['classes']}


def refusal_input(base, row):
    data = {**copy.deepcopy(base), **copy.deepcopy(row.get('change', {}))}
    if 'class' in row:
        data['classes'] = [{**c, **row['class']['set']} if c['id'] == row['class']['id'] else c for c in data['classes']]
    return data


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {grid['base']})[grid['base']]
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]

    def execute(data):
        out = run(data)
        executions.append((data, out))
        return out

    ladders = []
    for structure in grid['structures']:
        inputs = [{**base, 'proceedsMinor': amount, 'classes': copy.deepcopy(structure['classes'])} for amount in structure['proceedsMinor']]
        ladders.append([(data, execute(data)) for data in inputs])
    points = [pair for ladder in ladders for pair in ladder]
    order = sum(view(execute({**data, 'classes': data['classes'][::-1]})) != view(out) for data, out in points)
    whole = [(data, out) for data, out in points if all(r['whole'] for r in terms(data))]
    homogeneity = sum(view(execute(scaled(data, int(k))), int(k)) != view(out) for data, out in whole for k in grid['moneyScales'])
    refusals = sum(run(refusal_input(base, row)).get('errorCode') != row['expectedErrorCode'] for row in grid['refusals'])

    falls = displayed = steps = 0
    for ladder in ladders:
        for (_, before), (_, after) in zip(ladder, ladder[1:]):
            if 'errorCode' in before or 'errorCode' in after:
                continue
            later = {c['classId']: c for c in after['classes']}
            for c in before['classes']:
                steps += 1
                falls += exact(later[c['classId']]['payoutExactMinor']) < exact(c['payoutExactMinor'])
                displayed += int(later[c['classId']]['payoutMinor']) < int(c['payoutMinor'])

    claims = payouts = elections = rounding = seniority = computed = classes = rights = converted = capped = 0
    residual = F(0)
    for data, out in executions:
        if 'errorCode' in out:
            continue
        computed += 1
        total, rows, expected = int(data['proceedsMinor']), {r['id']: r for r in terms(data)}, solve(data)
        units = whole_units({key: paid for key, (paid, _) in expected.items()}, total)
        found = {c['classId']: c for c in out['classes']}
        payouts += len(set(rows) ^ set(found)) + len(out['classes']) - len(found)
        for key in rows.keys() & found.keys():
            c, r = found[key], rows[key]
            classes += 1
            claims += (c['preferenceClaimMinor'], c['participationCapMinor']) != (str(r['claim']), None if r['cap'] is None else str(r['cap']))
            payouts += exact(c['payoutExactMinor']) != expected[key][0]
            elections += c['election'] != expected[key][1]
            rounding += c['payoutMinor'] != str(units[key])
            rights += r['may']
            converted += c['election'] == 'converted_common'
            capped += c['election'] == 'preference' and r['cap'] is not None and exact(c['payoutExactMinor']) == r['cap']
        residual = max(residual, abs(total - sum(exact(c['payoutExactMinor']) for c in out['classes'])),
                       F(abs(total - sum(int(c['payoutMinor']) for c in out['classes']))),
                       abs(exact(out['exactConservationResidualMinor'])), F(abs(int(out['conservationResidualMinor']))))
        # Rank of each class that is paid anything: common and converted classes come after every claim.
        kept = {key for key, c in found.items() if c['election'] == 'preference'}
        paid = [rows[key]['rank'] if key in kept else 101 for key, c in found.items() if exact(c['payoutExactMinor']) > 0]
        seniority += any(exact(found[key]['payoutExactMinor']) < rows[key]['claim'] and max(paid, default=-1) > rows[key]['rank'] for key in kept)
    return [
        metric('claim-mismatch-count', claims, 'classes', classes),
        metric('payout-mismatch-count', payouts, 'classes', classes),
        metric('election-mismatch-count', elections, 'classes', classes),
        metric('conservation-residual-max', residual, 'USD minor units', computed),
        metric('rounding-mismatch-count', rounding, 'classes', classes),
        metric('seniority-violation-count', seniority, 'executions', computed),
        metric('exact-monotonicity-violation-count', falls, 'steps', steps),
        metric('order-dependence-count', order, 'executions', len(points)),
        metric('money-homogeneity-mismatch-count', homogeneity, 'executions', len(whole) * len(grid['moneyScales'])),
        metric('controlled-refusal-mismatch-count', refusals, 'executions', len(grid['refusals'])),
        metric('computed-executions', computed, 'executions'),
        metric('converted-share', F(converted, rights), 'ratio'),
        metric('capped-class-count', capped, 'classes'),
        metric('displayed-fall-count', displayed, 'steps'),
        unavailable('signed-terms-agreement', 'ratio'),
        unavailable('clause-reading-accuracy', 'ratio'),
    ]
