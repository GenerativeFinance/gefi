"""Import-closure ratchet over the model-version declarations (#1240, step 1).

    python ci/import_closure_ratchet.py [<platform root>]

A declaration (services/quant-engine/declarations/*.json) pins its producer file and the files that producer runs
(`producer.dependencies`). ci/model-declarations.mts already computes each pinned producer's import closure and reports,
without failing, the files the producer imports that the declaration does not pin (`closure.missing`). This ratchet reads
the same declarations the same way (a `model-version-declaration` whose producer has a `path` and a `sha256`; its
`dependencies` paths, or none) and computes the closure with the same rule (ci/import_closure.py). It compares the result
with a reviewed allowlist of the declarations that were already incomplete:

- `closure_incomplete`: a declaration not on the allowlist leaves out a module its producer imports;
- `closure_incomplete_beyond_allowlist`: an allowlisted declaration leaves out a module its entry does not allow;
- `allowlisted_now_complete`: an allowlisted declaration is now complete, so its entry must be removed;
- `allowlist_module_now_pinned`: an allowlisted module is now pinned, so the entry must be narrowed;
- `allowlist_unknown`: an entry names no declaration that pins a producer.

Informational during the pilot (#1240: 30 PRs): findings are reported and do not fail. The model owner decides when
IMPORT_CLOSURE_RATCHET_ENFORCED is set; until then the CLI exits 0 with findings and the test reports them.
Prints a JSON report.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from import_closure import closure  # noqa: E402

# Reported, not failed, until the owner decides at the end of the pilot (#1240 owner decisions).
IMPORT_CLOSURE_RATCHET_ENFORCED = False

PRODUCER_PREFIX = 'services/quant-engine/'

# The 17 declarations whose closure was incomplete when the ratchet was introduced (#1240 findings, recomputed on
# 7ea8ec55 with ci/import_closure.py: 96 declarations pin a producer, 17 incomplete). Each entry lists the modules it may
# still leave out, relative to services/quant-engine. Thirteen leave out only gefi_quant/__init__.py; the four with real
# omissions are the #1240 table and are owner-routed (#162, #202, #137, #161). An entry is removed or narrowed as its
# declaration is completed, never widened: a new or wider omission is a finding.
ALLOWLIST: dict[str, tuple[str, ...]] = {
    'carve-out-1.0.0.json': ('gefi_quant/__init__.py',),
    'deposit-behavior-1.0.0.json': ('gefi_quant/__init__.py',),
    'ecl-1.0.0.json': ('gefi_quant/__init__.py',),
    'irrbb-1.0.0.json': ('gefi_quant/__init__.py',),
    'lease-buy-1.0.0.json': ('gefi_quant/__init__.py',),
    'liquidity-stress-1.0.0.json': ('gefi_quant/__init__.py',),
    # GF-M90 (#202): two calculation modules unpinned.
    'lp-treasury-1.0.0.json': ('gefi_quant/__init__.py', 'gefi_quant/cash.py', 'gefi_quant/reference_common.py'),
    # GF-M24 (#137): cap_table.py unpinned.
    'mbo-1.1.0.json': ('gefi_quant/__init__.py', 'gefi_quant/cap_table.py'),
    'portfolio-optimiser-1.0.0.json': ('gefi_quant/__init__.py',),
    'recapitalization-1.0.0.json': ('gefi_quant/__init__.py',),
    'recapitalization-1.1.0.json': ('gefi_quant/__init__.py',),
    'renewable-1.1.0.json': ('gefi_quant/__init__.py',),
    'reserving-intervals-1.0.0.json': ('gefi_quant/__init__.py',),
    'runway-1.0.0.json': ('gefi_quant/__init__.py',),
    # GF-M50 (#162): seven calculation modules unpinned.
    'securitization-stress-1.1.0.json': ('gefi_quant/__init__.py', 'gefi_quant/cap_table.py', 'gefi_quant/cash.py',
                                         'gefi_quant/dated_returns.py', 'gefi_quant/debt.py', 'gefi_quant/discounting.py',
                                         'gefi_quant/reference_common.py', 'gefi_quant/waterfall.py'),
    'spin-off-1.0.0.json': ('gefi_quant/__init__.py',),
    # GF-M49 (#161): cash.py unpinned.
    'working-capital-schedule-1.0.0.json': ('gefi_quant/__init__.py', 'gefi_quant/cash.py'),
}


def pinned_producers(declarations: Path):
    """(file, producer path relative to the producer root, declared dependency paths) for every declaration that pins a
    producer, read as model-declarations.mts reads it."""
    found = []
    for path in sorted(declarations.glob('*.json')):
        if path.name.endswith('-example.json'):
            continue
        body = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(body, dict) or body.get('declaration') != 'model-version-declaration':
            continue  # the legacy fund-cash form has no producer path, so model-declarations.mts computes no closure
        producer = body.get('producer')
        if not isinstance(producer, dict) or not isinstance(producer.get('sha256'), str):
            continue  # pinned elsewhere (`pin: "external"`)
        if not isinstance(producer.get('path'), str) or not producer['path'].startswith(PRODUCER_PREFIX):
            continue
        dependencies = producer.get('dependencies')
        declared = [d.get('path') for d in dependencies if isinstance(d, dict)] if isinstance(dependencies, list) else []
        found.append((path.name, producer['path'][len(PRODUCER_PREFIX):], declared))
    return found


def ratchet(platform_root: Path, allowlist: dict[str, tuple[str, ...]] = ALLOWLIST, declarations: Path | None = None):
    platform_root = Path(platform_root)
    producer_root = platform_root / PRODUCER_PREFIX
    declarations = declarations or producer_root / 'declarations'
    producers, closures, findings, incomplete = pinned_producers(declarations), {}, [], {}
    for name, producer, declared in producers:
        if producer not in closures:
            closures[producer] = closure(producer_root, producer_root / producer)
        listed = {p[len(PRODUCER_PREFIX):] if isinstance(p, str) and p.startswith(PRODUCER_PREFIX) else p for p in declared}
        missing = sorted(set(closures[producer]) - listed)
        if missing:
            incomplete[name] = missing
        allowed = set(allowlist.get(name, ()))
        if name not in allowlist:
            if missing:
                findings.append({'code': 'closure_incomplete', 'declaration': name, 'producer': producer, 'modules': missing})
            continue
        beyond = sorted(set(missing) - allowed)
        if beyond:
            findings.append({'code': 'closure_incomplete_beyond_allowlist', 'declaration': name, 'producer': producer,
                             'modules': beyond})
        if not missing:
            findings.append({'code': 'allowlisted_now_complete', 'declaration': name, 'producer': producer,
                             'modules': sorted(allowed)})
        elif allowed - set(missing):
            findings.append({'code': 'allowlist_module_now_pinned', 'declaration': name, 'producer': producer,
                             'modules': sorted(allowed - set(missing))})
    known = {name for name, _, _ in producers}
    for name in sorted(set(allowlist) - known):
        findings.append({'code': 'allowlist_unknown', 'declaration': name, 'producer': None, 'modules': sorted(allowlist[name])})
    return {
        'enforced': IMPORT_CLOSURE_RATCHET_ENFORCED,
        'totals': {'pinnedProducers': len(producers), 'closureIncomplete': len(incomplete), 'allowlisted': len(allowlist),
                   'findings': len(findings)},
        'incomplete': incomplete,
        'findings': findings,
    }


def describe(finding):
    return f"{finding['code']}:{finding['declaration']}:{','.join(finding['modules'])}"


def main(argv):
    root = Path(argv[0]) if argv else Path(__file__).resolve().parents[1]
    report = ratchet(root)
    print(json.dumps(report, indent=2, sort_keys=True))
    for finding in report['findings']:
        print(f'import_closure_ratchet_finding:{describe(finding)}', file=sys.stderr)
    return 1 if IMPORT_CLOSURE_RATCHET_ENFORCED and report['findings'] else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
