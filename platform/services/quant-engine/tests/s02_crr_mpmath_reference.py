"""Independent 50-digit CRR lattice references for the Session 02 GF-M20 study (not a test module).

Written from the textbook Cox-Ross-Rubinstein recursion, not from gefi_quant.real_options:
u = exp(sigma*sqrt(dt)), d = 1/u, q = (exp((r-y)dt) - d)/(u - d), discount exp(-r dt), with
optional early exercise when the immediate payoff exceeds continuation. Run with mpmath 1.3.0:
    python -I tests/s02_crr_mpmath_reference.py
The printed values are copied into build_s02_transaction_studies.py with declared tolerances.
"""
import mpmath as mp

mp.mp.dps = 50


def crr(s, payoff, rate, yieldrate, vol, days, steps, american):
    t = mp.mpf(days) / 365
    dt = t / steps
    u = mp.e ** (vol * mp.sqrt(dt))
    d = 1 / u
    q = (mp.e ** ((rate - yieldrate) * dt) - d) / (u - d)
    disc = mp.e ** (-rate * dt)
    values = [payoff(s * u ** j * d ** (steps - j)) for j in range(steps + 1)]
    for i in range(steps - 1, -1, -1):
        rolled = []
        for j in range(i + 1):
            continuation = disc * ((1 - q) * values[j] + q * values[j + 1])
            rolled.append(max(continuation, payoff(s * u ** j * d ** (i - j))) if american else continuation)
        values = rolled
    return values[0], q


if __name__ == '__main__':
    r, s20, s30 = mp.mpf('0.05'), mp.mpf('0.2'), mp.mpf('0.3')
    zero = mp.mpf(0)
    rows = {
        'zero-vol-delay-rate': 100 - 100 * mp.e ** (-r),
        'one-step-call': crr(100, lambda v: max(v - 100, zero), r, zero, s20, 365, 1, False),
        'american-put-64': crr(100, lambda v: max(100 - v, zero), r, zero, s20, 365, 64, True),
        'european-put-64': crr(100, lambda v: max(100 - v, zero), r, zero, s20, 365, 64, False),
        'expand-32': crr(100, lambda v: max(mp.mpf('0.5') * v - 40, zero), r, zero, s30, 365, 32, True),
    }
    for name, value in rows.items():
        print(name, mp.nstr(value, 25) if not isinstance(value, tuple) else [mp.nstr(x, 25) for x in value])
