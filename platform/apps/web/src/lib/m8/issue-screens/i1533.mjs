// #1533 Version-aware model guide beside results: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const CAT = [
    ["GF-M01", "Macro Nowcast", "macro-nowcast"],
    ["GF-M02", "Portfolio Optimiser", "portfolio-optimiser"],
    ["GF-M03", "Sentiment from Filings", "sentiment-from-filings"],
    ["GF-M04", "Yield-Curve Forecaster", "yield-curve-forecaster"],
    ["GF-M05", "Commodities Flow Nowcast", "commodities-flow-nowcast"],
    ["GF-M06", "Credit Oracle", "credit-oracle"],
    ["GF-M07", "Liquidity Stress Engine", "liquidity-stress-engine"],
    ["GF-M08", "Mortgage Default & Prepay", "mortgage-default-prepay"],
    ["GF-M09", "Vendor Risk AIOps", "vendor-risk-aiops"],
    ["GF-M10", "Fraud Graph", "fraud-graph"],
    ["GF-M11", "Transaction Monitoring Explainer", "transaction-monitoring-explainer"],
    ["GF-M12", "Claim Fraud Vision", "claim-fraud-vision"],
    ["GF-M13", "Trade Finance Doc AI", "trade-finance-doc-ai"],
    ["GF-M14", "Cross-Border Payment Router", "cross-border-payment-router"],
    ["GF-M15", "KYB Graph", "kyb-graph"],
    ["GF-M16", "Tax Residency Classifier", "tax-residency-classifier"],
    ["GF-M17", "Regulatory Change Summariser", "regulatory-change-summariser"],
    ["GF-M18", "ESG Materiality Scorer", "esg-materiality-scorer"],
    ["GF-M19", "Liquidation Valuation", "liquidation-valuation"],
    ["GF-M20", "Real Options Valuation", "real-options-valuation"],
    ["GF-M21", "Merger Model", "merger-model"],
    ["GF-M22", "Accretion / Dilution", "accretion-dilution"],
    ["GF-M23", "LBO Model", "lbo-model"],
    ["GF-M24", "MBO Model", "mbo-model"],
    ["GF-M25", "Spin-Off Model", "spin-off-model"],
    ["GF-M26", "Carve-Out Model", "carve-out-model"],
    ["GF-M27", "Recapitalization", "recapitalization-model"],
    ["GF-M28", "Purchase Price Allocation", "purchase-price-allocation"],
    ["GF-M29", "Growth Equity Model", "growth-equity-model"],
    ["GF-M30", "IPO Model", "ipo-model"],
    ["GF-M31", "Startup Financial Model", "startup-financial-model"],
    ["GF-M32", "VC Method Valuation", "vc-method-valuation"],
    ["GF-M33", "VC Portfolio Tracker", "vc-portfolio-tracker"],
    ["GF-M34", "Cap Table Manager", "cap-table-manager"],
    ["GF-M35", "Waterfall Distribution Engine", "waterfall-distribution"],
    ["GF-M36", "SAFE & Note Conversion", "safe-note-conversion"],
    ["GF-M37", "Follow-On Advisor", "follow-on-advisor"],
    ["GF-M38", "Startup Runway Tracker", "startup-runway-tracker"],
    ["GF-M39", "Fund Cash-Flow Modeler", "fund-cash-flow-modeler"],
    ["GF-M40", "Fund Performance Engine", "fund-performance-engine"],
    ["GF-M41", "Capital Budgeting Engine", "capital-budgeting-engine"],
    ["GF-M42", "Project Finance Modeler", "project-finance-modeler"],
    ["GF-M43", "Infrastructure Investment Modeler", "infrastructure-investment-modeler"],
    ["GF-M44", "Renewable Project Modeler", "renewable-project-modeler"],
    ["GF-M45", "RE Development Modeler", "re-development-modeler"],
    ["GF-M46", "RE Acquisition Underwriter", "re-acquisition-underwriter"],
    ["GF-M47", "Lease vs. Buy Analyzer", "lease-vs-buy-analyzer"],
    ["GF-M48", "Debt Schedule Engine", "debt-schedule-engine"],
    ["GF-M49", "Working Capital Forecaster", "working-capital-forecaster"],
    ["GF-M50", "Securitization Modeler", "securitization-modeler"],
    ["GF-M51", "Trend Following Engine", "trend-following-engine"],
    ["GF-M52", "Cross-Sectional Mean Reversion", "cross-sectional-mean-reversion"],
    ["GF-M53", "Breakout Signal Engine", "breakout-signal-engine"],
    ["GF-M54", "Reversal Detector", "reversal-detector"],
    ["GF-M55", "Global Macro Signal Engine", "global-macro-signal-engine"],
    ["GF-M56", "Carry Trade Optimizer", "carry-trade-optimizer"],
    ["GF-M57", "Statistical Arbitrage Engine", "statistical-arbitrage-engine"],
    ["GF-M58", "Pairs Trading Engine", "pairs-trading-engine"],
    ["GF-M59", "Convertible Arbitrage Modeler", "convertible-arbitrage-modeler"],
    ["GF-M60", "Fixed Income Arbitrage Engine", "fixed-income-arbitrage-engine"],
    ["GF-M61", "Merger Arbitrage Tracker", "merger-arbitrage-tracker"],
    ["GF-M62", "FX Triangular Arbitrage Scanner", "fx-triangular-arbitrage-scanner"],
    ["GF-M63", "Calendar Spread Optimizer", "calendar-spread-optimizer"],
    ["GF-M64", "Options Volatility Arbitrage Engine", "options-vol-arb-engine"],
    ["GF-M65", "Market Making Engine", "market-making-engine"],
    ["GF-M66", "HFT Signal Research Engine", "hft-signal-research-engine"],
    ["GF-M67", "Multifactor Ranking Engine", "multifactor-ranking-engine"],
    ["GF-M68", "Momentum Factor Screener", "momentum-factor-screener"],
    ["GF-M69", "Value & Low-Volatility Screener", "value-low-vol-screener"],
    ["GF-M70", "Risk Parity Allocator", "risk-parity-allocator"],
    ["GF-M71", "Gradient-Boosted Alpha Engine", "gradient-boosted-alpha-engine"],
    ["GF-M72", "Transformer Sentiment Alpha", "transformer-sentiment-alpha"],
    ["GF-M73", "RL Execution Agent", "rl-execution-agent"],
    ["GF-M74", "Alternative Data Alpha Scanner", "alt-data-alpha-scanner"],
    ["GF-M75", "Strategy Construction Engine", "strategy-construction-engine"],
    ["GF-M76", "GeFi Copilot", "gefi-copilot"],
    ["GF-M77", "IC & Credit Memo Generator", "ic-credit-memo-generator"],
    ["GF-M78", "Board & LP Report Generator", "board-lp-report-generator"],
    ["GF-M79", "Scenario Narrative Engine", "scenario-narrative-engine"],
    ["GF-M80", "Disclosure Drafter", "disclosure-drafter"],
    ["GF-M81", "CECL / IFRS 9 ECL Engine", "cecl-ifrs9-ecl-engine"],
    ["GF-M82", "IRRBB / ALM Modeler", "irrbb-alm-modeler"],
    ["GF-M83", "Deposit Behavior Model", "deposit-behavior-model"],
    ["GF-M84", "Basel RWA & Capital Calculator", "basel-rwa-capital-calculator"],
    ["GF-M85", "Wallet Risk Scorer", "wallet-risk-scorer"],
    ["GF-M86", "Stablecoin Depeg Monitor", "stablecoin-depeg-monitor"],
    ["GF-M87", "DeFi Protocol Risk Scorer", "defi-protocol-risk-scorer"],
    ["GF-M88", "Monte Carlo Simulation Service", "monte-carlo-simulation-service"],
    ["GF-M89", "Volatility Surface Service", "volatility-surface-service"],
    ["GF-M90", "LP Treasury & Cash Management", "lp-treasury-cash-management"],
    ["GF-M91", "Underwriting Pricing Engine", "underwriting-pricing-engine"],
    ["GF-M92", "Reserving Engine", "reserving-engine"],
  ],
  API = {
    "GF-M19": "liquidation-1_0_0",
    "GF-M20": "real-options-1_0_0",
    "GF-M25": "spin-off-1_0_0",
    "GF-M26": "carve-out-1_0_0",
    "GF-M27": "recapitalization-1_0_0",
    "GF-M31": "startup-1_0_0",
    "GF-M32": "vc-valuation-1_0_0",
    "GF-M38": "runway-1_0_0",
    "GF-M39": "fund-cash-model-1_0_0",
    "GF-M82": "irrbb-1_0_0",
  };
const ACT = { "GF-M06": "Read a sample", "GF-M38": "Address opens MDL-0007 (unconfirmed)" };
const path = (g, o) => {
  let c = 5400000,
    r = 180000,
    x = 400000;
  const a = [];
  for (let i = 0; i < 24; i++) {
    const n = r * 0.72 - x;
    c += n;
    a.push([n, c]);
    r *= 1 + g / 100;
    x *= 1 + o / 100;
  }
  return a;
};
const IN = {
  "A-01": ["5,400,000 USD, 31 Dec 2026", "Bank statement Nov 2026", "Used once, as the starting balance"],
  "A-02": ["180,000 USD a month", "Billing export Nov 2026", "Revenue in month 1"],
  "A-03": ["2% a month in RUN-2292; the baseline is 6%", "Downside fixture override", "Calculated as 0.02, compounding monthly"],
  "A-04": ["72% of revenue", "FY2026 management accounts", "Gross profit = revenue \u00d7 0.72"],
  "A-05": ["400,000 USD a month", "Budget v3", "Operating expenses in month 1"],
  "A-06": ["1% a month", "Hiring plan", "Calculated as 0.01, compounding monthly"],
};
const WH = { label: ["run"], unit: ["inp", "cash"], role: ["role"], avail: [] },
  JW = ["run", "", "inp", "inp", "run", "run", "", "", "", "", "", "", "role"];
const SEC = {
  use: [
    "What it is for",
    "A planning view of one entity\u2019s cash over 24 months.",
    [
      ["Leaves out", "New funding, taxes, collection delays"],
      ["Missing values", "A blank input stops the calculation; it is never read as zero"],
      ["Uncertainty", "None stated: the arithmetic is fixed"],
    ],
  ],
  cash: [
    "From net cash flow to closing cash",
    "cash(t) = cash(t\u22121) + revenue(t) \u00d7 gross margin \u2212 opex(t)",
    [
      ["Unit", "USD, whole dollars shown"],
      ["Time basis", "Month-end"],
      ["July 2028", "35,778"],
      ["August net flow", "\u2212294,441"],
      ["August close", "\u2212258,662"],
      ["Rounding", "The exact values add up. The rounded ones shown here give \u2212258,663"],
    ],
  ],
  run: [
    "From closing cash to runway",
    "Runway counts the full months before the first month-end strictly below zero. Zero itself does not end runway, and a later recovery does not change the count.",
    [
      ["First below zero", "Aug 2028"],
      ["Full months", "19, Jan 2027 to Jul 2028"],
      ["24+", "No shortfall inside the 24 months, not unlimited funding"],
    ],
  ],
  inp: ["Inputs and where they came from", "Each input opens its own value, source and use.", []],
  chk: [
    "What is checked",
    "C-01: opening cash plus the 24 net flows must equal closing cash, within USD 0.50. If it fails, results are withheld.",
    [
      ["Expected output", "24 month-end balances and a runway count"],
      ["If it fails", "Correct the marked input, then calculate again. The saved run is unchanged"],
    ],
  ],
};
const REC = {
  calc: [
    ["Record", "Cash-flow & runway, MDL-0007 v1.3"],
    ["Status", "Available to run"],
    ["Guide", "How the runway calculation works"],
    ["Evidence", "Worked example, checked against the formula"],
  ],
  samp: [
    ["Record", "Credit Oracle, GF-M06, sample EVAL-0440"],
    ["Status", "Sample available"],
    ["Guide", "Credit method article of 7 Dec 2026; not confirmed as its guide"],
    ["Evidence", "Fixed sample result; you cannot enter data"],
  ],
  spec: [
    ["Record", "Options Volatility Arbitrage Engine, GF-M64"],
    ["Status", "Research specification"],
    ["Guide", "None"],
    ["Evidence", "Registered experiment: failed. Two separate synthetic studies: passed. They are not combined"],
  ],
};
const J = [
  "Opens “From closing cash to runway”.",
  "Opens the model name and version on the result.",
  "Opens A-03: 3 means 3% a month and is calculated as 0.03.",
  "Opens A-01: the balance at 31 Dec 2026.",
  "Opens “From closing cash to runway”: zero does not end runway.",
  "Opens “From closing cash to runway”: no shortfall inside 24 months.",
  "Opens the comparison help: it lists the inputs that differ.",
  "Opens the comparison help: different horizons are not compared.",
  "Opens the export help: this run only, on your device.",
  "Opens the recovery help: the lost run is not replaced.",
  "Opens “Read a cash-flow calculation” at its heading. The link still works.",
  "Reference “runway-old” was not found. The default runway reference is shown and labelled as the default.",
  "This project is not among this session\u2019s current grants. No name is shown. Review workspace access.",
];
const CH = {
  label: [
    "The label “Runway” changes.",
    [
      ["Guide", "From closing cash to runway"],
      ["Examples", "Worked recovery example"],
      ["Search", "2 entries: runway, 24+"],
    ],
  ],
  unit: [
    "A unit or default changes.",
    [
      ["Guide", "Inputs and where they came from; closing cash"],
      ["Examples", "RUN-2292 worked figures"],
      ["Search", "3 entries: growth, opex, percent"],
    ],
  ],
  role: [
    "Who may calculate changes.",
    [
      ["Guide", "What to do when you are refused"],
      ["Examples", "Refusal path for a viewer"],
      ["Search", "1 entry: access"],
    ],
  ],
  avail: [
    "The calculator becomes unavailable.",
    [
      ["Guide", "Try it link on every section"],
      ["Examples", "All runnable examples"],
      ["Search", "4 entries that offer “Available to run”"],
    ],
  ],
};
const START = () => ({
  g: null,
  op: "",
  sec: "run",
  inp: "A-03",
  tz: "0",
  gr: "3",
  gv: "own",
  cmp: "2291",
  cl: "",
  v5: false,
  v2: false,
  rec: "calc",
  cq: "",
  cf: "all",
  cn: 8,
  jq: "0",
  jm: "",
  jf: {},
  jt: {},
  jd: {},
  ck: "",
  c1: false,
  c2: false,
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;

    const base = this.base();

    const set = (o) => this.setState(o),
      foc = (id) =>
        setTimeout(() => {
          const e = this.root && this.root.querySelector('[id="' + id + '"]');
          if (e) e.focus();
        }, 80);
    const act = (t, o) => set(Object.assign({ log: [...(s.log || []), { t }] }, o || {}));
    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });

    const V2 = s.v2 && s.tab === "primary",
      gw = V2 ? 1 : 2,
      RB = path(gw, 1),
      xi = RB.findIndex((x) => x[1] < 0),
      rnI = V2 ? "RUN-1207 (demo)" : "RUN-2292",
      gt = s.gr.trim(),
      grOk = /^-?\d{1,3}(\.\d+)?%?$/.test(gt),
      wait = !!s.ck && !(s.c1 && s.c2),
      held = (k) => wait && WH[s.ck].includes(k),
      cur = s.gv === "cur" && s.v5 && !V2;
    const open = (sec, id, gv) => () => {
      act("Opened the " + (gv === "cur" ? "current guide, which does not match " : "guide from ") + rnI + ".", {
        g: true,
        gv: gv || "own",
        inp: id === "xm1533" || id === "xn1533" ? "A-06" : s.inp,
        op: id,
        sec,
        cl: "",
      });
      foc(s.v2 ? "g1533" : "gs1533");
    };
    const close = () => {
      act("Closed the guide. Draft, comparison and place were kept.", {
        g: null,
        cl: "Guide closed. Draft unchanged: growth " + (gt ? gt.replace("%", "") + "%" : "left blank") + ".",
      });
      foc(s.op || "xr1533");
    };
    const M0 = CAT.filter((c) => c.join(" ").toLowerCase().includes(s.cq.trim().toLowerCase())),
      L = CAT.filter(
        (c) =>
          (s.cf === "all" || (s.cf === "api") === !!API[c[0]]) &&
          (!s.cq.trim() || c.join(" ").toLowerCase().includes(s.cq.trim().toLowerCase())),
      ),
      S0 = SEC[s.sec],
      nar = !!base.narrow || !!s.rn,
      I = cur && s.inp === "A-06" ? ["1.5% a month", "Default raised in v5 (demo)", "Calculated as 0.015, compounding monthly"] : IN[s.inp],
      S = held(s.sec)
        ? [S0[0], "Withheld. Something this section describes has changed, and its two checks have not both been rerun.", []]
        : cur && s.sec === "cash"
          ? [
              S0[0],
              S0[1],
              [
                ["Unit", "USD, whole dollars shown"],
                ["Time basis", "Month-end"],
                ["Your result", "Not explained here; it used v4"],
              ],
            ]
          : cur && s.sec === "run"
            ? [
                S0[0],
                S0[1],
                [
                  ["Example on v5", "17 full months; first below zero in Jun 2028"],
                  ["Your result", "Not explained here; it used v4"],
                ],
              ]
            : S0;
    const nd = Object.keys(s.jd).length,
      sc = (o) => (nd ? Object.keys(o).length + " of " + nd + " tried" : "Unavailable (none tried)"),
      C = CH[s.ck];
    const out = Object.assign(
      base,
      {
        hdP: !["denied", "loading"].includes(s.tab),
        rootRef: this.rootRef,
        reset: () => set(START()),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        kG: s.tab === "loading" ? "Checking" : s.v2 ? "Missing" : s.v5 ? "Older, matches" : "Matches",
        kGs: s.tab === "loading" ? "for MDL-0007 v1.3" : s.v2 ? "no guide for v1.2" : "MDL-0007 v1.3, on ASM-0007 v4",
        exR: open("run", "xr1533"),
        exC: open("cash", "xc1533"),
        exK: open("chk", "xk1533"),
        rnI,
        rnS: V2 ? "invented for this demo; MDL-0007 v1.2, 1% growth" : "demo fixture; downside, 2% growth",
        rnM: lab(xi),
        rnC: usd(RB[xi][1]),
        rnN: xi,
        exM: open("inp", "xm1533"),
        exN: open("inp", "xn1533", "cur"),
        rows: [xi - 2, xi - 1, xi, xi + 1, 23].map((i) => ({ m: lab(i), n: usd(RB[i][0]), c: usd(RB[i][1]) })),
        gr: s.gr,
        setGr: (e) => set({ gr: e.target.value, cl: "" }),
        grE: grOk ? "" : "Enter a growth rate such as 3. What you typed is kept.",
        drO: grOk,
        cmpv: s.cmp,
        setCmp: (e) => set({ cmp: e.target.value, cl: "" }),
        drT:
          parseFloat(gt) === gw
            ? "Your draft matches this run."
            : "Draft differs from this run. It is not calculated, and opening help does not change it.",
        resDis: s.g && nar ? "none" : "flex",
        gO: !!s.g,
        gC: close,
        gB: nar ? "Back to result" : "Close guide",
        gKey: (e) => {
          if (e.key === "Escape") close();
        },
        gT: s.v2 ? "Guide missing" : cur ? "Current guide: does not match this result" : "Model guide",
        gNo: s.v2,
        gYes: !s.v2,
        gA: cur
          ? "for ASM-0007 v5 (demo); does not match this result"
          : s.v5
            ? "matches your result; archived, read-only"
            : "matches your result",
        clM: s.cl,
        secs: [
          ["use", "Use"],
          ["inp", "Inputs"],
          ["cash", "Closing cash"],
          ["run", "Runway"],
          ["chk", "Checks"],
        ].map(([k, t]) => ch(s.sec === k, t, () => set({ sec: k }))),
        sT: S[0],
        sP: S[1],
        sD: S[2].map(([k, v]) => ({ k, v })),
        sIn: s.sec === "inp" && !held("inp"),
        sRun: s.sec === "run" && !held("run"),
        inp: s.inp,
        setInp: (e) => set({ inp: e.target.value }),
        inD: [
          ["Value", I[0]],
          ["Source", I[1]],
          ["How it is used", I[2]],
        ].map(([k, v]) => ({ k, v })),
        tz: s.tz,
        setTz: (e) => set({ tz: e.target.value }),
        tzT: {
          0: "Runway continues. Zero is not below zero.",
          "-1": "Runway stops before this month.",
          rec: "Runway is 0 months. The recovery does not change it. (Opening cash 100,000, growth 20%.)",
        }[s.tz],
        v5: s.v5 && !V2,
        v5T: s.v5 ? "yes" : "no",
        v5P: s.v5 ? "true" : "false",
        v5F: () => act("Changed the default in this demo.", { v5: !s.v5, gv: "own", op: "xr1533" }),
        v2T: s.v2 ? "yes" : "no",
        v2P: s.v2 ? "true" : "false",
        v2F: () => {
          act(s.v2 ? "Back to RUN-2292." : "Opened RUN-1207, a result from MDL-0007 v1.2.", {
            v2: !s.v2,
            g: !s.v2 ? true : null,
            op: "xr1533",
            cl: "",
          });
          if (!s.v2) foc("g1533");
        },
        recs: [
          ["calc", "Calculator"],
          ["samp", "Sample"],
          ["spec", "Research specification"],
        ].map(([k, t]) => ch(s.rec === k, t, () => set({ rec: k }))),
        recD: REC[s.rec].map(([k, v]) => ({
          k,
          v: k === "Status" && s.rec === "calc" && wait && s.ck === "avail" ? "Temporarily unavailable" : v,
        })),
        recRun: s.rec === "calc" && !(wait && s.ck === "avail"),
        recNo: s.rec !== "calc" || (wait && s.ck === "avail"),
        recW:
          s.rec === "calc"
            ? "The run link is withheld while the calculator is unavailable."
            : "Not runnable. There is no run button because nothing here can calculate.",
        cq: s.cq,
        setCq: (e) => set({ cq: e.target.value, cn: 8 }),
        cf: s.cf,
        setCf: (e) => set({ cf: e.target.value, cn: 8 }),
        cN: L.length
          ? "Showing " +
            Math.min(s.cn, L.length) +
            " of " +
            L.length +
            ". Guides, owners and review dates are not recorded in the catalogue."
          : M0.length
            ? M0.length + (M0.length === 1 ? " match is" : " matches are") + " hidden by the Show filter."
            : "No model matches “" + s.cq.trim() + "”.",
        cr: L.slice(0, s.cn).map((c) => ({
          a: c[0] + " " + c[1],
          b: c[2],
          c: API[c[0]] || "Unknown",
          d: ACT[c[0]] || "Read the specification",
          e: "Unknown",
          f: "Unassigned",
          g: "Unknown",
        })),
        m38: L.length === 1 && L[0][0] === "GF-M38",
        cMore: L.length > s.cn,
        more: () => {
          set({ cn: s.cn + 8 });
          if (s.cn + 8 >= L.length) foc("cn1533");
        },
        jq: s.jq,
        setJq: (e) => set({ jq: e.target.value, jm: "" }),
        jGo: () => {
          act("Tried question " + (Number(s.jq) + 1) + " of 13.", { jm: "1", jd: Object.assign({}, s.jd, { [s.jq]: 1 }) });
          foc("jm1533");
        },
        jMsg: s.jm ? (JW[s.jq] && held(JW[s.jq]) ? "This help is withheld until both checks are rerun." : J[s.jq]) : "",
        jF: () => act("Marked: right guide found.", { jf: Object.assign({}, s.jf, { [s.jq]: 1 }) }),
        jT: () => act("Marked: task completed.", { jt: Object.assign({}, s.jt, { [s.jq]: 1 }) }),
        jFs: sc(s.jf),
        jTs: sc(s.jt),
        chs: [
          ["label", "A label"],
          ["unit", "A unit or default"],
          ["role", "A role rule"],
          ["avail", "Availability"],
        ].map(([k, t]) =>
          ch(s.ck === k, t, () => {
            act("Staged a change: " + t.toLowerCase() + ".", { ck: k, c1: false, c2: false });
            foc("ch1533");
          }),
        ),
        chO: !!C,
        chT: C
          ? C[0] +
            (wait
              ? " The affected help is withheld until both checks are rerun."
              : " Both checks were rerun, so the help is shown again in this demo.")
          : "",
        chD: C ? C[1].map(([k, v]) => ({ k, v })) : [],
        c1: s.c1 ? "yes" : "no",
        c1p: s.c1 ? "true" : "false",
        c1f: () => set({ c1: !s.c1 }),
        c2: s.c2 ? "yes" : "no",
        c2p: s.c2 ? "true" : "false",
        c2f: () => set({ c2: !s.c2 }),
        chS: s.c1 && s.c2 ? "Ready for a reviewer\u2019s decision (simulated). Not released." : "Withheld.",
        nxT: "“From closing cash to runway” is open for RUN-2292. Your draft growth of 3% and the comparison with RUN-2291 are unchanged. This is a fixture; a mockup cannot prove that help opened in the app.",
        back: {
          next: this.back({ g: true, sec: "run", op: "xr1533" }, "gs1533"),
          emp: this.back({ cq: "GF-M38" }, "cq1533"),
          res: this.back({}, "xr1533"),
          stale: this.back({ v5: true }, "v51533"),
          rec: this.back({ jq: "11", jm: "1", jd: { 11: 1 } }, "jm1533"),
        },
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      if (typeof out[k] === "string") out.inv[k] = out[k] && out[k] !== "false" ? "true" : "false";
    });
    return out;
  }
}
