"""Optional independent mpmath1.3.0 oracle; never imports a GeFi model.

Differentiate the lognormal payoff expectation, rather than transcribing the
production Greek formula. Direct payoff quadrature independently checks four
price cases. CI consumes the frozen file and needs only the standard library.
"""
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys
import mpmath as mp

assert mp.__version__=='1.3.0'
mp.mp.dps=80


def price(f,k,d,t,v,kind):
    s=v*mp.sqrt(t);a=mp.log(f/k)/s+s/2;b=a-s
    sign=1 if kind=='call' else -1
    return d*sign*(f*mp.ncdf(sign*a)-k*mp.ncdf(sign*b))


def integrate_payoff(f,k,d,t,v,kind):
    s=v*mp.sqrt(t);cut=(mp.log(k/f)+s*s/2)/s
    def integrand(z):
        terminal=f*mp.exp(-s*s/2+s*z)
        payoff=terminal-k if kind=='call' else k-terminal
        return d*payoff*mp.exp(-z*z/2)/mp.sqrt(2*mp.pi)
    return mp.quad(integrand,[cut,cut+1,mp.inf] if kind=='call' else [-mp.inf,cut-1,cut])


def main():
    parameters=[
        ('atm_call','100','100','.95','1','.2','call'),
        ('atm_put','100','100','.95','1','.2','put'),
        ('put_tail_d1_near8','485.495581123743','100','.95','1','.2','put'),
        ('put_tail_legacy_rounds_zero','600','100','.95','1','.2','put'),
        ('call_tail','20','100','.95','1','.2','call'),
        ('deep_itm_put','20','100','.95','1','.2','put'),
        ('deep_itm_call','600','100','.95','1','.2','call'),
        ('short_expiry','100','100','.95','.000001','.2','put'),
        ('small_volatility','100','100','.95','1','.000001','call'),
        ('negative_rate_discount','100','100','1.02','1','.2','put'),
        ('two_year','100','120','.9','2','.3','call'),
        ('wide_distribution','100','120','.9','5','2','put')]
    rows=[]
    for index,(key,*numbers,kind) in enumerate(parameters):
        f,k,d,t,v=map(mp.mpf,numbers)
        values={'pricePerUnit':price(f,k,d,t,v,kind),
            'deltaForward':mp.diff(lambda x:price(x,k,d,t,v,kind),f),
            'gammaForward':mp.diff(lambda x:price(x,k,d,t,v,kind),f,2),
            'vegaPerUnitVol':mp.diff(lambda x:price(f,k,d,t,x,kind),v),
            'thetaPerYearFixedForwardDiscount':-mp.diff(lambda x:price(f,k,d,x,v,kind),t),
            'discountFactorSensitivity':mp.diff(lambda x:price(f,k,x,t,v,kind),d)}
        quadrature=integrate_payoff(f,k,d,t,v,kind) if index in (0,1,3,4) else None
        if quadrature is not None:
            assert abs(quadrature-values['pricePerUnit'])<=mp.mpf('1e-65')
        # Input decimals obey the producer grammar; no binary float conversions.
        strings=[str(mp.mpf(x)) for x in numbers]
        strings=[('0'+x if x.startswith('.') else x) for x in strings]
        rows.append({'id':key,'input':dict(zip(['forward','strike','discountFactor','yearFraction','volatility'],strings))|{'optionType':kind},
            'expected80Digits':{k:mp.nstr(x,80) for k,x in values.items()},
            'directPayoffQuadrature80Digits':None if quadrature is None else mp.nstr(quadrature,80)})
    target=Path(__file__).with_name('reference_studies')/'black76-greeks-independent-2026-12-07.json'
    if target.exists():raise ValueError('Preserve oracle; version a new artifact rather than overwriting')
    artifact={'scope':'Independent numerical derivative references, not a registered market experiment.',
        'engine':'mpmath','engineVersion':mp.__version__,'decimalDigits':mp.mp.dps,'python':sys.version,'platform':platform.platform(),
        'command':[sys.executable,str(Path(__file__).resolve())],'builderSha256':sha256(Path(__file__).read_bytes()).hexdigest(),
        'method':'Numerical first/second derivatives of high-precision lognormal payoff expectation; theta is negative time derivative with fixed F,D.',
        'sources':['https://mpmath.org/doc/1.3.0/calculus/differentiation.html',
            'https://raw.githubusercontent.com/lballabio/QuantLib/v1.40/ql/pricingengines/blackformula.hpp'],
        'tolerances':{'priceRelative':1e-9,'greekRelative':5e-12,'absolute':1e-300},'cases':rows}
    target.write_text(json.dumps(artifact,indent=2,sort_keys=True,allow_nan=False)+'\n')
    print(json.dumps({'cases':len(rows),'derivatives':len(rows)*5,'directPayoffQuadratures':4,'artifactSha256':sha256(target.read_bytes()).hexdigest()}))


if __name__=='__main__':main()
