"""Execute the pre-registered GF-M19..GF-M24 experiments (Session 02, s02).

    python evaluation/gfm_experiments.py OUTPUT_DIR [GF-M19 | GF-M88@v1 ...]

Each protocol in ``gfm_protocols/`` was committed before this runner existed. The runner
executes the registered population (the frozen reference study plus the declared
perturbation grid) against the quant-engine models, measures every registered metric, and
evaluates only the registered criteria. Descriptive metrics are reported without thresholds.
An experiment runs under its newest protocol version; ``@v1`` selects an earlier one, to replay evidence made under it.

Invariants are recomputed here from inputs and outputs with exact rationals; they do not
read the engine's own residual fields. Proof stays ``unsupported_complete_workload`` and no
statement about predictive or investment utility is made.
"""
import copy
import hashlib
import importlib
import importlib.util
import json
import math
import platform as host
import re
import sys
from fractions import Fraction as F
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROTOCOLS = HERE / 'gfm_protocols'
QUANT = HERE.parent / 'services' / 'quant-engine'
STUDIES = QUANT / 'tests' / 'reference_studies'
for _path in (QUANT, HERE):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from gefi_quant.cash import NumericalError  # noqa: E402

LIMITATIONS = [
    'Deterministic arithmetic experiment over public synthetic hand-constructed cases; no market, customer or personal data.',
    'Supplied priorities, accounting policies and assumptions are not adjudicated legal, accounting or tax conclusions.',
    'Complete-workload proof is unsupported_complete_workload; no proof or privacy claim is made.',
    'Passing invariants is not evidence of predictive accuracy or investment utility.',
]


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def sha256(data):
    return hashlib.sha256(data if isinstance(data, bytes) else data.encode()).hexdigest()


def rational(value):
    return F(int(value['numerator']), int(value['denominator']))


def randomness_in(value):
    """The seeds and generators under every `seed`, `seeds` or `rng` key, at any depth."""
    seeds, generators, pending = set(), set(), [value]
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
                else:
                    pending.append(child)
    return seeds, generators


def check_randomness(experiment, declared, value):
    """The typed declaration names exactly the seeds and generator in `value`; a deterministic protocol has none."""
    seeded = declared['kind'] == 'seeded'
    expected = ({str(seed) for seed in declared['seeds']}, {declared['generator']}) if seeded else (set(), set())
    if randomness_in(value) != expected:
        raise RuntimeError(f'{experiment}: declared randomness differs from the seeds and generator the population uses')


def revise(experiment, version, previous, previous_name, previous_sha, document):
    """The superseded protocol with this revision's version, registration and typed randomness (#1835).

    The rules of ci/gfm-protocol-revision.mts, which also holds the document to the closed schema."""
    supersedes = document['catalogueRevision']['supersedes']
    if (document['experimentId'], document['version']) != (experiment, version) or supersedes != {
            'path': f'evaluation/gfm_protocols/{previous_name}', 'version': previous['version'], 'sha256': previous_sha}:
        raise RuntimeError(f'{experiment}: protocol {version} does not supersede the registered {previous["version"]}')
    criteria = [{k: v for k, v in c.items() if k not in ('basis', 'rationale')} for c in document['criteria']]
    metrics = [(m['metricId'], m['unit']) for m in previous['criteria'] + previous['descriptiveMetrics']]
    if criteria != previous['criteria'] or [(m['id'], m['unit']) for m in document['metrics']] != metrics:
        raise RuntimeError(f'{experiment}: protocol {version} changes the criteria or metrics of {previous["version"]}')
    randomness = document['environment']['randomness']
    check_randomness(experiment, randomness, previous['population'])
    return {**previous, 'version': version, 'registeredAt': document['registeredAt'][:10],
            'registeredBy': document['registeredBy'], 'randomness': randomness}


def load_protocol(experiment, version=None):
    """The newest registered version, or the one named, and the digest of its own file."""
    path = PROTOCOLS / f'{experiment}.json'
    protocol, digest, number = json.loads(path.read_text()), sha256(path.read_bytes()), 1
    while protocol['version'] != version:
        number += 1
        later = PROTOCOLS / f'{experiment}.v{number}.json'
        if not later.is_file():
            if version is not None:
                raise RuntimeError(f'{experiment}: no registered protocol {version}')
            break
        protocol = revise(experiment, f'v{number}', protocol, path.name, digest, json.loads(later.read_text()))
        path, digest = later, sha256(later.read_bytes())
    return protocol, digest


def load_study(protocol, population=None):
    """Load the registered frozen study (or an entry of population.additionalStudies), refusing any change."""
    population = population or protocol['population']
    path = STUDIES / f"{population['study']}-inputs.json"
    if sha256(path.read_bytes()) != population['inputSha256']:
        raise RuntimeError(f"{protocol['experimentId']}: frozen study input changed after registration")
    spec = json.loads(path.read_text())
    if [case['id'] for case in spec['cases']] != population['caseIds']:
        raise RuntimeError(f"{protocol['experimentId']}: registered case population differs")
    return spec


class Runner:
    """Run a model entry point, recording every call so re-execution can be compared."""

    def __init__(self, spec):
        self.function = getattr(importlib.import_module('gefi_quant.' + spec['module']), spec['entry'])
        self.calls = []

    def __call__(self, data):
        supplied = copy.deepcopy(data)
        try:
            observed = self.function(supplied)
        except NumericalError as error:
            observed = {'errorCode': error.code, 'field': error.field}
        self.calls.append((copy.deepcopy(data), canonical(observed), supplied == data))
        return observed

    def reexecution_mismatches(self):
        mismatches = 0
        for data, first, unchanged in self.calls:
            supplied = copy.deepcopy(data)
            try:
                again = self.function(supplied)
            except NumericalError as error:
                again = {'errorCode': error.code, 'field': error.field}
            mismatches += (canonical(again) != first) or not unchanged or supplied != data
        return mismatches


def check_agreement(spec, run):
    matched = total = 0
    observed = {}
    for case in spec['cases']:
        result = observed[case['id']] = run(case['input'])
        for check in case['checks']:
            total += 1
            actual = result
            try:
                for part in check['path'].split('.'):
                    actual = actual[int(part)] if isinstance(actual, list) else actual[part]
            except (KeyError, IndexError, TypeError, ValueError):
                continue
            if 'absoluteTolerance' in check:
                ok = type(actual) in (int, float) and math.isfinite(actual) and abs(actual - check['expected']) <= check['absoluteTolerance']
            else:
                ok = actual == check['expected']
            matched += bool(ok)
    return matched, total, observed


def unavailable(id, unit, reason=None):
    """A registered metric with no value. Either the protocol registered it as unavailable for this population (no
    reason needed here: the protocol's availability text is the reason), or this execution could not measure it, in
    which case the measure must say why. The reason travels in the report, never inside the metric itself."""
    entry = {'id': id, 'value': None, 'unit': unit, 'denominator': None, 'interval': None}
    if reason is not None:
        if not str(reason).strip():
            raise ValueError(f'{id}: an unmeasured metric needs a reason')
        entry[UNMEASURED_REASON] = str(reason)
    return entry


UNMEASURED_REASON = '_unmeasuredReason'


def unavailable_metrics(experiment, protocol, metrics):
    """Move every reason out of the metrics; refuse a null that neither the protocol nor the execution explains."""
    declared = {d['metricId']: d['availability'] for d in protocol['descriptiveMetrics'] if 'availability' in d}
    reasons = {}
    for entry in metrics:
        reason = entry.pop(UNMEASURED_REASON, None)
        if entry['value'] is not None:
            if entry['id'] in declared or reason is not None:
                raise RuntimeError(f"{experiment}: {entry['id']} is registered or reported unavailable but has a value")
        elif entry['id'] in declared:
            reasons[entry['id']] = {'source': 'protocol', 'reason': declared[entry['id']]}
        elif reason is not None:
            reasons[entry['id']] = {'source': 'execution', 'reason': reason}
        else:
            raise RuntimeError(f"{experiment}: registered metric {entry['id']} was never measured")
    return dict(sorted(reasons.items()))


def metric(id, value, unit, denominator=None):
    value = float(value)
    if not math.isfinite(value):
        raise RuntimeError(f'{id}: non-finite measurement')
    return {'id': id, 'value': value, 'unit': unit, 'denominator': denominator, 'interval': None}


def cases_of(spec, ids):
    return {case['id']: case['input'] for case in spec['cases'] if case['id'] in ids}


# --- GF-M19 liquidation -------------------------------------------------------------------

def gf_m19(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']['recoveryScalePpm']
    computed = [case for case in spec['cases'] if observed[case['id']].get('computationStatus') == 'computed']
    residual, overpaid, points = F(0), 0, 0
    recovery = {}
    for case in computed:
        for scale in grid:
            data = copy.deepcopy(case['input'])
            for asset in data['assets']:
                asset['recoveryPpm'] = asset['recoveryPpm'] * scale // 1_000_000
            out = run(data)
            if out.get('computationStatus') != 'computed':
                continue
            points += 1
            claims = out['claims']
            allocated = sum(int(c['paidMinor']) + int(c['reservedMinor']) for c in claims) + int(out['retainedResidualMinor'])
            residual = max(residual, abs(max(int(out['netEstateCashMinor']), 0) - allocated))
            allowed = {c['id']: int(c['allowedClaimMinor']) for c in data['claims']}
            overpaid += sum(int(c['paidMinor']) + int(c['reservedMinor']) > allowed[c['id']] for c in claims)
            if case['id'] == 'reference-seniority':
                recovery[scale] = (F(sum(int(c['paidMinor']) for c in claims), sum(allowed.values())), int(out['netEstateCashMinor']))
    unresolved = 0
    for case in spec['cases']:
        out = observed[case['id']]
        unresolved += int(out.get('unresolvedPriorityCount', 0)) + sum(bool(c.get('contested')) for c in case['input'].get('claims', []))
        unresolved += out.get('computationStatus') != 'computed'
    ratios = [r for r, _ in recovery.values()]
    return [
        metric('allocation-residual-max', residual, 'USD minor units', points),
        metric('overpaid-claim-count', overpaid, 'claims', points),
        metric('scenario-recovery-dispersion', max(ratios) - min(ratios), 'ratio'),
        metric('valuation-sensitivity', recovery[1_000_000][1] - recovery[750_000][1], 'USD minor units'),
        metric('unresolved-input-count', unresolved, 'inputs'),
    ]


# --- GF-M20 real options ------------------------------------------------------------------

def black_scholes_call(s, k, r, q, sigma, t):
    d1 = (math.log(s / k) + (r - q + sigma * sigma / 2) * t) / (sigma * math.sqrt(t))
    d2 = d1 - sigma * math.sqrt(t)
    n = lambda x: (1 + math.erf(x / math.sqrt(2))) / 2
    return s * math.exp(-q * t) * n(d1) - k * math.exp(-r * t) * n(d2)


def gf_m20(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'one-step-european-call', 'american-abandonment-64'})
    call, abandon = base['one-step-european-call'], base['american-abandonment-64']
    closed = black_scholes_call(int(call['assetValueMinor']), int(call['exerciseCostMinor']), call['annualRiskFreeRatePpm'] / 1e6,
                                call['annualYieldPpm'] / 1e6, call['annualVolatilityPpm'] / 1e6, 1.0)
    values = {}
    for steps in grid['europeanCallSteps']:
        values[steps] = run(dict(call, steps=steps))['optionValueMinor']
    boundary = []
    for steps in grid['abandonBoundarySteps']:
        out = run(dict(abandon, steps=steps))
        row = next(b for b in out['decisionBoundary'] if b['timeYears'] == 0.5)
        boundary.append(row['maximumExerciseStateMinor'])
    stability = max(abs(a - b) for a in boundary for b in boundary)
    policy = run(dict(abandon, steps=512))['flexiblePolicyValueMinor']
    bump = grid['sensitivityBumps']
    at = lambda **change: run(dict(call, steps=512, **change))['optionValueMinor']
    negative = comparable = 0
    for case in spec['cases']:
        out = observed[case['id']]
        if str(out.get('computationStatus', '')).startswith('computed') and out.get('restrictedComparisonStatus') == 'comparable':
            comparable += 1
            negative += out['flexiblePolicyValueMinor'] < out['restrictedPolicyValueMinor'] - 1e-9
    return [
        metric('convergence-error-512', abs(values[512] - closed), 'USD minor units'),
        metric('decision-boundary-stability', stability, 'USD minor units'),
        metric('negative-flexibility-count', negative, 'cases', comparable),
        metric('policy-value', policy, 'USD minor units'),
        metric('volatility-sensitivity', at(annualVolatilityPpm=call['annualVolatilityPpm'] + bump['annualVolatilityPpm']) - values[512], 'USD minor units'),
        metric('discount-rate-sensitivity', at(annualRiskFreeRatePpm=call['annualRiskFreeRatePpm'] + bump['annualRiskFreeRatePpm']) - values[512], 'USD minor units'),
        metric('timing-sensitivity', at(expiryDate='2027-01-31') - values[512], 'USD minor units'),
    ]


# --- GF-M21 merger ------------------------------------------------------------------------

def merger_residuals(data, out):
    sheet = out['closingBalanceSheet']
    return (
        abs(int(out['sourcesMinor']) - int(out['cashUsesMinor']) - int(out['retainedFinancingCashMinor']) + int(out['fundingGapMinor'])),
        abs(int(sheet['cashMinor']) + int(sheet['otherAssetsMinor']) - int(sheet['debtMinor']) - int(sheet['otherLiabilitiesMinor']) - int(sheet['equityMinor'])),
        abs(rational(out['closingUnitsExact']) - int(data['buyer']['units']) - rational(out['newUnitsExact'])),
        abs(rational(out['proFormaOperatingCashFlowExactMinor']) - rational(out['proFormaNetIncomeExactMinor']) - rational(out['netIncomeToOperatingCashBridgeMinor'])),
    )


def gf_m21(protocol, spec, run, observed):
    worst = [F(0)] * 4
    computed = 0
    for case in spec['cases']:
        out = observed[case['id']]
        if str(out.get('computationStatus', '')).startswith('computed'):
            computed += 1
            worst = [max(a, b) for a, b in zip(worst, merger_residuals(case['input'], out))]
    bump = protocol['population']['perturbationGrid']['synergyBumpMinor']
    cash = cases_of(spec, {'cash-deal'})['cash-deal']
    bumped = run(dict(cash, fullPeriodAfterTaxSynergyMinor=str(int(cash['fullPeriodAfterTaxSynergyMinor']) + bump)))
    base = observed['cash-deal']
    for name in ('cash-deal', 'stock-deal', 'stub-period-mixed-deal'):
        data = cases_of(spec, {name})[name]
        out = run(dict(data, fullPeriodAfterTaxSynergyMinor=str(int(data['fullPeriodAfterTaxSynergyMinor']) + bump)))
        if str(out.get('computationStatus', '')).startswith('computed'):
            computed += 1
            worst = [max(a, b) for a, b in zip(worst, merger_residuals(data, out))]
    standalone = F(int(cash['buyer']['fullPeriodNetIncomeMinor']), int(cash['buyer']['units']))
    proforma = rational(base['proFormaNetIncomeExactMinor']) / rational(base['weightedAverageUnitsExact'])
    sheet = base['closingBalanceSheet']
    gaps = [int(observed[c['id']].get('fundingGapMinor', 0)) for c in spec['cases']]
    unresolved = 0
    for case in spec['cases']:
        out = observed[case['id']]
        allocation = out.get('purchaseAllocation') or {}
        unresolved += len(allocation.get('unresolvedValuationIds', [])) + (int(allocation.get('bargainAmountRequiringReviewMinor', '0')) > 0)
        unresolved += not str(out.get('computationStatus', '')).startswith('computed')
    return [
        metric('sources-uses-residual-max', worst[0], 'USD minor units', computed),
        metric('balance-sheet-residual-max', worst[1], 'USD minor units', computed),
        metric('share-issuance-residual-max', worst[2], 'units', computed),
        metric('cash-flow-linkage-residual-max', worst[3], 'USD minor units', computed),
        metric('funding-need-max', max(gaps), 'USD minor units'),
        metric('eps-effect-cash-deal', proforma - standalone, 'USD minor units per unit'),
        metric('leverage-cash-deal', F(int(sheet['debtMinor']), int(sheet['equityMinor'])), 'ratio'),
        metric('synergy-sensitivity', rational(bumped['proFormaNetIncomeExactMinor']) - rational(base['proFormaNetIncomeExactMinor']), 'USD minor units'),
        metric('unresolved-accounting-count', unresolved, 'items'),
    ]


# --- GF-M22 accretion / dilution ----------------------------------------------------------

def gf_m22(protocol, spec, run, observed):
    eps_residual, break_even, points = F(0), F(0), 0
    table = 0
    grid = protocol['population']['perturbationGrid']['synergyGridMinor']
    for case in spec['cases']:
        out = observed[case['id']]
        if not str(out.get('computationStatus', '')).startswith('computed'):
            continue
        merger, eps = out['merger'], out['eps']
        proforma = rational(merger['proFormaNetIncomeExactMinor']) / rational(merger['weightedAverageUnitsExact'])
        eps_residual = max(eps_residual, abs(rational(eps['proForma']) - proforma),
                           abs(rational(eps['absoluteChange']) - (rational(eps['proForma']) - rational(eps['standalone']))))
        level = int(case['input']['transaction']['fullPeriodAfterTaxSynergyMinor'])
        up = run(dict(case['input'], transaction=dict(case['input']['transaction'], fullPeriodAfterTaxSynergyMinor=str(level + 10))))
        slope = (rational(up['eps']['proForma']) - rational(eps['proForma'])) / 10
        if slope:
            points += 1
            target = rational(out['breakEvenFullPeriodAfterTaxSynergyMinor'])
            break_even = max(break_even, abs(rational(eps['proForma']) + slope * (target - level) - rational(eps['standalone'])))
    for name in ('cash-deal', 'stock-deal', 'mixed-deal'):
        data = cases_of(spec, {name})[name]
        level = int(data['transaction']['fullPeriodAfterTaxSynergyMinor'])
        for offset in grid:
            out = run(dict(data, transaction=dict(data['transaction'], fullPeriodAfterTaxSynergyMinor=str(level + offset))))
            table += str(out.get('computationStatus', '')).startswith('computed')
    flags = sum(str(observed[c['id']].get('computationStatus', '')).startswith('computed')
                and observed[c['id']]['eps']['relativeChangeStatus'] != 'defined' for c in spec['cases'])
    return [
        metric('eps-reconciliation-residual-max', eps_residual, 'USD minor units per unit'),
        metric('break-even-error-max', break_even, 'USD minor units per unit', points),
        metric('sensitivity-table-points', table, 'points'),
        metric('noninterpretable-percentage-count', flags, 'cases'),
    ]


# --- GF-M23 LBO ---------------------------------------------------------------------------

def lbo_checks(out):
    negative = sum(int(f['closingPrincipalMinor']) < 0 for p in out['debtSchedule']['periods'] for f in p['facilities'] if 'closingPrincipalMinor' in f)
    exit_residual = abs(int(out['exitAvailableMinor']) - int(out['exitCostsPaidMinor']) - int(out['creditorPayoutMinor'])
                        - int(out['equityProceedsMinor']) - int(out['exitResidualMinor']))
    return negative, exit_residual


def gf_m23(protocol, spec, run, observed):
    negative, exit_residual, entry, points, irr_flags = 0, 0, 0, 0, 0
    coverage = []
    outputs = [observed[c['id']] for c in spec['cases']]
    base = cases_of(spec, {'sweep-and-exit'})['sweep-and-exit']
    irr = {}
    for scale in protocol['population']['perturbationGrid']['exitValueScalePpm']:
        out = run(dict(base, exitEnterpriseValueMinor=str(int(base['exitEnterpriseValueMinor']) * scale // 1_000_000)))
        outputs.append(out)
        if out.get('computationStatus') == 'computed' and out['irr'].get('status') == 'unique':
            irr[scale] = out['irr']['annualRate']
    for out in outputs:
        if out.get('computationStatus') != 'computed':
            continue
        points += 1
        n, r = lbo_checks(out)
        negative, exit_residual = negative + n, max(exit_residual, r)
        entry = max(entry, abs(int(out['sourcesMinor']) - int(out['usesMinor'])))
        irr_flags += out['irr'].get('status') != 'unique'
        coverage += [rational(c) for c in out['debtServiceCoverage'] if c and int(c['denominator'])]
    return [
        metric('negative-debt-count', negative, 'facility periods', points),
        metric('exit-reconciliation-residual-max', exit_residual, 'USD minor units', points),
        metric('entry-funding-residual-max', entry, 'USD minor units', points),
        metric('minimum-debt-service-coverage', min(coverage), 'ratio'),
        metric('irr-sensitivity', irr[1_100_000] - irr[900_000], 'annual rate'),
        metric('undefined-or-multiple-irr-count', irr_flags, 'cases'),
    ]


# --- GF-M24 MBO ---------------------------------------------------------------------------

def gf_m24(protocol, spec, run, observed):
    payout, ownership, points = F(0), F(0), 0
    outputs = [observed[c['id']] for c in spec['cases']]
    base = cases_of(spec, {'half-vested-incentive'})['half-vested-incentive']
    incentive = {}
    for vested in protocol['population']['perturbationGrid']['vestedPpm']:
        out = run(dict(base, vestedPpm=vested))
        outputs.append(out)
        if out.get('computationStatus') == 'computed':
            incentive[vested] = rational(out['exactPayoutsMinor']['managementIncentive'])
    for out in outputs:
        if out.get('computationStatus') != 'computed':
            continue
        points += 1
        exact = out['exactPayoutsMinor']
        payout = max(payout, abs(sum(rational(exact[k]) for k in ('sponsor', 'managementCommon', 'managementIncentive'))
                                 - int(out['lbo']['equityProceedsMinor'])))
        ownership = max(ownership, abs(rational(out['commonOwnership']['sponsor']) + rational(out['commonOwnership']['management']) - 1))
    half = observed['half-vested-incentive']
    return [
        metric('payout-reconciliation-residual-max', payout, 'USD minor units', points),
        metric('ownership-conservation-residual-max', ownership, 'ratio', points),
        metric('management-dilution', rational(half['headlineMaximumIncentiveShare']), 'ratio'),
        metric('payout-breakpoint', int(half['incentiveHurdleMinor']), 'USD minor units'),
        metric('sponsor-moic', rational(half['returnMetrics']['sponsor']['moic']), 'ratio'),
        metric('management-moic', rational(half['returnMetrics']['management']['moic']), 'ratio'),
        metric('vesting-sensitivity', incentive[1_000_000] - incentive[0], 'USD minor units'),
    ]


MEASURES = {'GF-M19': gf_m19, 'GF-M20': gf_m20, 'GF-M21': gf_m21, 'GF-M22': gf_m22, 'GF-M23': gf_m23, 'GF-M24': gf_m24}

# Session 03 (s03) experiments, measured in gfm_s03_*.py against their own pre-registered protocols.
from gfm_s03 import MEASURES as SESSION03_MEASURES  # noqa: E402
if set(SESSION03_MEASURES) & set(MEASURES):
    raise RuntimeError('Session 03 experiment ids overlap the Session 02 experiments')
MEASURES.update(SESSION03_MEASURES)


def experiments():
    return sorted(path.stem for path in PROTOCOLS.glob('GF-M*.json') if not re.search(r'\.v\d+$', path.stem))


def measure_for(experiment):
    """Built-in measures, else evaluation/gfm_measures/gf_mNN.py exposing measure(protocol, spec, run, observed)."""
    name = 'gfm_measures.' + experiment.lower().replace('-', '_')
    if experiment in MEASURES:
        # One experiment, one measurement implementation: a second module would make the result depend on lookup order.
        if importlib.util.find_spec(name) is not None:
            raise RuntimeError(f'{experiment}: measured both in a built-in measure and in {name}')
        return MEASURES[experiment]
    return importlib.import_module(name).measure


def local_imports(path):
    """Files under evaluation/ that a module imports, directly or transitively, found by reading its source.

    Covers `import a.b`, `from a.b import c` (c may itself be a module), relative imports, and the package
    `__init__.py` files that Python runs implicitly for any module inside a package.
    """
    import ast

    def module_files(name):
        """The files Python would run for an absolute module name under evaluation/: every package __init__ and the module."""
        parts, files = name.split('.'), []
        for i in range(1, len(parts) + 1):
            base = HERE.joinpath(*parts[:i])
            if (base / '__init__.py').is_file():
                files.append(base / '__init__.py')
            elif i == len(parts) and base.with_suffix('.py').is_file():
                files.append(base.with_suffix('.py'))
            else:
                break
        return files

    def package_of(file):
        """The package a file belongs to, as name parts: gfm_measures/gf_m85.py and gfm_measures/__init__.py -> [gfm_measures]."""
        return list(file.resolve().relative_to(HERE).parent.parts)

    seen, pending = set(), [path.resolve()]
    pending += [f.resolve() for f in module_files('.'.join(package_of(path))) if package_of(path)]
    while pending:
        current = pending.pop()
        if current in seen and current != path.resolve():
            continue
        seen.add(current)
        tree = ast.parse(current.read_text(), filename=str(current))
        for node in ast.walk(tree):
            names = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                package = package_of(current)
                if node.level:
                    base = package[:len(package) - (node.level - 1)] if node.level - 1 <= len(package) else None
                    if base is None:
                        continue
                    module = '.'.join(base + ([node.module] if node.module else []))
                else:
                    module = node.module or ''
                names = [module] + [f'{module}.{alias.name}' if module else alias.name for alias in node.names]
            for name in filter(None, names):
                for candidate in module_files(name):
                    if candidate.resolve() not in seen:
                        pending.append(candidate.resolve())
    seen.discard(path.resolve())
    return seen


def measurement_identity(experiment):
    """The file whose code measures this experiment, relative to evaluation/, and its SHA-256 (no execution).

    `dependencies` are the other evaluation/ files it imports (for example gfm_s03_common.py, which decides what counts
    as computed), so a change to any code that shapes the metrics changes the identity.
    """
    path = Path(sys.modules[measure_for(experiment).__module__].__file__).resolve()
    dependencies = sorted(local_imports(path), key=lambda p: p.relative_to(HERE).as_posix())
    return {'module': path.relative_to(HERE).as_posix(), 'sha256': sha256(path.read_bytes()),
            'dependencies': [{'module': p.relative_to(HERE).as_posix(), 'sha256': sha256(p.read_bytes())} for p in dependencies]}


def evaluate(criteria, metrics):
    """Mirror of packages/schemas/src/domain/evidence.ts evaluate() for point metrics."""
    outcomes = {}
    for criterion in criteria:
        m = next((m for m in metrics if m['id'] == criterion['metricId']), None)
        if m is None or m['value'] is None or m['unit'] != criterion['unit']:
            outcomes[criterion['id']] = 'inconclusive'
            continue
        value, threshold, op = m['value'], criterion['threshold'], criterion['operator']
        ok = value >= threshold if op == 'gte' else value <= threshold if op == 'lte' else value == threshold
        outcomes[criterion['id']] = 'passed' if ok else 'failed'
    values = set(outcomes.values())
    return ('failed' if 'failed' in values else 'inconclusive' if 'inconclusive' in values else 'passed'), outcomes


def run_experiment(experiment, version=None):
    protocol, protocol_sha = load_protocol(experiment, version)
    spec = load_study(protocol)
    run = Runner(spec)
    matched, total, observed = check_agreement(spec, run)
    metrics = [metric('reference-check-agreement', matched, 'checks', total)]
    metrics += measure_for(experiment)(protocol, spec, run, observed)
    if 'randomness' in protocol:
        # Bound to what was executed, not only to the registered text: every input the model was given.
        check_randomness(experiment, protocol['randomness'], [data for data, _, _ in run.calls])
    metrics.append(metric('reexecution-mismatch-count', run.reexecution_mismatches(), 'executions', len(run.calls)))
    registered = {c['metricId'] for c in protocol['criteria']} | {d['metricId'] for d in protocol['descriptiveMetrics']}
    if {m['id'] for m in metrics} != registered or len(metrics) != len(registered):
        raise RuntimeError(f'{experiment}: measured metrics differ from the registered metrics')
    unavailable_reasons = unavailable_metrics(experiment, protocol, metrics)
    status, outcomes = evaluate(protocol['criteria'], metrics)
    return {
        'experimentId': experiment, 'experimentVersion': protocol['version'], 'issue': protocol['issue'],
        'modelDefinitionId': protocol['modelDefinitionId'], 'protocolSha256': protocol_sha,
        'population': {'study': protocol['population']['study'], 'inputSha256': protocol['population']['inputSha256'],
                       'referenceCases': len(spec['cases']), 'modelExecutions': len(run.calls)},
        'baseline': protocol['baseline'], 'criteria': protocol['criteria'], 'criterionOutcomes': outcomes,
        'measurement': measurement_identity(experiment),
        'metrics': metrics, 'unavailableMetrics': unavailable_reasons, 'status': status, 'computation': 'passed' if status == 'passed' else status,
        'proof': 'not_run', 'proofScope': protocol['proofStatus'], 'privacy': 'not_run',
        'environment': {'python': host.python_version(), 'implementation': host.python_implementation()},
        'limitations': LIMITATIONS,
    }


def main(argv):
    if not argv:
        print(__doc__, file=sys.stderr)
        return 2
    if argv[0] == '--measures':
        # Identify the measurement code of every registered experiment before anything runs.
        print(json.dumps({experiment: measurement_identity(experiment) for experiment in experiments()}, indent=2, sort_keys=True))
        return 0
    output = Path(argv[0])
    output.mkdir(parents=True, exist_ok=True)
    selected = argv[1:] or experiments()
    for selection in selected:
        experiment, _, version = selection.partition('@')
        report = run_experiment(experiment, version or None)
        (output / f'{experiment}.json').write_text(json.dumps(report, indent=2) + '\n')
        print(f"{experiment}: {report['status']} {report['criterionOutcomes']}")
    # A failed or inconclusive outcome is evidence to admit, not a runner error.
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
