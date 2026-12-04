"""GF-M69 slice 2: exposure, lookback-sensitivity and price-staleness reporting for the
unchanged ``value-low-vol-1.0.0`` screen.

The slice-1 screen is called as-is and its complete output is embedded under ``base``.
The staleness gate is applied by post-filtering those results; slice 1 is never changed.
Model-local numerical slice; not a shared schema, not a portfolio recommendation."""
from collections import Counter
from fractions import Fraction as F
import math
from .reference_common import fields, identity, decimal, ratio, metadata, blocked, NumericalError, day, integer
from .value_low_vol import value_low_vol_screen, _spearman

MODEL, VERSION = 'GF-M69', 'value-low-vol-analysis-1.0.0'
CHARACTERISTICS = ('sector', 'logMarketCap', 'beta')
VARIANT_FIELDS = 'lookbackReturns annualisationPeriods returnFrequency'
POLICY = {
    'priceGate': 'stale_price if asOf - latest close date on or before asOf > maxPriceAgeDays; removed from analysis',
    'gatedRanking': 'slice-1 rank order with removed names deleted (same key and id tie-break), re-numbered 1..n',
    'gatedSelection': 'top ceil(selectionFraction*eligible after gate) per screen',
    'intersection': 'gated value selection AND gated low-vol selection; universe = eligible in both screens',
    'exposureWeights': 'equal weights within selection and within eligible universe',
    'missingCharacteristics': 'counted per characteristic and excluded from that characteristic only; never imputed',
    'sectorShares': 'count / names with known sector; sectorActiveShare = sum|selection-universe| / 2',
    'lookbackVariants': 'slice-1 screen rerun with variant fields replaced, then the same price gate',
    'spearman': 'low-vol ranks re-ranked 1..m on names eligible in base and variant; null if m < 2',
    'overlap': '|A intersect B| / |A union B|; null if both selections are empty',
}
UNITS = {'sectorShares': 'exact ratio of names with known sector', 'logMarketCap': 'caller-declared, exact mean',
         'beta': 'caller-declared, dimensionless, exact mean', 'spearman': 'Spearman rho, exact ratio',
         'overlap': 'Jaccard ratio of selected names, exact', 'priceAgeDays': 'calendar days before asOf'}


def _optional(value, parse, field):
    return None if value is None else parse(value, field)


def _characteristics(ch, ids, screen_as_of):
    fields(ch, 'sourceId asOf securities', 'characteristics')
    identity(ch['sourceId'], 'characteristics.sourceId')
    if day(ch['asOf'], 'characteristics.asOf') > screen_as_of:
        raise NumericalError('LOOK_AHEAD', 'characteristics.asOf')
    if not isinstance(ch['securities'], dict):
        raise NumericalError('INVALID_CHARACTERISTICS', 'characteristics.securities')
    out = {i: dict.fromkeys(CHARACTERISTICS) for i in ids}
    for sid, row in ch['securities'].items():
        if identity(sid, 'characteristics.id') not in out:
            raise NumericalError('UNKNOWN_SECURITY', sid)
        fields(row, ' '.join(CHARACTERISTICS), 'characteristics.security')
        out[sid] = {'sector': _optional(row['sector'], identity, f'{sid}.sector'),
                    'logMarketCap': _optional(row['logMarketCap'], decimal, f'{sid}.logMarketCap'),
                    'beta': _optional(row['beta'], decimal, f'{sid}.beta')}
    return out


def _price_ages(screen_config, as_of, max_age):
    """Latest close on or before asOf per security (slice 1 already validated order and dates)."""
    result = {}
    for s in screen_config['securities']:
        dates = [day(p['date'], 'close.date') for p in s['closes']]
        dates = [d for d in dates if d <= as_of]
        if not dates:
            result[s['id']] = {'latestCloseDate': None, 'priceAgeDays': None, 'priceStatus': 'no_close_on_or_before_as_of'}
            continue
        age = (as_of - dates[-1]).days
        result[s['id']] = {'latestCloseDate': dates[-1].isoformat(), 'priceAgeDays': age,
                           'priceStatus': 'stale_price' if age > max_age else 'fresh'}
    return result


def _gate(output, stale, fraction):
    """Post-filter slice-1 rows: drop stale names, re-number ranks in slice-1 order, reselect."""
    rows = output['securities']
    screens, gated = {}, {r['id']: {} for r in rows}
    for prefix, name, status in (('value', 'value', 'valueStatus'), ('lowVol', 'lowVolatility', 'lowVolStatus')):
        order = sorted((r for r in rows if r[prefix + 'Rank'] is not None and r['id'] not in stale),
                       key=lambda r: r[prefix + 'Rank'])
        count = math.ceil(fraction * len(order))
        for position, r in enumerate(order, 1):
            gated[r['id']].update({prefix + 'Rank': position, prefix + 'Selected': position <= count})
        reasons = Counter()
        for r in rows:
            if r['id'] in stale:
                reasons['stale_price'] += 1
            if r['id'] in stale or r[prefix + 'Rank'] is None:
                gated[r['id']].update({prefix + 'Rank': None, prefix + 'Selected': False})
                if r['id'] not in stale:
                    reasons[r[status]] += 1
        screens[name] = {'status': 'ranked' if order else 'unavailable_no_eligible_securities', 'eligible': len(order),
                         'selected': count, 'excluded': len(rows) - len(order), 'exclusionReasons': dict(sorted(reasons.items()))}
    for sid, g in gated.items():
        g['agreement'] = ('removed_stale_price' if sid in stale else
                          'not_comparable' if g['valueRank'] is None or g['lowVolRank'] is None else
                          {(True, True): 'both', (True, False): 'value_only', (False, True): 'low_vol_only',
                           (False, False): 'neither'}[(g['valueSelected'], g['lowVolSelected'])])
    return screens, gated


def _groups(gated):
    """(selection, eligible universe) id lists per rule, in input order."""
    def ids(test):
        return [i for i, g in gated.items() if test(g)]
    return {'value': (ids(lambda g: g['valueSelected']), ids(lambda g: g['valueRank'] is not None)),
            'lowVolatility': (ids(lambda g: g['lowVolSelected']), ids(lambda g: g['lowVolRank'] is not None)),
            'intersection': (ids(lambda g: g['agreement'] == 'both'),
                             ids(lambda g: g['agreement'] not in ('not_comparable', 'removed_stale_price')))}


def _sector(selection, universe, chars):
    def shares(group):
        known = [chars[i]['sector'] for i in group if chars[i]['sector'] is not None]
        return {k: F(n, len(known)) for k, n in Counter(known).items()}, len(group) - len(known)
    sel, sel_missing = shares(selection)
    uni, uni_missing = shares(universe)
    out = {'missing': {'selection': sel_missing, 'universe': uni_missing}}
    if not sel:
        return {'status': 'unavailable_all_missing_in_selection', 'selectionShares': None, 'universeShares': None,
                'activeShares': None, 'sectorActiveShare': None, **out}
    active = {k: sel.get(k, F(0)) - uni.get(k, F(0)) for k in sorted(set(sel) | set(uni))}
    return {'status': 'computed', 'selectionShares': {k: ratio(sel.get(k, 0)) for k in active},
            'universeShares': {k: ratio(uni.get(k, 0)) for k in active}, 'activeShares': {k: ratio(v) for k, v in active.items()},
            'sectorActiveShare': ratio(sum(abs(v) for v in active.values()) / 2), **out}


def _mean_difference(selection, universe, chars, key):
    def mean(group):
        known = [chars[i][key] for i in group if chars[i][key] is not None]
        return (sum(known, F(0)) / len(known) if known else None), len(group) - len(known)
    sel, sel_missing = mean(selection)
    uni, uni_missing = mean(universe)
    out = {'missing': {'selection': sel_missing, 'universe': uni_missing}}
    if sel is None:
        return {'status': 'unavailable_all_missing_in_selection', 'selectionMean': None, 'universeMean': None,
                'difference': None, **out}
    return {'status': 'computed', 'selectionMean': ratio(sel), 'universeMean': ratio(uni), 'difference': ratio(sel - uni), **out}


def _exposure(selection, universe, chars):
    head = {'selectedCount': len(selection), 'universeCount': len(universe)}
    if not selection:
        status = 'unavailable_no_eligible_securities' if not universe else 'unavailable_empty_selection'
        return {**head, 'status': status, **{k: None for k in CHARACTERISTICS}}
    return {**head, 'status': 'computed', 'sector': _sector(selection, universe, chars),
            'logMarketCap': _mean_difference(selection, universe, chars, 'logMarketCap'),
            'beta': _mean_difference(selection, universe, chars, 'beta')}


def _overlap(base, variant):
    a, b = set(base), set(variant)
    union = a | b
    return {'overlap': ratio(F(len(a & b), len(union))) if union else None,
            'overlapStatus': 'computed' if union else 'unavailable_empty_selections',
            'entering': sorted(b - a), 'leaving': sorted(a - b)}


def value_low_vol_analysis(c):
    """Exposures, lookback sensitivity and price-staleness gating around value_low_vol_screen."""
    fields(c, 'screen characteristics lookbackVariants maxPriceAgeDays requestedAssurance', 'valueLowVolAnalysis')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    screen = c['screen']
    if not isinstance(screen, dict) or screen.get('requestedAssurance') != 'none':
        raise NumericalError('SCREEN_ASSURANCE', 'screen.requestedAssurance')
    base = value_low_vol_screen(screen)  # validates the whole screen configuration
    as_of, fraction = day(screen['asOf'], 'asOf'), F(screen['selectionFraction'])
    max_age = integer(c['maxPriceAgeDays'], 0, 3650, 'maxPriceAgeDays')
    ids = [r['id'] for r in base['securities']]
    chars = _characteristics(c['characteristics'], ids, as_of)
    variants = c['lookbackVariants']
    if not isinstance(variants, list) or len(variants) > 20:
        raise NumericalError('LOOKBACK_VARIANTS', 'lookbackVariants')
    for v in variants:
        fields(v, VARIANT_FIELDS, 'lookbackVariant')
    ages = _price_ages(screen, as_of, max_age)
    stale = {i for i, a in ages.items() if a['priceStatus'] == 'stale_price'}
    screens, gated = _gate(base, stale, fraction)
    groups = _groups(gated)
    screens['intersection'] = {'comparable': len(groups['intersection'][1]), 'selected': groups['intersection'][0]}
    base_ranks = {i: g['lowVolRank'] for i, g in gated.items() if g['lowVolRank'] is not None}
    sensitivity = []
    for v in variants:
        run = value_low_vol_screen({**screen, **v})  # slice 1 validates the variant fields
        v_screens, v_gated = _gate(run, stale, fraction)
        v_groups = _groups(v_gated)
        ranks = {i: g['lowVolRank'] for i, g in v_gated.items() if g['lowVolRank'] is not None}
        rho = _spearman(base_ranks, ranks)
        sensitivity.append({
            'variant': {k: v[k] for k in VARIANT_FIELDS.split()}, 'variantConfigurationSha256': run['configurationSha256'],
            'lowVolatility': {'eligible': v_screens['lowVolatility']['eligible'],
                              'commonEligible': len(set(base_ranks) & set(ranks)),
                              'selected': v_groups['lowVolatility'][0], 'spearman': None if rho is None else ratio(rho),
                              'spearmanStatus': 'computed' if rho is not None else 'insufficient_common_names',
                              **_overlap(groups['lowVolatility'][0], v_groups['lowVolatility'][0])},
            'intersection': {'selected': v_groups['intersection'][0],
                             **_overlap(groups['intersection'][0], v_groups['intersection'][0])}})
    rows = [{'id': i, **ages[i], 'inAnalysis': i not in stale, **gated[i]} for i in ids]
    return {**meta, 'computationStatus': 'computed_provisional', 'asOf': screen['asOf'],
            'policy': {**POLICY, 'maxPriceAgeDays': max_age, 'selectionFraction': screen['selectionFraction']},
            'units': UNITS, 'base': base,
            'characteristicsSource': {'sourceId': c['characteristics']['sourceId'], 'asOf': c['characteristics']['asOf']},
            'priceGate': {'maxPriceAgeDays': max_age, 'removed': sorted(stale), 'retained': len(ids) - len(stale)},
            'screens': screens, 'securities': rows,
            'exposures': {name: _exposure(sel, uni, chars) for name, (sel, uni) in groups.items()},
            'lookbackSensitivity': sensitivity}
