"""GF-M62 measures of version 1.1.0 (protocol gfm_protocols/v2.GF-M62.json).

The amounts, paths and ages are checked by the code of v1. Before that, the rounding rule is checked here against every
combination of the highest and lowest price that a displayed quote can stand for, not against the engine's own formula.
"""
import copy
from fractions import Fraction
from itertools import product

from gfm_experiments import metric
from gfm_measures import gf_m62 as first

WITHIN = 'rejected_within_rounding'


def worst_edge(quotes, path):
    """The smallest edge in basis points over every price that the displayed bids and asks can stand for."""
    legs = []
    for source, target in zip(path, path[1:]):
        quote = quotes[frozenset((source, target))]
        places, sells = quote['roundedToDecimals'], quote['base'] == source
        half = Fraction(0) if places is None else Fraction(1, 2 * 10 ** places)
        shown, kept = Fraction(quote['bid'] if sells else quote['ask']), 1 - Fraction(quote['feeBps']) / first.BPS
        legs.append([price * kept if sells else kept / price for price in {max(Fraction(0), shown - half), shown + half} if sells or price])
    return min((a * b * c - 1) * first.BPS for a, b, c in product(*legs))


def rounding_check(data, out):
    """(mismatches, the output as 1.0.0 would word it) of one computed execution."""
    quotes, shown, minimum = first.quotes_by_pair(data), first.expected_scan(data), Fraction(data['minNetBps'])
    plain, wrong, rejected = copy.deepcopy(out), 0, 0
    for cycle in plain['cycles']:
        path = tuple(cycle['path'])
        worst = worst_edge(quotes, path)
        within = path in shown and shown[path]['status'] == 'opportunity' and worst <= minimum
        wrong += first.exact(cycle['leastFavourableNetBps']) != worst or (cycle['status'] == WITHIN) != within
        rejected += within
        if cycle['status'] == WITHIN:
            cycle['status'] = 'opportunity'
    wrong += out['roundingRejectionCount'] != rejected or out['opportunityCount'] != sum(c['status'] == 'opportunity' for c in out['cycles'])
    plain['opportunityCount'] += plain['roundingRejectionCount']
    return wrong, plain


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = first.cases_of(spec, {grid['base']})[grid['base']]
    counts = {'wrong': 0, 'cycles': 0}

    def checked(data, out):
        if not first.computed(out):
            return out
        wrong, plain = rounding_check(data, out)
        counts['wrong'] += wrong
        counts['cycles'] += len(out['cycles'])
        return plain

    def execute(data):
        return checked(data, run(data))

    own = {'precision-missing': ('gbpusd', None), 'price-finer-than-declared': ('eurgbp', 1), 'precision-above-the-limit': ('eurusd', 13)}
    earlier = copy.deepcopy(protocol)
    earlier['population']['perturbationGrid']['refusals'] = [r for r in grid['refusals'] if r['id'] not in own]
    inputs = first.cases_of(spec, set(protocol['population']['caseIds']))
    plain, more = {name: checked(inputs[name], out) for name, out in observed.items()}, {}

    refused = [r for r in grid['refusals'] if r['id'] in own]
    wrongly_answered = 0
    for refusal in refused:
        data = copy.deepcopy(base)
        quote, places = own[refusal['id']]
        row = next(q for q in data['quotes'] if q['id'] == quote)
        if places is None:
            del row['roundedToDecimals']
        else:
            row['roundedToDecimals'] = places
        out = run(data)
        wrongly_answered += out.get('errorCode') != refusal['expectedErrorCode'] or first.computed(out)

    markets, from_rounding, phantom, market_cycles = grid['roundedMarkets'], 0, 0, 0
    for eurusd, gbpusd, places in product(markets['eurusd'], markets['gbpusd'], markets['decimals']):
        true = {'eurusd': Fraction(eurusd), 'gbpusd': Fraction(gbpusd), 'eurgbp': Fraction(eurusd) / Fraction(gbpusd)}
        data = copy.deepcopy(base)
        for quote in data['quotes']:
            units = round(true[quote['id']] * 10 ** places)
            quote.update({side: f'{units // 10 ** places}.{units % 10 ** places:0{places}d}' for side in ('bid', 'ask')}, roundedToDecimals=places)
        out = run(data)
        more[f'market-{eurusd}-{gbpusd}-{places}'] = (data, checked(data, out))
        market_cycles += len(out['cycles'])
        from_rounding += sum(c['status'] == 'opportunity' for c in out['cycles'])
        phantom += sum(c['status'] == 'opportunity' for c in first.expected_scan(data).values())

    backwards, previous, steps = 0, None, grid['precisionSteps']['roundedToDecimals']
    for places in steps:
        data = copy.deepcopy(base)
        for quote in data['quotes']:
            quote['roundedToDecimals'] = places
        out = run(data)
        more[f'precision-{places}'] = (data, checked(data, out))
        now = {tuple(c['path']): (first.exact(c['leastFavourableNetBps']), c['status']) for c in out['cycles']}
        if previous is not None:
            backwards += any(now[p][0] < edge or (status == 'opportunity' and now[p][1] == WITHIN) for p, (edge, status) in previous.items())
        previous = now

    # The criteria of v1 hold for the new grid points too, so its code gets them as further cases.
    earlier['population']['caseIds'] = [*earlier['population']['caseIds'], *more]
    further = {**spec, 'cases': [*spec['cases'], *({'id': name, 'input': data} for name, (data, _) in more.items())]}
    results = {row['id']: row for row in first.measure(earlier, further, execute, {**plain, **{name: out for name, (_, out) in more.items()}})}
    row = results['controlled-refusal-mismatch-count']
    results[row['id']] = metric(row['id'], row['value'] + wrongly_answered, 'executions', row['denominator'] + len(refused))

    reference = [observed[name] for name in protocol['population']['caseIds'] if first.computed(observed[name])]
    open_cycles = [c for out in reference for c in out['cycles'] if c['status'] == 'opportunity']
    results['reference-opportunity-count'] = metric('reference-opportunity-count', len(open_cycles), 'cycles', len(reference))
    results['reference-max-net-bps'] = metric('reference-max-net-bps', float(max(first.exact(c['netBps']) for c in open_cycles)), 'basis points', len(open_cycles))
    return [*results.values(),
            metric('worst-edge-mismatch-count', counts['wrong'], 'cycles', counts['cycles']),
            metric('rounded-market-opportunity-count', from_rounding, 'cycles', market_cycles),
            metric('precision-monotonicity-violation-count', backwards, 'grid steps', len(steps) - 1),
            metric('reference-rounding-rejection-count', sum(c['status'] == WITHIN for out in reference for c in out['cycles']), 'cycles', len(reference)),
            metric('rounded-market-phantom-edge-count', phantom, 'cycles', market_cycles)]
