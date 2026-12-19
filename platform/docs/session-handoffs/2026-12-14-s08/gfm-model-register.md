# #1236 model register (S08-T01, 14 Dec 2026)

State per #1236: `done` needs fault data committed in the agreed location, every escape detected or accepted, and the revert proof. **No model is `done` yet.** The location is a proposal (owner decision 2). "in progress" names the open PRs.

| Model | Name | Family | State (#1236) |
|---|---|---|---|
| GF-M01 | Macro Nowcast | Macro / Investing | in progress: #1206 suites; #1324 (#1245 part A), #1325 (#1244 matrix); fault list as data not yet committed |
| GF-M02 | Portfolio Optimiser | Optimisation / Investing | not started |
| GF-M03 | Sentiment from Filings | NLP / Investing | not started |
| GF-M04 | Yield-Curve Forecaster | Investing | not started |
| GF-M05 | Commodities Flow Nowcast | Macro | not started |
| GF-M06 | Credit Oracle | Credit / Risk | not started |
| GF-M07 | Liquidity Stress Engine | Risk | not started |
| GF-M08 | Mortgage Default & Prepay | Credit | not started |
| GF-M09 | Vendor Risk AIOps | Ops / Risk | not started |
| GF-M10 | Fraud Graph | Fraud / AML | not started |
| GF-M11 | Transaction Monitoring Explainer | AML | not started |
| GF-M12 | Claim Fraud Vision | Insurance | not started |
| GF-M13 | Trade Finance Doc AI | Trade Finance / Compliance | not started |
| GF-M14 | Cross-Border Payment Router | Payments | not started |
| GF-M15 | KYB Graph | Compliance | not started |
| GF-M16 | Tax Residency Classifier | Compliance | not started |
| GF-M17 | Regulatory Change Summariser | Compliance / NLP | not started |
| GF-M18 | ESG Materiality Scorer | ESG | not started |
| GF-M19 | Liquidation Valuation | Valuation | in progress: #1368 (#1243 callers) |
| GF-M20 | Real Options Valuation | Valuation | not started |
| GF-M21 | Merger Model | M&A | not started |
| GF-M22 | Accretion / Dilution | M&A | not started |
| GF-M23 | LBO Model | M&A | not started |
| GF-M24 | MBO Model | M&A | in progress: #1368 (#1243 callers) |
| GF-M25 | Spin-Off Model | M&A | in progress: #1368 (#1243 callers) |
| GF-M26 | Carve-Out Model | M&A | not started |
| GF-M27 | Recapitalization | M&A | not started |
| GF-M28 | Purchase Price Allocation | M&A | not started |
| GF-M29 | Growth Equity Model | Venture / Growth | not started |
| GF-M30 | IPO Model | Venture / Growth | not started |
| GF-M31 | Startup Financial Model | Venture / Growth | not started |
| GF-M32 | VC Method Valuation | Venture / Growth | not started |
| GF-M33 | VC Portfolio Tracker | Venture / Growth | not started |
| GF-M34 | Cap Table Manager | Venture / Growth | not started |
| GF-M35 | Waterfall Distribution Engine | Venture / Growth | in progress: #1206 suites; #1310 (three escapes); fault list as data in #1375 |
| GF-M36 | SAFE & Note Conversion | Venture / Growth | not started |
| GF-M37 | Follow-On Advisor | Venture / Growth | not started |
| GF-M38 | Startup Runway Tracker | Venture / Growth | in progress: #1355 (#1239 twin boundary vectors); fault replay of both twins not run |
| GF-M39 | Fund Cash-Flow Modeler | Private Funds | in progress: #1368 (#1243 callers) |
| GF-M40 | Fund Performance Engine | Private Funds | in progress: #1307 (#1247 exported-rate checks) |
| GF-M41 | Capital Budgeting Engine | Capital Budgeting | in progress: #1308 (#1246 part A, six faults); fault list as data in #1375 |
| GF-M42 | Project Finance Modeler | Project Finance | not started |
| GF-M43 | Infrastructure Investment Modeler | Project Finance | not started |
| GF-M44 | Renewable Project Modeler | Project Finance | not started |
| GF-M45 | RE Development Modeler | Real Estate | not started |
| GF-M46 | RE Acquisition Underwriter | Real Estate | not started |
| GF-M47 | Lease vs. Buy Analyzer | Real Estate | not started |
| GF-M48 | Debt Schedule Engine | Treasury | in progress: #1206 suites (57 faults, 1 equivalent); fault list as data not yet committed |
| GF-M49 | Working Capital Forecaster | Treasury | in progress: #1355 (#1239 twin boundary vectors); fault replay of both twins not run |
| GF-M50 | Securitization Modeler | Structured Finance | in progress: #1368 (#1243 callers) |
| GF-M51 | Trend Following Engine | Trading / Directional | not started |
| GF-M52 | Cross-Sectional Mean Reversion | Trading / Directional | not started |
| GF-M53 | Breakout Signal Engine | Trading / Directional | not started |
| GF-M54 | Reversal Detector | Trading / Directional | not started |
| GF-M55 | Global Macro Signal Engine | Trading / Directional | not started |
| GF-M56 | Carry Trade Optimizer | Trading / Directional | not started |
| GF-M57 | Statistical Arbitrage Engine | Trading / Arbitrage | not started |
| GF-M58 | Pairs Trading Engine | Trading / Arbitrage | not started |
| GF-M59 | Convertible Arbitrage Modeler | Trading / Arbitrage | not started |
| GF-M60 | Fixed Income Arbitrage Engine | Trading / Arbitrage | not started |
| GF-M61 | Merger Arbitrage Tracker | Trading / Arbitrage | not started |
| GF-M62 | FX Triangular Arbitrage Scanner | Trading / Arbitrage | not started |
| GF-M63 | Calendar Spread Optimizer | Trading / Arbitrage | not started |
| GF-M64 | Options Volatility Arbitrage Engine | Trading / Arbitrage | not started |
| GF-M65 | Market Making Engine | Trading / Microstructure | not started |
| GF-M66 | HFT Signal Research Engine | Trading / Microstructure | not started |
| GF-M67 | Multifactor Ranking Engine | Trading / Factor | not started |
| GF-M68 | Momentum Factor Screener | Trading / Factor | not started |
| GF-M69 | Value & Low-Volatility Screener | Trading / Factor | not started |
| GF-M70 | Risk Parity Allocator | Trading / Factor | in progress: #1309 (#1248 exhaustion regressions) |
| GF-M71 | Gradient-Boosted Alpha Engine | Trading / ML & Alt-Data | not started |
| GF-M72 | Transformer Sentiment Alpha | Trading / ML & Alt-Data | not started |
| GF-M73 | RL Execution Agent | Trading / ML & Alt-Data | not started |
| GF-M74 | Alternative Data Alpha Scanner | Trading / ML & Alt-Data | not started |
| GF-M75 | Strategy Construction Engine | Trading / Infrastructure | not started |
| GF-M76 | GeFi Copilot | Generative / Copilot | not started |
| GF-M77 | IC & Credit Memo Generator | Generative / Documents | not started |
| GF-M78 | Board & LP Report Generator | Generative / Documents | not started |
| GF-M79 | Scenario Narrative Engine | Generative / Narrative | not started |
| GF-M80 | Disclosure Drafter | Generative / Documents | not started |
| GF-M81 | CECL / IFRS 9 ECL Engine | Banking / Provisioning | not started |
| GF-M82 | IRRBB / ALM Modeler | Banking / ALM | not started |
| GF-M83 | Deposit Behavior Model | Banking / ALM | not started |
| GF-M84 | Basel RWA & Capital Calculator | Banking / Capital | not started |
| GF-M85 | Wallet Risk Scorer | Crypto / Compliance | not started |
| GF-M86 | Stablecoin Depeg Monitor | Crypto / Risk | not started |
| GF-M87 | DeFi Protocol Risk Scorer | Crypto / Risk | not started |
| GF-M88 | Monte Carlo Simulation Service | Primitives / Simulation | not started |
| GF-M89 | Volatility Surface Service | Primitives / Volatility | not started |
| GF-M90 | LP Treasury & Cash Management | Primitives / Treasury | not started |
| GF-M91 | Underwriting Pricing Engine | Insurance / Pricing | not started |
| GF-M92 | Reserving Engine | Insurance / Reserving | not started |
