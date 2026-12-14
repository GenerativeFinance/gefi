"""Register GF-M73-SYN1 inputs and criteria without training or final scoring."""
from datetime import datetime,timezone
import hashlib
import importlib.util
import json
from pathlib import Path

from execution_holdout_study import PLATFORM,ROOT,QUANT,PROTOCOL,INPUTS,generate_inputs,canonical,digest


def main():
    if PROTOCOL.exists() or INPUTS.exists():raise ValueError('Registration/input snapshots immutable; create a reviewed new version')
    inputs=generate_inputs(18507301)
    spec=importlib.util.spec_from_file_location('import_closure',PLATFORM/'ci/import_closure.py')
    closure=importlib.util.module_from_spec(spec);spec.loader.exec_module(closure)
    paths={Path(__file__),PLATFORM/'evaluation/execution_holdout_study.py',PLATFORM/'evaluation/harness.py'}
    for name in ['execution_sim','execution_policy','execution_stress']:
        producer=QUANT/f'gefi_quant/{name}.py';paths.add(producer)
        paths.update(QUANT/p for p in closure.closure(QUANT,producer))
    seeds=[7301,7302,7303,7304,7305]
    criteria=[]
    for metric,unit,denominator in [('population-mismatch-count','count','20 cases per attempt'),
        ('ledger-mismatch-count','count','20 cases x4 policies x10 cash/quantity comparisons'),
        ('tail-mismatch-count','count','4 policies x2 tail measures'),
        ('executed-constraint-violation-count','count','20 cases x4 policies x8 buckets'),
        ('training-leakage-count','count','training access identity sets')]:
        criteria.append({'id':metric,'metricId':metric,'operator':'eq','threshold':0,'unit':unit,'denominator':denominator})
    criteria.extend([
        {'id':'feasible-completion','metricId':'feasible-completion-rate','operator':'gte','threshold':.95,'unit':'share','denominator':'cases whose input capacity can fill400 shares'},
        {'id':'cost-vs-twap','metricId':'paired-penalised-vs-twap-bps','operator':'lte','threshold':0,'unit':'bps of arrival notional','denominator':'same feasible case population, paired equally weighted'},
        {'id':'cost-vs-vwap','metricId':'paired-penalised-vs-vwap-bps','operator':'lte','threshold':0,'unit':'bps of arrival notional','denominator':'same feasible case population, paired equally weighted'}])
    protocol={'id':'gfm73-synthetic-execution','version':'v1','experimentId':'GF-M73-SYN1','issue':185,
        'registration':'registered','registeredBy':'Codex Session S03','registeredAt':datetime.now(timezone.utc).isoformat().replace('+00:00','Z'),
        'scope':'Registered conditional synthetic-simulator study; not market data or full model acceptance.',
        'declaredBeforeExecution':'No final training/scoring before this protocol and input snapshot are committed and published to the issue. Toy development inputs/seed185999 only test measurement mechanics.',
        'question':'Does the unchanged tabular policy meet feasible completion and cost criteria against simple schedules across declared held-out impact and liquidity conditions?',
        'fullModelExperimentStatus':'not_run','producerVersions':['execution-policy-1.0.0','execution-stress-1.0.0','execution-sim-1.0.0'],
        'dataset':{'id':'gfm73-authored-synthetic-18507301','kind':'untrained_synthetic_process','generatorSeed':18507301,
            'rights':'Authored local synthetic research fixtures; no external records, personal data, licensed quote data or raw market rights are used.',
            'permittedUse':'Repository numerical/synthetic research and aggregate publication; no market/profitability or production authorization inferred.',
            'generator':'random.Random(18507301),4 training then4 held-out markets; each of8 buckets first draws mid increment randint(-step,step), then volume1000+randint(-100,100). Steps15 train/35 test, starting mid10000 minor. Exact full snapshot committed.',
            'counts':{'trainingScenarios':4,'heldOutMarketClusters':4,'heldOutDerivedCases':20},
            'heldOutKinds':['base','market_shock','missing_liquidity','unavailable_all_liquidity','thin_infeasible'],
            'dependence':'Five derived cases share each market path; all5 policy seeds use the same4 market clusters. Do not treat100 seed/case observations as independent markets.'},
        'inputCanonicalSha256':digest(inputs),'learningSeeds':seeds,'attemptIds':[f'final-seed-{s}' for s in seeds],
        'holdoutPolicy':'All5 exact attempts declared before scoring. No seed selection, candidate tuning or repeated final run; final directory creation and exclusive writes refuse overwrite. A changed candidate needs a new reviewed protocol with holdout ancestry.',
        'split':{'training':'4 explicit train-* scenarios, linear impact only. Policy sees forecast volumes, cap and own fills, not future test paths.',
            'heldOut':'20 market-*-kind cases from independently drawn4 paths,2 linear and2 square-root impact families with different eta; no shared training IDs or identical contents.',
            'validation':'Empty: no hyperparameter search or model selection in this study.',
            'cutoffs':'2020/2021/2022/2023 are explicitly synthetic split labels, not observed market dates. Harness features are fixed forecast volumes; dummy labels bind population only and are never predictive scores.'},
        'learning':'Frozen500 episodes, alpha.2, epsilon.3,5 remaining bins, actions0/.25/.5/1,8 buckets, final force-remaining-to-forecast-cap. Original unpenalised training reward unchanged.',
        'execution':'Buy400 shares vs10000 minor/share,USD2 minor digits; cap.1; forecast1000 each bucket. Held eta.015 linear/.025 square-root,gamma.003. All fills/impact are simulated.',
        'costs':{'temporaryAndPermanentImpact':'Explicitly in snapshot; simulator horizon-volume denominator uses its full synthetic path, not an observable calibrated execution feature.',
            'spread':0,'brokerFees':0,'latency':0,'borrowFunding':0,'completionPenaltyBps':100,
            'note':'Zeros are modeling exclusions, not empirical measurements. Unfilled penalty is a declared objective; no financial guarantee.'},
        'baselines':['TWAP equal shares','VWAP proportional to forecast volume (not future realized volume)','arrival front-loaded under forecast cap'],
        'criteria':criteria,'statusRule':'Each attempt fails if any registered criterion fails. Study fails if any of5 attempts fails; no winning seed selected. Passing describes only this declared synthetic cohort.',
        'populationRule':'Capacity=sum floor(cap*actualVolume) from inputs, null=0. Only cases with capacity>=400 enter completion and paired mean cost criteria; all20 enter cash/constraint checks and equally weighted0.9 VaR/ES. Output-dependent case dropping is forbidden.',
        'independentMeasurement':'Recompute marked impact, executed shortfall, final opportunity cost,100bps incomplete penalty, quantity/capacity constraints and exact rational VaR/ES from raw inputs/executed schedules without producer helpers. Explicit null-to-zero liquidity only.',
        'uncertainty':'Descriptive min/max across5 seeds and by case kind/impact family, with full trajectories. No independent market confidence interval or statistical significance;4 related market clusters only.',
        'computeBound':{'attempts':5,'trainingEpisodesPerExecution':500,'buckets':8,'maxTrainingSteps':35000,
            'trainingExecutionsPerAttempt':2,'evaluationCasePolicyRuns':800,
            'note':'Both identical training executions are preregistered: one retains the Q table/curve, stress wrapper trains again and must produce identical configuration/schedules. No adaptive retry.'},
        'registrationAndAdmission':'Uses existing ProtocolLedger for local declared-attempt/holdout identity only. This is not atomic durable admission, tenant authorization or a shared result acceptance.',
        'limitations':['Untrained synthetic scenarios, not measured market or learned generative liquidity.',
            'Linear and square-root families share the implementation and independently specified parameters; not two independently calibrated market simulators.',
            'Only buy orders; no orderbook queue, spread, latency, partial-fill uncertainty beyond bucket capacity, inventory financing or live execution.',
            'Original Q-learning reward has no completion penalty; adverse held-out completion is retained, not tuned away.',
            'No shared result-envelope/durable API/UI claim; S01/S02 review and integration remain open.',
            'Full GF-M73 empirical market experiment not_run, workload proof unsupported, all order routing prohibited.'],
        'sourcePins':[{'path':p.relative_to(ROOT).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(paths)]}
    INPUTS.write_bytes(canonical(inputs)+b'\n')
    PROTOCOL.write_text(json.dumps(protocol,indent=2,sort_keys=True,allow_nan=False)+'\n')
    print(json.dumps({'protocolCanonicalSha256':digest(protocol),'inputCanonicalSha256':digest(inputs),'learningSeeds':seeds,
        'registeredAt':protocol['registeredAt'],'finalScoringExecuted':False},indent=2))


if __name__=='__main__':main()
