# Stablecoin Depeg Monitor — research and evidence review

**Target:** [Stablecoin Depeg Monitor](https://gefi.io/explore/models/stablecoin-depeg-monitor)  
**Repository model:** `_models/stablecoin-depeg-monitor.md`  
**Numerical implementation:** `platform/services/quant-engine/gefi_quant/depeg_monitor.py`  
**Model identity:** GF-M86 / `depeg-monitor-1.0.0`  
**Research snapshot:** 8 December 2026  
**Status:** Research note; not a model release, live-data integration, proof of reserves, or empirical validation.

## Executive findings

A stablecoin depeg monitor must distinguish at least four different questions:

1. **Market price:** Is the token trading away from its reference value, and on which venues, pairs and chains?
2. **Market liquidity:** Can a meaningful amount actually be sold or bought near that price, after spread, depth, fees and slippage?
3. **Issuer / protocol mechanism:** What are the reserve disclosures, collateral state, mint/burn flows, redemption rights, eligibility constraints and settlement conditions?
4. **Contagion and operational state:** Are related stablecoins, pools, bridges, lending markets, reserve banks, custodians, or redemption rails under stress?

A price deviation is an observable market symptom, not a complete diagnosis of insolvency or redemption failure. Conversely, a near-par market price does not establish that reserves are sound or that redemption is immediately available to every holder. Evidence must be time-stamped, scoped to the token's actual design, and presented with source provenance and coverage.

The existing GeFi GF-M86 numerical core already contains a useful conservative core: caller-supplied quote evidence, as-of cutoffs, FX conversion, age/spread/depth filters, outlier filtering, median aggregation, insufficient-coverage states, deterministic alert transitions, reserve document freshness, and separately represented redemption terms. It does **not** ingest live market data, parse reserve composition, forecast run stress, independently verify issuer identities, or establish redemption availability for each holder. This note preserves those boundaries.

## 1. Define the monitoring object correctly

### 1.1 A peg is a reference relationship, not always USD 1.00

The model should use the effective reference asset and value at the evaluation cutoff. The current engine's `pegHistory` design correctly selects the latest peg definition whose `effectiveFrom` is at or before `asOf`, and FX-converts quote currencies using a rate observed no later than that cutoff.

Do not hard-code all instruments to USD 1.00. The model catalogue demo lists USDC, USDT, DAI and PYUSD, all USD-referenced examples, but the engine supports an explicit currency and reference value. A production watchlist should store token identity, chain, contract/mint address, issuer/protocol, peg currency, peg reference value, effective dates and source evidence separately.

### 1.2 Stablecoin design classes are materially different

The Federal Reserve distinguishes fiat-backed, crypto-collateralized and algorithmic / uncollateralized designs. Their stabilization mechanisms and risk transmission differ. A common price monitor can compare market deviations, but the reserve and stress modules must be selected by design class:

- **Fiat-backed / issuer-redeemable:** off-chain cash, deposits, Treasury or other eligible backing assets; issuer and custodian concentration; legal redemption route, eligibility, minimums, fees and settlement.
- **Crypto-collateralized:** collateral composition and valuation, collateralization ratios, liquidation buffers, oracle dependencies, debt ceilings, stability modules, protocol governance and redemption / contraction mechanisms.
- **Algorithmic / reflexive designs:** endogenous demand/supply mechanisms, incentive feedback loops, mint/burn convertibility, collateral quality if any, market depth and reflexive failure conditions. Do not label a token as fully backed solely because its price is near par.

Sources: Federal Reserve, *Primary and Secondary Markets for Stablecoins* (23 February 2024), and Federal Reserve, *In the Shadow of Bank Runs* (17 December 2025).

## 2. Multi-layer signal architecture

### 2.1 Market price and venue dispersion

For every eligible market quote record:

- token identifier, chain and contract address;
- venue / pool identifier and venue type (centralized exchange, DEX pool, issuer conversion route);
- pair and quote currency;
- bid, ask, observed timestamp, source timestamp and ingestion timestamp;
- bid-side and ask-side depth at defined price bands;
- quote/trade volume window and venue status;
- source identity, API/market identifier, and source quality metadata.

The midpoint is a compact reference measure, not an executable price. For execution-sensitive monitoring, retain bid and ask separately, calculate side-specific slippage / executable value at several notional sizes, and show order-book or pool depth near the peg. Compute per-venue deviation and a robust cross-venue aggregate; retain the dispersion and venue decision trail so a median cannot conceal a localized dislocation.

The existing GF-M86 median-of-eligible-mids approach is defensible as a robust summary when the policy's minimum venue count is met. Its outlier band, age, spread and minimum-depth parameters are policy parameters, not universal market constants. Keep them configurable by token, venue type, market regime and monitoring objective. Do not tune them on the historical events later used for evaluation.

### 2.2 Market liquidity and executable depth

Add market-quality features as a separate layer rather than collapsing them into a price confidence score:

- quoted spread in basis points;
- depth at fixed bands around the peg (e.g. ±10, ±25, ±50 bp);
- expected price impact / slippage for configured notionals;
- turnover and volume, with source and time-window definitions;
- Amihud-style price impact only where its volume and return inputs are well-defined;
- pool imbalance / reserve ratio and fee tier for AMM pools;
- venue and chain concentration.

For AMMs, a pool's spot quote can move with trade size and pool inventory. Do not treat a pool mid as an order-book bid/ask. Use pool-specific reserve/price/liquidity data and, where applicable, a time-weighted price with a declared observation window. Uniswap v3 exposes historical observations that can be used to derive TWAP and time-weighted average liquidity; observation history availability depends on pool cardinality and configuration. Never assume a v4 pool has the same built-in oracle facility as v3.

### 2.3 Oracle quality and stale data

Oracle prices are another source, not a substitute for venue observations. Record feed address, chain, decimals, answer, round/update timestamp, heartbeat / deviation configuration and source. Chainlink documents that Data Feeds update based on deviation thresholds and heartbeats rather than a continuous streaming contract, and explicitly recommends checking `updatedAt` / `latestTimestamp` for freshness. When an oracle update is stale, mark that source stale and suppress dependent calculations or switch to an explicitly approved fallback. Never reuse a stale oracle value as if it were live.

The present GF-M86 accepts caller-supplied market quotes and FX rates but does not read Chainlink feeds. This is an integration opportunity, not an existing capability.

### 2.4 Supply, mint/burn and chain distribution

Track token supply as its own evidence domain:

- total supply and circulating supply (with definitions);
- mint and burn events and net issuance over fixed windows;
- chain-specific supply and bridge/wrapped representations;
- holder / issuer / treasury transfers only where labels and attribution are supportable;
- migration, redenomination, bridge mint/burn and contract replacement events.

A supply contraction is not automatically a redemption. Burns may reflect cross-chain migration, protocol accounting, vault deleveraging or other contract flows. Do not equate total burn volume with successful fiat redemption unless matched to issuer primary-market data and a documented transaction lifecycle.

DefiLlama's public stablecoin API documents endpoints for stablecoin lists / circulating amounts, historical stablecoin market capitalization, chain distribution and historical stablecoin prices. These can provide public context and coverage, but values should retain provider attribution and must not be treated as issuer-certified reserve data.

### 2.5 Reserve and issuer disclosure

Reserve monitoring should have at least three separate properties:

1. **Document availability / freshness:** publication date, covered period-end date, attestation or audit type, assurance provider, scope, report link, ingestion time and parse status.
2. **Composition:** reserve asset class, value, currency, maturity / duration, liquidity bucket, custodian / bank concentration and any encumbrance information when disclosed.
3. **Coverage and reconciliation:** reported total reserves versus token liabilities / circulation, measurement dates, valuation basis, coverage gaps and rounding / timing differences.

A document's presence or freshness does not establish that the disclosed reserve is continuously observable, unencumbered, immediately liquid, legally available to each holder, or sufficient under every stress scenario. An attestation is a dated point-in-time report. Preserve the distinction between issuer claims, third-party assurance, audited financial statements, reserve dashboards and on-chain observable balances.

Circle's current transparency page illustrates the type of issuer-level evidence available for USDC: reserve composition categories, circulation, issuance/redemption flows, weekly reserve holdings and monthly third-party assurance. It is issuer-published information; consumers should record the date and source and not generalize USDC's disclosure structure to every stablecoin.

### 2.6 Redemption and conversion routes

Represent redemption as terms and observable operations, not one boolean:

- direct issuer redemption available to this holder / entity category;
- account / KYC / jurisdiction eligibility;
- minimum redemption amount;
- fee / spread;
- settlement method and estimated business-day timetable;
- settlement banking days / holidays;
- current route operational status;
- queue, rejection or processing delay data if the issuer publishes it;
- alternate exchange / OTC / protocol conversion routes;
- legal right and relevant terms version.

A statement that an issuer targets or offers 1:1 redemption does not necessarily mean every address or holder is eligible to redeem directly. Circle's USDC terms, for example, condition direct redemption on a Circle Mint account and eligibility under its agreement. Therefore, distinguish the issuer's contractual terms from the user's actual route and from the secondary-market price.

For EU-facing analysis, MiCA Article 39 describes redemption rights for asset-referenced tokens, including policies and procedures for stressed market circumstances and settlement. The model must not silently determine token classification or legal compliance; it should attach jurisdiction-specific legal review and the applicable token / issuer classification.

## 3. Stress and contagion: how to interpret a depeg

### 3.1 The March 2023 USDC episode is an essential scenario, not a universal template

The Federal Reserve's 17 December 2025 note documents how inaccessible bank deposits held as part of USDC reserves triggered redemption requests and secondary-market depegging when primary-market operations were constrained over the weekend. It also describes spillovers to DAI and other stablecoins through DeFi facilities that used USDC as a conversion asset. The event demonstrates that:

- reserve information and banking access can matter before a sustained market price break;
- primary-market redemptions and secondary-market prices are distinct but connected;
- redemption unavailability can worsen secondary-market discounts;
- protocol conversion facilities can transmit liquidity stress to assets without direct exposure to the initial bank;
- a high-quality reserve portfolio in normal conditions does not eliminate stress fragility.

The monitor should therefore display event context and dependencies, not merely an isolated token chart.

### 3.2 Stress taxonomy

Use independently observable indicators and clearly label unavailable data:

| Risk dimension | Potential observable indicators | Important limitation |
|---|---|---|
| Market dislocation | Deviation, venue dispersion, spread, volume, depth, slippage | Does not prove reserve impairment |
| Market liquidity | Depth near peg, notional slippage, pool imbalance, venue outages | Thin liquidity can amplify price moves without issuer insolvency |
| Reserve / counterparty | Disclosed reserve composition, bank/custodian concentration, document freshness, report coverage | Public disclosures can be delayed or incomplete |
| Redemption | Eligibility, terms, settlement, fee, queue / processing data | Published terms do not prove current service availability to every holder |
| Protocol / collateral | Collateral ratios, liquidation distance, oracle freshness, PSM / conversion liquidity, governance parameters | Requires protocol-specific adapters and reviewed contract identities |
| Supply / flows | Mint/burn, circulation and chain-level supply movements | Burns are not synonymous with fiat redemptions |
| Contagion | Correlated depegs, shared collateral / pool / bridge exposures, common custodians and rails | Causal attribution requires event-level evidence |
| Data / operations | Stale feeds, API outages, parser failures, missing chain data, reorgs | Missing data must not be interpreted as stability |

## 4. Alert design and operator workflow

The model should generate observable alert states and explain why each state occurred. Suggested layers:

- **Normal:** adequate, fresh source coverage; no policy threshold breach.
- **Watch:** early evidence such as widening cross-venue dispersion, declining executable depth, reserve disclosure delay, or abnormal issuance / burn flow.
- **Warning:** configured peg-deviation or multi-signal threshold crossed with adequate evidence.
- **Critical:** severe and sustained deviation, failed or gated conversion routes, or corroborated high-impact stress signals.
- **Data unavailable / degraded:** minimum source coverage not met, stale oracle / quote feeds, conflicting timestamps, parser failure, or dependency outage.

Do not map the above directly onto GF-M86's existing `normal / warning / alert` levels without a new reviewed contract. The current engine intentionally has a small deterministic three-level alert state machine with explicit insufficient coverage and hysteresis. A richer multi-factor state model should be a separately versioned design and preregistered experiment.

Every notification should include:
- as-of timestamp and timezone;
- token / chain / contract identity and effective peg reference;
- current cross-venue estimate, basis-point deviation, dispersion, venue count and source freshness;
- market liquidity context and notional assumptions, if available;
- reserve-document status and exact publication / period dates;
- redemption terms and source timestamp;
- reason codes, excluded sources and unavailable metrics;
- state transition (open, escalate, renotify, held, resolve) and prior alert ID;
- source URLs / identifiers, raw evidence hashes, model version and configuration hash.

A missing-data transition must never be represented as a clean peg or as an alert resolution.

## 5. Recommended data-source strategy

Use multiple independent providers and explicit source adapters. A provider is evidence for the field it actually supplies, not a universal source of truth.

| Domain | Candidate primary / provider source | Use | Caveat |
|---|---|---|---|
| Cross-market prices | Exchange market-data APIs; CoinGecko REST / WebSocket | Market quotes and reference pricing | Verify pair, quote currency, venue coverage, latency and licensing |
| Stablecoin supply / history | DefiLlama stablecoins API | Circulation, chain distribution, historical market cap and prices | Aggregated public data; not issuer reserve proof |
| Oracle observations | Chainlink Data Feeds | On-chain reference prices and update timestamps | Heartbeat / deviation-based updates; freshness is application policy |
| DEX pools | Direct chain RPC / indexed logs; Uniswap v3 observations | Pool prices, swaps, reserves / liquidity and TWAP | Pool-specific math; TWAP and liquidity windows must be explicit |
| Issuer reserves | Issuer transparency pages and reports (e.g. Circle) | Composition, reserve statements, publication dates and issuer flows | Issuer-specific schema and assurance scope |
| Redemption terms | Issuer legal terms and official operational-status / redemption pages | Eligibility, minimums, fees, settlement and legal terms | Holder- and jurisdiction-specific |
| Protocol mechanisms | Verified contract state, official protocol documentation and governance records | Collateral, stability modules, liquidation / conversion configuration | Pin chain, address, implementation and block / timestamp |
| Historical incident research | Federal Reserve, FSB, BIS, IOSCO, peer-reviewed research and incident reports | Event definitions and scenario design | Do not present case studies as representative ground truth |

Before production, qualify each adapter for source rights, uptime, rate limits, timestamp semantics, symbol / contract mapping, historical revisions, coverage and fallback behavior. Store raw response hashes and normalized evidence lineage. Keep the data provider's event time, publication time and GeFi ingestion time separate.

## 6. Research findings and reference literature

### 6.1 Supervisory and policy sources

- **Financial Stability Board (17 July 2023), _High-level Recommendations for the Regulation, Supervision and Oversight of Global Stablecoin Arrangements_.** Relevant recommendations include risk management, data collection and timely reporting, recovery / resolution planning, disclosures about governance, redemption rights, stabilization and financial condition, and robust redemption and stabilization arrangements.
- **BIS Financial Stability Institute (2026), implementation summary of global cryptoasset and stablecoin frameworks.** Highlights implementation gaps around liquidity risk management, capital buffers, stress testing, redemption, custody / eligibility of reserve assets, recovery and resolution, and monitoring cross-market financial-stability risks.
- **IOSCO (2023), Policy Recommendations for Crypto and Digital Asset Markets.** The stablecoin discussion highlights disclosure of peg mechanics, backing, creation and redemption, holder rights and claims against issuers / reserve assets.
- **EU MiCA, Regulation (EU) 2023/1114, Article 39.** Asset-referenced token redemption rights and the issuer's redemption policy, including stressed circumstances, settlement and reserve-asset management. Applicability depends on legal classification and jurisdiction.

### 6.2 Empirical and incident sources

- **Federal Reserve (23 February 2024), _Primary and Secondary Markets for Stablecoins_.** Explains collateralization designs and the relationship between primary issuance/redemption and secondary trading markets.
- **Federal Reserve (17 December 2025), _In the Shadow of Bank Runs: Lessons from the Silicon Valley Bank Failure and Its Impact on Stablecoins_.** Granular analysis of the March 2023 USDC episode, redemption flows, market pricing and DeFi contagion.
- **Lee, Chiu and Hsieh (April 2025), _Stablecoin depegging risk prediction_, Pacific-Basin Finance Journal.** Studies USDT, USDC, BUSD and DAI using trading price / volume, market information, sentiment and volatility. Its reported result that traditional on-chain data mattered more than sentiment is a useful warning against making social sentiment the principal stress feature.
- **Baulkaran, Jain and Sobanski (working paper posted 22 May 2026), _Market Microstructure of Stablecoins: Evidence from USDT_.** Uses 10-minute market, volume, on-chain activity and minting data across nine exchanges; reports market-quality variation across the day and higher weekend illiquidity. Treat as a working paper, not a settled regulatory or academic consensus.
- **Guo and Cao (Journal of International Money and Finance, December 2026), _Runs on fiat-backed dollar stablecoins: reserve-asset information shocks and high-frequency evidence from the USDC depeg_.** A recent study that connects reserve information shocks, secondary-market discounts and primary-market redemption using high-frequency data for five fiat-backed stablecoins. As a newly published paper, it should be independently reviewed before using its estimates to set alert thresholds.

### 6.3 Technical documentation

- **Chainlink Data Feeds documentation:** feed behavior, heartbeat / deviation update model, and the need to check answer timestamps and application-specific freshness.
- **Uniswap v3 Price Oracles documentation:** historical observations, TWAP and time-weighted average liquidity. The docs distinguish v3 from v4; do not assume v4 has built-in oracle observations.
- **DefiLlama API documentation:** `/stablecoins`, `/stablecoincharts/all`, `/stablecoincharts/{chain}`, `/stablecoin/{asset}`, `/stablecoinchains` and `/stablecoinprices` endpoints.

## 7. Assessment of the current GeFi GF-M86 implementation

### 7.1 What the numerical core does today

The current producer `gefi_quant.depeg_monitor.depeg_monitor` is a bounded, deterministic numerical interface over caller-supplied timestamped evidence.

- Selects the peg-history entry effective at `asOf`.
- Uses the most recent eligible FX rate at or before `asOf`; rejects missing or stale conversion rates.
- Excludes future, stale, crossed, wide-spread and thin-depth quotes, and permits one quote per venue.
- Takes the median of eligible venue mids, excludes outliers by a reference-value band, then takes the median of the retained mids.
- Produces deviation and cross-venue dispersion in exact rational basis points, with half-even display rounding.
- Returns `insufficient_coverage` and null deviation when the minimum venue count is not met. Missing data does not imply no alert and does not resolve an existing alert.
- Implements deterministic open, escalate, renotify, suppression, hysteresis and resolve transitions.
- Reports reserve documents only after their publication timestamp, measures age from period end, and explicitly labels documents as point-in-time rather than continuous proof.
- Passes redemption terms through as a separate, limited signal.
- Returns no stress forecast; detection delay, false-alert performance and calibration remain not run.
- A request for `proof_required` is blocked as unsupported.

### 7.2 Important caveats in the current public model page

The existing catalogue page says it renders “live” cross-venue deviation, reserve-attestation freshness **and composition**, a redemption-stress indicator, and an event backtest scored on earliness. Those statements exceed the current bounded core and its evaluation protocol:

- The producer receives caller-supplied quotes; it does not itself fetch live venue data.
- It records reserve document metadata / freshness, but does not parse or calculate reserve composition.
- It receives declared redemption terms and flags unavailable / gated terms; it does not measure redemption queues or estimate redemption stress.
- The pre-registered GF-M86 protocol uses a constructed 30-snapshot replay, not historical market data. Its protocol explicitly leaves stress-model calibration and historical-incident detection unavailable. Detection delay is measured only on a constructed truth path and cannot be marketed as historical-event earliness validation.
- The frozen experiment is numerical conformance evidence for declared cases and perturbations, not empirical generalization, predictive accuracy, calibration or investment utility.

These discrepancies should be resolved in customer-facing language before the page implies operational live feeds or empirical historical performance. This research PR documents the gap; it intentionally does not alter the catalogue model page or the frozen GF-M86 producer / protocol.

### 7.3 Frozen GF-M86 experiment status and interpretation

The repository registers protocol `platform/evaluation/gfm_protocols/GF-M86.json` (registered 4 December 2026) with:
- 14 declared reference cases;
- a defined perturbation grid;
- 30 constructed replay snapshots from 12:00 to 12:29 UTC on 1 December 2026;
- an input digest and declared constructed truth path;
- no real market / customer data;
- `proofStatus: unsupported_complete_workload`;
- exact invariants and pre-registered checks, with descriptive metrics where no expected threshold was justified.

The experiment measure independently recomputes quote eligibility, currency conversion, median aggregation, dispersion, depth and document visibility. It records stress calibration and historical incident detection as unavailable. The current experiment record should remain immutable; any future historical validation needs a new protocol with licensed / permitted data, event definitions, point-in-time cutoffs, comparable token populations, baselines, metrics and thresholds preregistered before holdout access.

## 8. Recommended next steps (separate workstreams)

### P0 — Correct the product contract
- Make it explicit whether the current demo is illustrative / sample-only or connected to live providers.
- Change public claims from “live”, reserve “composition”, “redemption stress” and “historical-event backtest earliness” unless the corresponding service and evidence exist.
- Display caller-supplied / provider-supplied provenance and data coverage with every result.
- Keep `insufficient_coverage`, stale, missing and parse-failure states visible.

### P1 — Build source adapters, not hidden network access inside the arithmetic model
- Add separate adapters for exchange quotes, DEX pool data, oracle observations, supply / mint-burn data and issuer disclosures.
- Normalize to a time-stamped evidence envelope with source identity, source event time, published time, ingestion time, chain / contract, pair, unit and raw evidence hash.
- Validate token identity and peg definitions via an explicitly reviewed registry / source map.
- Preserve raw, provider-specific evidence and do not let an aggregated provider price overwrite a direct venue quote.

### P1 — Add market-quality and dependency observability
- Compute executable depth and slippage at declared notionals.
- Separate CEX and DEX pools in aggregation / cards.
- Identify pool concentration and shared conversion dependencies.
- Add cross-stablecoin and common collateral / facility exposure views, with causal statements withheld unless evidence supports them.

### P2 — Design reserve and redemption evidence schemas
- Parse reserve documents only with document-type-aware extractors and a human-reviewed reconciliation path.
- Store reported composition separately from assurance scope and source provenance.
- Store holder-specific redemption eligibility / route conditions; never infer a universal redemption guarantee from the issuer's public statement.
- Add operational route status and queue metrics only from sources that publish these measures.

### P2 — Establish historical, point-in-time model evaluation
- Define depeg event onset, severity, recovery and venue scope before looking at test outcomes.
- Use timestamp-aligned venue prices, order-book/pool data, provider coverage, reserve publication times and observed mint/burn/redemption activity.
- Compare alert lead time against simple threshold and volatility-aware baselines.
- Report event recall, false-alert rate, alert precision, missed-event severity, detection delay distribution, coverage ratio, alert churn, calibration where a probability model exists, and performance by stablecoin design class.
- Use chronological splits with a predeclared embargo / event grouping so repeated observations from one crisis do not leak across train and test.
- Include stress periods and quiet periods, but do not treat synthetic episodes as historical labels.
- Publish sample sizes, unavailable fields, source coverage, confidence intervals, exclusions and limitations.

### P3 — Operational readiness
- Define per-source freshness budgets and fallback policy.
- Monitor parser and source outages independently from market alerts.
- Persist alert transition history and evidence snapshots for audit and replay.
- Establish notification deduplication, escalation, acknowledgement and incident ownership.
- Add token / chain / venue-specific policies only after owners approve thresholds and data rights.

## 9. Limitations and non-claims

This note is research and implementation guidance. It is not:
- an assertion that the current GeFi page has live data feeds;
- proof that any stablecoin's reserves are complete, liquid, unencumbered or sufficient;
- a legal classification or compliance conclusion for any token;
- a forecast of default, run probability or time-to-depeg;
- a claim that burns equal issuer redemptions;
- an empirical validation of GF-M86 on historical depeg events;
- an investment recommendation, trade signal or guarantee of capital preservation.

Any numeric threshold in a future production configuration must be documented with its intended use, asset class, venue scope, data source, calibration / validation basis and approval owner. Thresholds in the current GF-M86 protocol are model-policy inputs for deterministic conformance testing, not universal market standards.

## References

1. Federal Reserve Board, [Primary and Secondary Markets for Stablecoins](https://www.federalreserve.gov/econres/notes/feds-notes/primary-and-secondary-markets-for-stablecoins-20240223.html), 23 February 2024.
2. Federal Reserve Board, [In the Shadow of Bank Runs: Lessons from the Silicon Valley Bank Failure and Its Impact on Stablecoins](https://www.federalreserve.gov/econres/notes/feds-notes/in-the-shadow-of-bank-run-lessons-from-the-silicon-valley-bank-failure-and-its-impact-on-stablecoins-20251217.html), 17 December 2025.
3. Financial Stability Board, [High-level Recommendations for the Regulation, Supervision and Oversight of Global Stablecoin Arrangements](https://www.fsb.org/2023/07/high-level-recommendations-for-the-regulation-supervision-and-oversight-of-global-stablecoin-arrangements-final-report/), 17 July 2023.
4. BIS Financial Stability Institute, [Implementation of global regulatory framework for cryptoassets and stablecoins — Executive Summary](https://www.bis.org/publications/fsi-summary-implementation-global-regulatory-framework-cryptoassets-and-stablecoins-executive-summary), 2026.
5. European Union, [Regulation (EU) 2023/1114 (MiCA), Article 39](https://eur-lex.europa.eu/eli/reg/2023/1114/oj/eng), Right of redemption.
6. IOSCO, [Policy Recommendations for Crypto and Digital Asset Markets](https://www.iosco.org/library/pubdocs/pdf/IOSCOPD734.pdf), 2023.
7. Circle, [Transparency & Stability](https://www.circle.com/transparency), accessed 8 December 2026.
8. Circle, [USDC Terms](https://www.circle.com/legal/usdc-terms), accessed 8 December 2026.
9. Chainlink, [Data Feeds Overview](https://docs.chain.link/data-feeds/overview), documentation accessed 8 December 2026.
10. Uniswap, [Price Oracles (v3)](https://developers.uniswap.org/docs/protocols/v3/concepts/price-oracles) and [Uniswap v3 Price Oracle Guide](https://developers.uniswap.org/docs/sdks/v3/guides/price-oracle), documentation accessed 8 December 2026.
11. DefiLlama, [API documentation](https://api-docs.defillama.com/) and [free stablecoin endpoint definitions](https://github.com/DefiLlama/api-docs/blob/main/llms-free.txt), accessed 8 December 2026.
12. Lee, Yi-Hsi, Yu-Fen Chiu and Ming-Hua Hsieh, [Stablecoin depegging risk prediction](https://doi.org/10.1016/j.pacfin.2024.102640), *Pacific-Basin Finance Journal*, April 2025.
13. Baulkaran, Vishaal, Pawan Jain and Konrad Sobanski, [Market Microstructure of Stablecoins: Evidence from USDT](https://ssrn.com/abstract=6778618), working paper posted 22 May 2026.
14. Guo, Xiyu and Xiao Cao, [Runs on fiat-backed dollar stablecoins: reserve-asset information shocks and high-frequency evidence from the USDC depeg](https://doi.org/10.1016/j.jimonfin.2026.103689), *Journal of International Money and Finance*, Volume 169, December 2026.
