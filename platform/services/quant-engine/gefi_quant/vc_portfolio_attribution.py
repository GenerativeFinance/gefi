"""GF-M33 slice 3: position-to-portfolio-to-fund TVPI attribution, realised/estimated split and
sector/vintage/position concentration.

Wraps the unchanged ``vc-portfolio-net-1.0.0`` layer (which itself wraps ``vc-portfolio-1.0.0``) and
embeds its complete output under ``netReport``. Nothing here changes their cash, NAV, gross or net
metrics. All figures are exact, in base-currency minor units after slice-1 dated FX conversion.

Declared attribution policy (``position_value_gain_over_lp_paid_in_v1``), per position i:
  I_i = cumulative invested cost, R_i = realised proceeds (sells + dividends), H_i = current mark
  (an estimate, never mixed with R_i), gain_i = R_i + H_i - I_i (signed).
Portfolio (sum over positions): MOIC = (R + H) / I = realised R/I + unrealised H/I.
Fund (LP view, slice-1 definitions): gross TVPI = (D + fund NAV) / P. Because slice-1 fund cash is
P - D + R - I, gross TVPI = 1 + sum_i gain_i / P = 1 + (I / P) * (MOIC - 1). Both identities are
evaluated and reported with exact residuals rather than assumed.
Net chain: net TVPI = 1 + sum_i gain_i / P + the slice-2 recorded fee/carry bridge components.
"""
from fractions import Fraction as F
from .reference_common import fields, ratio, metadata, blocked, NumericalError
from .vc_portfolio_net import vc_portfolio_net

VERSION = 'vc-portfolio-attribution-1.0.0'
POLICY = 'position_value_gain_over_lp_paid_in_v1'
NET_FIELDS = ('portfolio', 'feeLedger', 'benchmark', 'requestedAssurance')
UNITS = {'amounts': 'integer_minor_units_of_portfolio_currency_signed_for_gain',
         'multiples': 'exact_ratio_times_invested_cost_or_lp_paid_in',
         'contributions': 'exact_ratio_tvpi_or_moic_multiple', 'shares': 'exact_ratio_fraction_0_to_1',
         'hhi': 'exact_ratio_sum_of_squared_shares_0_to_1', 'effectiveCount': 'exact_ratio_count',
         'dates': 'ISO_8601_calendar_date'}


def _position(p, invested_total, paid_in):
    """One attribution row with lineage; zero denominators are explicit, never coerced."""
    cost, realised, mark = int(p['paidInMinor']), int(p['distributedMinor']), int(p['navMinor'])
    gain = realised + mark - cost
    if cost:
        moic = F(realised + mark, cost)
        base = p['metrics']['tvpi']
        multiples = {'status': 'computed_provisional', 'moic': ratio(moic),
                     'realisedMultiple': ratio(F(realised, cost)), 'unrealisedMultiple': ratio(F(mark, cost)),
                     'sliceOneTvpiResidual': ratio(moic - F(int(base['numerator']), int(base['denominator'])))}
    else:
        multiples = {'status': 'unavailable_zero_invested', 'moic': None, 'realisedMultiple': None,
                     'unrealisedMultiple': None, 'sliceOneTvpiResidual': None}
    return {'positionId': p['id'], 'sector': p['sector'], 'vintage': str(p['vintage']), 'stale': p['stale'],
            'investedMinor': str(cost), 'realisedMinor': str(realised), 'unrealisedMarkMinor': str(mark),
            'gainMinor': str(gain), 'multiples': multiples,
            'portfolioMoicContribution': ({'realised': ratio(F(realised, invested_total)),
                                           'unrealised': ratio(F(mark, invested_total))}
                                          if invested_total else None),
            'fundTvpiGainContribution': ratio(F(gain, paid_in)) if paid_in else None,
            'lineage': {'markId': p['markId'], 'markAgeDays': p['markAgeDays'],
                        'eventIds': [t['eventId'] for t in p['trace']]}}


def _portfolio(rows, positions, cost, realised, mark):
    if not cost:
        return {'status': 'unavailable_zero_invested', 'moic': None, 'realisedMultiple': None,
                'unrealisedMultiple': None, 'staleUnrealisedMultiple': None, 'splitResidual': None,
                'contributionResidual': None}
    moic = F(realised + mark, cost)
    stale = sum(int(p['navMinor']) for p in positions if p['stale'])
    contributions = sum(F(int(r['realisedMinor']) + int(r['unrealisedMarkMinor']), cost) for r in rows)
    return {'status': 'computed_provisional', 'moic': ratio(moic), 'realisedMultiple': ratio(F(realised, cost)),
            'unrealisedMultiple': ratio(F(mark, cost)), 'staleUnrealisedMultiple': ratio(F(stale, cost)),
            'splitResidual': ratio(F(realised, cost) + F(mark, cost) - moic),
            'contributionResidual': ratio(moic - contributions)}


def _fund(gross, paid, distributed, cost, realised, mark, gains):
    cash, fund_nav = int(gross['fundCashMinor']), int(gross['fundNavMinor'])
    link = {'cashIdentityResidualMinor': str(cash - (paid - distributed + realised - cost)),
            'holdingNavResidualMinor': str(int(gross['holdingNavMinor']) - mark)}
    if not paid:
        return {**link, 'status': 'unavailable_zero_paid_in', 'grossTvpi': None, 'deploymentRatio': None,
                'positionGainContribution': None, 'gainDecompositionResidual': None,
                'deploymentIdentity': {'status': 'unavailable_zero_paid_in', 'residual': None},
                'sliceOneTvpiResidual': None}
    tvpi = F(distributed + fund_nav, paid)
    base = gross['fundMetrics']['tvpi']
    if cost:
        identity = {'status': 'computed_provisional',
                    'residual': ratio(tvpi - 1 - F(cost, paid) * (F(realised + mark, cost) - 1))}
    else:
        identity = {'status': 'not_applicable_zero_invested', 'residual': None}
    return {**link, 'status': 'computed_provisional', 'grossTvpi': ratio(tvpi),
            'deploymentRatio': ratio(F(cost, paid)), 'positionGainContribution': ratio(gains),
            'gainDecompositionResidual': ratio(tvpi - 1 - gains), 'deploymentIdentity': identity,
            'sliceOneTvpiResidual': ratio(tvpi - F(int(base['numerator']), int(base['denominator'])))}


def _net_chain(bridge, gains):
    if bridge['status'] != 'computed_provisional':
        return {'status': 'not_computed', 'reason': bridge['status'], 'positionGainContribution': None,
                'feeAndCarryContribution': None, 'netTvpi': None, 'residual': None}
    fees = sum(F(int(v['numerator']), int(v['denominator'])) for v in bridge['components'].values())
    net = F(int(bridge['netTvpi']['numerator']), int(bridge['netTvpi']['denominator']))
    return {'status': 'computed_provisional', 'reason': None, 'positionGainContribution': ratio(gains),
            'feeAndCarryContribution': ratio(fees), 'netTvpi': ratio(net), 'residual': ratio(net - 1 - gains - fees)}


def _concentration(rows, key, amount, basis):
    """Shares of one basis grouped by key; zero-valued groups are retained with share 0."""
    groups = {}
    for r in rows:
        groups[r[key]] = groups.get(r[key], 0) + int(r[amount])
    total = sum(groups.values())
    amounts = {k: str(v) for k, v in sorted(groups.items())}
    if not total:
        return {'status': 'unavailable_zero_' + basis, 'totalMinor': '0', 'amountsMinor': amounts,
                'shares': None, 'hhi': None, 'effectiveCount': None, 'largestShare': None,
                'largestKeys': None, 'shareResidual': None}
    shares = {k: F(v, total) for k, v in sorted(groups.items())}
    hhi = sum(s * s for s in shares.values())
    top = max(shares.values())
    return {'status': 'computed_provisional', 'totalMinor': str(total), 'amountsMinor': amounts,
            'shares': {k: ratio(s) for k, s in shares.items()}, 'hhi': ratio(hhi),
            'effectiveCount': ratio(1 / hhi), 'largestShare': ratio(top),
            'largestKeys': [k for k, s in shares.items() if s == top],
            'shareResidual': ratio(sum(shares.values()) - 1)}


def vc_portfolio_attribution(c):
    fields(c, 'portfolio feeLedger benchmark attributionPolicy requestedAssurance', 'vcPortfolioAttribution')
    meta = metadata(c, 'GF-M33', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['attributionPolicy'] != POLICY:
        raise NumericalError('ATTRIBUTION_POLICY', 'attributionPolicy')
    net = vc_portfolio_net({k: c[k] for k in NET_FIELDS})
    gross = net['gross']
    paid, distributed = int(net['amounts']['grossPaidInMinor']), int(net['amounts']['grossDistributedMinor'])
    positions = gross['positions']
    cost = sum(int(p['paidInMinor']) for p in positions)
    realised = sum(int(p['distributedMinor']) for p in positions)
    mark = sum(int(p['navMinor']) for p in positions)
    rows = [_position(p, cost, paid) for p in positions]
    gains = F(realised + mark - cost, paid) if paid else None
    concentration = {}
    for basis, amount in (('holding_nav', 'unrealisedMarkMinor'), ('invested_cost', 'investedMinor')):
        concentration[basis] = {dimension: _concentration(rows, key, amount, basis)
                                for dimension, key in (('position', 'positionId'), ('sector', 'sector'),
                                                       ('vintage', 'vintage'))}
    return {
        **meta,
        'computationStatus': 'computed_provisional',
        'attributionPolicy': POLICY,
        'units': UNITS,
        'currency': gross['currency'],
        'asOfDate': c['portfolio']['asOfDate'],
        'totals': {'investedMinor': str(cost), 'realisedMinor': str(realised), 'unrealisedMarkMinor': str(mark),
                   'gainMinor': str(realised + mark - cost), 'lpPaidInMinor': str(paid),
                   'lpDistributedMinor': str(distributed), 'fundCashMinor': gross['fundCashMinor'],
                   'fundNavMinor': gross['fundNavMinor']},
        'positions': rows,
        'portfolio': _portfolio(rows, positions, cost, realised, mark),
        'fundLink': _fund(gross, paid, distributed, cost, realised, mark, gains),
        'netChain': _net_chain(net['tvpiBridge'], gains),
        'concentration': concentration,
        'lineage': {'baseVersions': [gross['modelVersion'], net['modelVersion']],
                    'netConfigurationSha256': net['configurationSha256'],
                    'fxQuoteIdsUsed': gross['fxQuoteIdsUsed'], 'feeLedgerIds': [e['id'] for e in net['feeLedger']],
                    'markIds': [p['markId'] for p in positions]},
        'netReport': net,
    }
