"""Independent high-precision quote inputs and hand term-variance references."""
from decimal import Decimal, localcontext, ROUND_HALF_EVEN
from hashlib import sha256
import json
from pathlib import Path
import sys
import mpmath as mp

assert mp.__version__=="1.3.0"
mp.mp.dps=80


def quote_price(value):
    with localcontext() as ctx:
        ctx.prec=100
        return str(Decimal(mp.nstr(value,90)).quantize(Decimal("0.000000000001"),rounding=ROUND_HALF_EVEN))


rows=[]
for key,strike,days,vol in [("one20-80","80",365,"0.2"),("one20-100","100",365,"0.2"),("one20-120","120",365,"0.2"),
                            ("two20","100",730,"0.2"),("two30","100",730,"0.3"),("one40","100",365,"0.4"),
                            ("two10","100",730,"0.1"),("holdout20","100",547,"0.2"),("three20","100",1095,"0.2")]:
    t=mp.mpf(days)/365; sigma=mp.mpf(vol); k=mp.mpf(strike); s=sigma*mp.sqrt(t)
    d1=mp.log(100/k)/s+s/2; d2=d1-s
    price=100*mp.ncdf(d1)-k*mp.ncdf(d2)
    rows.append({"id":key,"strike":strike,"days":days,"knownAnnualizedVolatility":vol,
                 "knownTotalVariance80Digits":mp.nstr(sigma*sigma*t,80),"price80Digits":mp.nstr(price,80),"quotePrice12Decimals":quote_price(price)})
center=mp.mpf(next(r["quotePrice12Decimals"] for r in rows if r["id"]=="one20-100"))
noise=[]
for kind,delta in [("call","0.01"),("put","-0.01")]:
    mid=center+mp.mpf(delta)
    sigma=2*mp.sqrt(2)*mp.erfinv(mid/100)
    noise.append({"optionType":kind,"bid":quote_price(mid-mp.mpf("0.02")),"ask":quote_price(mid+mp.mpf("0.02")),
                  "mid":quote_price(mid),"independentATMVolatility80Digits":mp.nstr(sigma,80)})
noise_mean=sum(mp.mpf(row["independentATMVolatility80Digits"])**2 for row in noise)/2
result={"engine":"mpmath","engineVersion":mp.__version__,"decimalDigits":mp.mp.dps,"python":sys.version,
        "command":[sys.executable,str(Path(__file__).resolve())],"builderSha256":sha256(Path(__file__).read_bytes()).hexdigest(),
        "quotes":rows,"noisyATMSides":noise,"noisyWeightedVariance80Digits":mp.nstr(noise_mean,80),
        "handReferences":{"equalWeightPool":"(0.4^2*1+0.1^2*2)/2=0.09", "weightedPool":"(3*0.16+1*0.02)/4=0.125",
                          "interpolation":"w(547/365)=0.04+(0.18-0.04)*(547/365-1)=1002/9125",
                          "poolSensitivity":"A total-variance bump delta in one of two equal-weight pooled observations moves both knot variances by delta/2"}}
target=Path(__file__).with_name("reference_studies")/"black-curve-independent-2026-12-03.json"
if target.exists(): raise ValueError("retain the old oracle and version the next one")
target.write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({"quoteReferences":len(rows),"oracleSha256":sha256(target.read_bytes()).hexdigest()}))
