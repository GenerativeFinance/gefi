"""Trusted-curator discrete Gaussian component; not a production release authority.

Fixed public slots, no subsampling, zero-out adjacency. OpenDP's Gaussian
constructor currently requires its explicit contrib opt-in. Neither the opt-in
nor this component approves enrollment, a ledger projection or production use.
"""
from dataclasses import asdict
from fractions import Fraction
import importlib.metadata
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from gefi_privacy_accountant import AccountingError, CapabilityUnavailable, GaussianPolicy

VERSION = 'gefi.central-discrete-gaussian.zero-out.v1'
BACKEND = 'opendp/0.16.0:make_gaussian<i64,L2Distance<f64>>'
SCALE = 65536
MAX_SLOTS = 64
MAX_DIMENSIONS = 64
MAX_BODY = 1024 * 1024


def radius(policy):
    if type(policy) is not GaussianPolicy:
        raise AccountingError('validated_policy_required')
    if policy.roster_size > MAX_SLOTS or policy.dimensions > MAX_DIMENSIONS or policy.clip_norm > 1024:
        raise AccountingError('unsupported_component_shape')
    units = Fraction(str(policy.clip_norm)) * SCALE
    if units.denominator != 1 or units < 1:
        raise AccountingError('clip_norm_not_on_supported_grid')
    return units.numerator


def clip_quantize(vector, policy):
    """Exact rational joint clipping, then round every coordinate toward zero.

    sqrt(floor(a/b)) floored by isqrt equals floor(sqrt(a/b)). There is no
    floating reduction or sqrt rounding that could exceed the clipping radius.
    """
    bound = radius(policy)
    if type(vector) not in (list, tuple) or len(vector) != policy.dimensions:
        raise AccountingError('invalid_participant_shape')
    values = []
    for x in vector:
        if type(x) not in (int, float) or abs(x) > 1e100 or not math.isfinite(x):
            raise AccountingError('invalid_participant_coordinate')
        values.append(Fraction(str(x)))
    norm2 = sum(x*x for x in values)
    c2 = Fraction(str(policy.clip_norm)) ** 2
    result = []
    for x in values:
        if norm2 <= c2:
            magnitude = int(abs(x) * SCALE)
        else:
            square = x*x*bound*bound/norm2
            magnitude = math.isqrt(square.numerator // square.denominator)
        result.append(-magnitude if x < 0 else magnitude)
    if sum(x*x for x in result) > bound*bound:
        raise AccountingError('internal_clipping_bound')
    return result


def measurement(policy, *, allow_contrib=False):
    bound = radius(policy)
    if allow_contrib is not True:
        raise CapabilityUnavailable('sampler_review_required_contrib')
    try:
        if importlib.metadata.version('opendp') != '0.16.0':
            raise CapabilityUnavailable('sampler_version_unapproved')
        import opendp.prelude as dp
    except (ImportError, importlib.metadata.PackageNotFoundError) as exc:
        raise CapabilityUnavailable('sampler_backend_unavailable') from exc
    dp.enable_features('contrib')
    # Always add noise to the sum. Fixed-n mean scaling is postprocessing.
    noise_scale = math.nextafter(policy.noise_multiplier * bound, math.inf)
    target_rho = 1 / (2 * policy.noise_multiplier ** 2)
    for _ in range(16):
        m = dp.m.make_gaussian(dp.vector_domain(dp.atom_domain(T='i64')),
                              dp.l2_distance(T='f64'), scale=noise_scale)
        rho = m.map(float(bound))
        if math.isfinite(rho) and 0 < rho <= target_rho:
            return m, noise_scale, rho
        noise_scale = math.nextafter(noise_scale, math.inf)
    raise CapabilityUnavailable('sampler_privacy_map_not_dominated')


def sample(vectors, policy, *, allow_contrib=False):
    """Return only noisy aggregate units and public mechanism metadata.

    Caller is a trusted curator and sees all input slots. No state is durable
    here: resampling requires a new owner release; retry must reuse stored bytes.
    """
    bound = radius(policy)
    if type(vectors) not in (list, tuple) or len(vectors) != policy.roster_size:
        raise AccountingError('fixed_roster_required')
    clipped = [clip_quantize(v, policy) for v in vectors]
    m, noise_scale, rho = measurement(policy, allow_contrib=allow_contrib)
    summed = [sum(row[j] for row in clipped) for j in range(policy.dimensions)]
    try:
        noisy = m(summed)
    except Exception:
        raise CapabilityUnavailable('sampler_execution_failed') from None
    if len(noisy) != policy.dimensions or any(type(x) is not int for x in noisy):
        raise CapabilityUnavailable('sampler_output_invalid')
    return {'aggregateUnits': noisy, 'unitsPerValue': SCALE,
            'publicDenominator': policy.roster_size if policy.query == 'mean' else 1,
            'mechanism': {'version': VERSION, 'backend': BACKEND, 'policy': asdict(policy),
                          'clippingRadiusUnits': bound, 'noiseScaleUnits': noise_scale,
                          'rhoUpperBound': rho, 'clipExecuted': True, 'samplerExecuted': True,
                          'backendFeature': 'contrib_explicit_review_required',
                          'accountingProjection': 'requires_owner_approval_zcdp_dominates_gaussian_rdp',
                          'scope': 'trusted_curator_component_only',
                          'productionRelease': 'blocked_sampler_unavailable',
                          'productionBlockReason': 'component_review_and_protected_scope_approval_required'}}


def main():
    """Private stdin/stdout component boundary. Never print input or clipped data."""
    try:
        raw = sys.stdin.buffer.read(MAX_BODY + 1)
        if len(raw) > MAX_BODY:
            raise AccountingError('request_too_large')
        value = json.loads(raw)
        if type(value) is not dict or set(value) != {'policy', 'vectors', 'allowContrib'}:
            raise AccountingError('invalid_component_request')
        output = sample(value['vectors'], GaussianPolicy(**value['policy']),
                        allow_contrib=value['allowContrib'])
        print(json.dumps(output, allow_nan=False, separators=(',', ':')))
        return 0
    except Exception:
        # Exception text is deliberately not echoed: a backend error can include input.
        print(json.dumps({'status': 'rejected', 'code': 'mechanism_unavailable_or_invalid'}))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
