"""Run the GF-M experiments under their newest registered protocol version (#1835).

    python evaluation/gfm_protocol_versions.py OUTPUT_DIR [GF-M19 | GF-M88@v1 ...]

``gfm_protocols/GF-M88.json`` is v1. A later version is ``v2.GF-M88.json`` beside it, and is what runs here; ``@v1``
selects an earlier one, to replay evidence made under it. A later version types the randomness and executes everything
else of the version it supersedes unchanged. An experiment registered since the protocol schema closed (#1268), such as
GF-M36, has a closed document as v1 too: its ``cataloguePlan`` pins the bytes in ``plans/`` that hold what is executed.

A later version may also name a corrected producer (owner decision of 1 January 2027). It pins its own plan,
``plans/v2.GF-M44.json``, with every criterion, metric, limit and resource bound of the version it supersedes. Only the
number of hand-derived checks follows the study. Its measure is ``gfm_measures/v2_gf_m44.py``, or else the earlier one.
``--measures [GF-M44@v1 ...]`` prints the measuring code of each, without running anything.

This selects the protocol; gfm_experiments.py still executes and measures it. That file stays byte-identical because its
digest is part of the measurement identity of every result already retained, and reproducing one compares the digest.
Run directly, it knows only v1, and no experiment that has a plan.
"""
import contextlib
import importlib
import importlib.util
import json
import sys
from pathlib import Path

import gfm_experiments as gfm

PROTOCOLS = gfm.PROTOCOLS
# v2.GF-M88 was registered before streams could be typed, and v3 supersedes it to state them. Only these bytes may omit them.
STREAMS_UNSTATED = {'6a42f1e8ad59d742b4853e6b46e850af0c67e4fff62e2069922d915ed736d677'}


def randomness_in(value):
    """The seeds, generators and streams under every `seed`, `seeds`, `rng` or `stream` key, at any depth."""
    seeds, generators, streams, pending = set(), set(), set(), [value]
    while pending:
        node = pending.pop()
        if isinstance(node, list):
            pending += node
        elif isinstance(node, dict):
            for key, child in node.items():
                if key in ('seed', 'seeds'):
                    seeds.update(str(seed) for seed in (child if isinstance(child, list) else [child]))
                elif key == 'rng':
                    generators.add(str(child))
                elif key == 'stream':
                    streams.add(str(child))
                else:
                    pending.append(child)
    return seeds, generators, streams


def check_randomness(experiment, declared, value, protocol_sha):
    """The typed declaration names exactly the seeds, generator and streams in `value`; a deterministic protocol has none."""
    seeded = declared.get('kind') == 'seeded'
    lists = [declared[key] for key in ('seeds', 'streams') if key in declared]
    allowed = {'kind', 'seeds', 'generator', 'streams'} if seeded else {'kind'}
    if (not seeded and declared.get('kind') != 'deterministic' or set(declared) - allowed or seeded and not {'seeds', 'generator'} <= set(declared)
            or any(not isinstance(row, list) or not row or any(type(n) is not int or n < 0 for n in row) or len(set(row)) != len(row) for row in lists)):
        raise RuntimeError(f'{experiment}: declared randomness is malformed or repeats a value')
    expected = ({str(seed) for seed in declared['seeds']}, {declared['generator']},
                {str(stream) for stream in declared.get('streams', [])}) if seeded else (set(), set(), set())
    found = randomness_in(value)
    if protocol_sha in STREAMS_UNSTATED:
        expected, found = expected[:2], found[:2]
    if found != expected:
        raise RuntimeError(f'{experiment}: declared randomness differs from the seeds, generator and streams the population uses')


def revise(experiment, version, previous, previous_name, previous_sha, document, document_sha):
    """The superseded protocol with this revision's version, registration and typed randomness (#1835).

    The rules of ci/gfm-protocol-revision.mts, which also holds the document to the closed schema."""
    supersedes = document['catalogueRevision']['supersedes']
    if (document['experimentId'], document['version']) != (experiment, version) or supersedes != {
            'path': f'evaluation/gfm_protocols/{previous_name}', 'version': previous['version'], 'sha256': previous_sha}:
        raise RuntimeError(f'{experiment}: protocol {version} does not supersede the registered {previous["version"]}')
    if document['data']['priorAccess']['kind'] != 'previously_viewed':
        raise RuntimeError(f'{experiment}: protocol {version} hides that {previous["version"]} was already executed')
    path, pin = PROTOCOLS / 'plans' / f'{version}.{experiment}.json', document['catalogueRevision'].get('plan')
    if path.is_file() != (pin is not None) or pin is not None and pin != {
            'path': f'evaluation/gfm_protocols/plans/{path.name}', 'sha256': gfm.sha256(path.read_bytes())}:
        raise RuntimeError(f'{experiment}: protocol {version} does not pin the plan in plans/{path.name}')
    if pin is None:
        return typed(experiment, version, previous, document, document_sha, previous['version'])
    return typed(experiment, version, corrected_plan(experiment, version, previous, json.loads(path.read_text()), document), document, document_sha, 'its plan')


CHECKS = 'reference-check-agreement'
KEPT = ('experimentId', 'issue', 'modelDefinitionId', 'declaredBeforeExecution', 'proofStatus', 'statusRule', 'computeBounds')


def corrected_plan(experiment, version, previous, plan, document):
    """The plan of a corrected producer. `planConflict` in ci/gfm-protocol-revision.mts is the same rule."""
    def limits(protocol):
        return {c['id']: (c['metricId'], c['unit'], c['operator'], None if c['id'] == CHECKS else c['threshold']) for c in protocol['criteria']}

    def metrics(protocol):
        return {(m['metricId'], m['unit']) for m in protocol['descriptiveMetrics']}
    if plan['version'] != version or any(plan.get(key) != previous.get(key) for key in KEPT):
        raise RuntimeError(f'{experiment}: the plan of {version} changes the terms of {previous["version"]}')
    if limits(previous).items() - limits(plan).items() or metrics(previous) - metrics(plan):
        raise RuntimeError(f'{experiment}: the plan of {version} changes a limit or drops a metric of {previous["version"]}')
    if (plan['engine'], plan['population']['study']) == (previous['engine'], previous['population']['study']):
        raise RuntimeError(f'{experiment}: the plan of {version} measures the same producer on the same study')
    check_sources(experiment, document, plan)
    return plan


def check_sources(experiment, document, plan):
    studies = [plan['population'], *plan['population'].get('additionalStudies', [])]
    if [(s['name'], s['snapshotSha256']) for s in document['data']['sources']] != [(s['study'], s['inputSha256']) for s in studies]:
        raise RuntimeError(f'{experiment}: the protocol names other studies than its plan')


def planned(experiment, document, document_sha):
    """What the pinned plan executes, with the closed document's registration and typed randomness (#1268)."""
    path = PROTOCOLS / 'plans' / f'{experiment}.json'
    plan = json.loads(path.read_text())
    if (document.get('cataloguePlan') != {'path': f'evaluation/gfm_protocols/plans/{experiment}.json', 'sha256': gfm.sha256(path.read_bytes())}
            or {(d['experimentId'], d['version']) for d in (document, plan)} != {(experiment, 'v1')}):
        raise RuntimeError(f'{experiment}: the protocol does not pin the plan in {path.name}')
    check_sources(experiment, document, plan)
    return typed(experiment, 'v1', plan, document, document_sha, 'its plan')


def typed(experiment, version, previous, document, document_sha, source):
    criteria = [{k: v for k, v in c.items() if k not in ('basis', 'rationale')} for c in document['criteria']]
    metrics = [(m['metricId'], m['unit']) for m in previous['criteria'] + previous['descriptiveMetrics']]
    if criteria != previous['criteria'] or [(m['id'], m['unit']) for m in document['metrics']] != metrics:
        raise RuntimeError(f'{experiment}: protocol {version} changes the criteria or metrics of {source}')
    randomness = document['environment']['randomness']
    check_randomness(experiment, randomness, previous['population'], document_sha)
    return {**previous, 'version': version, 'registeredAt': document['registeredAt'][:10],
            'registeredBy': document['registeredBy'], 'randomness': randomness}


def load_protocol(experiment, version=None):
    """The newest registered version, or the one named, and the digest of its own file."""
    path = PROTOCOLS / f'{experiment}.json'
    later_files = len(list(PROTOCOLS.glob(f'v*.{experiment}.json')))
    if any(not (PROTOCOLS / f'v{n}.{experiment}.json').is_file() for n in range(2, later_files + 2)):
        raise RuntimeError(f'{experiment}: a registered protocol version is missing')
    protocol, digest, number = json.loads(path.read_text()), gfm.sha256(path.read_bytes()), 1
    if 'schemaVersion' in protocol:
        protocol = planned(experiment, protocol, digest)
    while protocol['version'] != version:
        number += 1
        later = PROTOCOLS / f'v{number}.{experiment}.json'
        if not later.is_file():
            if version is not None:
                raise RuntimeError(f'{experiment}: no registered protocol {version}')
            break
        later_digest = gfm.sha256(later.read_bytes())
        protocol = revise(experiment, f'v{number}', protocol, path.name, digest, json.loads(later.read_text()), later_digest)
        path, digest = later, later_digest
    return protocol, digest


def measure_for(experiment, version, first):
    """The measure of this version: its own, or else that of the nearest earlier version. `first` finds the one of v1."""
    for number in range(int(version[1:]), 1, -1):
        name = f"gfm_measures.v{number}_{experiment.lower().replace('-', '_')}"
        if importlib.util.find_spec(name) is not None:
            return importlib.import_module(name).measure
    return first(experiment)


def measures(selections):
    """The measuring code of each selected version, as `gfm_experiments.py --measures` gives it for v1."""
    found, first = {}, gfm.measure_for
    for selection in selections or gfm.experiments():
        experiment, at, version = selection.partition('@')
        version = load_protocol(experiment, version if at else None)[0]['version']
        with executing(measure_for=lambda name, version=version: measure_for(name, version, first)):
            found[experiment] = gfm.measurement_identity(experiment)
    return found


@contextlib.contextmanager
def executing(**replacements):
    """Hand gfm_experiments.run_experiment a selected protocol and a recording runner, then restore its own."""
    saved = {name: getattr(gfm, name) for name in replacements}
    try:
        for name, value in replacements.items():
            setattr(gfm, name, value)
        yield
    finally:
        for name, value in saved.items():
            setattr(gfm, name, value)


def run_experiment(experiment, version=None):
    selected = load_protocol(experiment, version)
    runners = []

    class Recorded(gfm.Runner):
        def __init__(self, spec):
            super().__init__(spec)
            runners.append(self)

    first = gfm.measure_for
    with executing(load_protocol=lambda _: selected, Runner=Recorded, measure_for=lambda name: measure_for(name, selected[0]['version'], first)):
        report = gfm.run_experiment(experiment)
    if 'randomness' in selected[0]:
        # Bound to what was executed, not only to the registered text: every input the model was given.
        check_randomness(experiment, selected[0]['randomness'], [data for run in runners for data, _, _ in run.calls],
                         selected[1])
    return report


def main(argv):
    if not argv:
        print(__doc__, file=sys.stderr)
        return 2
    if argv[0] == '--measures':
        print(json.dumps(measures(argv[1:]), indent=2, sort_keys=True))
        return 0
    output = Path(argv[0])
    output.mkdir(parents=True, exist_ok=True)
    for selection in argv[1:] or gfm.experiments():
        experiment, at, version = selection.partition('@')
        report = run_experiment(experiment, version if at else None)
        (output / f'{experiment}.json').write_text(json.dumps(report, indent=2) + '\n')
        print(f"{experiment}: {report['status']} {report['criterionOutcomes']}")
    # A failed or inconclusive outcome is evidence to admit, not a runner error.
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
