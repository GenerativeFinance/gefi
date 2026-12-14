"""Preregistered GF-M75 synthetic inputs and future outcomes, never market data."""
from datetime import date, timedelta
from fractions import Fraction as F
from hashlib import sha256
import random

VERSION = 'synthetic-strategy-books-1.0.0'


def stream(seed, book, name):
    # Keyed streams isolate decision inputs from future draw count/order.
    return random.Random(int.from_bytes(sha256(f'{seed}:{book}:{name}'.encode()).digest(), 'big'))


def decimal(value):
    """Exact terminating decimals for this protocol's finite rational parameters."""
    value = F(value)
    denominator = value.denominator
    for _ in range(12):
        if denominator == 1:
            break
        if denominator % 2 == 0:
            denominator //= 2
        elif denominator % 5 == 0:
            denominator //= 5
        else:
            raise ValueError('nonterminating protocol parameter')
    if denominator != 1:
        raise ValueError('protocol parameter exceeds supported decimal precision')
    # Values generated below have at most two decimal places.
    from decimal import Decimal, localcontext
    with localcontext() as context:
        context.prec = 40
        return format(Decimal(value.numerator)/Decimal(value.denominator), 'f')


def request_at(book, cutoff):
    """Select actual available vintages, including publication timing, before constructing."""
    import copy
    request = copy.deepcopy(book['requestTemplate'])
    selected = []
    for asset in book['assetIds']:
        available = [r for r in book['signalVintages'] if r['assetId'] == asset
                     and date.fromisoformat(r['publishedOn']) <= cutoff
                     and date.fromisoformat(r['asOf']) <= cutoff]
        if available:
            row = max(available, key=lambda r:(r['publishedOn'], r['asOf'], r['sourceId']))
            selected.append({k:row[k] for k in ('assetId','score','asOf','horizonDays')})
    request['construction']['signals'] = selected
    request['construction']['decisionDate'] = cutoff.isoformat()
    return request


def generate(protocol, stage):
    specification = protocol['partitions'][stage]
    parameters = protocol['population']
    if parameters['generatorVersion'] != VERSION:
        raise ValueError('generator version mismatch')
    books = []
    for index in range(specification['books']):
        ident = f"{specification['prefix']}-{index:03d}"
        inputs = stream(specification['seed'], ident, 'decision')
        decision = date.fromisoformat(parameters['firstDecisionDate']) + timedelta(
            days=index*parameters['decisionSpacingDays'])
        ids = [ident+'-A',ident+'-B']
        regime = index % 4
        scores = {a:F(sign*inputs.randint(*parameters['absoluteSignalTenthsInclusive']),10)
                  for a,sign in zip(ids,parameters['signalSigns'])}
        vols = {a:F(inputs.choice(parameters['annualisedVolTenths']),10) for a in ids}
        adv = {a:inputs.choice(parameters['advShares']) for a in ids}
        held = {a:inputs.randint(*parameters['currentSharesInclusive']) for a in ids}
        vintages = []
        for a in ids:
            for suffix,delay,score in [('available',-1,scores[a]),('later',1,-9*scores[a])]:
                vintages.append({'sourceId':a+'-'+suffix,'assetId':a,'score':decimal(score),
                                 'asOf':(decision-timedelta(days=1)).isoformat(),
                                 'publishedOn':(decision+timedelta(days=delay)).isoformat(),
                                 'horizonDays':parameters['horizonCalendarDays']})
        construction = {
            'decisionDate':decision.isoformat(),
            'signalPolicy':{'horizonDays':parameters['horizonCalendarDays'],
                            'maxSignalAgeDays':parameters['maxSignalAgeDays']},
            'signals':[],
            'portfolio':{'currency':'USD','navMinor':parameters['navMinor'],
                         'positions':[{'assetId':a,'priceMinor':parameters['priceMinor'],
                                       'lotSize':parameters['lotSize'],'currentShares':str(held[a])} for a in ids]},
            'riskModel':{'modelId':'synthetic-vol','version':VERSION,
                         'annualisedVol':{a:decimal(vols[a]) for a in ids}},
            'targetGross':parameters['targetGross'],
            'constraints':{'lower':{a:parameters['bounds'][0] for a in ids},
                           'upper':{a:parameters['bounds'][1] for a in ids},
                           'maxGross':parameters['maxGross'],
                           'minNet':parameters['netBandByBookModulo4'][regime][0],
                           'maxNet':parameters['netBandByBookModulo4'][regime][1]},
            'costModel':{'modelId':'synthetic-linear','version':VERSION,
                         'proportionalRate':parameters['proportionalBaselineRate'],
                         'impactCoefficient':'0','advShares':adv},
            'objective':{'alphaScale':parameters['alphaScale'],'riskAversion':parameters['riskAversion']},
            'requestedAssurance':'none'}
        import copy
        template = {'construction':construction,'convexCostModel':{'modelId':'synthetic-convex','version':VERSION,
                    'tiers':copy.deepcopy(parameters['tiers']),
                    'impactCoefficient':parameters['impactCoefficientByBookModulo4'][regime],
                    'impactExponent':parameters['impactExponent']},'requestedAssurance':'none'}
        days = [decision+timedelta(days=n) for n in range(1,parameters['horizonCalendarDays']+1)
                if (decision+timedelta(days=n)).weekday()<5]
        future = stream(specification['seed'], ident, 'future')
        loading = F(protocol['simulatedOutcomes']['loadingByBookModulo4'][regime])
        returns = []
        for day in days:
            common = future.randint(-3,3)
            returns.append({'date':day.isoformat(),'returns':{
                a:F(parameters['alphaScale'])*scores[a]/len(days)
                  +vols[a]*F('0.0629940788349')*(future.randint(-3,3)+loading*common)/2 for a in ids}})
        books.append({'id':ident,'assetIds':ids,'decisionDate':decision.isoformat(),'regime':regime,
                      'signalVintages':vintages,'requestTemplate':template,'outcomes':returns,
                      'executionAdvShares':{a:F(adv[a])/(2 if regime==2 else 1) for a in ids}})
    return books
