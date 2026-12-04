"""GF-M36 alternative clause interpretations as explicit review scenarios, never one merged result.

Wraps the unchanged conversion-1.0.0 engine (`convert_instruments`). The declared
configuration is run as the primary interpretation; each alternative changes only
named clause/capitalization fields and is run separately. Outputs are exact
per-run conversions, ownership deltas versus the primary, reconciliation errors and
blocked-clause counts. The model never selects or averages scenarios.
"""
from copy import deepcopy
from fractions import Fraction as F
import json

from .reference_common import fields, identity, ratio, metadata, blocked, NumericalError
from .conversion import convert_instruments
from .conversion_settlement import PASS_THROUGH, SLICE1_FIELDS

VERSION = 'conversion-scenarios-1.0.0'
PRIMARY_ID = 'declared'
# Interpretation-sensitive fields only; financing facts (currency, round price, new money,
# principal, instrument ids, share policy) cannot be varied by a scenario.
FINANCING_FIELDS = ('baseCapitalizationShares', 'conversionDate')
INSTRUMENT_FIELDS = ('kind', 'capMinor', 'discountPpm', 'issuedOn', 'annualInterestPpm', 'dayCount',
                     'maturityDate', 'interestTreatment', 'capitalizationPolicy', 'conversionRule',
                     'qualifiedFinancingMinimumMinor')
MAX_SCENARIOS, MAX_OVERRIDES, MAX_RATIONALE = 8, 10, 280
UNITS = {
    'shares': 'shares, exact {numerator, denominator}',
    'price': 'minor currency units per share, exact {numerator, denominator}',
    'money': 'minor currency units; *Minor integer strings, *ExactMinor exact ratios',
    'ownership': 'fraction of each run\'s own postFinancingShares, exact {numerator, denominator}',
    'ownershipDelta': 'scenario ownership minus primary ownership for the same block, exact ratio',
}


def _frac(row):
    return F(int(row['numerator']), int(row['denominator']))


def _same(a, b):
    return type(a) is type(b) and a == b


def _scenarios(value, primary):
    """Validate alternatives: named targets, allowed fields, real changes, no duplicates."""
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_SCENARIOS:
        raise NumericalError('SCENARIO_LIMIT', 'scenarios')
    # A blocked primary may stop slice-1 validation early, so later rows are checked defensively here
    # and fully by slice 1 when each scenario runs.
    instruments = {r.get('id') for r in primary['instruments'] if isinstance(r, dict)}
    seen_ids, seen_sets, out = {PRIMARY_ID}, [], []
    for s in value:
        fields(s, 'id rationale overrides', 'scenario')
        sid = identity(s['id'], 'scenario.id')
        if sid in seen_ids:
            raise NumericalError('DUPLICATE_SCENARIO', sid)
        seen_ids.add(sid)
        if not isinstance(s['rationale'], str) or not 1 <= len(s['rationale'].strip()) <= MAX_RATIONALE:
            raise NumericalError('SCENARIO_RATIONALE', sid)
        if not isinstance(s['overrides'], list) or not 1 <= len(s['overrides']) <= MAX_OVERRIDES:
            raise NumericalError('SCENARIO_OVERRIDE_LIMIT', sid)
        config, applied, keys = deepcopy(primary), [], set()
        for o in s['overrides']:
            fields(o, 'target field value', 'override')
            target, name, new = o['target'], o['field'], o['value']
            if target == 'financing':
                if name not in FINANCING_FIELDS:
                    raise NumericalError('SCENARIO_OVERRIDE_FIELD', f'{sid}.{name}')
                holder = config
            elif isinstance(target, str) and target in instruments:
                if name not in INSTRUMENT_FIELDS:
                    raise NumericalError('SCENARIO_OVERRIDE_FIELD', f'{sid}.{name}')
                holder = next(r for r in config['instruments'] if isinstance(r, dict) and r.get('id') == target)
            else:
                raise NumericalError('SCENARIO_TARGET', sid)
            if name not in holder:
                raise NumericalError('INPUT_FIELDS', f'{sid}.{name}')
            if new is not None and type(new) not in (str, int):
                raise NumericalError('SCENARIO_OVERRIDE_VALUE', f'{sid}.{name}')
            if (target, name) in keys:
                raise NumericalError('DUPLICATE_OVERRIDE', f'{sid}.{name}')
            keys.add((target, name))
            if _same(holder[name], new):
                raise NumericalError('SCENARIO_NO_CHANGE', f'{sid}.{name}')
            applied.append({'target': target, 'field': name, 'primaryValue': holder[name], 'scenarioValue': new})
            holder[name] = new
        signature = sorted(json.dumps([a['target'], a['field'], a['scenarioValue']]) for a in applied)
        if signature in seen_sets:
            raise NumericalError('DUPLICATE_SCENARIO', sid)
        seen_sets.append(signature)
        out.append((sid, s['rationale'], applied, config))
    return out


def _run(sid, config):
    """Run slice 1; declared-terms outcomes become blocked statuses, malformed input still raises."""
    try:
        conversion = convert_instruments(deepcopy(config))
    except NumericalError as error:
        if error.code not in PASS_THROUGH:
            raise NumericalError(error.code, error.field if sid == PRIMARY_ID else f'{sid}.{error.field}')
        return {'scenarioId': sid, 'computationStatus': 'blocked_' + error.code.lower(),
                'blockingCode': error.code, 'blockingField': error.field, 'conversion': None,
                'ownership': None, 'reconciliationErrorExactMinor': None, 'shareResidual': None}
    base, shares_total, error_total = int(config['baseCapitalizationShares']), F(0), F(0)
    ownership = {'baseCapitalization': _frac(conversion['baseOwnership']),
                 'newMoney': _frac(conversion['newMoneyOwnership'])}
    for row in conversion['instruments']:
        price, shares = _frac(row['conversionPriceExactMinorPerShare']), _frac(row['conversionShares'])
        # Independent recomputation: conversion amount reconciles to shares x price.
        error_total += abs(int(row['conversionAmountMinor']) - shares * price)
        shares_total += shares
        ownership['instrument:' + row['id']] = _frac(row['postFinancingOwnership'])
    residual = _frac(conversion['postFinancingShares']) - base - _frac(conversion['newMoneyShares']) - shares_total
    return {'scenarioId': sid, 'computationStatus': 'computed_provisional', 'blockingCode': None,
            'blockingField': None, 'conversion': conversion,
            'ownership': {k: ratio(v) for k, v in ownership.items()},
            'reconciliationErrorExactMinor': ratio(error_total), 'shareResidual': ratio(residual)}


def _compare(run, primary):
    """Exact ownership deltas and clause-outcome changes of one alternative versus the primary."""
    if primary['conversion'] is None or run['conversion'] is None:
        status = 'unavailable_primary_blocked' if primary['conversion'] is None else 'unavailable_scenario_blocked'
        return {'deltaStatus': status, 'divergence': 'not_comparable', 'ownershipDeltas': None,
                'ownershipDeltaResidual': None, 'maxAbsOwnershipDelta': None, 'instrumentChanges': None}
    deltas = {k: _frac(run['ownership'][k]) - _frac(v) for k, v in primary['ownership'].items()}
    changes = []
    for a, b in zip(primary['conversion']['instruments'], run['conversion']['instruments']):
        diff = [k for k in ('bindingRule', 'accruedInterestMinor', 'conversionAmountMinor',
                            'conversionPriceExactMinorPerShare', 'conversionShares') if a[k] != b[k]]
        if diff:
            changes.append({'id': a['id'], 'changedFields': diff,
                            'primaryBindingRule': a['bindingRule'], 'scenarioBindingRule': b['bindingRule'],
                            'primaryPrice': a['conversionPriceExactMinorPerShare'],
                            'scenarioPrice': b['conversionPriceExactMinorPerShare'],
                            'primaryAccruedInterestMinor': a['accruedInterestMinor'],
                            'scenarioAccruedInterestMinor': b['accruedInterestMinor']})
    identical = not changes and not any(deltas.values()) and \
        run['conversion']['postFinancingShares'] == primary['conversion']['postFinancingShares']
    return {'deltaStatus': 'computed', 'divergence': 'numerically_identical' if identical else 'divergent',
            'ownershipDeltas': {k: ratio(v) for k, v in deltas.items()},
            'ownershipDeltaResidual': ratio(sum(deltas.values(), F(0))),
            'maxAbsOwnershipDelta': ratio(max(abs(v) for v in deltas.values())),
            'instrumentChanges': changes}


def compare_conversion_scenarios(c):
    """Run the declared conversion and each declared alternative interpretation side by side."""
    fields(c, SLICE1_FIELDS + ' scenarios requestedAssurance', 'conversionScenarios')
    meta = metadata(c, 'GF-M36', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    primary_config = deepcopy({k: c[k] for k in SLICE1_FIELDS.split()})
    primary = _run(PRIMARY_ID, primary_config)  # malformed declared input raises here, before scenarios
    alternatives = []
    for sid, rationale, applied, config in _scenarios(c['scenarios'], primary_config):
        run = _run(sid, config)
        alternatives.append({**run, 'rationale': rationale, 'overridesApplied': applied,
                             'reviewStatus': 'requires_review_not_equivalent_to_primary',
                             **_compare(run, primary)})
    runs = [primary] + alternatives
    clauses = sorted({(r['blockingCode'], r['blockingField']) for r in runs if r['blockingCode']})
    blocked_alternatives = sum(r['conversion'] is None for r in alternatives)
    divergent = sum(r['divergence'] == 'divergent' for r in alternatives)
    identical = sum(r['divergence'] == 'numerically_identical' for r in alternatives)
    if primary['conversion'] is None:
        finalisation = 'blocked_primary_terms'
    elif blocked_alternatives or divergent:
        finalisation = 'blocked_interpretation_review_required'
    else:
        finalisation = 'review_required_alternatives_numerically_identical'
    errors = [_frac(r['reconciliationErrorExactMinor']) for r in runs if r['conversion'] is not None]
    return {
        **meta, 'computationStatus': 'computed_provisional', 'finalisationStatus': finalisation,
        'selectedScenarioId': None, 'scenarioSelection': 'not_selected_by_model',
        'currency': c['currency'], 'minorDigits': c['minorDigits'], 'units': UNITS,
        'primary': {**primary, 'reviewStatus': 'declared_terms_as_supplied'},
        'scenarios': alternatives,
        'counts': {
            'alternativeScenarios': len(alternatives), 'blockedAlternatives': blocked_alternatives,
            'divergentAlternatives': divergent, 'numericallyIdenticalAlternatives': identical,
            'blockedRuns': sum(r['conversion'] is None for r in runs),
            'unresolvedClauseCount': len(clauses),
        },
        'unresolvedClauses': [{'code': code, 'field': field} for code, field in clauses],
        'unresolvedClauseCountBasis': 'distinct_first_blocking_code_and_field_per_run_lower_bound',
        'maxReconciliationErrorExactMinor': ratio(max(errors)) if errors else None,
    }
