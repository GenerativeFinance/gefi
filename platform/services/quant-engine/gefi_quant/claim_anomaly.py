"""GF-M12 deterministic claim-image anomaly screening and referral queue.

Rule-based screening over structured claim records and caller-supplied image metadata: perceptual-hash
reuse across claims (Hamming distance with a declared threshold), capture/edit timeline inconsistencies
and leave-one-out amount outliers against declared peer groups. Output is a referral for human review,
never a denial or fraud finding. No image is decoded, no perceptual hash is computed here, no vision or
manipulation model is trained or run, and no localisation overlay is produced.
"""
from datetime import datetime, timezone
from fractions import Fraction as F
import re
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import amount, day, format_money

VERSION = 'claim-anomaly-1.0.0'
MAX_CLAIMS = 5000
MAX_IMAGES = 2000
HASH_BITS = (64, 128, 256)
REASONS = ('image_reuse_exact', 'image_reuse_near_duplicate', 'photo_before_loss_date', 'capture_after_upload',
           'edited_after_report', 'amount_outlier')
ABSTENTIONS = ('hash_missing', 'capture_time_missing', 'exif_absent', 'modified_time_missing',
               'image_size_limit', 'insufficient_peers')
UNITS = {'money': 'minor currency units (integer strings; medians and multiples exact ratios)',
         'timestamps': 'UTC ISO-8601 YYYY-MM-DDTHH:MM:SSZ', 'dates': 'ISO calendar dates (lossDate)',
         'hammingDistance': 'differing bits between equal-length hex perceptual hashes',
         'imageBytes': 'bytes (integer)', 'rates': 'exact {numerator, denominator}'}
RULES = {'admission': 'claim admitted iff reportedAt <= asOf; image admitted iff its claim is admitted and '
                      'uploadedAt <= asOf; others withheld, counted and excluded from every comparison',
         'imageSizeLimit': 'byteSize > maxImageBytes -> image not screened (abstention image_size_limit)',
         'reuse': 'admitted in-limit images with hashes on different claims: d = popcount(a xor b); '
                  'd == 0 -> image_reuse_exact; 1 <= d <= nearDuplicateThreshold -> image_reuse_near_duplicate; '
                  'threshold declared by caller in [0, hashBits/4]',
         'withinClaimDuplicates': 'same-claim matches are listed for information, never a reason',
         'photoBeforeLoss': 'date(captureTimestamp) < lossDate -> photo_before_loss_date',
         'captureAfterUpload': 'captureTimestamp > uploadedAt -> capture_after_upload',
         'editAfterReport': 'modifiedAt > claim reportedAt -> edited_after_report',
         'amountOutlier': 'peers = other admitted claims in the same declared peer group; fewer than minPeers -> '
                          'abstain; amount > outlierMultiple * median(peer amounts) -> amount_outlier '
                          '(median of even count = mean of middle two)',
         'missingMetadata': 'missing capture time, modification time, EXIF or hash never creates a reason; the '
                            'dependent check is skipped and an abstention is recorded',
         'referral': 'claim with >= 1 reason -> refer_for_human_review; ordered by distinct reason kinds desc, '
                     'amount desc, claim id',
         'decision': 'no automated denial or fraud determination is produced'}
SHARED_VIEW = 'claimant identifiers, device identifiers and raw hashes are omitted; claim and image ids retained for provenance'
LIMITATIONS = ('Perceptual hashes are caller-supplied; their robustness to compression, crops or legitimate edits is '
               'a property of the caller hash, not verified here.',
               'Metadata timestamps can be absent or rewritten; timeline rules only test the supplied values.',
               'Peer groups and multiples are caller-declared; no calibration or probability is produced.')
NOT_CLAIMED = ('no fraud determination, no claim denial, no manipulation detection, no localisation, no trained '
               'vision model, no calibrated probability, no predictive utility; experiment GF-M12 is not_run')


def _ts(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def _hash(value, bits, field):
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch('[0-9a-f]{%d}' % (bits // 4), value):
        raise NumericalError('INVALID_HASH', field)
    return int(value, 16)


def _hash_config(c):
    if c['hashBits'] not in HASH_BITS or type(c['hashBits']) is not int:
        raise NumericalError('INVALID_HASH_BITS', 'hashBits')
    return c['hashBits'], integer(c['nearDuplicateThreshold'], 0, c['hashBits'] // 4, 'nearDuplicateThreshold')


def _distance(a, b):
    return bin(a ^ b).count('1')


def _parse(c):
    fields(c, 'claims images asOf currency minorDigits hashBits nearDuplicateThreshold maxImageBytes peerGroups '
              'requestedAssurance', 'claimAnomaly')
    format_money('0', c['currency'], c['minorDigits'])
    as_of = _ts(c['asOf'], 'asOf')
    bits, thr = _hash_config(c)
    limit = integer(c['maxImageBytes'], 1, 10 ** 10, 'maxImageBytes')
    groups = {}
    if not isinstance(c['peerGroups'], list) or len(c['peerGroups']) > 500:
        raise NumericalError('PEER_GROUP_COUNT', 'peerGroups')
    for g in c['peerGroups']:
        fields(g, 'id outlierMultiple minPeers', 'peerGroups')
        gid = identity(g['id'], 'peerGroups.id')
        if gid in groups:
            raise NumericalError('DUPLICATE_PEER_GROUP', 'peerGroups.id')
        multiple = decimal(g['outlierMultiple'], 'peerGroups.outlierMultiple')
        if multiple <= 1:
            raise NumericalError('OUTLIER_MULTIPLE_RANGE', 'peerGroups.outlierMultiple')
        groups[gid] = {'multiple': multiple, 'multipleText': g['outlierMultiple'],
                       'minPeers': integer(g['minPeers'], 1, MAX_CLAIMS, 'peerGroups.minPeers')}
    if not isinstance(c['claims'], list) or not 1 <= len(c['claims']) <= MAX_CLAIMS:
        raise NumericalError('CLAIM_COUNT', 'claims')
    claims = {}
    for k in c['claims']:
        fields(k, 'id claimantId peerGroup lossDate reportedAt amountMinor currency', 'claims')
        cid = identity(k['id'], 'claims.id')
        if cid in claims:
            raise NumericalError('DUPLICATE_CLAIM_ID', 'claims.id')
        if identity(k['peerGroup'], 'claims.peerGroup') not in groups:
            raise NumericalError('UNKNOWN_PEER_GROUP', 'claims.peerGroup')
        loss, reported = day(k['lossDate'], 'claims.lossDate'), _ts(k['reportedAt'], 'claims.reportedAt')
        if loss > reported.date():
            raise NumericalError('LOSS_AFTER_REPORT', 'claims.lossDate')
        value = amount(k['amountMinor'], 'claims.amountMinor')
        if value <= 0:
            raise NumericalError('NONPOSITIVE_AMOUNT', 'claims.amountMinor')
        if k['currency'] != c['currency']:
            raise NumericalError('CURRENCY_MISMATCH', 'claims.currency')
        claims[cid] = {'id': cid, 'claimant': identity(k['claimantId'], 'claims.claimantId'),
                       'group': k['peerGroup'], 'loss': loss, 'reported': reported, 'amount': value,
                       'admitted': reported <= as_of}
    if not isinstance(c['images'], list) or len(c['images']) > MAX_IMAGES:
        raise NumericalError('IMAGE_COUNT', 'images')
    images = {}
    for m in c['images']:
        fields(m, 'id claimId uploadedAt captureTimestamp modifiedAt exifPresent perceptualHash byteSize', 'images')
        iid = identity(m['id'], 'images.id')
        if iid in images:
            raise NumericalError('DUPLICATE_IMAGE_ID', 'images.id')
        if m['claimId'] not in claims:
            raise NumericalError('UNKNOWN_CLAIM', 'images.claimId')
        claim = claims[m['claimId']]
        uploaded = _ts(m['uploadedAt'], 'images.uploadedAt')
        if uploaded < claim['reported']:
            raise NumericalError('UPLOAD_BEFORE_REPORT', 'images.uploadedAt')
        if type(m['exifPresent']) is not bool:
            raise NumericalError('INVALID_BOOLEAN', 'images.exifPresent')
        images[iid] = {'id': iid, 'claimId': m['claimId'], 'uploaded': uploaded,
                       'capture': None if m['captureTimestamp'] is None else _ts(m['captureTimestamp'], 'images.captureTimestamp'),
                       'modified': None if m['modifiedAt'] is None else _ts(m['modifiedAt'], 'images.modifiedAt'),
                       'exif': m['exifPresent'], 'hash': _hash(m['perceptualHash'], bits, 'images.perceptualHash'),
                       'bytes': integer(m['byteSize'], 1, 10 ** 12, 'images.byteSize'),
                       'admitted': claim['admitted'] and uploaded <= as_of}
    return {'asOf': c['asOf'], 'currency': c['currency'], 'digits': c['minorDigits'], 'bits': bits, 'thr': thr,
            'limit': limit, 'groups': groups, 'claims': claims, 'images': images}


def _median(values):
    v = sorted(values)
    n = len(v)
    return F(v[n // 2]) if n % 2 else F(v[n // 2 - 1] + v[n // 2], 2)


def _screen(p, thr):
    claims, images = p['claims'], p['images']
    adm_claims = sorted(k for k, v in claims.items() if v['admitted'])
    adm_images = sorted(k for k, v in images.items() if v['admitted'])
    reasons = {k: [] for k in adm_claims}
    abst = {k: [] for k in adm_claims}
    screened = []
    for iid in adm_images:
        m, k = images[iid], claims[images[iid]['claimId']]
        if m['bytes'] > p['limit']:
            abst[m['claimId']].append({'kind': 'image_size_limit', 'imageId': iid, 'byteSize': m['bytes']})
            continue
        screened.append(iid)
        for flag, kind in ((m['hash'] is None, 'hash_missing'), (m['capture'] is None, 'capture_time_missing'),
                           (not m['exif'], 'exif_absent'), (m['modified'] is None, 'modified_time_missing')):
            if flag:
                abst[m['claimId']].append({'kind': kind, 'imageId': iid})
        if m['capture'] is not None:
            if m['capture'].date() < k['loss']:
                reasons[k['id']].append({'kind': 'photo_before_loss_date', 'imageId': iid,
                                         'captureTimestamp': m['capture'].strftime('%Y-%m-%dT%H:%M:%SZ'),
                                         'lossDate': k['loss'].isoformat()})
            if m['capture'] > m['uploaded']:
                reasons[k['id']].append({'kind': 'capture_after_upload', 'imageId': iid})
        if m['modified'] is not None and m['modified'] > k['reported']:
            reasons[k['id']].append({'kind': 'edited_after_report', 'imageId': iid,
                                     'modifiedAt': m['modified'].strftime('%Y-%m-%dT%H:%M:%SZ'),
                                     'reportedAt': k['reported'].strftime('%Y-%m-%dT%H:%M:%SZ')})
    hashed = [i for i in screened if images[i]['hash'] is not None]
    pairs, within = [], []
    for x in range(len(hashed)):
        for y in range(x + 1, len(hashed)):
            a, b = images[hashed[x]], images[hashed[y]]
            d = _distance(a['hash'], b['hash'])
            if d > thr:
                continue
            if a['claimId'] == b['claimId']:
                within.append({'imageIds': [a['id'], b['id']], 'claimId': a['claimId'], 'hammingDistance': d})
                continue
            kind = 'image_reuse_exact' if d == 0 else 'image_reuse_near_duplicate'
            same = claims[a['claimId']]['claimant'] == claims[b['claimId']]['claimant']
            pairs.append({'imageIds': [a['id'], b['id']], 'claimIds': [a['claimId'], b['claimId']],
                          'hammingDistance': d, 'match': kind, 'sameClaimant': same})
            for mine, other in ((a, b), (b, a)):
                reasons[mine['claimId']].append({'kind': kind, 'imageId': mine['id'], 'otherImageId': other['id'],
                                                 'otherClaimId': other['claimId'], 'hammingDistance': d,
                                                 'sameClaimant': same})
    for cid in adm_claims:
        k, g = claims[cid], p['groups'][claims[cid]['group']]
        peers = [claims[o]['amount'] for o in adm_claims if o != cid and claims[o]['group'] == k['group']]
        if len(peers) < g['minPeers']:
            abst[cid].append({'kind': 'insufficient_peers', 'peerGroup': k['group'], 'peerCount': len(peers),
                              'minPeers': g['minPeers']})
            continue
        med = _median(peers)
        if k['amount'] > g['multiple'] * med:
            reasons[cid].append({'kind': 'amount_outlier', 'peerGroup': k['group'], 'amountMinor': str(k['amount']),
                                 'peerMedianMinor': ratio(med), 'outlierMultiple': g['multipleText'],
                                 'ratioToPeerMedian': ratio(k['amount'] / med), 'peerCount': len(peers)})
    return {'admittedClaims': adm_claims, 'admittedImages': adm_images, 'screenedImages': screened,
            'reasons': reasons, 'abstentions': abst, 'pairs': pairs, 'within': within}


def _queue(p, s):
    claims = p['claims']
    refer = [c for c in s['admittedClaims'] if s['reasons'][c]]
    refer.sort(key=lambda c: (-len({r['kind'] for r in s['reasons'][c]}), -claims[c]['amount'], c))
    return [{'rank': i + 1, 'claimId': c, 'action': 'refer_for_human_review',
             'amount': format_money(str(claims[c]['amount']), p['currency'], p['digits']),
             'reasonKinds': sorted({r['kind'] for r in s['reasons'][c]}, key=REASONS.index),
             'reasons': sorted(s['reasons'][c], key=lambda r: (REASONS.index(r['kind']), r.get('imageId', ''),
                                                               r.get('otherImageId', ''))),
             'abstentions': list(s['abstentions'][c])} for i, c in enumerate(refer)]


def screen_claims(c):
    """Screen admitted claims and images; every flagged claim becomes a human-review referral."""
    fields(c, 'claims images asOf currency minorDigits hashBits nearDuplicateThreshold maxImageBytes peerGroups '
              'requestedAssurance', 'claimAnomaly')
    meta = metadata(c, 'GF-M12', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    p = _parse(c)
    s = _screen(p, p['thr'])
    queue = _queue(p, s)
    referred = {q['claimId'] for q in queue}
    withheld_claims = sorted(k for k, v in p['claims'].items() if not v['admitted'])
    withheld_images = sorted(k for k, v in p['images'].items() if not v['admitted'])
    counts = {k: sum(1 for q in queue for r in q['reasons'] if r['kind'] == k) for k in REASONS}
    abst_counts = {k: sum(1 for v in s['abstentions'].values() for a in v if a['kind'] == k) for k in ABSTENTIONS}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'visionModel': 'none_metadata_rules_only', 'decisionAuthority': 'human_investigator',
            'automatedDenial': 'not_supported', 'sharedViewPolicy': SHARED_VIEW,
            'asOf': p['asOf'], 'currency': p['currency'], 'minorDigits': p['digits'], 'hashBits': p['bits'],
            'nearDuplicateThreshold': p['thr'], 'maxImageBytes': p['limit'],
            'admission': {'admittedClaims': len(s['admittedClaims']), 'admittedImages': len(s['admittedImages']),
                          'screenedImages': len(s['screenedImages']), 'withheldClaimIds': withheld_claims,
                          'withheldImageIds': withheld_images},
            'reusePairs': s['pairs'], 'withinClaimDuplicates': s['within'],
            'referralQueue': queue, 'reasonCounts': counts, 'abstentionCounts': abst_counts,
            'notReferred': [{'claimId': k, 'status': 'no_rule_triggered_not_cleared',
                             'abstentions': list(s['abstentions'][k])}
                            for k in s['admittedClaims'] if k not in referred],
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def check_split_leakage(c):
    """CI guard: train/test near-duplicate images, shared claimants and shared capture devices."""
    fields(c, 'images hashBits nearDuplicateThreshold requestedAssurance', 'splitLeakage')
    meta = metadata(c, 'GF-M12', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    bits, thr = _hash_config(c)
    if not isinstance(c['images'], list) or not 1 <= len(c['images']) <= MAX_IMAGES:
        raise NumericalError('IMAGE_COUNT', 'images')
    rows, seen = [], set()
    for m in c['images']:
        fields(m, 'id claimantId deviceId perceptualHash partition', 'images')
        iid = identity(m['id'], 'images.id')
        if iid in seen:
            raise NumericalError('DUPLICATE_IMAGE_ID', 'images.id')
        seen.add(iid)
        if m['partition'] not in ('train', 'test'):
            raise NumericalError('INVALID_PARTITION', 'images.partition')
        rows.append({'id': iid, 'claimant': identity(m['claimantId'], 'images.claimantId'),
                     'device': None if m['deviceId'] is None else identity(m['deviceId'], 'images.deviceId'),
                     'hash': _hash(m['perceptualHash'], bits, 'images.perceptualHash'), 'part': m['partition']})
    rows.sort(key=lambda r: r['id'])
    train = [r for r in rows if r['part'] == 'train']
    test = [r for r in rows if r['part'] == 'test']
    pairs = sorted(({'trainImageId': a['id'], 'testImageId': b['id'], 'hammingDistance': _distance(a['hash'], b['hash'])}
                    for a in train for b in test if a['hash'] is not None and b['hash'] is not None
                    and _distance(a['hash'], b['hash']) <= thr), key=lambda x: (x['trainImageId'], x['testImageId']))
    claimants = sorted({r['claimant'] for r in train} & {r['claimant'] for r in test})
    devices = sorted({r['device'] for r in train if r['device']} & {r['device'] for r in test if r['device']})
    missing_hash = sorted(r['id'] for r in rows if r['hash'] is None)
    missing_device = sorted(r['id'] for r in rows if r['device'] is None)
    leak = bool(pairs or claimants or devices)
    status = ('leakage_detected' if leak else 'unverified_missing_metadata' if missing_hash or missing_device
              else 'clean')
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS),
            'rules': {'nearDuplicateLeak': 'train/test image pair with hamming distance <= nearDuplicateThreshold',
                      'claimantHoldout': 'a claimant appearing in both partitions is leakage',
                      'deviceHoldout': 'a non-null device appearing in both partitions is leakage',
                      'status': 'leakage_detected if any leak; else unverified_missing_metadata if any hash or '
                                'device is null; else clean'},
            'status': status, 'trainImages': len(train), 'testImages': len(test),
            'nearDuplicatePairs': pairs, 'sharedClaimantIds': claimants, 'sharedDeviceIds': devices,
            'imagesMissingHash': missing_hash, 'imagesMissingDevice': missing_device,
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def _rate(n, d):
    return None if d == 0 else ratio(F(n, d))


def _confusion(pred, truth):
    tp = sum(1 for k in truth if truth[k] and pred[k])
    fp = sum(1 for k in truth if not truth[k] and pred[k])
    fn = sum(1 for k in truth if truth[k] and not pred[k])
    tn = len(truth) - tp - fp - fn
    return {'truePositive': tp, 'falsePositive': fp, 'falseNegative': fn, 'trueNegative': tn,
            'precision': _rate(tp, tp + fp), 'recall': _rate(tp, tp + fn),
            'falseInvestigationRate': _rate(fp, fp + tn)}


def evaluate_screening(c):
    """Retrieval and referral metrics on labelled fixtures, against an exact-hash-reuse-only baseline."""
    fields(c, 'cases requestedAssurance', 'evaluateScreening')
    meta = metadata(c, 'GF-M12', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= 200:
        raise NumericalError('CASE_COUNT', 'cases')
    seen = set()
    truth, pred, base = {}, {}, {}
    found = {'rules': [0, 0], 'exact_hash_baseline': [0, 0]}
    labelled_pairs = pairs_withheld = labels_withheld = 0
    for case in c['cases']:
        fields(case, 'id input claimLabels reusePairs', 'cases')
        cid = identity(case['id'], 'cases.id')
        if cid in seen:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        seen.add(cid)
        if not isinstance(case['input'], dict) or case['input'].get('requestedAssurance') != 'none':
            raise NumericalError('ASSURANCE_POLICY', 'cases.input.requestedAssurance')
        p = _parse(case['input'])
        s = _screen(p, p['thr'])
        s0 = _screen(p, 0)
        labels = case['claimLabels']
        if not isinstance(labels, dict):
            raise NumericalError('INVALID_LABEL', 'cases.claimLabels')
        for k, v in sorted(labels.items()):
            if k not in p['claims']:
                raise NumericalError('UNKNOWN_CLAIM', 'cases.claimLabels')
            if type(v) is not bool:
                raise NumericalError('INVALID_LABEL', 'cases.claimLabels')
            if not p['claims'][k]['admitted']:
                labels_withheld += 1
                continue
            key = (cid, k)
            truth[key] = v
            pred[key] = bool(s['reasons'][k])
            base[key] = any(r['kind'] == 'image_reuse_exact' for r in s0['reasons'][k])
        if not isinstance(case['reusePairs'], list):
            raise NumericalError('INVALID_LABEL', 'cases.reusePairs')
        detected = {name: {frozenset(x['imageIds']) for x in run['pairs'] if name == 'rules' or x['hammingDistance'] == 0}
                    for name, run in (('rules', s), ('exact_hash_baseline', s0))}
        screened = set(s['screenedImages'])
        labelled = set()
        for pair in case['reusePairs']:
            if (not isinstance(pair, list) or len(pair) != 2 or pair[0] == pair[1]
                    or any(i not in p['images'] for i in pair)):
                raise NumericalError('INVALID_REUSE_PAIR', 'cases.reusePairs')
            if frozenset(pair) in labelled:
                raise NumericalError('DUPLICATE_REUSE_PAIR', 'cases.reusePairs')
            labelled.add(frozenset(pair))
            if not all(i in screened for i in pair):
                pairs_withheld += 1
                continue
            labelled_pairs += 1
            for name in found:
                found[name][0] += frozenset(pair) in detected[name]
        for name in found:
            found[name][1] += sum(1 for d in detected[name] if d not in labelled)
    retrieval = {name: {'labelledPairsFound': v[0], 'labelledPairs': labelled_pairs,
                        'recall': _rate(v[0], labelled_pairs), 'unlabelledDetections': v[1]}
                 for name, v in found.items()}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'baselineRule': 'exact_hash_baseline: refer iff an exact (distance 0) cross-claim hash reuse exists; '
                            'retrieval with threshold 0',
            'positiveClass': 'claim labelled true = investigator-confirmed anomaly worth review (caller label)',
            'referral': {'rules': _confusion(pred, truth), 'exact_hash_baseline': _confusion(base, truth)},
            'retrieval': retrieval, 'labelledClaims': len(truth), 'labelsWithheldAfterAsOf': labels_withheld,
            'labelledPairsNotScreened': pairs_withheld,
            'notComputed': {'prAuc': 'rules emit binary referrals, not scores',
                            'calibration': 'no probabilities are produced',
                            'localisationQuality': 'no localisation is produced',
                            'robustnessByImageQuality': 'requires labelled image-quality strata and a hash generator'},
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
