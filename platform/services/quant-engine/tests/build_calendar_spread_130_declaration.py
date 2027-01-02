"""The declaration of calendar-spread-1.3.0 (#175): that of 1.2.0 with the producer, the version and the method replaced.

Run from anywhere: python3 platform/services/quant-engine/tests/build_calendar_spread_130_declaration.py
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import text  # noqa: E402
from build_owner_decision_declarations import successor  # noqa: E402
from build_s11_version_declarations import DECLARATIONS  # noqa: E402
from gefi_quant import calendar_spread_130  # noqa: E402

VERSION = calendar_spread_130.VERSION


def build():
    def changes(d):
        options = [form['properties'] for form in d['outputSchema']['oneOf'] if 'modelPositionValue' in form['properties']]
        if len(options) != 1:
            raise ValueError('one form of the result is about options')
        options[0]['sensitivities']['properties']['method'] = {'const': calendar_spread_130.METHOD}
        d['limitations'] = [line for line in d['limitations'] if not line.startswith(('Amounts are those of', 'No authorised project execution'))]
    return successor('calendar-spread-1.2.0', calendar_spread_130, 'calendar_spread', ['test_calendar_spread_130_study.py', 'test_stale_marks_and_overflow.py'],
                     'Amounts, price ages and refusals are those of calendar-spread-1.2.0. The delta and the vega of two options come from the '
                     'formula and no longer from a difference of two prices.', changes)


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
