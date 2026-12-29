#!/usr/bin/env python3
"""Check tracked migration coverage; optionally probe the canonical local web app."""
import argparse
import csv
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / 'platform/docs/architecture'
TRACKED = set(subprocess.check_output(['git', 'ls-files'], cwd=ROOT, text=True).splitlines())
ERRORS = []

def check(ok, message):
    if not ok:
        ERRORS.append(message)

def read_csv(name):
    with (DOCS / name).open(newline='') as stream:
        return list(csv.DictReader(stream))

def tracked(path):
    return path in TRACKED or any(p.startswith(path.rstrip('/') + '/') for p in TRACKED)

def scalar(source, key):
    text = (ROOT / source).read_text()
    header = text.split('---', 2)[1] if text.startswith('---') else ''
    match = re.search(r'^' + key + r':\s*(.+)$', header, re.M)
    return match[1].strip().strip('\"\'') if match else None

def validate():
    services = read_csv('service-ownership.csv')
    contracts = read_csv('contract-migration.csv')
    routes = read_csv('legacy-route-map.csv')
    tasks = (DOCS / 'migration-tasks.md').read_text()
    for collection in [services, contracts, routes]:
        for row in collection:
            check(tracked(row['source_path']), 'Untracked source: ' + row['source_path'])
            check(row['migration_task'] in tasks, 'Missing task: ' + row['migration_task'])
            if 'authority_path' in row:
                check(row['authority_path'].startswith('platform/') and tracked(row['authority_path']), 'Invalid authority: ' + row['authority_path'])
                check(bool(row['owner']), 'Missing module owner: ' + row['source_path'])
            if 'contract_path' in row:
                check(tracked(row['contract_path']), 'Untracked contract: ' + row['contract_path'])
    sources = {r['source_path'] for r in services}
    manifests = {str(Path(p).parent) for p in TRACKED if p.endswith('/package.json') and
                 (re.match(r'platform/(apps|packages)/[^/]+/package.json$', p) or
                  re.match(r'infrastructure/cloudflare/(apps|workers|packages)/[^/]+/package.json$', p) or
                  re.match(r'playground/(apps|packages)/[^/]+/package.json$', p))}
    service_dirs = {'/'.join(p.split('/')[:3]) for p in TRACKED if p.startswith('platform/services/')}
    check(manifests | service_dirs <= sources, 'Missing service ownership: ' + str(sorted((manifests | service_dirs) - sources)))
    check(len(sources) == len(services), 'Duplicate service boundary')
    old_specs = {p for p in TRACKED if p.startswith('api/openapi/') and p.endswith('.yaml')}
    check(old_specs <= {r['source_path'] for r in contracts}, 'Missing old OpenAPI ownership')
    check(len({r['source_path'] for r in contracts}) == len(contracts), 'Duplicate contract source')
    keys = {(r['source_generation'], r['source_path'], r['source_url']) for r in routes}
    check(len(keys) == len(routes), 'Duplicate source route')
    # The old catalogue pages are kept as an archive and are no longer built (#1291).
    ARCHIVED_MODELS = 'archive/2026-jekyll-claims/_models/'
    models = {p for p in TRACKED if p.startswith(ARCHIVED_MODELS) and p.endswith('.md')}
    check(models == {r['source_path'] for r in routes if r['source_path'].startswith(ARCHIVED_MODELS)}, 'Root model source coverage differs')
    for source in models:
        slug = scalar(source, 'slug') or Path(source).stem
        check(('jekyll', source, '/models/' + slug + '/') in keys, 'Missing model URL: ' + source)
    # Independently enumerate explicit published pages and both older routers.
    for source in TRACKED:
        if source.endswith(('.md', '.html')) and ('/' not in source or source.startswith(('app/', 'legal/', 'trust/', 'playground/apps/web/'))):
            url = scalar(source, 'permalink')
            if source in ['index.html', 'playground/apps/web/index.html']:
                url = '/'
            if url:
                generation = 'playground' if source.startswith('playground/') else 'jekyll'
                check((generation, source, url) in keys, 'Missing published URL: ' + source)
        if source.startswith(('_research/', '_posts/')) and source.endswith('.md'):
            check(any(r['source_path'] == source for r in routes), 'Missing collection: ' + source)
    for generation, source in [('legacy-react', 'legacy/client/src/App.tsx'), ('cloudflare-dashboard', 'infrastructure/cloudflare/apps/dashboard/src/App.tsx')]:
        paths = set(re.findall(r'<Route\b[^>]*\bpath="([^"]+)"', (ROOT / source).read_text())) - {'*'}
        check(paths == {r['source_url'] for r in routes if r['source_generation'] == generation}, 'Router coverage differs: ' + source)
    app = 'platform/apps/web/src/app/'
    # Next route groups organize layouts without adding URL segments. Count
    # rendered paths, so moving a public page into (public) preserves its URL.
    existing = {'/' + '/'.join(part for part in p[len(app):].split('/')[:-1]
                               if not (part.startswith('(') and part.endswith(')')))
                for p in TRACKED if p.startswith(app) and p.endswith('/page.tsx')}
    existing.add('/')
    for row in routes:
        state, dest = row['target_state'], row['target_url']
        check(state in {'existing-partial', 'staged', 'retired'}, 'Invalid state: ' + state)
        check((state == 'retired' and not dest) or dest.startswith('/'), 'Invalid target: ' + str(row))
        if state != 'retired':
            check((dest in existing) == (state == 'existing-partial'), 'Target maturity differs from route files: ' + dest)
        check(row['action'] in {'retain-source-until-cutover', 'archive-no-redirect'}, 'Unexpected activated redirect')
    meta = json.loads((ROOT / 'tasks/prompt-library.json').read_text())['meta']
    check(meta.get('canonicalImplementationTarget') == 'platform/apps/web', 'Prompt target drift')
    check(meta.get('canonicalControlApi') == 'platform/apps/api', 'Prompt API target drift')
    print(f'Inventory: {len(services)} boundaries, {len(contracts)} contracts, {len(routes)} source routes, {len(models)} root model pages, {len(existing)} current canonical pages.')


def probe(base):
    # No redirect rules are introduced: absent legacy/detail routes must stay absent.
    expected = {'/': 200, '/models': 200, '/workspace': 200, '/federation': 200, '/privacy': 200,
                '/app/': 308, '/app': 404, '/dashboard/': 308, '/dashboard': 404, '/models/startup-runway-tracker': 404, '/legal/privacy': 404}
    for route, status in expected.items():
        try:
            with urlopen(base.rstrip('/') + route, timeout=45) as response:
                actual, url, location = response.status, response.url, response.headers.get("Location")
        except HTTPError as error:
            actual, url, location = error.code, error.url, error.headers.get("Location")
        check(actual == status, f'HTTP {route}: expected {status}, got {actual}')
        if status == 308:
            check(location == route.rstrip('/'), 'Unexpected normalization target: ' + str(location))
        # Slash normalization is allowed; migration to another path/origin is not.
        check(url.rstrip('/') == (base.rstrip('/') + route).rstrip('/'), 'Unexpected redirect: ' + url)
        print(f'HTTP {route}: {actual} (expected {status})')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--http-base', help='Running canonical web app; probes are read-only')
    args = parser.parse_args()
    validate()
    if args.http_base:
        probe(args.http_base)
    for message in ERRORS:
        print('FAIL: ' + message, file=sys.stderr)
    print('PASS' if not ERRORS else f'FAILED: {len(ERRORS)} checks')
    sys.exit(bool(ERRORS))
