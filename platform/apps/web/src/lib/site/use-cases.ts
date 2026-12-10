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
  }
];
export function findUseCase(slug: string) {
  return USE_CASES.find((item) => item.slug === slug);
}
