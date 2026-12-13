"""Check the independent artifact inspection rejects changed financial/identity records."""
import copy
import json
import tempfile
from pathlib import Path
from verify_download import verify

source = json.loads(Path(__file__).with_name('downloaded-report.json').read_text())
mutations = {
    'changed period cash': lambda r: r['periods'][20].update(cash=0),
    'changed percentage representation': lambda r: r['assumptions'][2].update(value=3),
    'cross-run citation identity': lambda r: r.update(runId='ANOTHER-RUN'),
    'invented recorded approval': lambda r: r.update(review='approved'),
    'changed comparison direction': lambda r: r['comparison'].update(closingDifference=2124028),
}
with tempfile.TemporaryDirectory() as directory:
    for label, change in mutations.items():
        mutated = copy.deepcopy(source)
        change(mutated)
        file = Path(directory) / 'changed.json'
        file.write_text(json.dumps(mutated))
        try:
            verify(file)
        except AssertionError:
            print(f'REJECTED: {label}')
        else:
            raise AssertionError(f'Accepted {label}')
