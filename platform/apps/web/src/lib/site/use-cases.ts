/** Public editorial use cases. These describe intended decisions, not live capabilities.
 * Availability must always be read from the canonical model inventory.
 */
export type UseCase = {
  slug: string;
  category: "Treasury & corporate finance" | "Banking, risk & compliance" | "Investing & private markets";
  title: string;
  question: string;
  audience: string;
  summary: string;
  inputs: readonly string[];
  outcomes: readonly string[];
  steps: readonly string[];
  limitations: readonly string[];
  modelSlugs: readonly string[];
  sources?: readonly { label: string; url: string }[];
};

export const USE_CASE_GROUPS = [
  {
    "id": "treasury",
    "label": "Treasury & corporate finance",
    "description": "Cash timing, obligations and funding decisions."
  },
  {
    "id": "banking-risk",
    "label": "Banking, risk & compliance",
    "description": "Credit, liquidity, controls and reviewable risk decisions."
  },
  {
    "id": "investing",
    "label": "Investing & private markets",
    "description": "Deal economics, portfolios and investor communications."
  }
] as const;
export const USE_CASES: readonly UseCase[] = [
  {
    "slug": "forecast-cash-runway",
    "category": "Treasury & corporate finance",
    "title": "Forecast cash runway",
    "question": "How long will our cash last if growth changes?",
    "audience": "Founders, FP&A teams and finance leads",
    "summary": "Explore a 24-month cash path under baseline, downside and upside growth assumptions with transparent arithmetic.",
    "inputs": [
      "Opening cash, revenue, growth, margin, expenses and expense growth",
      "Alternative revenue growth assumptions for scenario comparison"
    ],
    "outcomes": [
      "Monthly revenue, cash flow and closing cash",
      "Runway or the month cash becomes negative",
      "Side-by-side comparisons and stated assumptions"
    ],
    "steps": [
      "Enter the six values in the working cash-flow example.",
      "Change growth assumptions to create downside and upside scenarios.",
      "Check the monthly table and explanation before exporting."
    ],
    "limitations": [
      "This browser example is deterministic, not a probability forecast.",
      "Tax, financing and detailed receivable timing are out of scope."
    ],
    "modelSlugs": [
      "cash-flow-runway"
    ]
  },
  {
    "slug": "manage-working-capital",
    "category": "Treasury & corporate finance",
    "title": "Plan working-capital needs",
    "question": "How much cash will receivables, inventory and payables absorb?",
    "audience": "Treasurers, CFOs and FP&A analysts",
    "summary": "Map the cash-conversion cycle and isolate the collection, inventory and payment assumptions driving a near-term funding gap.",
    "inputs": [
      "Aging of receivables and collection terms",
      "Inventory turns, payables terms and sales plans",
      "Seasonality, FX exposure and stress assumptions"
    ],
    "outcomes": [
      "Period-by-period operating cash requirements",
      "Sensitivity to collection delays and stock buildup",
      "Exceptions and assumptions for a finance review"
    ],
    "steps": [
      "Reconcile opening balances and transaction cutoffs.",
      "Project receivable, inventory and payable timings.",
      "Stress late collections and slower inventory turns."
    ],
    "limitations": [
      "Forecasts depend on accurate transactions and seasonality.",
      "Linked models are research specifications, not a live cash-management service."
    ],
    "modelSlugs": [
      "working-capital-forecaster"
    ]
  },
  {
    "slug": "plan-debt-service",
    "category": "Treasury & corporate finance",
    "title": "Plan debt service and refinancing",
    "question": "When will debt service and refinancing pressure peak?",
    "audience": "Corporate treasury, debt advisers and credit teams",
    "summary": "Structure a schedule of principal, interest, maturities and cover ratios before evaluating repayment capacity under stress.",
    "inputs": [
      "Facility balances, rates, maturities and amortisation rules",
      "Floating-rate resets, fees, prepayments and covenant terms",
      "Operating cash-flow and refinancing scenarios"
    ],
    "outcomes": [
      "Interest and principal schedules",
      "Refinancing and debt-service-coverage sensitivities",
      "A list of covenant or source-document assumptions requiring review"
    ],
    "steps": [
      "Tie opening balances and terms to executed debt documents.",
      "Apply floating-rate and prepayment rules period by period.",
      "Compare base and stressed repayment capacity."
    ],
    "limitations": [
      "Covenant definitions differ across agreements and require legal review.",
      "This is a research workflow, not a verified lender calculation."
    ],
    "modelSlugs": [
      "debt-schedule-engine"
    ]
  },
  {
    "slug": "fund-liquidity-planning",
    "category": "Treasury & corporate finance",
    "title": "Plan fund liquidity and capital calls",
    "question": "Can the fund or LP cover its upcoming cash commitments?",
    "audience": "Fund finance teams, limited partners and portfolio operations",
    "summary": "Examine the timing mismatch between commitments, capital calls, distributions and operating reserves in private funds.",
    "inputs": [
      "Unfunded commitments, projected calls and distributions",
      "Fees, deployment budgets and reserves",
      "Exit-delay and capital-call stress assumptions"
    ],
    "outcomes": [
      "A dated contribution and distribution calendar",
      "Liquidity buffer scenarios under delays and clustered calls",
      "Funding concentration and timing risks"
    ],
    "steps": [
      "Separate contractual calls from estimated distribution timing.",
      "Project net liquidity needs over matching periods.",
      "Stress late exits and clustered calls while identifying shortfalls."
    ],
    "limitations": [
      "Calls and distributions are uncertain and path-dependent.",
      "Neither linked fund-liquidity model is currently runnable."
    ],
    "modelSlugs": [
      "fund-cash-flow-modeler",
      "lp-treasury-cash-management"
    ]
  },
  {
    "slug": "evaluate-capital-projects",
    "category": "Treasury & corporate finance",
    "title": "Evaluate capital investment projects",
    "question": "Does a capital project still justify its cost under stress?",
    "audience": "Investment committees, infrastructure sponsors and development teams",
    "summary": "Organize capital budgeting around dated project cash flows, discount rates and the assumptions that most affect value.",
    "inputs": [
      "Capital costs, operating flows, terminal value and discount rate",
      "Financing assumptions and construction milestones",
      "Sensitivities for delay, utilization, pricing and costs"
    ],
    "outcomes": [
      "NPV and IRR scenarios for decision review",
      "Sensitivity ranking of key assumptions",
      "Unresolved project and model risks"
    ],
    "steps": [
      "Define scope and maintain consistent levered or unlevered cash flows.",
      "Compute and reconcile discounted metrics and dates.",
      "Stress delays and lower revenue before committee review."
    ],
    "limitations": [
      "IRR can mislead for nonconventional cash flows; compare it with NPV.",
      "Linked project models are research specifications, not bankable appraisals."
    ],
    "modelSlugs": [
      "capital-budgeting-engine",
      "project-finance-modeler"
    ]
  },
  {
    "slug": "stress-test-liquidity",
    "category": "Banking, risk & compliance",
    "title": "Stress-test bank liquidity",
    "question": "Could the balance sheet withstand a funding shock?",
    "audience": "Bank ALM, treasury and risk committees",
    "summary": "Define severe-but-plausible deposit runoff and asset-liquidity scenarios, then identify when funding buffers may be exhausted.",
    "inputs": [
      "Deposit segmentation, tenor, concentration and observed outflow behavior",
      "Liquidity buffer quality, encumbrance, cash inflows and contractual outflows",
      "Market stress, collateral haircuts and contingent funding assumptions"
    ],
    "outcomes": [
      "Liquidity gap and buffer-consumption trajectories by scenario",
      "The deposit and market shocks contributing most to the shortfall",
      "A stress-testing pack with assumptions, exceptions and management actions"
    ],
    "steps": [
      "Reconcile funding and asset data with stated observation dates.",
      "Construct consistent baseline and adverse stress scenarios.",
      "Review gaps, assumptions and plausible contingency actions with ALM."
    ],
    "limitations": [
      "Stressed runoff is scenario-dependent and may not capture correlated behavior or intraday needs.",
      "Linked GeFi liquidity and deposit models are research specifications, not regulatory stress-test systems."
    ],
    "modelSlugs": [
      "liquidity-stress-engine",
      "deposit-behavior-model",
      "irrbb-alm-modeler"
    ],
    "sources": [
      {
        "label": "Basel Committee — Stress testing principles (RMA30)",
        "url": "https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/rma/30"
      }
    ]
  },
  {
    "slug": "estimate-credit-losses",
    "category": "Banking, risk & compliance",
    "title": "Estimate expected credit losses",
    "question": "How could borrower defaults change portfolio loss estimates?",
    "audience": "Credit risk, portfolio managers and provisioning teams",
    "summary": "Frame a transparent credit-loss analysis using exposure, default probability, recovery assumptions and forward-looking scenarios.",
    "inputs": [
      "Loan-level balances, terms, obligor characteristics and default history",
      "Probability of default, recovery/LGD and exposure-at-default assumptions",
      "Relevant macroeconomic scenarios, staging and observation dates"
    ],
    "outcomes": [
      "Portfolio loss sensitivity across stated credit scenarios",
      "PD, LGD and EAD attribution with cohort limitations",
      "A documentation trail for independent validation and provisioning review"
    ],
    "steps": [
      "Define portfolios, data lineage and observation/availability cutoffs.",
      "For an illustrative expected-loss view, combine PD, LGD and EAD consistently by period.",
      "Compare scenario and cohort results; reconcile them separately to the applicable accounting standard."
    ],
    "limitations": [
      "An illustrative PD × LGD × EAD calculation alone is not a compliant CECL or IFRS 9 measurement.",
      "Credit Oracle has a fictional sample evaluation; the provisioning engine remains a research specification."
    ],
    "modelSlugs": [
      "credit-oracle",
      "cecl-ifrs9-ecl-engine",
      "mortgage-default-prepay"
    ],
    "sources": [
      {
        "label": "Basel Committee — General credit risk management (CRI10)",
        "url": "https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/cri/10"
      }
    ]
  },
  {
    "slug": "assess-bank-capital",
    "category": "Banking, risk & compliance",
    "title": "Assess bank capital sensitivity",
    "question": "How would asset mix and loss shocks affect capital ratios?",
    "audience": "Capital planning, finance, risk and supervisory reporting teams",
    "summary": "Map risk-weighted assets and projected capital movements under a coherent baseline and stress scenario for review.",
    "inputs": [
      "Exposure classes, risk-weight parameters, credit conversion factors and capital instruments",
      "Capital deductions, buffers, transitional provisions and jurisdiction-specific rules",
      "Loss, revenue and balance-sheet projections under stressed conditions"
    ],
    "outcomes": [
      "Scenario-specific RWA and illustrative capital ratio movements",
      "Drivers of capital consumption by business line or exposure class",
      "A list of policy choices and regulatory interpretations requiring review"
    ],
    "steps": [
      "Reconcile on-balance and off-balance-sheet exposures to source records.",
      "Apply the selected framework consistently, documenting exclusions and adjustments.",
      "Stress losses and balance-sheet composition before a qualified capital review."
    ],
    "limitations": [
      "Basel requirements depend on jurisdiction, implementation date and bank approach.",
      "The GeFi capital calculator is a research specification and must not be used for regulatory submission."
    ],
    "modelSlugs": [
      "basel-rwa-capital-calculator",
      "cecl-ifrs9-ecl-engine"
    ],
    "sources": [
      {
        "label": "Basel Committee — Capital planning principles (CAD10)",
        "url": "https://www.bis.org/committees/bcbs/basel-consolidated-guidelines/module/cad/10"
      }
    ]
  },
  {
    "slug": "triage-fraud-alerts",
    "category": "Banking, risk & compliance",
    "title": "Triage fraud and AML alerts",
    "question": "Which transaction alerts warrant immediate investigation?",
    "audience": "Fraud operations, financial crime analysts and compliance leads",
    "summary": "Plan a human-reviewed alert triage workflow using transaction relationships, model scores and documented case decisions.",
    "inputs": [
      "Transaction events, behavioral context and legally authorized graph links",
      "Case outcomes and prior alert dispositions with defined retention",
      "Jurisdiction-specific rules, typology indicators and review thresholds"
    ],
    "outcomes": [
      "Prioritized alerts with supporting transaction context",
      "Reasons and uncertainties behind an escalation recommendation",
      "Review records and feedback labels for performance monitoring"
    ],
    "steps": [
      "Confirm data permissions, case definitions and false-positive costs.",
      "Assess candidate signals and record traceable evidence for each alert.",
      "Route material alerts to an analyst, maintaining a human decision and audit trail."
    ],
    "limitations": [
      "An alert score does not establish fraud, money laundering or legal guilt.",
      "Both linked models remain research specifications; no real-time screening service is represented here."
    ],
    "modelSlugs": [
      "fraud-graph",
      "transaction-monitoring-explainer",
      "kyb-graph"
    ]
  },
  {
    "slug": "review-trade-documents",
    "category": "Banking, risk & compliance",
    "title": "Review trade-finance documents",
    "question": "Which inconsistencies could delay or block a trade?",
    "audience": "Trade operations, documentary credit specialists and compliance teams",
    "summary": "Scope a document-comparison workflow for letters of credit, bills of lading and certificates, with escalation of sanctions questions.",
    "inputs": [
      "Letters of credit, invoice, bill of lading and shipment certificates",
      "Governing credit terms, applicable documentary practice and required fields",
      "Current authorized screening data and goods classification details"
    ],
    "outcomes": [
      "A discrepancy register with source-document references",
      "A queue of sanctions, dual-use and completeness questions",
      "Human decisions for exceptions rather than an automatic legal approval"
    ],
    "steps": [
      "Normalize document fields while retaining the originals and provenance.",
      "Compare required documents against the stated credit terms and screening scope.",
      "Escalate discrepancies and potential sanctions matches to authorized reviewers."
    ],
    "limitations": [
      "OCR misses, document authenticity and sanctions false matches require trained human checks.",
      "The Trade Finance Doc AI model is a research specification, not an operational compliance clearance."
    ],
    "modelSlugs": [
      "trade-finance-doc-ai",
      "regulatory-change-summariser"
    ]
  },
  {
    "slug": "compare-deal-valuations",
    "category": "Investing & private markets",
    "title": "Compare transaction valuation approaches",
    "question": "How sensitive is deal value to the chosen valuation method?",
    "audience": "Corporate development, PE investors and valuation reviewers",
    "summary": "Frame liquidation, real-option and leveraged-buyout views as distinct valuation lenses instead of treating their outputs as interchangeable.",
    "inputs": [
      "Target cash flows, assets, liabilities and possible liquidation proceeds",
      "Transaction structure, capital costs, debt and exit assumptions",
      "Investment alternatives, optionality and discount rates"
    ],
    "outcomes": [
      "Method-by-method value ranges with explicit definitions",
      "A sensitivity table for assumptions and discount rates",
      "Reconciliation notes explaining why approaches disagree"
    ],
    "steps": [
      "Determine whether the case is a going concern, contingent option or downside recovery.",
      "Apply method-consistent cash flows, leverage and discount rates.",
      "Explain differences, tail risks and model limits before an investment committee review."
    ],
    "limitations": [
      "Liquidation values, real-option values and LBO-implied prices measure different economic questions.",
      "All linked valuation models are research specifications and should not be treated as independent appraisals."
    ],
    "modelSlugs": [
      "liquidation-valuation",
      "real-options-valuation",
      "lbo-model"
    ]
  },
  {
    "slug": "evaluate-merger-economics",
    "category": "Investing & private markets",
    "title": "Evaluate merger economics",
    "question": "Will an acquisition add value beyond an EPS accretion headline?",
    "audience": "M&A teams, CFOs and investment committees",
    "summary": "Connect purchase price, financing, synergies, share consideration and integration costs to post-deal value and dilution.",
    "inputs": [
      "Standalone projections, purchase price and transaction terms",
      "Stock versus debt consideration, interest costs, share counts and taxes",
      "Synergy timing, integration cost and purchase-accounting assumptions"
    ],
    "outcomes": [
      "Illustrative accretion/dilution and pro forma financial bridges",
      "Synergy break-even and consideration sensitivity",
      "Unresolved tax, accounting and execution risks for the deal memo"
    ],
    "steps": [
      "Reconcile acquirer and target financials on consistent dates and bases.",
      "Model financing, consideration, purchase accounting and integration effects.",
      "Compare EPS effects against value creation and downside integration cases."
    ],
    "limitations": [
      "EPS accretion is not proof of value creation or a substitute for full diligence.",
      "Purchase price allocation and tax treatment require qualified accounting advice."
    ],
    "modelSlugs": [
      "merger-model",
      "accretion-dilution",
      "purchase-price-allocation"
    ]
  },
  {
    "slug": "model-startup-dilution",
    "category": "Investing & private markets",
    "title": "Model startup ownership and dilution",
    "question": "Who owns what after a financing and exit waterfall?",
    "audience": "Founders, venture funds and company finance teams",
    "summary": "Explore how rounds, SAFEs, notes, option pools and liquidation preferences can change fully diluted ownership and proceeds.",
    "inputs": [
      "Existing security classes, option pool and cap-table records",
      "Financing terms, SAFE or convertible-note conversion conditions",
      "Liquidation preferences, participation and exit-value scenarios"
    ],
    "outcomes": [
      "Pre- and post-money ownership sensitivity",
      "Conversion and option-pool impact by stakeholder class",
      "Illustrative exit waterfall under explicit contract assumptions"
    ],
    "steps": [
      "Reconcile securities and all outstanding rights against signed documents.",
      "Apply conversion and issuance assumptions in the correct sequence.",
      "Compare ownership and payout results under multiple exit values."
    ],
    "limitations": [
      "Conversion and liquidation rights are contract-specific, not universally determined by a spreadsheet.",
      "These models are research specifications, not a legal cap-table system of record."
    ],
    "modelSlugs": [
      "cap-table-manager",
      "safe-note-conversion",
      "waterfall-distribution"
    ]
  },
  {
    "slug": "manage-portfolio-risk",
    "category": "Investing & private markets",
    "title": "Evaluate portfolio exposures and downside",
    "question": "Which positions and risk factors dominate portfolio loss?",
    "audience": "Asset allocators, risk managers and investment teams",
    "summary": "Review portfolio factor exposures, allocation constraints and hypothetical tail scenarios without confusing simulated outcomes with forecasts.",
    "inputs": [
      "Holdings, factor mappings, price histories and currencies",
      "Concentration, liquidity and rebalance constraints",
      "Scenario shocks, correlations and estimation windows"
    ],
    "outcomes": [
      "Concentration and factor-exposure summaries",
      "Drawdown and tail-scenario sensitivity comparisons",
      "A record of unstable inputs and unvalidated assumptions"
    ],
    "steps": [
      "Reconcile positions, market data dates and denominator conventions.",
      "Estimate exposures and generate defined historical or hypothetical shocks.",
      "Compare portfolio allocations, constraints and scenario sensitivity."
    ],
    "limitations": [
      "Backtests and simulations are hypothetical and do not imply attainable future returns.",
      "Changing correlations, nonlinear exposures and liquidity gaps can invalidate simplified stress results."
    ],
    "modelSlugs": [
      "risk-parity-allocator",
      "monte-carlo-simulation-service",
      "volatility-surface-service"
    ],
    "sources": [
      {
        "label": "SEC investor bulletin — How to evaluate performance claims",
        "url": "https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47"
      }
    ]
  },
  {
    "slug": "screen-alternative-signals",
    "category": "Investing & private markets",
    "title": "Research alternative-data trading signals",
    "question": "Does an apparent alpha signal survive realistic research controls?",
    "audience": "Quantitative researchers, PMs and model validators",
    "summary": "Scope a testable signal-research pipeline with point-in-time data controls, transaction costs and defensible out-of-sample evaluation.",
    "inputs": [
      "Licensed alternative-data fields with arrival and revision timestamps",
      "Target returns, tradable universe and event calendars",
      "Transaction costs, slippage estimates and holdout definitions"
    ],
    "outcomes": [
      "A reproducible signal research protocol",
      "Out-of-sample results after realistic costs and constraints, once evaluated",
      "Leakage, rights and stability exceptions for independent review"
    ],
    "steps": [
      "Verify data rights and what was knowable at each decision timestamp.",
      "Pre-register baselines, splits and costs before evaluating new signals.",
      "Assess stability over time and entities; document failure cases and uncertainty."
    ],
    "limitations": [
      "Backtests can suffer look-ahead bias, survivorship bias and overfitting.",
      "All linked signal models are research specifications; there is no measured alpha or live execution implied."
    ],
    "modelSlugs": [
      "alt-data-alpha-scanner",
      "breakout-signal-engine",
      "transformer-sentiment-alpha"
    ],
    "sources": [
      {
        "label": "SEC investor bulletin — Limits of backtested performance",
        "url": "https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47"
      }
    ]
  },
  {
    "slug": "prepare-investor-reports",
    "category": "Investing & private markets",
    "title": "Prepare board and LP reporting packs",
    "question": "Can every performance claim in a board or LP pack be traced?",
    "audience": "Fund controllers, investor relations and company finance leads",
    "summary": "Define a reviewable reporting process that ties financial narratives, fund performance figures and risk statements to their underlying sources.",
    "inputs": [
      "Reconciled accounting, portfolio and capital-account data",
      "Reporting period, metric definitions and performance calculation policy",
      "Board decisions, unresolved events and reviewer approvals"
    ],
    "outcomes": [
      "A draft board or LP narrative with references to source figures",
      "DPI, RVPI, TVPI and return definitions where applicable",
      "Exceptions and a review checklist before investor distribution"
    ],
    "steps": [
      "Freeze the reporting period and reconcile data and valuation versions.",
      "Generate a draft narrative from traceable metrics, distinguishing realized and unrealized values.",
      "Confirm calculation method and obtain authorized human review before release."
    ],
    "limitations": [
      "A generated draft is not an approved report, audited statement or verified performance record.",
      "Performance reporting rules and GIPS applicability require review; no compliance is claimed."
    ],
    "modelSlugs": [
      "board-lp-report-generator",
      "fund-performance-engine",
      "scenario-narrative-engine"
    ],
    "sources": [
      {
        "label": "CFA Institute — Global Investment Performance Standards",
        "url": "https://rpc.cfainstitute.org/gips-standards"
      }
    ]
  },
  {
    "slug": "monitor-digital-asset-risk",
    "category": "Investing & private markets",
    "title": "Monitor digital-asset and stablecoin risks",
    "question": "What could cause a stablecoin or DeFi exposure to lose value?",
    "audience": "Digital-asset risk teams, treasury committees and allocators",
    "summary": "Frame a monitored watchlist for peg deviations, collateral concentration, liquidity, smart-contract exposure and custody dependencies.",
    "inputs": [
      "Venue-specific prices, order-book depth and redemption mechanisms",
      "Token reserves, collateral and on-chain exposure data with provenance",
      "Custody, governance, bridge and protocol dependency inventory"
    ],
    "outcomes": [
      "Peg and liquidity stress scenarios with explicit thresholds",
      "Protocol dependency and counterparty concentration review",
      "Escalation criteria and evidence gaps for a risk committee"
    ],
    "steps": [
      "Map the asset, reserve claims, redemption terms and supported venues.",
      "Measure historical deviations and construct severe-but-plausible liquidity shocks.",
      "Escalate breaches and unsupported claims for verification before action."
    ],
    "limitations": [
      "A price feed or wallet score cannot prove solvency, custodial safety or reserve backing.",
      "All linked digital-asset models are research specifications; this page offers no monitoring service."
    ],
    "modelSlugs": [
      "stablecoin-depeg-monitor",
      "wallet-risk-scorer",
      "defi-protocol-risk-scorer"
    ]
  }
];
export function findUseCase(slug: string) {
  return USE_CASES.find((item) => item.slug === slug);
}
