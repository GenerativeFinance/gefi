"""The declaration of reversal-detector-1.2.0 (#166). Version 1.1.0 has none, so this one starts from that of 1.0.0.

Run from anywhere: python3 platform/services/quant-engine/tests/build_reversal_detector_120_declaration.py
"""
from copy import deepcopy

from build_owner_decision_declarations import ACCOUNTABILITY, add, drop, successor
from build_deal_model_declarations import text
from build_reversal_detector_declaration import BAR, INT, NUM, arr, nullable, obj
from build_s11_version_declarations import DECLARATIONS
from gefi_quant import reversal_detector_120

RATE = nullable(obj({'bars': INT(1, 20000), 'top': NUM, 'bottom': NUM}))
WINDOW = obj({'firstBar': BAR, 'lastBar': {'type': 'integer', 'minimum': -500, 'maximum': 20000},
              'unresolvedBarsByPartition': {'type': 'object', 'propertyNames': {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}, 'additionalProperties': BAR}})


def changes(d):
    forms = {form['properties']['computationStatus']['const']: form for form in d['outputSchema']['oneOf']}
    computed, abstained, failed = (forms[k] for k in ('computed_provisional', 'abstained_insufficient_data', 'failed_separation'))
    for form in (computed, abstained, failed):
        add(form, 'resolvedWindow', deepcopy(WINDOW))
    unavailable = deepcopy(failed)
    unavailable['properties'].update(computationStatus={'const': 'unavailable_no_resolved_bars'}, evaluation={'type': 'null'})
    add(unavailable, 'trainingBaseRate', {'type': 'null'})
    d['outputSchema']['oneOf'].append(unavailable)
    for form in (computed, abstained):
        form['properties']['trainingBaseRate'] = deepcopy(RATE)
    add(computed['properties']['partitions']['items'], 'unresolvedBars', BAR)
    computed['properties']['evaluation']['properties']['leadLag']['properties']['median'] = nullable({'type': 'number', 'minimum': -100, 'maximum': 100})
    d['horizon']['partitions'] = ('Training bars whose target window [t-priorBars, t+horizonBars] intersects a test target window are purged, and embargoBars after each test '
                                  'partition are embargoed. Bars without a full window inside the prices are not used. The base rate counts training bars whose outcome window ends inside their partition.')
    d['units']['scores'] += ' trainingBaseRate is the share of the counted training bars that are a top, and a bottom. The baseline of a signal is the rate of its direction.'
    d['units']['leadLag'] = 'The median of an even number of values is the mean of the two middle ones, so it can end in .5.'
    d['rounding']['binary64'] = ('Prices, the required move, probabilities, the threshold and the cost are compared and combined exactly. Each reported score, rate and trade return is then rounded once to '
                                 'binary64. Sums, means and errors over trades use those rounded returns.')
    d['missingValues']['evaluation'] += ' When no training or no test bar has a full window, the status is unavailable_no_resolved_bars.'
    drop(d, 'The registered GF-M54')
    drop(d, 'No registry version')
    d['limitations'] += ['Several signals near one turn each count as right, so precision can be high with few turns found. Read it with recall and the number of signals.',
                         'Trades may overlap. cumulativeNetReturn is their plain sum and not the return of an account.',
                         'Earlier studies of GF-M54 measured reversal-detector-1.0.0. They are not evidence for this version.']


def build():
    declaration, example = successor('reversal-detector-1.0.0', reversal_detector_120, 'reversal_detector', ['test_reversal_detector_120.py', 'test_reversal_detector_110.py'],
                                     'Bars without a full outcome window are not scored, as in 1.1.0. Moves are compared exactly, the base rate is given for each direction and only counts known outcomes, the '
                                     'median is the middle of the values, and trades are in the order of time. Validation, purging and features are those of reversal-detector-1.0.0.', changes)
    declaration.update({**deepcopy(ACCOUNTABILITY), 'prohibitedUses': ['Investment advice, order placement, live trading or a claim that a turn can be predicted.']})
    return declaration, example


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{reversal_detector_120.VERSION}{name}.json').write_text(text(value))
