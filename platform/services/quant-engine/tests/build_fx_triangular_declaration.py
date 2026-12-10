"""Explicit contract for the unchanged FX cycle producer; example is observed only."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT=Path(__file__).resolve().parents[1];PLATFORM=QUANT.parents[1]
sys.path.insert(0,str(QUANT))
from gefi_quant.fx_triangular import VERSION,fx_triangular
from test_m62_fx_triangular import cases


def obj(p):return {'type':'object','additionalProperties':False,'required':list(p),'properties':p}
def arr(s,lo=0,hi=16):return {'type':'array','items':s,'minItems':lo,'maxItems':hi}
DEC={'type':'string','pattern':r'^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$'}
ID={'type':'string','pattern':'^[A-Za-z0-9_.:-]{1,128}$'}
CUR={'type':'string','pattern':'^[A-Z]{3}$'}
HASH={'type':'string','pattern':'^[a-f0-9]{64}$'}
NUM={'type':'number'}
RATIO=obj({'numerator':{'type':'string','pattern':'^-?(0|[1-9][0-9]*)$'},'denominator':{'type':'string','pattern':'^[1-9][0-9]*$'}})
AMOUNT=obj({'exact':RATIO,'value':NUM})
MILLIS={'type':'integer','minimum':0,'maximum':2**53}
AGE={'type':'integer','minimum':0,'maximum':2**53+60000}
LATENCY={'type':'integer','minimum':0,'maximum':60000}


def build():
    quote=obj({'id':ID,'base':CUR,'quote':CUR,**{k:DEC for k in ['bid','ask','bidSize','askSize','feeBps']},
        'timestampMs':MILLIS,'sourceId':ID})
    inputs=obj({'startCurrency':CUR,'startAmount':DEC,'asOfTimestampMs':MILLIS,'latencyMs':LATENCY,
        'maxQuoteAgeMs':{'type':'integer','minimum':0,'maximum':3600000},'minNetBps':DEC,'quotes':arr(quote,3,64),
        'latencyScenariosMs':arr(LATENCY),'partialFillScenarios':arr(obj({'id':ID,'legFillFractions':arr(DEC,3,3)})),
        'requestedAssurance':{'enum':['none','proof_required']}})
    leg=obj({'from':CUR,'to':CUR,'quoteId':ID,'side':{'enum':['sell_base_at_bid','buy_base_at_ask']},'inputAmount':AMOUNT,'outputAmount':AMOUNT})
    partial=obj({'id':ID,'finalStartCurrencyAmount':AMOUNT,
        'residualInventory':{'type':'object','propertyNames':CUR,'additionalProperties':AMOUNT,'maxProperties':3},
        'startCurrencyPnLExcludingResidual':AMOUNT,'residualValuation':{'const':'not_marked_requires_separate_quote'}})
    cycle=obj({'path':arr(CUR,4,4),'status':{'enum':['opportunity','no_opportunity','rejected_stale_quote']},'legs':arr(leg,3,3),
        'quoteAgesMs':arr(AGE,3,3),'staleQuoteIds':arr(ID,0,3),
        **{k:AMOUNT for k in ['grossFactorAfterFees','netBps','limitingStartNotional','executedStartNotional','finalAmount','netPnLStartCurrency']},
        'maxQuoteAgeMs':AGE,'latencySensitivity':arr(obj({'latencyMs':LATENCY,'staleQuoteIds':arr(ID,0,3),'eligible':{'type':'boolean'}})),
        'partialFills':arr(partial)})
    meta={'model':{'const':'GF-M62'},'modelVersion':{'const':VERSION},'configurationSha256':HASH,
        'experimentStatus':{'const':'not_run'},'assurance':{'const':'unsupported_complete_workload'},'sourceIdentityStatus':{'const':'caller_declared_not_registry_verified'}}
    outputs={'oneOf':[obj(meta|{'computationStatus':{'const':'blocked'},'code':{'const':'UNSUPPORTED_CAPABILITY'}}),
        obj(meta|{'artifactType':{'const':'fx_triangular_cycle_scan'},'artifactVersion':{'const':1},'executionStatus':{'const':'simulated_only'},
            'computationStatus':{'const':'computed_provisional'},'startCurrency':CUR,'amountUnit':{'const':'units_of_currency_named_in_path_unrounded'},
            'netBpsUnit':{'const':'basis_points_of_executed_start_notional'},'cycles':arr(cycle,1,4032),
            'opportunityCount':{'type':'integer','minimum':0,'maximum':4032},'staleRejectionCount':{'type':'integer','minimum':0,'maximum':4032},
            'permittedUse':{'const':'research_simulation_only'},'limitations':arr({'type':'string','minLength':1},1,30),'input':inputs})]}
    for s in (inputs,outputs):s['$schema']='https://json-schema.org/draft/2020-12/schema'
    spec=importlib.util.spec_from_file_location('closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    def pin(p):return {'path':p.relative_to(PLATFORM).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
    producer=QUANT/'gefi_quant/fx_triangular.py';studies=QUANT/'tests/reference_studies'
    declaration={'declaration':'model-version-declaration','modelDefinitionId':'model-fx-triangular-arbitrage-scanner','experimentId':'GF-M62','issue':174,
        'producer':pin(producer)|{'version':VERSION,'modelVersionId':'fx-triangular-cycle-1_0_0','module':'gefi_quant.fx_triangular',
            'entry':'gefi_quant.fx_triangular.fx_triangular','dependencies':[pin(QUANT/p) for p in closure.closure(QUANT,producer)]},
        'capability':'deterministic','operationScope':'supplied_top_of_book_triangular_cycle_rational_arithmetic_not_live_execution',
        'units':{'quotes':'Bid/ask in quote currency per base currency. Both displayed sizes in base currency units.',
            'conversion':'Sell base at bid or buy base at ask. Each feeBps is charged on output. No missing pair is synthesized.',
            'amounts':'Exact unrounded currency-unit Fractions; value is an approximate binary64 display only, not posted money.',
            'pnl':'Full-cycle final amount minus simulated clipped start notional in start currency; requested but unused funds are separate.',
            'partialPnl':'Start-currency cash only, excludes ALL residual inventory; not total trade PnL, loss, or portfolio value.',
            'threshold':'Strict netBps > minNetBps after fees, with positive displayed size and fresh quotes. Negative thresholds are permitted research inputs, not a profitability promise.'},
        'horizon':{'quoteClock':'Caller asOfTimestampMs,quote timestamp and declared latency in milliseconds; no venue/clock verification.',
            'age':'asOfTimestampMs+latencyMs-quote.timestampMs; exactly max age remains fresh.',
            'sensitivity':'Each latencyScenariosMs is an absolute alternative latency, not incremental to base latency.',
            'bounds':'3..64 pair quotes,0..16 latency and partial scenarios; <=128 currency codes and16002 ordered candidate pair checks. No network calls.'},
        'rounding':{'exact':'Rational numerator/denominator preserved; no currency minor-digit rounding or implicit FX conversion.',
            'display':'Binary64 value is redundant display. Consumers must use exact amounts for reconciliations and explicit policy for any cash posting.'},
        'missingValues':{'quotes':'Required direct pair, positive bid/ask with bid<=ask; explicit nonnegative sizes and fee in[0,10000). Missing/invalid inputs are errors, not zero quotes.',
            'stale':'Cycle status is rejected_stale_quote and no opportunity is counted. Arithmetic/fields named executedStartNotional and partialFills are counterfactual simulations even on stale rows, never fills.',
            'residual':'Partial fills retain per-currency residuals with not_marked_requires_separate_quote. No residual value or total PnL is invented.'},
        'permittedUse':['Caller-authorized offline numerical research/simulation only. No quote rights, tenant entitlement, live execution, routing or trading recommendation.'],
        'limitations':['Source identity and clocks are caller-declared; no synchronized/executable multi-venue quotes or actual latency/fill evidence.',
            'Top-of-book only; existing fx_depth_ladder is a separate producer and not silently represented by this declaration.',
            'Partial scenarios are ordered rows; legacy producer does not enforce unique partial-scenario IDs. Consumers must preserve order, not collapse into an ID map.',
            'A positive supplied-price cycle is not proof of simultaneous execution, profitability or complete-workload privacy/proof.',
            'Full GF-M62 empirical experiment remains not_run; no API activation, durable result admission or UI availability is created.'],
        'runtimeValidation':['Closed schemas define shapes. Existing producer enforces currency syntax, unique quote/pair IDs, direct cycles, decimal limits, rates/sizes/fees, clocks and scenario dimensions.',
            'The legacy millisecond domain includes2^53; a JavaScript consumer needs explicit safe-integer interoperability handling before relying on extreme clocks/ages.'],
        'evidence':{'independentInputs':pin(studies/'fx-triangular-2026-12-04-inputs.json'),
                    'archivedObservations':pin(studies/'fx-triangular-2026-12-04-observed.json')},
        'inputSchema':inputs,'outputSchema':outputs}
    c=next(r['input'] for r in cases() if r['id']=='opportunity-and-size-limit')
    c['latencyScenariosMs']=[0,450];c['partialFillScenarios']=[{'id':'half-middle','legFillFractions':['1','0.5','1']}]
    example={'scope':'Observed public synthetic interface example, not independent oracle, authorized run or executable quote.',
        'input':c,'output':fx_triangular(c)}
    for name,value in [(VERSION+'.json',declaration),(VERSION+'-example.json',example)]:
        (QUANT/'declarations'/name).write_text(json.dumps(value,indent=2,sort_keys=True,allow_nan=False)+'\n')


if __name__=='__main__':build()
