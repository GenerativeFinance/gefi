"""Conditional financing of a frozen GF-M58 baseline schedule, research only.

Reuse pairs-trading-1.0.0 signals and locked hedges; do not invent replacement
decisions after an entry refusal or recall. This is not an adaptive trading
policy, source-rights validation, executable quote or calibrated market study.
"""
import math
import re

from .reference_common import fields, metadata, blocked, integer, NumericalError
from .strategy_common import series, bounded, notional, index_range, mean_se, cumulative, max_drawdown
from .pairs_trading import pairs_trading, VERSION as SIGNAL_VERSION

VERSION = 'pairs-financing-ledger-1.0.0'
MAX_WORK = 2_000_000


def _finance_schedule(y, x, schedule, terms, start, end, fee, slippage, max_gross):
    """One unit of y, locked x hedge; financing uses opening marked notionals.

    Prices are common-currency closes. Rates at bar t accrue over (t,t+1].
    Borrow available at entry is required; a later recall exits at that close
    after preceding-interval PnL/carry, with entry and exit fees/slippage.
    """
    rows = [dict(bar=t, grossPnl=0., transactionCost=0., slippageCost=0., borrowCost=0.,
                 fundingCost=0., turnover=0., netPnl=0.) for t in range(start, end)]
    prices = {'y': y, 'x': x}
    trades = []
    for planned in schedule:
        lo, scheduled = planned['entryBar'], planned['exitBar']
        sign = 1 if planned['direction'] == 'long_spread' else -1
        qty = {'y': float(sign), 'x': -sign * planned['hedgeRatio']}
        entry_gross = sum(abs(qty[k])*prices[k][lo] for k in ('y','x'))
        unavailable = [k for k in ('y','x') if qty[k] < 0 and not terms[k]['borrowAvailable'][lo]]
        base = {k: planned[k] for k in ('decisionBar','entryBar','hedgeRatio','direction')}
        base.update(scheduledExitBar=scheduled, scheduledExitReason=planned['exitReason'],
                    quantities=qty, entryGrossNotional=entry_gross, unavailableBorrowLegs=unavailable)
        if unavailable or entry_gross > max_gross:
            trades.append({**base, 'status':'refused_borrow' if unavailable else 'refused_exposure'})
            continue
        hi, reason = scheduled, planned['exitReason']
        recalled = []
        for t in range(lo+1, scheduled):
            recalled = [k for k in ('y','x') if qty[k] < 0 and not terms[k]['borrowAvailable'][t]]
            if recalled:
                hi, reason = t, 'borrow_recalled'
                break
        # Recall on an already scheduled exit does not add a second liquidation.
        entry_fee, entry_slip = fee*entry_gross, slippage*entry_gross
        exit_gross = sum(abs(qty[k])*prices[k][hi] for k in ('y','x'))
        exit_fee, exit_slip = fee*exit_gross, slippage*exit_gross
        rows[lo-start]['transactionCost'] += entry_fee
        rows[lo-start]['slippageCost'] += entry_slip
        rows[lo-start]['turnover'] += entry_gross
        rows[hi-start]['transactionCost'] += exit_fee
        rows[hi-start]['slippageCost'] += exit_slip
        rows[hi-start]['turnover'] += exit_gross
        gross, borrow, funding = 0., 0., 0.
        for t in range(lo,hi):
            # Entry quantities stay fixed. No daily notional rebalance is inferred.
            pnl = sum(qty[k]*(prices[k][t+1]-prices[k][t]) for k in ('y','x'))
            b = sum(-qty[k]*prices[k][t]*terms[k]['borrowPerBar'][t] for k in ('y','x') if qty[k] < 0)
            f = sum(qty[k]*prices[k][t]*terms[k]['fundingPerBar'][t] for k in ('y','x') if qty[k] > 0)
            row=rows[t+1-start]
            row['grossPnl'] += pnl; row['borrowCost'] += b; row['fundingCost'] += f
            gross += pnl; borrow += b; funding += f
        net=gross-entry_fee-exit_fee-entry_slip-exit_slip-borrow-funding
        trades.append({**base,'status':'simulated_closed','exitBar':hi,'exitReason':reason,'recalledLegs':recalled,
            'barsHeld':hi-lo,'exitGrossNotional':exit_gross,'entryCost':entry_fee,'exitCost':exit_fee,
            'entrySlippage':entry_slip,'exitSlippage':exit_slip,'grossPnl':gross,'borrowCost':borrow,'fundingCost':funding,
            'netPnl':net,'netReturnOnEntryGross':net/entry_gross})
    for row in rows:
        row['netPnl']=row['grossPnl']-row['transactionCost']-row['slippageCost']-row['borrowCost']-row['fundingCost']
    realized=sum(t['netPnl'] for t in trades if t['status']=='simulated_closed')
    scale=max(1.,sum(abs(r['grossPnl'])+r['transactionCost']+r['slippageCost']+r['borrowCost']+r['fundingCost'] for r in rows))
    if not math.isclose(realized,sum(r['netPnl'] for r in rows),rel_tol=0,abs_tol=1e-12*scale):
        raise NumericalError('TRADE_BAR_RECONCILIATION','schedule')
    return trades,rows


def pairs_financing(c):
    fields(c,'currency priceConvention signal terms maxEntryGrossNotional slippageBps requestedAssurance','pairsFinancing')
    meta=metadata(c,'GF-M58',VERSION)
    if c['requestedAssurance']=='proof_required':return blocked(meta)
    if not isinstance(c['currency'],str) or not re.fullmatch('[A-Z]{3}',c['currency']):
        raise NumericalError('INVALID_CURRENCY','currency')
    if c['priceConvention']!='caller_supplied_adjusted_prices_same_currency':
        raise NumericalError('PRICE_CONVENTION','priceConvention')
    s=c['signal']
    fields(s,'y x formation evaluation lookbackBars thresholds fillDelayBars costPerUnitGross adfCriticalValue controlPairs requestedAssurance','signal')
    if s['requestedAssurance']!='none':raise NumericalError('SIGNAL_ASSURANCE','signal.requestedAssurance')
    y=series(s['y'],'signal.y',positive=True,minimum=10,maximum=10000)
    x=series(s['x'],'signal.x',positive=True,minimum=10,maximum=10000)
    n=len(y)
    if len(x)!=n:raise NumericalError('SERIES_DIMENSION','signal.x')
    for key in ('formation','evaluation'):fields(s[key],'start end','signal.'+key)
    start,end=index_range(s['evaluation'],n,'signal.evaluation')
    lookback=integer(s['lookbackBars'],5,1000,'signal.lookbackBars')
    if not isinstance(s['controlPairs'],list) or len(s['controlPairs'])>100:
        raise NumericalError('CONTROL_COUNT','signal.controlPairs')
    work=(end-start)*lookback
    ids=set()
    for cp in s['controlPairs']:
        fields(cp,'id y x','signal.controlPairs')
        if not isinstance(cp['y'],list) or not isinstance(cp['x'],list):
            raise NumericalError('SERIES_DIMENSION','signal.controlPairs')
        if not isinstance(cp['id'],str) or cp['id'] in ids:
            raise NumericalError('DUPLICATE_CONTROL_ID','signal.controlPairs.id')
        ids.add(cp['id']);work+=len(cp['y'])+len(cp['x'])
    if work>MAX_WORK:raise NumericalError('REPLAY_WORK_BOUND','signal')
    fields(c['terms'],'y x','terms')
    terms={}
    for leg in ('y','x'):
        t=c['terms'][leg]
        fields(t,'borrowAvailable borrowPerBar fundingPerBar','terms.'+leg)
        if not isinstance(t['borrowAvailable'],list) or len(t['borrowAvailable'])!=n or any(type(v) is not bool for v in t['borrowAvailable']):
            raise NumericalError('BORROW_AVAILABILITY','terms.'+leg+'.borrowAvailable')
        terms[leg]={'borrowAvailable':t['borrowAvailable']}
        for rate in ('borrowPerBar','fundingPerBar'):
            if not isinstance(t[rate],list) or len(t[rate])!=n:raise NumericalError('RATE_DIMENSION','terms.'+leg+'.'+rate)
            terms[leg][rate]=[bounded(v,'terms.'+leg+'.'+rate,0,.1) for v in t[rate]]
    max_gross=float(notional(c['maxEntryGrossNotional'],'maxEntryGrossNotional'))
    slippage=bounded(c['slippageBps'],'slippageBps',0,1000)/10000
    baseline=pairs_trading(s)
    trades,rows=_finance_schedule(y,x,baseline['heldOut']['trades'],terms,start,end,
                                 float(s['costPerUnitGross']),slippage,max_gross)
    realized=[t for t in trades if t['status']=='simulated_closed']
    return {**meta,'computationStatus':'computed_provisional','executionStatus':'simulated_only','currency':c['currency'],
        'signalSource':{'modelVersion':SIGNAL_VERSION,'configurationSha256':baseline['configurationSha256'],
                        'schedulePolicy':'frozen_baseline_no_replacement_after_refusal_or_recall'},
        'formation':baseline['formation'],'relationshipStability':baseline['relationshipStability'],'falseDiscovery':baseline['falseDiscovery'],
        'trades':trades,'rows':rows,'summary':{'scheduledTrades':len(trades),'acceptedTrades':len(realized),
            'refusedTrades':len(trades)-len(realized),'recalledTrades':sum(t['exitReason']=='borrow_recalled' for t in realized),
            **{key:sum(r[key] for r in rows) for key in ('grossPnl','transactionCost','slippageCost','borrowCost','fundingCost','netPnl','turnover')},
            'perBarNetPnl':mean_se([r['netPnl'] for r in rows]),'maxDrawdown':max_drawdown(cumulative([r['netPnl'] for r in rows]))},
        'units':{'prices':'common_currency_per_asset_unit','pnl':'common_currency_for_one_unit_y_and_locked_x_hedge','notionalsAndTurnover':'common_currency',
                 'rates':'fraction_per_supplied_bar','slippage':'basis_points_of_entry_and_exit_gross_notional'},
        'permittedUse':'conditional_schedule_research_only',
        'limitations':['Frozen baseline schedule: refused or recalled trades do not trigger replacement signals or policy refitting.',
            'Caller-supplied adjusted closes, ordering, availability and rates; no point-in-time data-rights or source verification.',
            'One unit y with locked x quantity; gross limit applies at entry only, not continuous risk or margin enforcement.',
            'Full simulated close-price fills with declared proportional adverse cost; no bid/ask quote, queue, impact, partial fill or uncertain recall execution.',
            'Per-bar long funding and short borrow charged on opening marked notional; short proceeds earn zero rebate; no compounding or cash account.',
            'Formation lag0 residual DF diagnostic and caller critical value are not calibrated significance or multiple-testing control.',
            'GF-M58 empirical experiment not_run; complete-workload proof unsupported.']}
