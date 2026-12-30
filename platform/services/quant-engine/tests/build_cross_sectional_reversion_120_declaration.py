"""The declaration of cross-sectional-reversion-1.2.0 (#164): that of 1.1.0 with the rule for shorts and the selection rule.

Run from anywhere: python3 platform/services/quant-engine/tests/build_cross_sectional_reversion_120_declaration.py
"""
from copy import deepcopy

from build_owner_decision_declarations import add, computed, drop, successor
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED
from build_deal_model_declarations import text
from gefi_quant import cross_sectional_reversion_120


def changes(d):
    out = computed(d['outputSchema'])
    add(out, 'shortRule', {'const': 'borrowable_on_formation_date_and_on_every_date_that_opens_or_enlarges'})
    row = out['properties']['dated']['items']
    add(row, 'notBorrowable', deepcopy(row['properties']['notTraded']))
    folds = next(form for form in out['properties']['walkForward']['oneOf'] if 'folds' in form['properties'])
    add(folds, 'selectionTolerance', {'const': '0.000000000001'})
    for form in out['properties']['halfLife']['oneOf']:
        if form['properties']['status'].get('const') == 'estimated_conditional_on_declared_threshold':
            form['properties']['tStatistic'] = {'oneOf': [{'type': 'number'}, {'type': 'null'}]}
    d['rounding']['selection'] = 'The first candidate whose training return is within 0.000000000001 of the best is selected.'
    d['missingValues']['delistings'] = d['missingValues']['delistings'].replace('A held asset with a missing next return is an error',
                                                                                'An asset that is really held and has no next return is an error')
    drop(d, 'The registered GF-M52-NESTED')
    drop(d, 'Linear turnover cost')
    # Each version repeats the sentence about activation, so the one of the earlier version is left out.
    d['limitations'] = [*(t for t in d['limitations'] if t != NOT_ACTIVATED),
                        'Linear turnover cost and a flat borrow fee per date only: no market impact, no forced return of borrowed assets, no interest on cash, margin or capacity.',
                        'While a wanted short cannot be borrowed, the portfolio is not neutral. notBorrowable lists these names, and netExposure shows the difference.',
                        'Earlier studies of GF-M52 measured cross-sectional-reversion-1.0.0. They are not evidence for this version.']


def build():
    return successor('cross-sectional-reversion-1.1.0', cross_sectional_reversion_120, 'cross_sectional_reversion', ['test_cross_sectional_reversion_120.py'],
                     'Formation, weights and costs are those of cross-sectional-reversion-1.1.0. A short is only opened or enlarged on a date on which the asset can be '
                     'borrowed, an asset that was never held needs no return, and rounding no longer decides between equal candidates.', changes)


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{cross_sectional_reversion_120.VERSION}{name}.json').write_text(text(value))
