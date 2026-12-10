"""Build explicit model-local schemas and an OBSERVED synthetic interface example, not an oracle."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

QUANT = Path(__file__).resolve().parents[1]
PLATFORM = QUANT.parents[1]
sys.path.insert(0, str(QUANT))
from gefi_quant.stat_arb_causal import VERSION, stat_arb_causal
from test_stat_arb_causal import config


def obj(properties):
    return {"type": "object", "additionalProperties": False, "required": list(properties), "properties": properties}


def arr(items, minimum=0, maximum=10000):
    return {"type": "array", "items": items, "minItems": minimum, "maxItems": maximum}


def nullable(schema):
    return {"anyOf": [schema, {"type": "null"}]}


ID = {"type": "string", "pattern": "^[A-Za-z0-9_.:-]{1,128}$"}
DECIMAL = {"type": "string", "pattern": r"^-?(0|[1-9][0-9]{0,17})(\.[0-9]{1,12})?$"}
NUMBER = {"type": "number"}
NONNEG = {"type": "number", "minimum": 0}
BAR = {"type": "integer", "minimum": 0, "maximum": 10000}
RANGE = obj({"start": BAR, "end": BAR})
TUPLE = {"type": "array", "prefixItems": [BAR, BAR], "items": False, "minItems": 2, "maxItems": 2}
MAP = {"type": "object", "propertyNames": ID, "additionalProperties": NUMBER, "maxProperties": 200}
FIT = obj({k: NUMBER for k in ("alpha", "beta", "residualStd", "lag1Autocorrelation", "pValueMeanReversion")} | {"observations": {"type": "integer", "minimum": 10}})
FITS = {"type": "object", "propertyNames": ID, "additionalProperties": FIT, "maxProperties": 200}
METRICS = {
    "observations": {"type": "integer", "minimum": 0}, "netPnlFractionOfInitialCapital": NUMBER,
    "sampleMeanPerBar": nullable(NUMBER), "sampleStdPerBar": nullable(NONNEG),
    "annualizedVolatilityIIDDiagnostic": nullable(NONNEG), "annualizedSharpeToZeroIIDDiagnostic": nullable(NUMBER),
    "maxDrawdownFractionOfInitialCapital": NONNEG,
}
ROW = obj({
    "fillBar": BAR, "decisionBar": nullable(BAR), "returnEndBar": BAR, "weights": MAP,
    "closingExposuresBeforeUnwind": MAP, "reason": {"enum": [None,"awaiting_delayed_signal","no_two_sided_signal","fill_price_unavailable","short_borrow_unavailable","name_exposure_limit","beta_exposure_limit"]},
    "unavailablePriceIds": arr(ID,maximum=200), "unavailableBorrowIds": arr(ID,maximum=200),
    "grossPnl": NUMBER, "rebalanceTurnover": NONNEG, "terminalTurnover": NONNEG, "turnover": NONNEG,
    "transactionCost": NONNEG, "borrowCost": NONNEG, "fundingCost": NONNEG, "netPnl": NUMBER,
    "betaExposure": NUMBER, "netExposure": NUMBER, "grossExposure": NONNEG, "delistedIds": arr(ID,maximum=200),
})
SENSITIVITY = obj({"candidateCount": {"type":"integer","minimum":0,"maximum":200}, "metrics": obj(METRICS), "turnover": NONNEG})
FOLD = obj({
    "train": TUPLE,"innerTrain": TUPLE,"innerValidation": TUPLE,"test": TUPLE,
    "innerFormationNames": arr(ID,maximum=200),"outerFormationNames": arr(ID,maximum=200),
    "innerFits": FITS,"fits": FITS,"candidateScores": arr(obj({"threshold": NONNEG,"validationNetPnl":NUMBER}),1,10),
    "selectedThreshold": NONNEG,"multipleTestingSensitivity":obj({k:SENSITIVITY for k in ["none","bonferroni","benjamini_hochberg"]}),
    "rows":arr(ROW,1,9999),
})


def build():
    input_schema = obj({
        "currency":{"type":"string","pattern":"^[A-Z]{3}$"},
        "priceConvention":{"const":"caller_supplied_adjusted_prices_same_currency"},
        "market":arr(nullable(DECIMAL),30,10000),
        "assets":arr(obj({"id":ID,"prices":arr(nullable(DECIMAL),30,10000),"delistingReturn":nullable(DECIMAL),"borrowAvailable":arr({"type":"boolean"},30,10000)}),3,200),
        "folds":arr(obj({"train":RANGE,"test":RANGE}),1,20),
        "signalBars":{"type":"integer","minimum":1,"maximum":60},
        "thresholdCandidates":arr(DECIMAL,1,10),"innerValidationBars":{"type":"integer","minimum":5,"maximum":5000},
        "fillDelayBars":{"type":"integer","minimum":1,"maximum":20},
        "costPerTurnover":DECIMAL,"borrowPerBar":DECIMAL,"fundingPerBar":DECIMAL,
        "multipleTesting":obj({"alpha":DECIMAL,"control":{"enum":["none","bonferroni","benjamini_hochberg"]}}),
        "maxAbsWeight":DECIMAL,"maxAbsBetaExposure":DECIMAL,
        "annualizationPeriods":{"type":"integer","minimum":1,"maximum":1000000},
        "requestedAssurance":{"enum":["none","proof_required"]},
    })
    meta={"model":{"const":"GF-M57"},"modelVersion":{"const":VERSION},
          "configurationSha256":{"type":"string","pattern":"^[a-f0-9]{64}$"},"experimentStatus":{"const":"not_run"},
          "assurance":{"const":"unsupported_complete_workload"},"sourceIdentityStatus":{"const":"caller_declared_not_registry_verified"}}
    computed=obj(meta | {
        "computationStatus":{"const":"computed_provisional"},"executionStatus":{"const":"simulated_only"},
        "method":{"const":"frozen_formation_delayed_residual_reversal"},"currency":{"type":"string","pattern":"^[A-Z]{3}$"},
        "separation":obj({"universeAndFits":{"const":"each_training_prefix_only"},"thresholdSelection":{"const":"inner_validation_inside_train"},"fillDelayBars":{"type":"integer","minimum":1,"maximum":20},"annualizationPeriods":{"type":"integer","minimum":1,"maximum":1000000}}),
        "units":obj({"prices":{"const":"common_currency_per_asset_unit"},"exposures":{"const":"fraction_of_fixed_initial_gross_capital"},"pnlAndCosts":{"const":"fraction_of_fixed_initial_gross_capital"},"turnover":{"const":"traded_notional_over_fixed_initial_gross_capital"}}),
        "folds":arr(FOLD,1,20),"summary":obj(METRICS | {k:NUMBER if k=="grossPnl" else NONNEG for k in ["grossPnl","transactionCost","borrowCost","fundingCost","turnover"]}),
        "permittedUse":{"const":"research_simulation_only"},
        "crowding":obj({"status":{"const":"unavailable"},"reason":{"const":"no_observed_crowding_source"}}),
        "limitations":arr({"type":"string","minLength":1},1,30),
    })
    output_schema={"oneOf":[computed,obj(meta | {"computationStatus":{"const":"blocked"},"code":{"const":"UNSUPPORTED_CAPABILITY"}})]}
    for schema in (input_schema,output_schema):schema["$schema"]="https://json-schema.org/draft/2020-12/schema"
    producer_path=QUANT/"gefi_quant/stat_arb_causal.py"
    spec=importlib.util.spec_from_file_location("source_closure",PLATFORM/"ci/import_closure.py")
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    def pin(path):return {"path":path.relative_to(PLATFORM).as_posix(),"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
    declaration={
        "declaration":"model-version-declaration","modelDefinitionId":"model-statistical-arbitrage-engine","experimentId":"GF-M57","issue":169,
        "producer":pin(producer_path) | {"version":VERSION,"modelVersionId":"stat-arb-causal-1_0_0","module":"gefi_quant.stat_arb_causal","entry":"gefi_quant.stat_arb_causal.stat_arb_causal","dependencies":[pin(QUANT/p) for p in module.closure(QUANT,producer_path)]},
        "capability":"deterministic","operationScope":"frozen_formation_residual_reversal_numerical_replay_not_cointegration_or_empirical_utility",
        "units":{"prices":"Caller-supplied adjusted prices in one common currency per asset unit; no FX or adjustment inference.","pnl":"Additive fraction of fixed initial gross capital; target gross exposure1, net exposure0 or abstain. Not compounded equity performance.","costs":"Per-bar long funding and short borrow rates; proportional turnover fee includes price-drifted rebalance and terminal unwind. Short proceeds earn zero rebate.","annualization":"Caller-declared bar periods per year. Zero-benchmark IID diagnostics; serial correlation and irregular time gaps are not corrected."},
        "horizon":{"bars":"30..10000 input closes;1..20 nonoverlapping test folds; at most2,000,000 declared asset-bar-window work units.","formation":"Each inner/outer universe uses only its own half-open training prefix. Inner scores may use inner-validation outcomes, never outer test observations.","fills":"Signal at decision close; fill at least one bar later; following close earns the return. Each fold ends flat."},
        "rounding":{"numerics":"Binary64 OLS/scoring/ledger, no posted cash rounding. Reference monetary-fraction checks use absolute1e-14; conformance display uses declared numeric tolerances, not cross-libm byte equality.","limits":"Exposure bounds allow1e-12 numerical tolerance; a violating basket abstains rather than receiving a balancing plug."},
        "missingValues":{"prices":"Only a terminal null suffix is supported. Its declared delisting return settles any held exposure. No relisting or missing-value interpolation.","borrow":"Every per-bar availability is explicit boolean. A missing fill price or unavailable short borrow refuses the full proposed basket.","diagnostics":"Undefined mean/std/Sharpe remain null. Zero volatility never becomes an infinite or zero Sharpe. Crowding is unavailable."},
        "permittedUse":["Caller-authorized offline research simulation only. No data-rights verification, order routing, investment recommendation or live broker connection."],
        "limitations":["Reuses frozen legacy OLS/residual scoring; not a cointegration, sector-neutrality, confidential crowding or calibrated execution model.","All-basket full fills, declared fixed delay/fees; no queue, partial fill, market impact, margin or funding availability.","Approximate residual p-values and BH sensitivity are not verified FDR control on dependent financial observations.","GF-M57 empirical study remains not_run; numerical passing checks do not establish financial utility or complete-workload proof."],
        "runtimeValidation":["Schema validates closed shapes. Runtime checks same-length arrays, positive prices, terminal-null policy, numeric ranges/unique thresholds, fold chronology and aggregate compute bound.","No shared production contract, admission, runtime entitlement or UI capability is created by this declaration."],
        "references":["https://web.stanford.edu/~wfsharpe/art/sr/SR.htm","https://doi.org/10.1111/j.2517-6161.1995.tb02031.x"],
        "inputSchema":input_schema,"outputSchema":output_schema,
    }
    c=config(n=80,names=4)
    c.update(folds=[{"train":{"start":5,"end":60},"test":{"start":60,"end":80}}],innerValidationBars=15,
             thresholdCandidates=["0"],maxAbsWeight="1",fundingPerBar="0.0001")
    c["multipleTesting"]["control"]="none"
    example={"scope":"Observed synthetic interface example, seed7 public fixture. Not an independent oracle or final empirical attempt.","input":c,"output":stat_arb_causal(c)}
    dest=QUANT/"declarations";dest.mkdir(exist_ok=True)
    for name,value in [(VERSION+".json",declaration),(VERSION+"-example.json",example)]:
        (dest/name).write_text(json.dumps(value,sort_keys=True,indent=2,allow_nan=False)+"\n")


if __name__=="__main__":build()
