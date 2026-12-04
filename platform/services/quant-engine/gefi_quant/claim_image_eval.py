"""GF-M12 slice 3: localisation quality and perceptual-hash robustness from caller-supplied evidence.

Evaluation only. Localisation is scored from caller-supplied predicted and reference regions (normalised
boxes): exact-ratio IoU per region pair, hit rate at a declared IoU threshold, and abstentions when either side
is missing, against a declared whole-image baseline. Hash robustness is scored from caller-supplied perceptual
hashes of originals and of declared perturbations (compression, legitimate edits, crops): Hamming distance from
the original and match retention at slice 1's near-duplicate threshold, by perturbation type, category and
image-quality bucket, against slice 1's exact-hash baseline. No image is decoded, no hash or region is computed
and no model is trained or run. Slice 1 (`claim-anomaly-1.0.0`) is reused unchanged.
"""
from fractions import Fraction as F
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, NumericalError
from .claim_anomaly import _ts, _hash, _hash_config, _distance, MAX_IMAGES

VERSION = 'claim-image-eval-1.0.0'
MODEL = 'GF-M12'
MAX_REGIONS = 2000
MAX_VARIANTS = 10000
MAX_BUCKETS = 50
CATEGORIES = ('compression', 'legitimate_edit', 'crop')
LOCALISATION_ABSTENTIONS = ('predicted_missing', 'reference_missing', 'both_missing')
HASH_ABSTENTIONS = ('original_hash_missing', 'variant_hash_missing', 'both_hashes_missing')
UNITS = {'region': 'normalised image coordinates [x0, y0, x1, y1] (decimal strings) in [0, 1], x0 < x1, y0 < y1',
         'iou': 'intersection area / union area of two regions, exact {numerator, denominator}',
         'hammingDistance': 'differing bits between equal-length hex perceptual hashes (integer)',
         'timestamps': 'UTC ISO-8601 YYYY-MM-DDTHH:MM:SSZ',
         'rates': 'exact {numerator, denominator}; null when the denominator is zero'}
LOCALISATION_RULES = {
    'pairing': 'each record is one caller-declared predicted/reference pair; no matching or assignment is done here',
    'referenceAdmission': 'a reference region is admitted iff referenceAnnotatedAt <= asOf; a later reference is '
                          'withheld, counted and excluded (not an abstention)',
    'abstention': 'admitted record with predicted null, reference null or both -> abstention (predicted_missing, '
                  'reference_missing, both_missing); counted and excluded from IoU statistics',
    'iou': 'inter = max(0, min(x1) - max(x0)) * max(0, min(y1) - max(y0)); union = area_p + area_r - inter; '
           'IoU = inter / union (exact)',
    'hit': 'IoU >= iouThreshold (declared by caller in (0, 1]); hitRate = hits / evaluated',
    'meanIou': 'arithmetic mean of IoU over evaluated records',
    'abstentionRate': 'abstentions / admitted records',
    'baseline': 'whole_image_baseline: predicted region = [0, 0, 1, 1] on the same evaluated records, so its IoU '
                'equals the reference area',
    'ordering': 'records by id'}
ROBUSTNESS_RULES = {
    'distance': 'd = popcount(original_hash xor variant_hash) using slice-1 claim-anomaly hash parsing',
    'retention': 'match retained iff d <= nearDuplicateThreshold (slice-1 threshold, caller-declared in '
                 '[0, hashBits/4]); retentionRate = retained / evaluated',
    'baseline': 'exact_hash_baseline: retained iff d == 0 (slice-1 evaluate_screening baseline)',
    'abstention': 'original or variant hash null -> abstention (original_hash_missing, variant_hash_missing, '
                  'both_hashes_missing); counted and excluded',
    'strata': 'variants grouped by declared perturbation type, its declared category (compression, '
              'legitimate_edit, crop), the original image-quality bucket, and type x quality; empty groups listed',
    'distanceSummary': 'min, max and exact mean of d over evaluated variants; null when none',
    'ordering': 'variants by id; groups by declared id order (sorted)'}
LIMITATIONS = ('Regions, region pairing and perceptual hashes are caller-supplied; no image is decoded, no hash '
               'or region is computed and no localisation or vision model is run here.',
               'A predicted region is a place to look, not a proven explanation of any model decision.',
               'Hash retention measures robustness to the declared perturbations only; the false-match rate between '
               'distinct images needs labelled negative pairs and is not computed here.',
               'Perturbation types, categories and image-quality buckets are caller-declared; no perturbation is '
               'generated and no image is graded.',
               'Abstentions are excluded, which can bias every metric.')
NOT_CLAIMED = ('no fraud determination, no manipulation detection, no trained vision or localisation model, no '
               'threshold selection, no calibrated probability, no predictive utility; experiment GF-M12 is not_run')


def _rate(n, d):
    return None if d == 0 else ratio(F(n, d))


def _buckets(value, field):
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_BUCKETS:
        raise NumericalError('BUCKET_COUNT', field)
    out = [identity(b, field) for b in value]
    if len(set(out)) != len(out):
        raise NumericalError('DUPLICATE_BUCKET', field)
    return sorted(out)


def _region(value, field):
    if value is None:
        return None
    if not isinstance(value, list) or len(value) != 4:
        raise NumericalError('INVALID_REGION', field)
    x0, y0, x1, y1 = (decimal(v, field) for v in value)
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        raise NumericalError('INVALID_REGION', field)
    return x0, y0, x1, y1


def _area(b):
    return (b[2] - b[0]) * (b[3] - b[1])


def iou(a, b):
    """Exact intersection-over-union of two validated (x0, y0, x1, y1) Fraction boxes."""
    inter = max(F(0), min(a[2], b[2]) - max(a[0], b[0])) * max(F(0), min(a[3], b[3]) - max(a[1], b[1]))
    return inter / (_area(a) + _area(b) - inter)


def _iou_summary(values, threshold):
    hits = sum(1 for v in values if v >= threshold)
    return {'evaluated': len(values), 'hits': hits, 'hitRate': _rate(hits, len(values)),
            'meanIou': ratio(sum(values, F(0)) / len(values)) if values else None,
            'minIou': ratio(min(values)) if values else None, 'maxIou': ratio(max(values)) if values else None}


def evaluate_localisation(c):
    """Exact IoU, hit rate and abstentions over caller-declared predicted/reference region pairs."""
    fields(c, 'regions iouThreshold asOf requestedAssurance', 'localisationEval')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = _ts(c['asOf'], 'asOf')
    threshold = decimal(c['iouThreshold'], 'iouThreshold')
    if not 0 < threshold <= 1:
        raise NumericalError('IOU_THRESHOLD_RANGE', 'iouThreshold')
    if not isinstance(c['regions'], list) or not 1 <= len(c['regions']) <= MAX_REGIONS:
        raise NumericalError('REGION_COUNT', 'regions')
    rows, seen = [], set()
    for r in c['regions']:
        fields(r, 'id imageId predicted reference referenceAnnotatedAt', 'regions')
        rid = identity(r['id'], 'regions.id')
        if rid in seen:
            raise NumericalError('DUPLICATE_REGION_ID', 'regions.id')
        seen.add(rid)
        image_id = identity(r['imageId'], 'regions.imageId')
        pred, ref = _region(r['predicted'], 'regions.predicted'), _region(r['reference'], 'regions.reference')
        if ref is None:
            if r['referenceAnnotatedAt'] is not None:
                raise NumericalError('ANNOTATION_TIME_WITHOUT_REFERENCE', 'regions.referenceAnnotatedAt')
            admitted = True
        else:
            if r['referenceAnnotatedAt'] is None:
                raise NumericalError('ANNOTATION_TIME_REQUIRED', 'regions.referenceAnnotatedAt')
            admitted = _ts(r['referenceAnnotatedAt'], 'regions.referenceAnnotatedAt') <= as_of
        rows.append({'id': rid, 'imageId': image_id, 'pred': pred, 'ref': ref, 'admitted': admitted})
    rows.sort(key=lambda x: x['id'])
    out, model, base, abst, withheld = [], [], [], dict.fromkeys(LOCALISATION_ABSTENTIONS, 0), []
    for r in rows:
        rec = {'id': r['id'], 'imageId': r['imageId']}
        if not r['admitted']:
            withheld.append(r['id'])
            out.append({**rec, 'status': 'reference_withheld_after_asOf'})
            continue
        if r['pred'] is None or r['ref'] is None:
            kind = ('both_missing' if r['pred'] is None and r['ref'] is None
                    else 'predicted_missing' if r['pred'] is None else 'reference_missing')
            abst[kind] += 1
            out.append({**rec, 'status': 'abstained', 'abstention': kind})
            continue
        v, b = iou(r['pred'], r['ref']), _area(r['ref'])
        model.append(v)
        base.append(b)
        out.append({**rec, 'status': 'evaluated', 'iou': ratio(v), 'hit': v >= threshold,
                    'baselineIou': ratio(b), 'baselineHit': b >= threshold})
    admitted = len(rows) - len(withheld)
    abstained = sum(abst.values())
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(LOCALISATION_RULES),
            'localisationModel': 'external_regions_taken_as_supplied_not_run_here',
            'decisionAuthority': 'human_investigator', 'asOf': c['asOf'], 'iouThreshold': ratio(threshold),
            'counts': {'records': len(rows), 'referencesWithheldAfterAsOf': len(withheld),
                       'withheldIds': withheld, 'admitted': admitted, 'abstentions': abst,
                       'abstained': abstained, 'evaluated': len(model)},
            'abstentionRate': _rate(abstained, admitted),
            'metrics': _iou_summary(model, threshold),
            'baseline': {'rule': 'whole_image_baseline', **_iou_summary(base, threshold)},
            'records': out,
            'thresholds': 'iouThreshold is caller-declared; no acceptance threshold is declared or selected here',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def _robustness_parse(c):
    bits, thr = _hash_config(c)
    types = c['perturbationTypes']
    if not isinstance(types, list) or not 1 <= len(types) <= MAX_BUCKETS:
        raise NumericalError('PERTURBATION_COUNT', 'perturbationTypes')
    declared = {}
    for t in types:
        fields(t, 'id category', 'perturbationTypes')
        tid = identity(t['id'], 'perturbationTypes.id')
        if tid in declared:
            raise NumericalError('DUPLICATE_PERTURBATION', 'perturbationTypes.id')
        if t['category'] not in CATEGORIES:
            raise NumericalError('INVALID_PERTURBATION_CATEGORY', 'perturbationTypes.category')
        declared[tid] = t['category']
    quality = _buckets(c['imageQualityBuckets'], 'imageQualityBuckets')
    if not isinstance(c['originals'], list) or not 1 <= len(c['originals']) <= MAX_IMAGES:
        raise NumericalError('ORIGINAL_COUNT', 'originals')
    originals = {}
    for o in c['originals']:
        fields(o, 'id perceptualHash imageQuality', 'originals')
        oid = identity(o['id'], 'originals.id')
        if oid in originals:
            raise NumericalError('DUPLICATE_ORIGINAL_ID', 'originals.id')
        if o['imageQuality'] not in quality:
            raise NumericalError('UNKNOWN_BUCKET', 'originals.imageQuality')
        originals[oid] = {'hash': _hash(o['perceptualHash'], bits, 'originals.perceptualHash'),
                          'quality': o['imageQuality']}
    if not isinstance(c['variants'], list) or not 1 <= len(c['variants']) <= MAX_VARIANTS:
        raise NumericalError('VARIANT_COUNT', 'variants')
    variants, seen = [], set()
    for v in c['variants']:
        fields(v, 'id originalId perturbationType perceptualHash', 'variants')
        vid = identity(v['id'], 'variants.id')
        if vid in seen:
            raise NumericalError('DUPLICATE_VARIANT_ID', 'variants.id')
        seen.add(vid)
        if v['originalId'] not in originals:
            raise NumericalError('UNKNOWN_ORIGINAL', 'variants.originalId')
        if v['perturbationType'] not in declared:
            raise NumericalError('UNKNOWN_PERTURBATION', 'variants.perturbationType')
        variants.append({'id': vid, 'originalId': v['originalId'], 'type': v['perturbationType'],
                         'category': declared[v['perturbationType']],
                         'quality': originals[v['originalId']]['quality'],
                         'hash': _hash(v['perceptualHash'], bits, 'variants.perceptualHash')})
    variants.sort(key=lambda x: x['id'])
    return bits, thr, declared, quality, originals, variants


def _group(rows):
    ev = [r for r in rows if 'd' in r]
    ds = [r['d'] for r in ev]
    kept = sum(1 for r in ev if r['retained'])
    exact = sum(1 for r in ev if r['d'] == 0)
    return {'variants': len(rows), 'abstentions': len(rows) - len(ev), 'evaluated': len(ev),
            'retained': kept, 'retentionRate': _rate(kept, len(ev)),
            'baselineRetained': exact, 'baselineRetentionRate': _rate(exact, len(ev)),
            'minDistance': min(ds) if ds else None, 'maxDistance': max(ds) if ds else None,
            'meanDistance': ratio(F(sum(ds), len(ds))) if ds else None}


def evaluate_hash_robustness(c):
    """Hamming distance from the original and retention at slice 1's threshold, by perturbation and quality."""
    fields(c, 'originals variants perturbationTypes imageQualityBuckets hashBits nearDuplicateThreshold '
              'requestedAssurance', 'hashRobustnessEval')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    bits, thr, declared, quality, originals, variants = _robustness_parse(c)
    rows, abst = [], dict.fromkeys(HASH_ABSTENTIONS, 0)
    for v in variants:
        a, b = originals[v['originalId']]['hash'], v['hash']
        rec = {'id': v['id'], 'originalId': v['originalId'], 'perturbationType': v['type'],
               'category': v['category'], 'imageQuality': v['quality']}
        if a is None or b is None:
            kind = ('both_hashes_missing' if a is None and b is None
                    else 'original_hash_missing' if a is None else 'variant_hash_missing')
            abst[kind] += 1
            rows.append({**rec, 'status': 'abstained', 'abstention': kind})
            continue
        d = _distance(a, b)
        rows.append({**rec, 'status': 'evaluated', 'd': d, 'retained': d <= thr})
    types = sorted(declared)
    public = [{('hammingDistance' if k == 'd' else k): v for k, v in r.items()} for r in rows]
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(ROBUSTNESS_RULES),
            'hashSource': 'caller_supplied_not_computed_here', 'perturbationGeneration': 'not_performed',
            'hashBits': bits, 'nearDuplicateThreshold': thr, 'thresholdSource': 'claim-anomaly-1.0.0 nearDuplicateThreshold',
            'sharedViewPolicy': 'raw hashes omitted; original and variant ids retained for provenance',
            'abstentions': abst, 'pooled': _group(rows),
            'byPerturbationType': {t: {'category': declared[t], **_group([r for r in rows if r['perturbationType'] == t])}
                                   for t in types},
            'byCategory': {k: _group([r for r in rows if r['category'] == k]) for k in CATEGORIES},
            'byImageQuality': {q: _group([r for r in rows if r['imageQuality'] == q]) for q in quality},
            'byTypeAndQuality': {t: {q: _group([r for r in rows if r['perturbationType'] == t and r['imageQuality'] == q])
                                     for q in quality} for t in types},
            'variants': public,
            'notComputed': {'falseMatchRate': 'requires labelled distinct-image (negative) pairs'},
            'thresholds': 'slice-1 threshold reused as declared; no acceptance threshold is declared or selected here',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
