/** Published editorial guides about interpreting financial outputs.
 * These articles are educational; publishing them does not enable a model or certify its evidence.
 * Every route is generated from this list, so catalogue cards and metadata stay aligned.
 */
export type ResourceGuide = {
  slug: string;
  title: string;
  kind: "Guide" | "Method" | "Checklist";
  minutes: number;
  description: string;
  appliesTo: string;
  audience: string;
  sections: { heading: string; paragraphs?: string[]; bullets?: string[]; example?: string }[];
  sources: { name: string; url: string }[];
  related: { label: string; href: string }[];
};

export const RESOURCE_GUIDES: readonly ResourceGuide[] = [
  {
    "slug": "calculated-forecast-generated",
    "title": "Calculated, forecast or generated?",
    "kind": "Guide",
    "minutes": 7,
    "description": "Learn which claims a deterministic calculation, a statistical forecast and a generated scenario can actually support.",
    "appliesTo": "Cross-model reading guide · MDL-0007 v1.3 is the worked example",
    "audience": "Analysts, founders and model reviewers",
    "sections": [
      {
        "heading": "Three different questions",
        "paragraphs": [
          "A calculated result answers: what does this formula return for these exact inputs? Given an unchanged implementation and inputs, a deterministic calculation repeats. Its arithmetic may be correct while the assumptions are wrong.",
          "A forecast estimates an unknown future observation using a fitted statistical or machine-learning process. To call it a useful forecast, state the target, forecast origin, horizon, training cutoff, benchmark, evaluation population and observed out-of-sample error.",
          "A generated scenario is one possible path under a stated process or set of assumptions. Simulating many paths does not, by itself, show that their distribution matches the real world."
        ],
        "bullets": [
          "Calculated: show the equation, units, input provenance and reconciliation checks.",
          "Forecast: show historical holdouts, point-error metrics, calibration where relevant, and drift monitoring.",
          "Generated: show conditioning assumptions, sampling distribution, seeds, constraints and whether any real-world validation exists."
        ]
      },
      {
        "heading": "What an uncertainty band means",
        "paragraphs": [
          "A high/low range obtained by manually changing revenue growth is a sensitivity range, not a statistical prediction interval. A fan of random paths is only the distribution implied by its chosen generator. A 90% prediction interval describes a coverage target for specified future outcomes, conditional on the model and evaluation protocol; empirical coverage has to be checked on unseen observations.",
          "Do not turn a plotted range into a claimed confidence level without specifying the estimand, sample, method, forecast horizon and the evidence supporting coverage."
        ]
      },
      {
        "heading": "Worked example: identical model, different assumptions",
        "paragraphs": [
          "In GeFi's fictional Atlas 24-month cash example, monthly revenue growth is 6% for the baseline and 2% for a downside scenario. Opening cash, initial revenue, gross margin, operating expenses and expense growth stay fixed. The December 2028 closing-cash figures are $1,196,313 and −$1,446,713 respectively, a downside-minus-baseline difference of −$2,643,026.",
          "Both figures are deterministic consequences of chosen assumptions. Neither tells you how likely the scenario is. The baseline's 24+ month runway is capped by the study horizon; it is not an infinite-runway assertion."
        ],
        "example": "Atlas example · fictional · MDL-0007 v1.3\nBaseline revenue growth: 6%/month → cash, Dec 2028: +$1,196,313\nDownside revenue growth: 2%/month → cash, Dec 2028: −$1,446,713\nDifference = downside − baseline = −$2,643,026\nProbability of downside: not estimated"
      },
      {
        "heading": "A five-field reading checklist",
        "bullets": [
          "Output type: calculated, forecast, generated scenario or explanatory text.",
          "Scope: exact model/version, dataset vintage, as-of time and reporting horizon.",
          "Units: currency, period, percentage convention and per-unit denominator.",
          "Evidence: arithmetic checks versus out-of-sample predictive tests versus evidence for calibrated uncertainty.",
          "Limits: missing cash flows, censored outcomes, unavailable rights and any unvalidated assumptions."
        ],
        "paragraphs": [
          "A model labelled Research specification is not a usable forecasting service. This page explains general methods; it does not validate or activate any GeFi model."
        ]
      }
    ],
    "sources": [
      {
        "name": "Forecasting: Principles and Practice, 3rd ed. — Hyndman & Athanasopoulos",
        "url": "https://otexts.com/fpp3/"
      },
      {
        "name": "NIST AI Risk Management Framework",
        "url": "https://www.nist.gov/itl/ai-risk-management-framework"
      }
    ],
    "related": [
      {
        "label": "See the Atlas cash-flow example",
        "href": "/explore/models/cash-flow-runway"
      },
      {
        "label": "Read the runway calculation",
        "href": "/resources/methods/runway-calculation"
      }
    ]
  },
  {
    "slug": "scenario-comparisons",
    "title": "Reading a financial scenario comparison",
    "kind": "Guide",
    "minutes": 6,
    "description": "Read baseline, downside and upside deltas without confusing a what-if case with a prediction.",
    "appliesTo": "Cash-flow & runway · MDL-0007 v1.3 · fictional Atlas example",
    "audience": "Finance teams and reviewers",
    "sections": [
      {
        "heading": "Start with an apples-to-apples comparison",
        "paragraphs": [
          "Choose one baseline and record the model version, time range, starting cash, reporting currency and all assumptions. Recompute the alternative with the same setup. If the goal is to isolate revenue-growth sensitivity, alter only revenue growth; multi-factor scenarios are useful for stress tests but cannot attribute a difference to one factor alone.",
          "The public Atlas example runs from January 2027 to December 2028. The 6% monthly growth baseline, 2% downside and 8% upside use the same other five inputs."
        ]
      },
      {
        "heading": "Read the difference column literally",
        "paragraphs": [
          "A difference is scenario value minus baseline value at the same reporting date. A negative difference is not necessarily a cash loss that has occurred; it is a difference between calculated counterfactual balances.",
          "At December 2028, the downside is −$1,446,713 and the baseline is +$1,196,313. Their difference is −$2,643,026. These are fictional monthly-model outputs, not observed financial statements."
        ],
        "example": "Dec 2028 cash (USD)\nBaseline (6% monthly growth): +1,196,313\nDownside (2% monthly growth): −1,446,713\nDownside − baseline: −2,643,026\nUpside (8% monthly growth): +3,263,327"
      },
      {
        "heading": "Read runway and thresholds separately",
        "paragraphs": [
          "The 2% downside's July 2028 cash is still positive at $35,778; the August 2028 amount is negative at −$258,662. The public example reports 19 months of nonnegative closing cash. The 6% baseline stays positive for the available 24 months and is labelled 24+, not a measured crossing beyond December 2028.",
          "A threshold crossing under monthly aggregation does not tell you the day liquidity is exhausted. Real liquidity management also needs intra-month receipts, contractual payments, borrowing availability and currency restrictions."
        ]
      },
      {
        "heading": "What the three lines do not prove",
        "bullets": [
          "No probability is attached to downside, baseline or upside.",
          "No forecast interval, empirical hit rate or model-calibration claim follows from the comparison.",
          "Changing multiple assumptions at once creates an interaction-heavy joint scenario; document all changes rather than attributing the delta to one.",
          "A chart can be consistent with its formula even if invoices, tax, financing or seasonality are missing."
        ],
        "paragraphs": [
          "For a funding decision, reconcile assumptions to source records and add a separate liquidity schedule. This educational page does not imply any trade, credit or financing recommendation."
        ]
      }
    ],
    "sources": [
      {
        "name": "Forecasting: Principles and Practice — judgmental forecasting and scenarios",
        "url": "https://otexts.com/fpp3/"
      },
      {
        "name": "BCBS 239 — risk-data aggregation and reporting principles",
        "url": "https://www.bis.org/publ/bcbs239.htm"
      }
    ],
    "related": [
      {
        "label": "Open the three-scenario example",
        "href": "/explore/models/cash-flow-runway#ex"
      },
      {
        "label": "Choose defensible runway inputs",
        "href": "/resources/guides/runway-assumptions"
      }
    ]
  },
  {
    "slug": "runway-assumptions",
    "title": "Choosing sensible runway assumptions",
    "kind": "Method",
    "minutes": 8,
    "description": "Trace the runway model's six inputs to source records, align their timing and challenge the most sensitive assumptions.",
    "appliesTo": "Cash-flow & runway · MDL-0007 v1.3 · browser calculation only",
    "audience": "Founders, FP&A analysts and reviewers",
    "sections": [
      {
        "heading": "Six inputs and where to get them",
        "paragraphs": [
          "The current GeFi runway example is a simplified deterministic, USD-per-month cash calculation with a 24-month horizon. Use consistent effective dates and record a source, owner and assumption date for every value."
        ],
        "bullets": [
          "Opening cash (USD): reconcile unrestricted cash to bank balances at the date immediately before the first modelled month. Exclude restricted cash unless separately explained.",
          "Revenue, first month (USD): reconcile starting sales or cash receipts to a current ledger, signed contracts and collection history; note that revenue recognition is not necessarily cash collection.",
          "Monthly revenue growth (%): support the rate with a documented cohort, pipeline or sensitivity assumption; treat an extrapolated growth assumption as a scenario, not a validated forecast.",
          "Gross margin (%): use a consistent direct-cost and revenue basis; check whether cash cost timing differs from accounting gross profit.",
          "Operating expenses, first month (USD): reconcile payroll, rent, cloud and other recurring outflows to a current budget and payment schedule.",
          "Opex growth (% per month): tie escalators to contracts, hiring plans and price assumptions; separate exceptional one-offs."
        ]
      },
      {
        "heading": "Check percentage and time conventions",
        "paragraphs": [
          "The input 6 means 6% growth per month, which the model applies as 0.06, not 6.00. Compounding matters: a constant 6% monthly increase corresponds to roughly 101% over 12 compounded months; 2% monthly corresponds to about 27%. A 1% monthly opex increase compounds to roughly 13% over 12 months.",
          "Keep revenue and cost periods aligned. Do not mix quarterly revenue, monthly opex and annual margin percentages without deliberate conversion."
        ]
      },
      {
        "heading": "Reproduce the first month before trusting month 24",
        "paragraphs": [
          "The fictional Atlas baseline begins with $5,400,000 cash, $180,000 revenue, 72% gross margin and $400,000 expenses. January net flow is $180,000 × 0.72 − $400,000 = −$270,400; closing cash is $5,129,600. Reconcile this row first, then check how each following closing balance feeds the next opening balance."
        ],
        "example": "Fictional Atlas · Jan 2027 · USD\nRevenue = 180,000\nGross profit proxy = 180,000 × 72% = 129,600\nOperating expenses = 400,000\nNet cash flow proxy = 129,600 − 400,000 = −270,400\nClosing cash = 5,400,000 − 270,400 = 5,129,600"
      },
      {
        "heading": "Challenge omitted cash-flow mechanics",
        "paragraphs": [
          "Accounting gross profit is not always cash received, and this demo does not model receivable/payable days, working capital, taxes, capital expenditure, debt service, fundraising, seasonal collections or intra-month liquidity. These missing flows may dominate a real company's actual runway.",
          "Use the browser result to study how the simplified formula responds to inputs. For financial planning, build a separate actual-cash bridge, document missing flows, and obtain independent review of sources and assumptions."
        ]
      }
    ],
    "sources": [
      {
        "name": "BCBS 239 — data governance, completeness and accuracy principles",
        "url": "https://www.bis.org/publ/bcbs239.htm"
      }
    ],
    "related": [
      {
        "label": "Try the six-input runway example",
        "href": "/explore/models/cash-flow-runway#try"
      },
      {
        "label": "Read the formula and limitations",
        "href": "/resources/methods/runway-calculation"
      }
    ]
  },
  {
    "slug": "out-of-time-validation",
    "title": "How to evaluate a financial forecast out of time",
    "kind": "Method",
    "minutes": 9,
    "description": "A reproducible evaluation template for forecasts, classification and risk estimates, without look-ahead leakage.",
    "appliesTo": "Cross-model research method · not a completed GeFi evaluation",
    "audience": "Quant researchers, validators and model owners",
    "sections": [
      {
        "heading": "Define the forecast before selecting a metric",
        "paragraphs": [
          "Write down the target, observation unit, horizon, event/measurement date and decision time. For a 12-month default-probability model, distinguish the date the probability is issued from the following 12-month outcome window. For a cash forecast, specify the point in time when each predicted balance would have been known.",
          "Freeze the eligible population, censoring/missing-outcome policy, model family and permitted training data before viewing the holdout results."
        ]
      },
      {
        "heading": "Build a point-in-time evaluation",
        "paragraphs": [
          "Split chronologically: train on information available by a historical cutoff, tune on later validation origins and reserve still-later test origins for the final report. Apply feature publication lags, historical data vintages and any gap needed to avoid overlap between training labels and held-out outcomes.",
          "Use rolling-origin or expanding-window evaluations when retraining reflects the actual deployment plan. Data from a future reporting revision cannot be retroactively injected into a past forecast."
        ]
      },
      {
        "heading": "Compare against meaningful baselines",
        "bullets": [
          "Regression/forecast: compare MAE, RMSE, bias and interval coverage at the same origins and horizons; a seasonal-naive forecast may be a useful baseline.",
          "Classification/default risk: compare discrimination (such as ROC AUC), probability calibration (reliability and Brier score), class-specific error and subgroup stability.",
          "Trading/portfolio: account for costs, slippage, executable timing, turnover and exposure constraints; an attractive paper-return chart is not a validated strategy.",
          "Report sample size, uncertainty, missing data, selection criteria and changes across periods; consider performance degradation under stress."
        ]
      },
      {
        "heading": "Separate design from demonstrated evidence",
        "paragraphs": [
          "For illustration only, imagine 100 historical forecasts with nominal 90% prediction intervals; if 84 intervals cover their observations, observed sample coverage is 84/100. Whether the departure from 90% is meaningful needs a statistical uncertainty assessment and a dependence-aware study; this example is not a result from a GeFi model.",
          "Record exact code/data hashes, random seeds, model version, split boundaries, metrics and any post-hoc changes. Results should be labelled not_run, inconclusive or failed when evidence does not support a pass."
        ]
      },
      {
        "heading": "Limits and governance",
        "paragraphs": [
          "An out-of-time test is necessary for many predictive claims but is not sufficient for fair-lending compliance, data rights, production monitoring or regulator acceptance. Some distributions shift materially after the holdout; continue monitoring after deployment and keep human approval separate from a green automated check."
        ]
      }
    ],
    "sources": [
      {
        "name": "scikit-learn — TimeSeriesSplit documentation",
        "url": "https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html"
      },
      {
        "name": "Forecasting: Principles and Practice — evaluation methods",
        "url": "https://otexts.com/fpp3/"
      },
      {
        "name": "NIST AI Risk Management Framework",
        "url": "https://www.nist.gov/itl/ai-risk-management-framework"
      }
    ],
    "related": [
      {
        "label": "Browse model availability and specifications",
        "href": "/explore/models"
      },
      {
        "label": "Read evidence and proof scope",
        "href": "/learn?doc=evidence#learning-reference-heading"
      }
    ]
  },
  {
    "slug": "result-evidence-checklist",
    "title": "A practical evidence checklist for model results",
    "kind": "Checklist",
    "minutes": 7,
    "description": "Decide what a result, hash, accuracy study or review actually proves before citing it in a financial decision.",
    "appliesTo": "Cross-model transparency and release-readiness · educational checklist",
    "audience": "Analysts, audit teams, model-risk reviewers and data owners",
    "sections": [
      {
        "heading": "Start from a concrete claim",
        "paragraphs": [
          "Do not ask whether a result is simply 'verified'. Ask which statement is supported: arithmetic matches a formula; a particular file has unchanged bytes; a forecast met a specific holdout criterion; the dataset is currently permitted; a secure aggregation control ran; or a named reviewer authorized a specific result. These are separate propositions.",
          "A SHA-256 match demonstrates a byte-level integrity relationship to the supplied reference, not that the formula was financially appropriate or that data rights are current. A successful model-fit metric does not imply the training data may be reused."
        ]
      },
      {
        "heading": "Minimum reproducibility packet",
        "bullets": [
          "Identity: model name/version, code revision, output type and intended decision/use.",
          "Inputs: schema, currency, units, source/vintage, as-of timestamp, permitted purpose and authorized handling scope.",
          "Run: unique execution identifier where available, input/output digests, parameters, environment and deterministic seed if applicable.",
          "Testing: explicit numerical invariants, separate predictive evaluation design, actual pass/fail status and uncertainty.",
          "Oversight: named reviewer role, review date, outstanding findings, release status and rollback limitations."
        ]
      },
      {
        "heading": "Label unsupported claims honestly",
        "paragraphs": [
          "When a service is not integrated, an experiment has not run, permissions are unknown or results are synthetic, publish those facts plainly. No client-provided verified=true property, a screenshot, a green dashboard or a draft approval can substitute for current authorized evidence.",
          "Do not promote a proof of one fixed workload to blanket verification of an unrelated financial model. Distinguish encryption in transit, data localization, aggregation, differential privacy, and cryptographic proof; none is implied by the others."
        ]
      },
      {
        "heading": "Worked interpretation",
        "paragraphs": [
          "Example: two reviewers recompute the January cash closing value of $5,129,600 from the fictional Atlas inputs. That supports an arithmetic-reconciliation claim for the stated assumptions. It does not establish that the opening cash was observed in a real bank account, that the scenario is likely, that data transfer is authorized, or that any financing action has been approved."
        ],
        "example": "Claim: January closing cash equals opening cash plus net flow\nEvidence: 5,400,000 + (129,600 − 400,000) = 5,129,600\nScope: fictional Atlas example, deterministic MDL-0007 v1.3\nNot established: real-world source accuracy, forecast coverage, permission, release approval"
      },
      {
        "heading": "Use explicit decisions",
        "paragraphs": [
          "Before sending a result to a committee or counterparty, attach evidence for the exact claim and enumerate unresolved risks. If required permissions, tested coverage or independent sign-off are absent, mark those checks missing rather than treating an attractive visualization as authority."
        ]
      }
    ],
    "sources": [
      {
        "name": "NIST AI Risk Management Framework — governance and measurement",
        "url": "https://www.nist.gov/itl/ai-risk-management-framework"
      },
      {
        "name": "BCBS 239 — principles for risk data and reports",
        "url": "https://www.bis.org/publ/bcbs239.htm"
      }
    ],
    "related": [
      {
        "label": "Inspect GeFi evidence documentation",
        "href": "/learn?doc=evidence#learning-reference-heading"
      },
      {
        "label": "Inspect public privacy scope",
        "href": "/privacy"
      }
    ]
  }
];

export function findResourceGuide(slug: string) {
  return RESOURCE_GUIDES.find((guide) => guide.slug === slug);
}

export function searchResourceGuides(query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return RESOURCE_GUIDES.filter((guide) => {
    const text = [guide.title, guide.kind, guide.description, guide.appliesTo, guide.audience,
      ...guide.sections.flatMap((section) => [section.heading, ...(section.paragraphs ?? []), ...(section.bullets ?? [])])].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
