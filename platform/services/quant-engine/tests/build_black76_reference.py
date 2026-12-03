"""Independent optional oracle: mpmath1.3.0 at80decimal digits, no model imports.

Run once in a pinned temporary research environment. Production/CI tests consume
the immutable JSON, not mpmath and not freshly model-generated expected answers.
"""
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

import mpmath as mp

assert mp.__version__ == "1.3.0"
mp.mp.dps = 80


def price(f, k, d, t, vol, kind):
    s = vol * mp.sqrt(t)
    d1 = mp.log(f/k)/s+s/2
    d2 = d1-s
    sign = 1 if kind == "call" else -1
    return d*sign*(f*mp.ncdf(sign*d1)-k*mp.ncdf(sign*d2))


def payoff_integral(f, k, d, t, vol, kind):
    s = vol*mp.sqrt(t)
    cutoff = (mp.log(k/f)+s*s/2)/s
    def integrand(z):
        terminal = f*mp.exp(-s*s/2+s*z)
        payoff = terminal-k if kind == "call" else k-terminal
        return d*payoff*mp.exp(-z*z/2)/mp.sqrt(2*mp.pi)
    limits = [cutoff, cutoff+1, mp.inf] if kind == "call" else [-mp.inf, cutoff-1, cutoff]
    return mp.quad(integrand, limits)


def quote_decimal(value):
    with localcontext() as ctx:
        ctx.prec = 100
        return str(Decimal(mp.nstr(value, 90)).quantize(Decimal("0.000000000001"), rounding=ROUND_HALF_EVEN))


rows = []
parameters = [
    ("atm-call", "100", "100", "1", "1", "0.2", "call"),
    ("atm-put", "100", "100", "1", "1", "0.2", "put"),
    ("itm-call", "100", "80", "1", "1", "0.2", "call"),
    ("otm-put", "100", "80", "1", "1", "0.2", "put"),
    ("otm-call", "100", "120", "1", "1", "0.2", "call"),
    ("itm-put", "100", "120", "1", "1", "0.2", "put"),
    ("discounted", "100", "100", "0.95", "1", "0.2", "call"),
    ("negative-rate-discount", "100", "100", "1.02", "1", "0.2", "put"),
    ("two-year", "100", "100", "0.9", "2", "0.3", "call"),
    ("two-year-low-vol", "100", "100", "1", "2", "0.1", "call"),
    ("one-year-high-vol", "100", "100", "1", "1", "0.4", "call"),
]
for index, (key, *numbers, kind) in enumerate(parameters):
    f, k, d, t, vol = map(mp.mpf, numbers)
    observed = price(f,k,d,t,vol,kind)
    quadrature = payoff_integral(f,k,d,t,vol,kind) if index < 6 else None
    if quadrature is not None:
        assert abs(observed-quadrature) < mp.mpf("1e-65")
    rows.append({"id": key, "forward": numbers[0], "strike": numbers[1], "discountFactor": numbers[2],
                 "yearFraction": numbers[3], "volatility": numbers[4], "optionType": kind,
                 "price80Digits": mp.nstr(observed,80), "quotePrice12Decimals": quote_decimal(observed),
                 "vega80Digits": mp.nstr(mp.diff(lambda v: price(f,k,d,t,v,kind),vol),80),
                 "directPayoffQuadrature80Digits": mp.nstr(quadrature,80) if quadrature is not None else None,
                 "reference": "D E[(F exp(-sigma^2 T/2+sigma sqrt(T) Z)-K)+] for calls; opposite payoff for puts, Z standard normal. Independent mpmath ncdf and direct payoff quadrature."})
target = Path(__file__).with_name("reference_studies") / "black76-independent-2026-12-03.json"
if target.exists():
    raise ValueError("retain oracle; version a new reference instead of overwriting")
result = {"engine": "mpmath", "engineVersion": mp.__version__, "decimalDigits": mp.mp.dps,
          "python": sys.version, "platform": platform.platform(),
          "command": [sys.executable, str(Path(__file__).resolve())], "builderSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
          "sources": ["https://raw.githubusercontent.com/lballabio/QuantLib/v1.40/ql/pricingengines/blackformula.hpp",
                      "https://mpmath.org/doc/1.3.0/functions/expintegrals.html"], "cases": rows}
target.write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({"engine":result["engine"],"version":result["engineVersion"],"cases":len(rows),"directQuadratures":6,"artifactSha256":sha256(target.read_bytes()).hexdigest()}))
