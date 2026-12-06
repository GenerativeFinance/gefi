"""Bounded research execution adapter for the GF-M88 numerical producer."""
from hashlib import sha256
from pathlib import Path
import platform
import sys

from .monte_carlo import monte_carlo
from .reference_common import blocked, fields, metadata

VERSION = 'monte-carlo-run-1.0.0'


def run_monte_carlo(request):
    fields(request, 'configuration requestedAssurance', 'monteCarloRun')
    identity = metadata(request, 'GF-M88', VERSION)
    if request['requestedAssurance'] == 'proof_required':
        return blocked(identity)
    simulation = monte_carlo(request['configuration'])
    return {**identity, 'computationStatus': 'completed', 'scope': 'synthetic_index_simulation',
            'runtimeObservation': {'pythonVersion': platform.python_version(), 'implementation': platform.python_implementation(),
                                   'system': platform.system(), 'machine': platform.machine(), 'libc': list(platform.libc_ver()),
                                   'executableSha256': sha256(Path(sys.executable).read_bytes()).hexdigest()},
            'modelResult': simulation}
