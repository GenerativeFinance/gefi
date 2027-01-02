"""GF-M88 correlated random index paths 1.1.0: the numbers of 1.0.0, in a result that a project can keep (#200).

1.0.0 takes no wish for a proof, and its result has no digest of the input and no status. The adapter
monte-carlo-run-1.0.0 added them, and also facts about the computer that ran it. Those change with every update of that
computer, and the record of a run keeps them already. Here the fields of the simulation stay on the first level, and
every number is that of 1.0.0, which is called unchanged.
"""
from .cash import NumericalError
from .monte_carlo import monte_carlo as version_100
from .reference_common import blocked, metadata

VERSION = 'monte-carlo-1.1.0'


def monte_carlo(c):
    if not isinstance(c, dict) or 'requestedAssurance' not in c:
        raise NumericalError('INPUT_FIELDS', 'monteCarlo')
    meta = metadata(c, 'GF-M88', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    result = version_100({key: value for key, value in c.items() if key != 'requestedAssurance'})
    del result['runtimeStatus']
    return {**result, **meta, 'computationStatus': 'computed'}
