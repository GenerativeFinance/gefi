"""Session 03 hand-derived reference cases for GF-M22 accretion/dilution sensitivity grids (report-boundary
splits and actual-day dated shares) and the GF-M49 multi-period working-capital forecast.

Expected values are derived independently in each case's reference text; no producer output is copied.
Specifications: gefi_quant/accretion_forecast.py, accretion_dated.py, merger.py, merger_forecast.py,
purchase_allocation(_stepup).py and debt.py docstrings/contracts, ACCRETION-FORECAST-HANDOFF.md,
DATED-SHARES-HANDOFF.md and working_capital.py. Anchors: the synthetic deal (buyer 100 units @10, NI 10 per
month; target NI 4; synergy 2; fair-value technology 100/3 months half-even 33/34/33 vs book 60/3 = 20 so the
incremental charge is 13/14/13; loan 100 @12% ACT/365F amortising 30/30/40 so interest round(372/365)=1,
round(70*.12*28/365)=1, round(40*.12*31/365)=0; closing fees 5+5 in month 1) gives NI -8/1/3 per month for any
consideration mix because new debt is fixed and the forgone cash yield is 0. Every EPS below is NI over
(buyer units + stock consideration / price) times the split factor, in exact rationals. Working capital uses
opening + flows - outflows roll-forwards chained period to period with average-balance day ratios.
"""
import copy, json
from pathlib import Path
from build_s02_reference_studies import case, mutate, error

TESTS = Path(__file__).parent


def fixture(name, index=0):
    data = json.loads((TESTS / f'{name}-fixtures.json').read_text())
    return copy.deepcopy(data['cases'][index]['input'])


def rational(prefix, numerator, denominator):
    """Leaf checks for an exact {numerator, denominator} ratio (JSON primitives only)."""
    return {f'{prefix}__numerator': str(numerator), f'{prefix}__denominator': str(denominator)}


def outcome(model):
    return {'computationStatus': f'tagged {model} outcome',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field'}


DEAL = ('Deal: consideration cash 100 + stock 50 = 150 at buyer price 10, new debt 100, existing cash use 10, '
        'close 2026-01-01 (owned fraction 1). Monthly NI 10+4+2-13-1-10=-8, 10+4+2-14-1=1, 10+4+2-13-0=3. ')


# ---------------------------------------------------------------- GF-M22 sensitivity (report-boundary splits)
def sensitivity_base():
    return fixture('accretion-sensitivity')


def accretion_sensitivity_cases():
    base = sensitivity_base
    return [
        case('reference-eight-cell-grid', base(),
             DEAL + 'Base: 105 weighted units, EPS -8/105; standalone 10/100=1/10; break-even month-1 synergy '
             '2+(105/10+8)=41/2, ceiling 21. Cells in price x mix x shock order. Cell 0 (1x, all stock 150, +0): '
             'new units 15 -> 115, existing cash use max(0,10+0-100)=0. Cell 3 (1x, all cash 150, +10): cash use '
             '10+150-100=60, 100 units, NI -8+10=2, EPS 2/100=1/50. No cell short of funding (sources 100+cash use '
             '>= uses cash+10).',
             computationStatus='computed_provisional', cellCount=8,
             **rational('base__periods__0__proFormaEps', -8, 105),
             **rational('base__periods__0__breakEvenFullPeriodAfterTaxSynergyMinor', 41, 2),
             base__periods__0__integerSynergyMinorAtOrAboveBreakEven='21',
             **rational('cells__0__periods__0__weightedAverageUnits', 115, 1),
             cells__3__existingCashUsedMinor='60',
             **rational('cells__3__periods__0__proFormaEps', 1, 50)),
        case('unfunded-cash-mix-cells-blocked', fixture('accretion-sensitivity', 1),
             'Buyer cash 50 (other assets 950 keep the balance sheet). Base cash use 10 <= 50 funds. All-cash cells '
             '(index 2,3,6,7) need cash use 60 but are capped at 50: uses 160 > sources 150, gap 10 -> merger blocked '
             '-> cell blocked_closing_or_purchase_review; all-stock cells retain 90 and compute. 4 of 8 blocked.',
             computationStatus='computed_with_blocked_cells', blockedCellCount=4,
             cells__2__computationStatus='blocked_closing_or_purchase_review'),
        case('report-start-two-for-one-split',
             mutate(base, lambda c: c.update(splitEvents=[{'date': '2026-02-01', 'numerator': 2, 'denominator': 1}])),
             'Split 2:1 at the February report start doubles buyer and issued units together from period 1. '
             'Cell 0 month 2: weighted 115*2=230, NI 1 -> EPS 1/230; cumulative factor 2.',
             **rational('cells__0__periods__1__proFormaEps', 1, 230),
             base__periods__1__cumulativeSplitFactor__numerator='2'),
        case('quarter-cash-mix-half-even',
             mutate(base, lambda c: c.update(priceMultipliersPpm=[1000000], cashMixPpm=[250000],
                                             synergyChangesMinor=['0'])),
             'Single cell: cash 150*250000/1e6=37.5 -> half-even 38 (37 odd), stock 112; new units 112/10 -> '
             'weighted 100+56/5=556/5. Cash use max(0,10+38-100)=0; uses 48 <= debt 100.',
             cells__0__cashConsiderationMinor='38',
             **rational('cells__0__periods__0__weightedAverageUnits', 556, 5)),
        case('unknown-funding-policy',
             mutate(base, lambda c: c.update(fundingPolicy='raise_new_debt_for_cash_mix')),
             'Only the fixed-new-debt / capped-existing-cash policy is supported.',
             **error('SENSITIVITY_FUNDING_POLICY', 'fundingPolicy')),
        case('intraperiod-split-rejected',
             mutate(base, lambda c: c.update(splitEvents=[{'date': '2026-01-16', 'numerator': 2, 'denominator': 1}])),
             'Report-boundary method: a split on 2026-01-16 is not a period start.',
             **error('SPLIT_REPORT_BOUNDARY_REQUIRED', 'date')),
    ]


# ---------------------------------------------------------------- GF-M22 dated-share sensitivity
def dated_base():
    return fixture('accretion-dated-sensitivity')


def accretion_dated_cases():
    base = dated_base
    return [
        case('reference-dated-split-grid', base(),
             DEAL + 'Split 2:1 on 2026-01-16: January segments 15 days x1, 16 days x2 (31 days). Base weighted '
             'standalone (100*15+200*16)/31=4700/31, total (105*15+210*16)/31=4935/31; EPS -8*31/4935=-248/4935; '
             'standalone 10*31/4700=31/470; relative change (-248/4935-31/470)/(31/470)=-37/21 (ratio 4935/4700=21/20 '
             'as undated); break-even 2+(31/470*4935/31+8)=41/2. Cell 3 (all cash, +10): 4700/31 units, NI 2, '
             'EPS 62/4700=31/2350. Close date carried in the source basis.',
             computationStatus='computed_provisional',
             **rational('base__periods__0__weightedAverageUnits', 4935, 31),
             **rational('base__periods__0__proFormaEps', -248, 4935),
             **rational('base__periods__0__relativeChange', -37, 21),
             **rational('base__periods__0__breakEvenFullPeriodAfterTaxSynergyMinor', 41, 2),
             base__periods__0__segments__1__days=16,
             **rational('cells__3__periods__0__proFormaEps', 31, 2350),
             scenarioSourceBasis__closingDate='2026-01-01'),
        case('dated-unfunded-cash-mix-cells-blocked', fixture('accretion-dated-sensitivity', 1),
             'Buyer cash 50: all-cash cells capped at cash use 50 < 60 needed -> funding gap 10 -> blocked; cell 6 '
             '(2x, all cash, +0) is one of 4 blocked.',
             blockedCellCount=4, cells__6__computationStatus='blocked_closing_or_purchase_review'),
        case('dated-no-split',
             mutate(base, lambda c: c['sensitivity'].update(splitEvents=[])),
             'No split: one 31-day segment of 105 units -> EPS -8/105, same as the report-boundary method.',
             **rational('base__periods__0__proFormaEps', -8, 105)),
        case('dated-split-mid-february',
             mutate(base, lambda c: c['sensitivity'].update(
                 splitEvents=[{'date': '2026-02-15', 'numerator': 2, 'denominator': 1}])),
             'Split on 2026-02-15: January unaffected; February 14 days x1 + 14 days x2 of 28 -> total '
             '(105*14+210*14)/28=315/2; factor 2 carries into March.',
             **rational('base__periods__1__weightedAverageUnits', 315, 2),
             base__periods__2__closingSplitFactor__numerator='2'),
        case('missing-share-timing-policy',
             mutate(base, lambda c: c.update(shareTimingPolicy='retrospective_restatement')),
             'Only the explicit prospective actual-day policy is accepted.',
             **error('SHARE_TIMING_POLICY_REQUIRED', 'shareTimingPolicy')),
        case('split-at-horizon-end',
             mutate(base, lambda c: c['sensitivity'].update(
                 splitEvents=[{'date': '2026-04-01', 'numerator': 2, 'denominator': 1}])),
             'A split on the exclusive horizon end 2026-04-01 is outside [2026-01-01, 2026-04-01).',
             **error('DATED_SPLIT_ORDER_OR_HORIZON', 'date')),
    ]


# ---------------------------------------------------------------- GF-M49 multi-period working-capital forecast
def working_capital_forecast_base():
    def period(start, end, sales, collections, writeoffs, purchases, cogs, writedowns, credit, payments):
        return {'startDate': start, 'endExclusive': end, 'creditSalesMinor': sales, 'collectionsMinor': collections,
                'receivableWriteoffsMinor': writeoffs, 'inventoryPurchasesMinor': purchases,
                'costOfSalesMinor': cogs, 'inventoryWritedownsMinor': writedowns,
                'creditPurchasesMinor': credit, 'supplierPaymentsMinor': payments}
    return {
        'currency': 'USD', 'minorDigits': 2,
        'opening': {'receivablesMinor': '2000', 'inventoryMinor': '1500', 'payablesMinor': '1000'},
        'periods': [
            period('2026-01-01', '2026-02-01', '3100', '2900', '0', '1600', '1550', '50', '1200', '1100'),
            period('2026-02-01', '2026-03-01', '2800', '3000', '100', '1400', '1400', '0', '1400', '1500'),
            period('2026-03-01', '2026-04-01', '3000', '2800', '0', '1700', '1600', '0', '1500', '1200'),
        ],
    }


def working_capital_forecast_cases():
    base = working_capital_forecast_base
    return [
        case('reference-q1-three-month-chain', base(),
             'Jan (31d): AR 2000+3100-2900=2200, inv 1500+1600-1550-50=1500, AP 1000+1200-1100=1100; DPO '
             '(1000+1100)*31/2400=217/8; DSO 4200*31/6200=21, DIO 3000*31/3100=30, CCC 51-217/8=191/8. '
             'Feb (28d) opens at Jan closing: AR 2200+2800-3000-100=1900, inv 1500, AP 1100+1400-1500=1000; DSO '
             '4100*28/5600=41/2; WC 2600->2400, change -200; cash 3000-1500-0=1500 = income 1300 + 200. '
             'Mar (31d): AR 1900+3000-2800=2100, inv 1500+1700-1600=1600, AP 1000+1500-1200=1300; cash '
             '2800-1200-200=1400 = income 1400, change 0 -> residual 0. Horizon closing = March closing.',
             periods__0__closing__receivablesMinor='2200',
             **rational('periods__0__ratios__dpo', 217, 8),
             **rational('periods__0__ratios__cashConversionCycle', 191, 8),
             **rational('periods__1__ratios__dso', 41, 2),
             periods__1__changeWorkingCapitalMinor='-200', periods__1__cashGeneratedMinor='1500',
             periods__2__reconciliationResidualMinor='0',
             closing__receivablesMinor='2100', closing__payablesMinor='1300'),
        case('january-collections-shortfall-carries-forward',
             mutate(base, lambda c: c['periods'][0].update(collectionsMinor='2400')),
             'Jan collections 2400: AR 2700, carried: Feb AR 2700+2800-3000-100=2400, DSO (2700+2400)*28/5600=51/2; '
             'Mar AR 2400+3000-2800=2600.',
             closing__receivablesMinor='2600', **rational('periods__1__ratios__dso', 51, 2)),
        case('february-zero-cost-of-sales',
             mutate(base, lambda c: c['periods'][1].update(costOfSalesMinor='0')),
             'Feb COGS 0: DIO denominator 0 -> undefined, so the cycle is undefined; Feb inventory 1500+1400=2900, '
             'Mar 2900+1700-1600=3000.',
             periods__1__ratios__dio__status='undefined', periods__1__ratios__cashConversionCycle__status='undefined',
             closing__inventoryMinor='3000'),
        case('january-all-purchases-on-credit',
             mutate(base, lambda c: c['periods'][0].update(creditPurchasesMinor='1600')),
             'Jan credit purchases 1600 (no cash purchases): Jan cash 2900-1100=1800; AP 1000+1600-1100=1500, '
             'Feb 1500+1400-1500=1400, Mar 1400+1500-1200=1700.',
             periods__0__cashGeneratedMinor='1800', closing__payablesMinor='1700'),
        case('noncontiguous-february',
             mutate(base, lambda c: c['periods'][1].update(startDate='2026-02-02')),
             'February must start at January\'s exclusive end 2026-02-01.',
             **error('NONCONTIGUOUS_PERIODS', 'startDate')),
        case('february-overcollection',
             mutate(base, lambda c: c['periods'][1].update(collectionsMinor='5300')),
             'Feb AR 2200+2800-5300-100=-400 < 0 is impossible.',
             **error('NEGATIVE_CLOSING_BALANCE', 'closing')),
    ]


def _units(paths, label):
    return {p: label for p in paths}


STUDIES = {
    'accretion-sensitivity': {
        'module': 'accretion_forecast', 'entry': 'accretion_dilution_sensitivity', 'cases': accretion_sensitivity_cases,
        'experiment': 'GF-M22',
        'universe': 'Synthetic three-month USD acquisition (100-unit buyer, fixed 100 new debt) re-run on a price x '
                    'cash-mix x synergy grid, with unfunded-cash, report-start-split, half-even-mix and invalid-policy '
                    'perturbations.',
        'costs': 'Exact rational EPS in minor units per weighted share; half-even minor posting of the cash mix and '
                 'PPA/interest charges; fees expensed, no taxes or cash yield.',
        'horizon': 'Close 2026-01-01 with monthly reports to 2026-04-01; post-close flows and dates held fixed per cell.',
        'baseline': 'session03-independent-accretion-sensitivity-hand-reference',
        'cutoff': lambda c: c['baseForecast']['transaction']['closingDate'],
        'vintage': lambda c: c['baseForecast']['transaction']['currency'] + '@'
                             + c['baseForecast']['transaction']['closingDate'],
        'units': {
            **outcome('accretion-sensitivity'),
            'cellCount': 'scenario cell count',
            'blockedCellCount': 'scenario cell count',
            'cells.2.computationStatus': 'tagged merger-forecast cell outcome',
            **_units(['base.periods.0.proFormaEps.numerator', 'base.periods.0.proFormaEps.denominator',
                      'cells.3.periods.0.proFormaEps.numerator', 'cells.3.periods.0.proFormaEps.denominator',
                      'cells.0.periods.1.proFormaEps.numerator', 'cells.0.periods.1.proFormaEps.denominator'],
                     'USD minor units per weighted share exact rational component'),
            **_units(['base.periods.0.breakEvenFullPeriodAfterTaxSynergyMinor.numerator',
                      'base.periods.0.breakEvenFullPeriodAfterTaxSynergyMinor.denominator'],
                     'USD minor units exact rational component'),
            'base.periods.0.integerSynergyMinorAtOrAboveBreakEven': 'USD minor units',
            **_units(['cells.0.periods.0.weightedAverageUnits.numerator',
                      'cells.0.periods.0.weightedAverageUnits.denominator'],
                     'weighted buyer units exact rational component'),
            'base.periods.1.cumulativeSplitFactor.numerator': 'split factor exact rational component',
            'cells.3.existingCashUsedMinor': 'USD minor units',
            'cells.0.cashConsiderationMinor': 'USD posted minor units',
        },
    },
    'accretion-dated-sensitivity': {
        'module': 'accretion_dated', 'entry': 'accretion_dilution_dated_sensitivity', 'cases': accretion_dated_cases,
        'experiment': 'GF-M22',
        'universe': 'The same synthetic three-month USD acquisition grid with actual-day prospective split units '
                    '(mid-January, mid-February or no split), unfunded-cash, invalid-policy and out-of-horizon '
                    'split perturbations.',
        'costs': 'Exact rational actual-day weighted units and EPS in minor units per share; half-even posting of '
                 'PPA/interest charges; fees expensed, no taxes or cash yield.',
        'horizon': 'Close 2026-01-01 with monthly reports to 2026-04-01; splits weighted by actual days.',
        'baseline': 'session03-independent-accretion-dated-sensitivity-hand-reference',
        'cutoff': lambda c: c['sensitivity']['baseForecast']['transaction']['closingDate'],
        'vintage': lambda c: c['sourceIdentities']['transaction'] + '@'
                             + c['sensitivity']['baseForecast']['transaction']['closingDate'],
        'units': {
            **outcome('accretion-dated-sensitivity'),
            'blockedCellCount': 'scenario cell count',
            'cells.6.computationStatus': 'tagged merger-forecast cell outcome',
            **_units(['base.periods.0.weightedAverageUnits.numerator', 'base.periods.0.weightedAverageUnits.denominator',
                      'base.periods.1.weightedAverageUnits.numerator', 'base.periods.1.weightedAverageUnits.denominator'],
                     'actual-day weighted units exact rational component'),
            **_units(['base.periods.0.proFormaEps.numerator', 'base.periods.0.proFormaEps.denominator',
                      'cells.3.periods.0.proFormaEps.numerator', 'cells.3.periods.0.proFormaEps.denominator'],
                     'USD minor units per weighted share exact rational component'),
            **_units(['base.periods.0.relativeChange.numerator', 'base.periods.0.relativeChange.denominator'],
                     'dimensionless exact rational component'),
            **_units(['base.periods.0.breakEvenFullPeriodAfterTaxSynergyMinor.numerator',
                      'base.periods.0.breakEvenFullPeriodAfterTaxSynergyMinor.denominator'],
                     'USD minor units exact rational component'),
            'base.periods.0.segments.1.days': 'calendar days',
            'base.periods.2.closingSplitFactor.numerator': 'split factor exact rational component',
            'scenarioSourceBasis.closingDate': 'ISO closing date',
        },
    },
    'working-capital-forecast': {
        'module': 'working_capital', 'entry': 'forecast_working_capital', 'cases': working_capital_forecast_cases,
        'experiment': 'GF-M49',
        'universe': 'Synthetic three-month USD receivables/inventory/payables driver chain with collection-shortfall, '
                    'zero-COGS, all-credit-purchase, non-contiguous and impossible-balance perturbations.',
        'costs': 'Integer minor-unit roll-forwards chained period to period; exact rational average-balance day '
                 'ratios; no fees.',
        'horizon': 'Contiguous months 2026-01-01 to 2026-04-01 (31, 28, 31 days); cutoff is the opening-balance date.',
        'baseline': 'session03-independent-working-capital-forecast-hand-reference',
        'cutoff': lambda c: c['periods'][0]['startDate'],
        'vintage': lambda c: c['currency'] + '@' + c['periods'][0]['startDate'],
        'units': {
            'periods.0.closing.receivablesMinor': 'USD minor-unit closing balance',
            'closing.receivablesMinor': 'USD minor-unit closing balance',
            'closing.inventoryMinor': 'USD minor-unit closing balance',
            'closing.payablesMinor': 'USD minor-unit closing balance',
            **_units(['periods.0.ratios.dpo.numerator', 'periods.0.ratios.dpo.denominator',
                      'periods.0.ratios.cashConversionCycle.numerator',
                      'periods.0.ratios.cashConversionCycle.denominator',
                      'periods.1.ratios.dso.numerator', 'periods.1.ratios.dso.denominator'],
                     'exact rational days component'),
            'periods.1.ratios.dio.status': 'tagged ratio status',
            'periods.1.ratios.cashConversionCycle.status': 'tagged ratio status',
            'periods.1.changeWorkingCapitalMinor': 'USD minor units',
            'periods.1.cashGeneratedMinor': 'USD minor units',
            'periods.0.cashGeneratedMinor': 'USD minor units',
            'periods.2.reconciliationResidualMinor': 'USD minor units',
            'errorCode': 'controlled outcome code', 'field': 'input rejection field',
        },
    },
}
