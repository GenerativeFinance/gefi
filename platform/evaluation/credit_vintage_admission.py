"""Audit borrower-group separation and label maturity for synthetic credit samples."""
from collections import Counter, defaultdict

from gefi_quant.cash import NumericalError, day, integer
from gefi_quant.forecast_common import add_months, rows
from gefi_quant.reference_common import fields, identity

VERSION = 'credit-vintage-population-1.0.0'
SPLITS = ('training', 'holdout')


def _dated_evidence(event, date_key, origin, path):
    if event is None:
        return None
    fields(event, f'{date_key} availableOn', path)
    date = day(event[date_key], f'{path}.{date_key}')
    available = day(event['availableOn'], f'{path}.availableOn')
    if not origin <= date <= available:
        raise NumericalError('LABEL_DATE_ORDER', path)
    return date, available


def audit_credit_vintages(config):
    """Partition all source rows before scoring. Record a reason for every withheld row."""
    fields(config, 'trainingCutoff dataAsOf horizonMonths holdoutBorrowerGroupIds facilities', 'creditVintage')
    cutoff = day(config['trainingCutoff'], 'trainingCutoff')
    as_of = day(config['dataAsOf'], 'dataAsOf')
    if cutoff >= as_of:
        raise NumericalError('CUTOFF_ORDER', 'trainingCutoff')
    horizon = integer(config['horizonMonths'], 1, 120, 'horizonMonths')
    raw_groups = rows(config['holdoutBorrowerGroupIds'], 'holdoutBorrowerGroupIds', 20000, 1)
    holdout = {identity(group, 'holdoutBorrowerGroupIds') for group in raw_groups}
    if len(holdout) != len(raw_groups):
        raise NumericalError('DUPLICATE_BORROWER_GROUP', 'holdoutBorrowerGroupIds')

    prepared = []
    eligible_ids = Counter()
    for i, row in enumerate(rows(config['facilities'], 'facilities', 20000, 1)):
        path = f'facilities.{i}'
        fields(row, 'facilityId borrowerGroupId originatedOn featuresAvailableOn defaultEvidence nonDefaultEvidence', path)
        key = identity(row['facilityId'], f'{path}.facilityId')
        group = identity(row['borrowerGroupId'], f'{path}.borrowerGroupId')
        origin = day(row['originatedOn'], f'{path}.originatedOn')
        features = day(row['featuresAvailableOn'], f'{path}.featuresAvailableOn')
        default = _dated_evidence(row['defaultEvidence'], 'defaultOn', origin, f'{path}.defaultEvidence')
        non_default = _dated_evidence(row['nonDefaultEvidence'], 'confirmedThrough', origin, f'{path}.nonDefaultEvidence')
        if default and non_default and default[0] <= non_default[0]:
            raise NumericalError('CONTRADICTORY_OUTCOME_EVIDENCE', path)
        split = 'training' if origin < cutoff else 'holdout'
        record = {'sourceIndex': i, 'facilityId': key, 'borrowerGroupId': group,
                  'vintage': origin.isoformat()[:7], 'split': split, 'label': None}
        end = add_months(origin, horizon)
        if origin > as_of:
            record['status'] = 'future_origination'
        elif features > origin:
            record['status'] = 'feature_amendment_after_origin'
        else:
            eligible_ids[key] += 1
        prepared.append((record, end, default, non_default))

    counts = defaultdict(Counter)
    admitted = {split: set() for split in SPLITS}
    for record, end, default, non_default in prepared:
        split = record['split']
        label_cutoff = cutoff if split == 'training' else as_of
        group = record['borrowerGroupId']
        if 'status' not in record:
            if eligible_ids[record['facilityId']] > 1:
                record['status'] = 'duplicate_facility'
            elif (group in holdout) != (split == 'holdout'):
                record['status'] = 'borrower_group_outside_declared_split'
            elif end > label_cutoff:
                record['status'] = 'immature_horizon'
            elif default and default[0] <= end and default[1] <= label_cutoff:
                record.update(status='observed', label=1, labelAvailableOn=default[1].isoformat())
            elif non_default and end <= non_default[0] and non_default[1] <= label_cutoff:
                record.update(status='observed', label=0, labelAvailableOn=non_default[1].isoformat())
            else:
                record['status'] = 'outcome_unavailable_at_cutoff'
        vintage = counts[(split, record['vintage'])]
        vintage['sourceRows'] += 1
        vintage[record['status']] += 1
        if record['status'] == 'observed':
            admitted[split].add(group)
            vintage['defaults'] += record['label']

    return {'version': VERSION, 'scope': 'research_population_audit', 'horizonMonths': horizon,
            'trainingCutoff': config['trainingCutoff'], 'dataAsOf': config['dataAsOf'],
            'status': 'scoring_population_available' if all(admitted.values()) else 'inconclusive_empty_split',
            'admittedBorrowerGroups': {split: sorted(groups) for split, groups in admitted.items()},
            'byVintage': [{'split': split, 'vintage': vintage, **counter}
                          for (split, vintage), counter in sorted(counts.items())],
            'records': [record for record, _, _, _ in prepared]}
