"""Independent ATM inverse identity; no production imports or numerical solver."""
import json
from hashlib import sha256
from pathlib import Path
import sys
import mpmath as mp

assert mp.__version__ == "1.3.0"
mp.mp.dps = 80
rows = []
for key, value, days, discount in [("one-year", "7.965567455406", 365, "1"),
                                    ("leap-one-day", "0.4", 1, "1"),
                                    ("discounted", "7.567289082636", 365, "0.95")]:
    years = mp.mpf(days)/365
    vol = 2*mp.sqrt(2)*mp.erfinv(mp.mpf(value)/(100*mp.mpf(discount)))/mp.sqrt(years)
    rows.append({"id": key, "price": value, "days": days, "discountFactor": discount,
                 "impliedVolatility80Digits": mp.nstr(vol,80),
                 "formula": "At F=K, P=D*F*erf(sigma*sqrt(T)/(2*sqrt(2))); invert erf analytically."})
target = Path(__file__).with_name("reference_studies")/"atm-inverse-independent-2026-12-03.json"
if target.exists():
    raise ValueError("version the next reference; do not overwrite")
target.write_text(json.dumps({"engine":"mpmath","engineVersion":mp.__version__,"decimalDigits":mp.mp.dps,
                             "python":sys.version,"command":[sys.executable,str(Path(__file__).resolve())],
                             "builderSha256":sha256(Path(__file__).read_bytes()).hexdigest(),"cases":rows},indent=2)+'\n')
print(sha256(target.read_bytes()).hexdigest())
