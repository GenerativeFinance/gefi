# What each model page connects to

Written by `apps/web/scripts/build-model-connections.mjs`. Do not edit it by hand.

Of 92 catalogue models:

- 68 have a version that the API can run for an approved project. The other 24 have none, so their pages say that nothing can be started.
- Each of those versions has a page that starts and saves a run. 63 run on `/workspace/models`, most of them with a form made from the contract that the service returns.
- 2 versions run on an exact stored dataset, chosen on `/workspace/datasets`. For every other version the person types the inputs.
- 3 have a guide that matches the declared version.
- 88 declare their inputs with types or units, and 3 give names only.
- 91 show recorded results as charts.

No API is hosted, so nothing here can be used by a visitor today. The public calculator at `/explore/models/cash-flow-runway` is another calculation, and it runs in the browser.

"Run and save" is the page where a project member starts a run. "Charts" counts the recorded views on the page.

| Id | Model and page | API version | Run and save | Guide | Input contract | Charts |
|---|---|---|---|---|---|---|
| GF-M01 | Macro Nowcast (`/models/macro-nowcast`) | none | none | none | declared | 8 |
| GF-M02 | Portfolio Optimiser (`/models/portfolio-optimiser`) | `portfolio-optimiser-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M03 | Sentiment from Filings (`/models/sentiment-from-filings`) | `filing-sentiment-1_1_0` | `/workspace/models` | none | declared | 3 |
| GF-M04 | Yield-Curve Forecaster (`/models/yield-curve-forecaster`) | `yield-curve-forecast-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M05 | Commodities Flow Nowcast (`/models/commodities-flow-nowcast`) | `commodity-flow-interface-1_1_0` | `/workspace/models` | none | declared | 5 |
| GF-M06 | Credit Oracle (`/models/credit-oracle`) | none | none | none | declared | 4 |
| GF-M07 | Liquidity Stress Engine (`/models/liquidity-stress-engine`) | `liquidity-stress-1_0_0` | `/workspace/models` | none | declared | 5 |
| GF-M08 | Mortgage Default & Prepay (`/models/mortgage-default-prepay`) | `mortgage-hazard-1_1_0` | `/workspace/models` | none | declared | 4 |
| GF-M09 | Vendor Risk AIOps (`/models/vendor-risk-aiops`) | `vendor-risk-1_2_0` | `/workspace/models` | none | declared | 4 |
| GF-M10 | Fraud Graph (`/models/fraud-graph`) | none | none | none | declared | 3 |
| GF-M11 | Transaction Monitoring Explainer (`/models/transaction-monitoring-explainer`) | none | none | none | declared | 2 |
| GF-M12 | Claim Fraud Vision (`/models/claim-fraud-vision`) | none | none | none | declared | 4 |
| GF-M13 | Trade Finance Doc AI (`/models/trade-finance-doc-ai`) | `trade-doc-recon-1_2_0` | `/workspace/models` | none | declared | 3 |
| GF-M14 | Cross-Border Payment Router (`/models/cross-border-payment-router`) | `payment-router-1_0_0` | `/workspace/models` | none | declared | 5 |
| GF-M15 | KYB Graph (`/models/kyb-graph`) | none | none | none | declared | 3 |
| GF-M16 | Tax Residency Classifier (`/models/tax-residency-classifier`) | none | none | none | declared | 2 |
| GF-M17 | Regulatory Change Summariser (`/models/regulatory-change-summariser`) | `regulatory-change-1_2_0` | `/workspace/models` | none | declared | 2 |
| GF-M18 | ESG Materiality Scorer (`/models/esg-materiality-scorer`) | `esg-materiality-1_2_0` | `/workspace/models` | none | declared | 2 |
| GF-M19 | Liquidation Valuation (`/models/liquidation-valuation`) | `liquidation-1_0_0` | `/workspace/datasets` | none | declared | 3 |
| GF-M20 | Real Options Valuation (`/models/real-options-valuation`) | `real-options-1_0_0` | `/workspace/datasets` | none | declared | 2 |
| GF-M21 | Merger Model (`/models/merger-model`) | `merger-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M22 | Accretion / Dilution (`/models/accretion-dilution`) | `accretion-dilution-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M23 | LBO Model (`/models/lbo-model`) | `lbo-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M24 | MBO Model (`/models/mbo-model`) | `mbo-1_1_0` | `/workspace/models` | none | declared | 2 |
| GF-M25 | Spin-Off Model (`/models/spin-off-model`) | `spin-off-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M26 | Carve-Out Model (`/models/carve-out-model`) | `carve-out-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M27 | Recapitalization (`/models/recapitalization-model`) | `recapitalization-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M28 | Purchase Price Allocation (`/models/purchase-price-allocation`) | `purchase-allocation-1_0_0` | `/workspace/models` | none | declared | 5 |
| GF-M29 | Growth Equity Model (`/models/growth-equity-model`) | `growth-equity-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M30 | IPO Model (`/models/ipo-model`) | `ipo-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M31 | Startup Financial Model (`/models/startup-financial-model`) | `startup-1_0_0` | `/venture-round-pack` | yes | declared | 3 |
| GF-M32 | VC Method Valuation (`/models/vc-method-valuation`) | `vc-valuation-1_0_0` | `/venture-round-pack` | yes | declared | 5 |
| GF-M33 | VC Portfolio Tracker (`/models/vc-portfolio-tracker`) | `vc-portfolio-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M34 | Cap Table Manager (`/models/cap-table-manager`) | `cap-table-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M35 | Waterfall Distribution Engine (`/models/waterfall-distribution`) | `waterfall-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M36 | SAFE & Note Conversion (`/models/safe-note-conversion`) | `conversion-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M37 | Follow-On Advisor (`/models/follow-on-advisor`) | `follow-on-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M38 | Startup Runway Tracker (`/models/startup-runway-tracker`) | `runway-1_0_0` | `/venture-round-pack` | yes | declared | 6 |
| GF-M39 | Fund Cash-Flow Modeler (`/models/fund-cash-flow-modeler`) | `fund-cash-model-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M40 | Fund Performance Engine (`/models/fund-performance-engine`) | `fund-performance-1_0_1` | `/workspace/models` | none | declared | 2 |
| GF-M41 | Capital Budgeting Engine (`/models/capital-budgeting-engine`) | `capital-budgeting-1_0_1` | `/workspace/models` | none | declared | 3 |
| GF-M42 | Project Finance Modeler (`/models/project-finance-modeler`) | `project-finance-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M43 | Infrastructure Investment Modeler (`/models/infrastructure-investment-modeler`) | `infrastructure-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M44 | Renewable Project Modeler (`/models/renewable-project-modeler`) | `renewable-1_1_0` | `/workspace/models` | none | declared | 3 |
| GF-M45 | RE Development Modeler (`/models/re-development-modeler`) | `re-development-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M46 | RE Acquisition Underwriter (`/models/re-acquisition-underwriter`) | `re-underwriting-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M47 | Lease vs. Buy Analyzer (`/models/lease-vs-buy-analyzer`) | `lease-buy-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M48 | Debt Schedule Engine (`/models/debt-schedule-engine`) | `debt-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M49 | Working Capital Forecaster (`/models/working-capital-forecaster`) | `working-capital-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M50 | Securitization Modeler (`/models/securitization-modeler`) | `securitization-1_2_0` | `/workspace/models` | none | declared | 4 |
| GF-M51 | Trend Following Engine (`/models/trend-following-engine`) | none | none | none | declared | 5 |
| GF-M52 | Cross-Sectional Mean Reversion (`/models/cross-sectional-mean-reversion`) | `cross-sectional-reversion-1_2_0` | `/workspace/models` | none | declared | 3 |
| GF-M53 | Breakout Signal Engine (`/models/breakout-signal-engine`) | `breakout-1_1_0` | `/workspace/models` | none | declared | 7 |
| GF-M54 | Reversal Detector (`/models/reversal-detector`) | `reversal-detector-1_2_0` | `/workspace/models` | none | declared | 3 |
| GF-M55 | Global Macro Signal Engine (`/models/global-macro-signal-engine`) | `macro-signal-1_2_0` | `/workspace/models` | none | declared | 2 |
| GF-M56 | Carry Trade Optimizer (`/models/carry-trade-optimizer`) | none | none | none | declared | 3 |
| GF-M57 | Statistical Arbitrage Engine (`/models/statistical-arbitrage-engine`) | `stat-arb-causal-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M58 | Pairs Trading Engine (`/models/pairs-trading-engine`) | `pairs-financing-ledger-1_1_0` | `/workspace/models` | none | declared | 2 |
| GF-M59 | Convertible Arbitrage Modeler (`/models/convertible-arbitrage-modeler`) | none | none | none | declared | 4 |
| GF-M60 | Fixed Income Arbitrage Engine (`/models/fixed-income-arbitrage-engine`) | `fixed-income-arb-1_0_1` | `/workspace/models` | none | declared | 3 |
| GF-M61 | Merger Arbitrage Tracker (`/models/merger-arbitrage-tracker`) | `merger-arbitrage-spread-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M62 | FX Triangular Arbitrage Scanner (`/models/fx-triangular-arbitrage-scanner`) | `fx-triangular-cycle-1_1_0` | `/workspace/models` | none | declared | 1 |
| GF-M63 | Calendar Spread Optimizer (`/models/calendar-spread-optimizer`) | `calendar-spread-1_3_0` | `/workspace/models` | none | declared | 2 |
| GF-M64 | Options Volatility Arbitrage Engine (`/models/options-vol-arb-engine`) | none | none | none | declared | 4 |
| GF-M65 | Market Making Engine (`/models/market-making-engine`) | `avellaneda-stoikov-replay-1_0_0` | `/workspace/models` | none | declared | 2 |
| GF-M66 | HFT Signal Research Engine (`/models/hft-signal-research-engine`) | `l2-replay-exact-clock-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M67 | Multifactor Ranking Engine (`/models/multifactor-ranking-engine`) | `multifactor-ranking-1_2_0` | `/workspace/models` | none | declared | 2 |
| GF-M68 | Momentum Factor Screener (`/models/momentum-factor-screener`) | none | none | none | declared | 3 |
| GF-M69 | Value & Low-Volatility Screener (`/models/value-low-vol-screener`) | `value-low-vol-1_2_0` | `/workspace/models` | none | declared | 3 |
| GF-M70 | Risk Parity Allocator (`/models/risk-parity-allocator`) | `risk-parity-1_0_1` | `/workspace/models` | none | declared | 4 |
| GF-M71 | Gradient-Boosted Alpha Engine (`/models/gradient-boosted-alpha-engine`) | none | none | none | names only | 4 |
| GF-M72 | Transformer Sentiment Alpha (`/models/transformer-sentiment-alpha`) | none | none | none | names only | 2 |
| GF-M73 | RL Execution Agent (`/models/rl-execution-agent`) | `paper-book-execution-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M74 | Alternative Data Alpha Scanner (`/models/alt-data-alpha-scanner`) | none | none | none | names only | 2 |
| GF-M75 | Strategy Construction Engine (`/models/strategy-construction-engine`) | `strategy-joint-lots-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M76 | GeFi Copilot (`/models/gefi-copilot`) | none | none | none | none | none |
| GF-M77 | IC & Credit Memo Generator (`/models/ic-credit-memo-generator`) | `credit-memo-facts-1_1_0` | `/workspace/models` | none | declared | 3 |
| GF-M78 | Board & LP Report Generator (`/models/board-lp-report-generator`) | none | none | none | declared | 2 |
| GF-M79 | Scenario Narrative Engine (`/models/scenario-narrative-engine`) | none | none | none | declared | 3 |
| GF-M80 | Disclosure Drafter (`/models/disclosure-drafter`) | none | none | none | declared | 4 |
| GF-M81 | CECL / IFRS 9 ECL Engine (`/models/cecl-ifrs9-ecl-engine`) | none | none | none | declared | 4 |
| GF-M82 | IRRBB / ALM Modeler (`/models/irrbb-alm-modeler`) | `irrbb-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M83 | Deposit Behavior Model (`/models/deposit-behavior-model`) | `deposit-behavior-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M84 | Basel RWA & Capital Calculator (`/models/basel-rwa-capital-calculator`) | none | none | none | declared | 3 |
| GF-M85 | Wallet Risk Scorer (`/models/wallet-risk-scorer`) | none | none | none | declared | 4 |
| GF-M86 | Stablecoin Depeg Monitor (`/models/stablecoin-depeg-monitor`) | `depeg-monitor-1_0_0` | `/workspace/models` | none | declared | 3 |
| GF-M87 | DeFi Protocol Risk Scorer (`/models/defi-protocol-risk-scorer`) | none | none | none | declared | 3 |
| GF-M88 | Monte Carlo Simulation Service (`/models/monte-carlo-simulation-service`) | `monte-carlo-1_1_0` | `/workspace/models` | none | declared | 3 |
| GF-M89 | Volatility Surface Service (`/models/volatility-surface-service`) | `quote-iv-black76-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M90 | LP Treasury & Cash Management (`/models/lp-treasury-cash-management`) | `lp-treasury-1_0_0` | `/workspace/models` | none | declared | 4 |
| GF-M91 | Underwriting Pricing Engine (`/models/underwriting-pricing-engine`) | none | none | none | declared | 4 |
| GF-M92 | Reserving Engine (`/models/reserving-engine`) | `reserving-1_1_0` | `/workspace/models` | none | declared | 5 |
