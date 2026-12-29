"""What each catalogue model has and lacks, read from the repository (#113, #1542).

    python3 ci/model_inventory.py            # print the report (Markdown)
    python3 ci/model_inventory.py --json     # print the facts behind it

Every entry is copied or counted from a file; nothing is judged here. Where the repository does not state something, the
report says so. The committed copy, docs/financial/model-inventory.md, is a dated snapshot. No check compares it with the
sources, because each model pull request changes them: run this file for the current state.
"""
import argparse, ast, collections, json, re, subprocess
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[1]
QUANT = PLATFORM / 'services/quant-engine'
OWN_FORMS = {'startup-runway-tracker': ('runway-1_0_0', '`/workspace/models`, own form'),
             'fund-cash-flow-modeler': ('fund-cash-model-1_0_0', '`/workspace/models`, own form')}
CALIBRATION = re.compile(r'calibrat|\bfitted\b|\bfitting\b|\bestimated from\b|\btrain(?:ing|ed)\b', re.I)
EVIDENCE = {'experiment_passed': 'experiment passed', 'experiment_failed': 'experiment failed',
            'reference_studies_only': 'reference studies only', 'no_admitted_evidence': 'none admitted'}


def load(path):
    return json.loads((PLATFORM / path).read_text())


def strings(value):
    """Every text inside a JSON value."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, (list, dict)):
        for item in value.values() if isinstance(value, dict) else value:
            yield from strings(item)


def sentence(text):
    """The first sentence of a module's own description, without the model's number in front."""
    text = ' '.join(text.split('\n\n')[0].split())
    text = re.sub(r'^GF-M\d{2}\s*(?:slice \d+\s*)?:?\s*', '', text)
    return re.split(r'(?<=[a-z)`])\.(?:\s|$)', text)[0].rstrip('.')


def module_of(declaration):
    """The engine file that holds the declared entry point."""
    producer = declaration.get('producer')
    entry = producer.get('entry') if isinstance(producer, dict) else None
    paths = [producer.get('path')] if isinstance(producer, dict) else []
    for item in declaration.get('implementation') or []:
        paths.append(item.get('path') if isinstance(item, dict) else None)
    if isinstance(producer, str):
        paths.append(producer)
        entry = entry or producer
    match = re.search(r'gefi_quant[./]([a-z0-9_]+)', ' '.join(filter(None, [entry, *paths])))
    return match.group(1) if match else None


def inputs_of(schema):
    """The input fields. An input with several forms has the fields of all of them, and a field counts as typed when every form types it."""
    defs, forms = schema.get('$defs', {}), [schema] if 'properties' in schema else schema.get('oneOf', [schema])

    def typed(child):
        return isinstance(child, dict) and bool({'type', 'const', 'enum', 'oneOf', 'anyOf', 'allOf', 'properties', 'items'} & set(child) or child.get('$ref', '').rpartition('/')[2] in defs)
    fields = sorted({name for form in forms for name in form.get('properties', {})})
    return {'fields': fields, 'typed': sum(all(typed(form['properties'][name]) for form in forms if name in form.get('properties', {})) for name in fields),
            'closed': all(form.get('additionalProperties') is False for form in forms), 'required': min(len(form.get('required', [])) for form in forms)}


def tests_by_module():
    found = collections.defaultdict(set)
    for path in [*QUANT.glob('tests/test_*.py'), *QUANT.glob('declaration-tests/test_*.py'), *(PLATFORM / 'evaluation/tests').glob('test_*.py')]:
        text = path.read_text()
        names = set(re.findall(r'gefi_quant\.([a-z0-9_]+)', text))
        for listed in re.findall(r'from gefi_quant import (\([^)]*\)|[^\n#]+)', text):
            names |= set(re.findall(r'(?:^|,)\s*([a-z0-9_]+)', listed.strip('()')))
        for name in names:
            found[name].add(path.name)
    return found


def inventory():
    register = load('docs/financial/model-evidence-register.json')
    replays = {row['version'] for row in load('ci/declared-version-replays.json')['rows']}
    dataset = re.search(r'datasetRunVersions = new Set\(\[([^\]]*)\]', (PLATFORM / 'apps/web/src/lib/m8/dataset-run-selection.ts').read_text())
    dataset = set(re.findall(r'"([^"]+)"', dataset.group(1)))
    faults = collections.defaultdict(int)
    for path in (PLATFORM / 'ci/financial-faults').glob('*.json'):
        for fault in load(path)['faults']:
            if fault['old'] != fault['new']:
                faults[Path(fault['file']).stem] += 1
    tests, rows = tests_by_module(), []
    for model in register['models']:
        versions = []
        for entry in model['declaredVersions']:
            declaration = load(QUANT / 'declarations' / entry['file'])
            module = module_of(declaration)
            source = QUANT / 'gefi_quant' / f'{module}.py'
            doc = ast.get_docstring(ast.parse(source.read_text())) if module and source.is_file() else None
            texts = [part.strip() for text in strings({key: value for key, value in declaration.items() if not key.endswith('Schema') and key not in ('producer', 'evidence', 'errors')})
                     for part in re.split(r'(?<=[.;])\s', text)]
            data = declaration.get('dataRequirement')
            versions.append({
                'version': entry['version'], 'relation': entry['relation'], 'module': module, 'method': sentence(doc) if doc else None,
                'input': inputs_of(declaration['inputSchema']), 'output': len(declaration['outputSchema'].get('properties', {})) or len(declaration['outputSchema'].get('oneOf', [])),
                'dataRequirement': data.get('kind') if isinstance(data, dict) else data, 'calibration': [text for text in texts if CALIBRATION.search(text)][:2],
                'units': 'units' in declaration or 'semantics' in declaration, 'horizon': 'horizon' in declaration or 'semantics' in declaration, 'missingValues': 'missingValues' in declaration,
                'example': (QUANT / 'declarations' / entry['file'].replace('.json', '-example.json')).is_file(), 'replayed': entry['version'] in replays,
                'tests': sorted(tests.get(module, ())), 'faults': faults.get(module, 0), 'route': entry['version'].replace('.', '_') in model['routedApiVersions']})
        page = 'recorded results only'
        if model['routedApiVersions']:
            own = OWN_FORMS.get(model['slug'])
            page = own[1] if own and own[0] in model['routedApiVersions'] else '`/workspace/models`'
            if dataset & set(model['routedApiVersions']):
                page += ', `/workspace/datasets`'
        rows.append({'id': model['experimentId'], 'name': model['name'], 'slug': model['slug'], 'family': model['family'], 'issue': model['issue'], 'owner': model['owner'],
                     'evidence': model['evidenceState'], 'studies': len(model['referenceStudies']) + len(model['registeredStudies']),
                     'routed': model['routedApiVersions'], 'page': page, 'versions': versions, 'gaps': []})
        rows[-1]['gaps'] = gaps(rows[-1])
    return rows


def gaps(row):
    """What stands between the model and a run in an approved project, first thing first."""
    found = []
    if not row['versions']:
        return ['no declared version']
    if not any(version['input']['typed'] == len(version['input']['fields']) for version in row['versions']):
        found.append('inputs without types')
    if row['evidence'] != 'experiment_passed':
        found.append({'experiment_failed': 'its experiment failed', 'reference_studies_only': 'no registered experiment'}.get(row['evidence'], 'no admitted evidence'))
    elif not any(version['relation'] == 'admitted_version' for version in row['versions']):
        earlier = any(version['relation'] == 'revision_of_admitted' for version in row['versions'])
        found.append('the passed experiment measured ' + ('an earlier version' if earlier else 'another calculation of this model'))
    if not row['routed']:
        found.append('no API version')
    return found


def cell(text):
    return str(text).replace('|', '\\|')


def report(rows, revision):
    versions = [version for row in rows for version in row['versions']]
    count = lambda test: sum(1 for row in rows if test(row))
    evidence = collections.Counter(row['evidence'] for row in rows)
    ready = [row for row in rows if row['evidence'] == 'experiment_passed' and not row['routed'] and any(v['relation'] == 'admitted_version' for v in row['versions'])]
    lines = ['# Model inventory', '', f'A snapshot at `{revision}`, printed by `python3 ci/model_inventory.py`. Run that for the current state.', '',
             'Every entry is copied or counted from the repository. It shows what exists, not whether a model is right.', '', '## Summary', '',
             f'- {len(rows)} models, {len(versions)} declared versions. {count(lambda row: not row["versions"])} models have no declared version.',
             f'- Evidence: {evidence["experiment_passed"]} models have a passed registered experiment, {evidence["experiment_failed"]} a failed one, '
             f'{evidence["reference_studies_only"]} have reference studies only and {evidence["no_admitted_evidence"]} have none admitted. The experiments use synthetic inputs.',
             f'- {count(lambda row: row["routed"])} models have a version that the API can run in a project, once the project has adopted its evidence and activated it. No API is hosted.',
             f'- {len(ready)} more have a passed experiment on a declared version and no API version: {", ".join(row["id"] for row in ready) or "none"}.',
             f'- {sum(v["replayed"] for v in versions)} of {len(versions)} versions have a named test that recalculates their published result.',
             f'- The evidence register names an owner for {count(lambda row: row["owner"] != "unassigned")} models. This tool finds no record of an independent review of any model, so treat every model as still needing one.', '',
             '## Models', '',
             '"Gaps" lists what is missing before a run in a project. "Tests" counts test files that import the engine module; "faults" counts recorded faults that its tests must catch.', '',
             '| Id | Model | Issue | Versions | Evidence | Studies | API version | Page that runs it | Tests | Faults | Gaps |', '|---|---|---|---|---|---|---|---|---|---|---|']
    for row in rows:
        modules = {version['module']: version for version in row['versions']}
        lines.append('| ' + ' | '.join(map(cell, [row['id'], f'{row["name"]} ({row["family"]})', f'#{row["issue"]}' if row['issue'] else '—', len(row['versions']),
            EVIDENCE[row['evidence']], row['studies'], ', '.join(f'`{item}`' for item in row['routed']) or 'none', row['page'],
            len({name for version in modules.values() for name in version['tests']}), sum(version['faults'] for version in modules.values()), '; '.join(row['gaps']) or 'none'])) + ' |')
    lines += ['', '## Versions', '',
              '"Method" is the first sentence of the engine module. "Inputs" gives the declared top-level fields and how many state a type. '
              '"Calibration" quotes what the declaration says about fitting or training, often that there is none. "None stated" does not mean that none is needed. '
              '"Outputs" counts the declared top-level fields, or the alternatives when the result has several forms.', '',
              '| Id | Version | Method | Engine | Inputs | Outputs | Data | Calibration | States |', '|---|---|---|---|---|---|---|---|---|']
    for row in rows:
        for version in row['versions']:
            fields = version['input']['fields']
            shown = ', '.join(fields[:8]) + (f' and {len(fields) - 8} more' if len(fields) > 8 else '')
            stated = [name for key, name in (('units', 'units'), ('horizon', 'horizon'), ('missingValues', 'missing values'), ('example', 'example'), ('replayed', 'replay test')) if version[key]]
            lines.append('| ' + ' | '.join(map(cell, [row['id'], f'`{version["version"]}`', version['method'] or 'not stated', f'`{version["module"]}`' if version['module'] else 'not found',
                f'{shown or "none"} ({version["input"]["typed"]} of {len(fields)} typed)', version['output'], version['dataRequirement'] or 'not declared', ' '.join(version['calibration']) or 'none stated', ', '.join(stated) or 'none'])) + ' |')
    return '\n'.join(lines) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--json', action='store_true')
    options = parser.parse_args()
    rows = inventory()
    if options.json:
        print(json.dumps(rows, indent=1))
        return
    revision = subprocess.run(['git', 'rev-parse', '--short=9', 'HEAD'], cwd=PLATFORM, capture_output=True, text=True, check=True).stdout.strip()
    print(report(rows, revision), end='')


if __name__ == '__main__':
    main()
