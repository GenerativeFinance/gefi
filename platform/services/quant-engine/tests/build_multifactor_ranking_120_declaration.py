"""The declaration of multifactor-ranking-1.2.0 (#179): that of 1.1.0 with exact scores, the last period and no order of a list.

Run from anywhere: python3 platform/services/quant-engine/tests/build_multifactor_ranking_120_declaration.py
"""
from build_owner_decision_declarations import add, computed, drop, successor
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED
from build_deal_model_declarations import text
from gefi_quant import multifactor_ranking_120

PLACES = {'type': 'string', 'pattern': r'^-?[0-9]+\.[0-9]{12}$'}
NAME = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}


def changes(d):
    out = computed(d['outputSchema'])['properties']
    row, spread = out['ranking']['items']['properties'], out['normalisation']['items']['properties']
    row['score'] = PLACES
    for keyed in (row['contributions'], out['meanFactorContribution'], out['sectorMeanScore']):
        keyed['additionalProperties'] = PLACES
    for key in ('lowerClip', 'upperClip', 'mean', 'standardDeviation'):
        spread[key] = PLACES
    compared = next(form for form in out['evaluation']['oneOf'] if form['type'] == 'object')
    add(compared, 'withoutOutcome', {'type': 'array', 'items': NAME, 'minItems': 0, 'maxItems': 5000})
    buckets = compared['properties']['quantiles']
    add(buckets, 'status', {'const': 'computed'})
    buckets['properties'].update(topMinusBottom=PLACES, topMinusBottomAfterCost=PLACES, bucketMeans={**buckets['properties']['bucketMeans'], 'items': PLACES})
    compared['properties']['quantiles'] = {'oneOf': [buckets, {'type': 'object', 'additionalProperties': False, 'required': ['status'],
                                                              'properties': {'status': {'const': 'withheld_equal_scores_across_buckets'}}}]}
    d['rounding'] = {
        'exact': 'Every step is exact except the square root of the spread, which has 60 digits. Amounts are reported with 12 decimal places, rounded half to even.',
        'internal': 'Weights and their renormalisation are exact rationals (effectiveWeights). Factor values stay exact decimals.',
        'normalisation': 'Winsorisation clips at Hyndman-Fan type 7 quantiles of the group\'s visible values. When all clipped values are equal, the standard deviation is 0, z = 0 and degenerate is true.',
        'ties': 'Companies whose scores are equal with 12 decimal places share a rank. Display order within ties is by id. rankInformationCoefficient is a binary64 number with 12 decimal places.',
    }
    d['horizon']['visibility'] = ('An observation is visible only if publishedDate <= asOfDate; later ones count as lookAheadObservationsExcluded. The last period that ended is used for each security '
                                  'and factor, in its last publication. If that one is more than maxObservationAgeDays old, there is no value, and no older period stands in for it. '
                                  'staleObservationsExcluded counts every visible observation that is too old.')
    d['missingValues']['inputs'] = d['missingValues']['inputs'].replace('ambiguous same-date observations', 'two visible observations of a security and factor with equal dates (wherever they stand in the list), a negative cost')
    d['missingValues']['evaluation'] = ('withoutOutcome lists the ranked securities without a supplied return. They are left out of the comparison. If equal scores stand on both sides of the edge of a bucket, '
                                        'quantiles is withheld_equal_scores_across_buckets, because the order of equal scores has no meaning.')
    for start in ('Only the handling of equal values', 'Equal means equal as binary64', 'No experiment was run on this version', 'How ties affect the optional bucket'):
        drop(d, start)
    # Each version repeats the sentence about activation, so the one of the earlier version is left out.
    d['limitations'] = [*(t for t in d['limitations'] if t != NOT_ACTIVATED),
                        'A small real difference between values still gives full-size scores, and a security that is alone in its sector has the score 0.',
                        'Earlier studies of GF-M67 used multifactor-ranking-1.0.0, and multifactor-walk-forward-1.0.0 still calls that version. They are not evidence for this version.',
                        'Withholding the bucket comparison and refusing a negative cost are the cautious answers to open decisions of the owner (#1397).']


def build():
    return successor('multifactor-ranking-1.1.0', multifactor_ranking_120, 'multifactor_ranking', ['test_multifactor_ranking_120.py'],
                     'Universe, weights, outlier cut and scores follow multifactor-ranking-1.1.0. Scores are exact up to 12 decimal places, the last period that ended is used instead of the last publication, '
                     'and no result depends on the order of a list.', changes)


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{multifactor_ranking_120.VERSION}{name}.json').write_text(text(value))
