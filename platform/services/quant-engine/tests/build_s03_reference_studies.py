"""Write the Session 03 reference-study inputs with hand-derived expectations.

Cases and their independent derivations live in the s03_reference_cases_*.py modules; no producer
output is copied. Existing inputs are never overwritten: version the next study instead.
"""
import json
import sys
from pathlib import Path

import s03_reference_cases_banking as banking
import s03_reference_cases_grounding as grounding
import s03_reference_cases_infrastructure as infrastructure
import s03_reference_cases_merger_kernels as merger_kernels
import s03_reference_cases_property as property_debt
import s03_reference_cases_runway_regulatory as runway_regulatory
import s03_reference_cases_sensitivities as sensitivities
import s03_reference_cases_transactions as transactions
import s03_reference_cases_venture as venture

FOLDER = Path(__file__).parent / 'reference_studies'
DATE = '2026-12-04'
STUDIES = {**grounding.STUDIES, **banking.STUDIES, **transactions.STUDIES, **venture.STUDIES,
           **property_debt.STUDIES, **runway_regulatory.STUDIES, **merger_kernels.STUDIES,
           **infrastructure.STUDIES, **sensitivities.STUDIES}

if __name__ == '__main__':
    for name in sys.argv[1:] or STUDIES:
        study = STUDIES[name]
        profile = f'{name}-{DATE}'
        path = FOLDER / f'{profile}-inputs.json'
        if path.exists():
            raise ValueError(f'{path.name} exists; version the next study instead')
        spec = {'profile': profile, 'module': study['module'], 'entry': study['entry'], 'cases': study['cases']()}
        path.write_text(json.dumps(spec, indent=2, allow_nan=False) + '\n')
        print(path.name)
