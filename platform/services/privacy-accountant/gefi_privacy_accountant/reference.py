"""Independent mathematical checks over synthetic/public vectors only.

This module does not sample Gaussian noise or release participant data. Keeping
this reference separate avoids treating a seeded demonstration as privacy.
"""
from decimal import Decimal, localcontext
import math
import mpmath
from . import AccountingError, GaussianPolicy, ORDERS, _number


def clip_public_fixture(vector, policy: GaussianPolicy):
    if type(vector) not in (list, tuple) or len(vector) != policy.dimensions:
        raise AccountingError("invalid vector shape")
    values = tuple(_number("fixture coordinate", x, -1e100, 1e100) for x in vector)
    norm = math.hypot(*values)
    factor = min(1.0, policy.clip_norm / norm) if norm else 1.0
    return tuple(x * factor for x in values)


def rdp_curve(noise_multipliers):
    """Gaussian RDP alpha/(2*sigma^2), composed with 60-digit decimal arithmetic."""
    with localcontext() as context:
        context.prec = 60
        inverse_variances = sum((Decimal(1) / Decimal(str(x)) ** 2 for x in noise_multipliers), Decimal(0))
        return tuple(float(Decimal(str(alpha)) * inverse_variances / 2) for alpha in ORDERS)


def basic_rdp_epsilon(noise_multipliers, delta):
    if not noise_multipliers:
        return 0.0
    with localcontext() as context:
        context.prec = 60
        curve = rdp_curve(noise_multipliers)
        return float(min(Decimal(str(r)) - Decimal(str(delta)).ln() / (Decimal(str(a)) - 1) for a, r in zip(ORDERS, curve)))


def analytic_gaussian_epsilon(noise_multipliers, delta):
    """Independent high-precision Gaussian privacy-loss oracle for fixed parameters.

    Inverts delta(eps) = Phi(mu/2-eps/mu)-exp(eps)*Phi(-mu/2-eps/mu),
    mu^2=sum(sigma_i^-2). Used only on bounded test cases, not for admission.
    """
    if not noise_multipliers:
        return 0.0
    with mpmath.workdps(60):
        mu = mpmath.sqrt(sum(mpmath.mpf(str(s)) ** -2 for s in noise_multipliers))
        target = mpmath.mpf(str(delta))
        def privacy_delta(epsilon):
            phi = lambda x: mpmath.erfc(-x / mpmath.sqrt(2)) / 2
            return phi(mu / 2 - epsilon / mu) - mpmath.exp(epsilon) * phi(-mu / 2 - epsilon / mu)
        low, high = mpmath.mpf(0), mpmath.mpf(1)
        if privacy_delta(low) <= target:
            return 0.0
        while privacy_delta(high) > target:
            high *= 2
        for _ in range(200):
            middle = (low + high) / 2
            if privacy_delta(middle) > target:
                low = middle
            else:
                high = middle
        return float(high)
