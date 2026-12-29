"""The declaration of trend-following-1.3.0 (#163): that of 1.2.0 with the new selection rule.

Run from anywhere: python3 platform/services/quant-engine/tests/build_trend_following_130_declaration.py
"""
from build_deal_model_declarations import text
from build_owner_decision_declarations import add, computed, successor
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED
from gefi_quant import trend_following_130


def changes(d):
    folds = next(form for form in computed(d['outputSchema'])['properties']['walkForward']['oneOf'] if 'folds' in form['properties'])
    add(folds, 'selectionTolerance', {'const': '0.000000000001'})
    d['rounding']['selection'] = 'The first rule whose training return is within 0.000000000001 of the best is selected. testOutcome is read from the reported testNetReturn.'
    # Each version repeats the sentence about activation, so the ones of the earlier versions are left out.
    d['limitations'] = [*(t for t in d['limitations'] if t != NOT_ACTIVATED),
                        'A research equity below 0.000000000001 has too few decimal places left for exact window returns.']


def build():
    return successor('trend-following-1.2.0', trend_following_130, 'trend_following', ['test_trend_following_130.py'],
                     'Every result is that of trend-following-1.2.0, except the rule that a walk-forward fold selects when training returns are '
                     'equal, and the outcome of a flat test period. Rounding decided both before.', changes)


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{trend_following_130.VERSION}{name}.json').write_text(text(value))
