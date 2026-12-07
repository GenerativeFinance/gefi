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
  }
];
export function findUseCase(slug: string) {
  return USE_CASES.find((item) => item.slug === slug);
}
