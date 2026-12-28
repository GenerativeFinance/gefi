// #1542 Versioned model builder with reconciliation checks: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const RE = (n, d) => {
  const q = Math.floor(n / d),
    r = n - q * d;
  return q + (2 * r > d || (2 * r === d && q % 2 !== 0) ? 1 : 0);
};
const F0 = { fee: "2,000", eq: "10,000", cx: "10,000", min: "0", int: "10", tax: "25", bs: "average", cur: "USD" },
  F1 = Object.assign({}, F0, { cx: "12,000" });
const FN = {
    fee: "transaction fees",
    eq: "new equity",
    cx: "new equipment",
    min: "minimum cash",
    int: "interest rate",
    tax: "tax rate",
    bs: "interest basis",
    cur: "cost of sales currency",
  },
  PN = { RL: "R. Lindqvist", AO: "A. Okafor", MH: "M. Haddad", JP: "J. Park" };
const PT = {
    RL: "can edit and save, but not review.",
    AO: "can edit and save, but not review.",
    MH: "can review, but not edit or save.",
    JP: "can read, but not edit, save or review.",
  },
  WR = ["RL", "AO"];
const NUM = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/,
  NEG = /^[-\u2212]/;
const rdI = (t) => {
  t = t.trim();
  if (!NUM.test(t) || t.includes(".")) return null;
  const v = Number(t.replace(/,/g, ""));
  return v <= 1e9 ? v : null;
};
const rdP = (t, hi) => {
  t = t.trim();
  if (!NUM.test(t) || /\.\d{3}/.test(t)) return null;
  const v = Math.round(Number(t.replace(/,/g, "")) * 100);
  return v <= hi * 100 ? v : null;
};
const eI = (t) => {
  t = t.trim();
  return rdI(t) !== null
    ? ""
    : NEG.test(t)
      ? "enter zero or more."
      : !NUM.test(t)
        ? "enter a whole number of dollars, such as 2,000."
        : t.includes(".")
          ? "use whole dollars, with no cents."
          : "enter 1,000,000,000 or less.";
};
const eP = (t, hi, eg) => {
  t = t.trim();
  return rdP(t, hi) !== null
    ? ""
    : NEG.test(t)
      ? "enter zero or more."
      : !NUM.test(t)
        ? "enter a number, such as " + eg + "."
        : /\.\d{3}/.test(t)
          ? "use at most two decimal places."
          : "enter " + usd(hi) + " or less.";
};
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const chkF = (f) => {
  const e = {};
  ["fee", "eq", "cx", "min", "int", "tax"].forEach((k) => {
    const x = k === "int" ? eP(f[k], 10000, "10") : k === "tax" ? eP(f[k], 100, "25") : eI(f[k]);
    if (x) e[k] = cap(FN[k]) + ": " + x;
  });
  return e;
};
const nf = (f) =>
  Object.fromEntries(
    Object.keys(F0).map((k) => {
      const t = f[k],
        v = k === "int" ? rdP(t, 10000) : k === "tax" ? rdP(t, 100) : k === "bs" || k === "cur" ? null : rdI(t);
      return [k, v === null ? t : k === "int" || k === "tax" ? (v / 100).toLocaleString("en-US") : usd(v)];
    }),
  );
const dfm = (d) => (d ? "depreciation added twice" : "depreciation added once"),
  dsp = (k, v) => (k === "bs" ? v + " balance" : v || "blank");
const dif = (a, b) => {
  const x = nf(a.f),
    y = nf(b.f),
    o = Object.keys(F0)
      .filter((k) => x[k] !== y[k])
      .map((k) => ({ k, l: FN[k], x: dsp(k, x[k]), y: dsp(k, y[k]) }));
  if (a.df !== b.df) o.push({ k: "df", l: "closing-cash formula", x: dfm(a.df), y: dfm(b.df) });
  return o;
};
const CN = [
  "Same currency throughout",
  "Money raised equals money used",
  "Interest settles within the credit line",
  "Cash carries forward",
  "Balance sheet balances",
];
const CK = (...a) => CN.map((n, i) => [n, ...(a[i] || ["Not reached", ""])]);
const PER = [
  { r: 120000, c: 60000, o: 30000, d: 10000 },
  { r: 150000, c: 80000, o: 30000, d: 10000 },
];
const solve = (f, df) => {
  const I = (k) => rdI(f[k]);
  if (f.cur !== "USD") return { bad: "MIX", ck: CK(["Fails", "Revenue is in USD and cost of sales in EUR"]), rows: [] };
  const su = [40000 + I("eq") + 2000, 20000 + 30000 + I("fee")],
    c0 = ["Passes", "All USD"],
    c1 = [su[0] === su[1] ? "Passes" : "Fails", usd(su[0]) + " raised, " + usd(su[1]) + " used"];
  if (su[0] !== su[1]) return { bad: "SRC", d: su, ck: CK(c0, c1), rows: [] };
  let L = { cash: 8000, rec: 10000, inv: 5000, ppe: 60000, pay: 5000, term: 40000, rev: 0, pi: 20000 + I("eq"), re: 10000 - I("fee") };
  const tr = [
      [30000, 3, 0],
      [30000, 5, 0],
    ],
    rows = [];
  for (let y = 0; y < 2; y++) {
    const q = PER[y],
      b = L,
      term = b.term - q.d,
      cx = y ? 0 : I("cx");
    let dep = 0;
    tr.forEach((t) => {
      if (t[2] < t[1]) {
        dep += RE(t[0] * (t[2] + 1), t[1]) - RE(t[0] * t[2], t[1]);
        t[2]++;
      }
    });
    if (cx) tr.push([cx, 5, 0]);
    const rec = RE(q.r * 36, 360),
      iv = RE(q.c * 36, 360),
      pay = RE(q.c * 36, 360),
      op = q.r - q.c - q.o - dep,
      wc = rec - b.rec + (iv - b.inv) - (pay - b.pay),
      bps = rdP(f.int, 10000),
      tx = rdP(f.tax, 100),
      mn = I("min");
    const st = (dr) => {
      const o = b.term + b.rev,
        bl = f.bs === "opening" ? 2 * o : o + term + dr,
        it = RE(bl * bps * 12, 240000),
        tb = op - it,
        t = RE(Math.max(0, tb) * tx, 10000),
        nt = tb - t;
      return { it, t, nt, c: b.cash + nt + dep - wc - cx - q.d - b.rev };
    };
    let dr = 0,
      k = 0,
      x;
    while (true) {
      x = st(dr);
      const nd = Math.max(0, mn - x.c);
      if (nd === dr) break;
      k++;
      if (k >= 200 || nd > 1e12)
        return {
          bad: "LOOP",
          y: y + 1,
          ck: CK(c0, c1, ["Fails", "Year " + (y + 1) + ": each new estimate needs more borrowing"]),
          rows: [],
        };
      dr = nd;
    }
    if (dr > 100000)
      return {
        bad: "LIM",
        y: y + 1,
        ck: CK(c0, c1, ["Fails", "Year " + (y + 1) + " needs " + usd(dr) + "; the limit is 100,000"]),
        rows: [],
      };
    const ops = x.nt + dep - wc,
      cash = b.cash + ops - cx - q.d + dr - b.rev;
    L = { cash: cash + (df ? dep : 0), rec, inv: iv, ppe: b.ppe + cx - dep, pay, term, rev: dr, pi: b.pi, re: b.re + x.nt };
    const a = L.cash + L.rec + L.inv + L.ppe,
      c = L.pay + L.term + L.rev + L.pi + L.re;
    rows.push(Object.assign({ q, dep, op, it: x.it, t: x.t, nt: x.nt, wc, ops, cx, o: b, dr: dr - b.rev, k, a, c }, { L }));
    if (a !== c)
      return {
        bad: "BAL",
        y: y + 1,
        r: rows[y],
        ck: CK(
          c0,
          c1,
          ["Passes", "Year " + (y + 1)],
          ["Fails", "Year " + (y + 1) + ": " + usd(L.cash) + " shown, " + usd(cash) + " expected"],
          ["Fails", "Year " + (y + 1) + ": assets " + usd(a) + ", liabilities and equity " + usd(c)],
        ),
        rows: [],
      };
  }
  return {
    ok: true,
    d: su,
    ck: CK(
      c0,
      c1,
      [
        "Passes",
        rows
          .map((r, i) => (r.k ? "Year " + (i + 1) + ", after " + r.k + (r.k === 1 ? " round" : " rounds") + " of calculation" : ""))
          .filter(Boolean)
          .join("; ") || "No new borrowing",
      ],
      ["Passes", "Year 1 closes at " + usd(rows[0].L.cash) + ", where Year 2 opens"],
      ["Passes", "Year 1 " + usd(rows[0].a) + ", Year 2 " + usd(rows[1].a)],
    ),
    rows,
  };
};
const sig = (v) => JSON.stringify([nf(v.f), v.df]);
const V0 = () => ({ n: 1, by: "RL", why: "First version", f: Object.assign({}, F0), df: false, par: 0, from: 0, nt: "" });
const mny2 = (n) => n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).replace("-", "\u2212");
const META = [
  [
    "Transaction fees, new equity",
    "USD, zero or more",
    "At the transaction",
    "0 to 1,000,000,000",
    "Typed by you: transaction.fees, transaction.new_equity",
    "Exact",
  ],
  [
    "New equipment",
    "USD, zero or more",
    "Year 1",
    "0 to 1,000,000,000",
    "Fictional supplier quote: capex.year_1",
    "Range: 10,000 to 14,000",
  ],
  ["Minimum cash", "USD, zero or more", "Each year end", "0 to 1,000,000,000", "Typed by you: policy.minimum_cash", "Exact"],
  ["Interest rate", "% a year, zero or more", "Each year", "0 to 10,000", "Fictional loan terms: debt.interest_rate", "Range: 8 to 12"],
  ["Tax rate", "% of profit after interest", "Each year", "0 to 100", "Assumption: tax.rate", "Estimate, no range given"],
  ["Interest basis", "A choice", "Each year", "Average or opening balance", "Typed by you: debt.interest_basis", "Exact"],
  [
    "Cost of sales currency",
    "Currency code",
    "Each year",
    "USD, like every other amount",
    "Fictional budget: budget.cost_currency",
    "Exact",
  ],
  [
    "Revenue and costs",
    "USD, zero or more",
    "Each year",
    "Fixed in this demo",
    "Fictional budget: budget.revenue, budget.cost_of_sales",
    "Estimate, no range given",
  ],
].map(([a, b, c, d, e, f]) => ({ a, b, c, d, e, f }));
const MK = {
  "New equipment": ["cx", 10000, 14000],
  "Interest rate": ["int", 8, 12],
  "Tax rate": ["tax"],
  "Cost of sales currency": ["cur"],
};
const mta = (f, fv) => {
  const n = nf(f),
    b = nf(fv.f),
    w = nf(F0);
  return META.map((r) => {
    const q = MK[r.a];
    if (!q || n[q[0]] === w[q[0]]) return r;
    const k = q[0],
      e = (n[k] === b[k] ? "Saved in version " + fv.n : "Typed by you") + ": " + r.e.split(": ")[1];
    if (!q[1]) return Object.assign({}, r, { e });
    const c = k === "cx" ? rdI(f.cx) : rdP(f[k], 10000);
    if (c === null) return Object.assign({}, r, { e, f: "Not a valid entry" });
    const v = k === "cx" ? c : c / 100;
    return Object.assign({}, r, {
      e,
      f: (v < q[1] || v > q[2] ? "Outside" : "Within") + " the quoted range of " + usd(q[1]) + " to " + usd(q[2]),
    });
  });
};
const NX = () => usd(solve(F1, false).rows[0].L.cash);
const START = () => ({
  f: Object.assign({}, F1),
  df: true,
  rs: { f: Object.assign({}, F1), df: true },
  e: {},
  im: "",
  inO: false,
  ln: "cash",
  gr: false,
  vs: [V0()],
  ap: { [sig(V0())]: { by: "MH", st: "Approved", why: "Checked against the worked case" } },
  frm: 1,
  hd: 1,
  why: "",
  wE: "",
  nt: "",
  cf: false,
  sm: "",
  pr: "RL",
  vo: 0,
  wh: false,
  rr: "",
  rE: "",
  rm: "",
  rp: "same",
  vm: "6",
  vr: "2",
  vt: "m10",
  vy: "5",
  dg: "2",
  dr: "10",
  om: "",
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

    const R = solve(s.rs.f, s.rs.df),
      dt = sig(s) !== sig(s.rs),
      hv = s.vs.length,
      top = s.vs[hv - 1],
      from = s.vs[s.frm - 1],
      apO = (v) => s.ap[sig(v)],
      rw = WR.includes(s.pr),
      bads = (v) => solve(v.f, v.df).ck.filter((c) => c[1] === "Fails").length,
      chk1 = (v) => {
        const b = bads(v);
        return b ? "fails " + b + (b === 1 ? " check" : " checks") : "";
      },
      apS = (v) =>
        apO(v) ? apO(v).st : chk1(v) ? "Draft, " + chk1(v) : v.n === hv ? "Draft, waiting for independent review" : "Draft, not reviewed",
      mine = dif(from, s),
      thr = dif(from, top),
      np = R.ck.filter((c) => c[1] === "Passes").length;
    const y = R.rows || [],
      r2 = (a, g) => ({ a, b: usd(g(y[0])), c: usd(g(y[1])) }),
      q1 = y[0];
    const HT = {
      MIX: [
        "Results withheld: two currencies are mixed",
        "Set cost of sales to USD. Amounts in different currencies are never added together.",
      ],
      SRC: [
        "Results withheld: money raised does not equal money used",
        R.bad === "SRC" ? "The two sides differ by USD " + usd(Math.abs(R.d[0] - R.d[1])) + ". Change the fees or the new equity." : "",
      ],
      LOOP: [
        "Results withheld: the interest calculation never settles",
        "In Year " +
          R.y +
          ", more borrowing adds interest, which needs still more borrowing. No last guess is shown. Lower the interest rate or the minimum cash.",
      ],
      LIM: [
        "Results withheld: the plan needs more than the credit line",
        "The limit is USD 100,000. Lower the minimum cash or the costs it must cover.",
      ],
      BAL: [
        "No: Year 1 shows USD " + (R.r ? usd(R.r.a - R.r.c) : "") + " too much cash",
        "The draft adds depreciation twice, so assets no longer equal liabilities and equity. Every result after that is withheld.",
      ],
    };
    const go2 = (o, t, id) => {
        act(t, o);
        foc(id);
      },
      upd = (k) => (e) => {
        if (!rw) return;
        set({ f: Object.assign({}, s.f, { [k]: e.target.value }), e: Object.assign({}, s.e, { [k]: "" }), im: "", sm: "", om: "" });
      },
      oth = s.pr === "AO" ? "RL" : "AO",
      cp = (o) => Object.assign({}, o),
      snc = dif(s.vs[s.hd - 1], top),
      ovr = mine.filter((d) => thr.some((t) => t.k === d.k && t.y !== d.y)),
      both = ovr.filter((d) => snc.some((t) => t.k === d.k)),
      tkn = thr
        .filter((t) => !mine.some((d) => d.k === t.k))
        .map((t) => t.l + " " + t.y)
        .join(", "),
      nl = hv - s.hd,
      cmpR = [...thr, ...mine.filter((d) => !thr.some((t) => t.k === d.k))],
      rpl = ovr
        .map((d) => cap(d.l) + ": yours, " + d.y + ", replaces " + thr.find((t) => t.k === d.k).y + " from version " + hv + ".")
        .join(" ");
    const runIt = (f, df, t, msg) => {
      const e = chkF(f),
        b = Object.keys(e)[0];
      if (b) {
        set({ e, im: "" });
        foc(b + "1542");
        return;
      }
      act(t, { f, df, rs: { f, df }, e: {}, im: msg || "", sm: "", om: "" });
      foc("hd1542");
    };
    const EX = 25000000,
      exq = (m) => EX * m - 1500000,
      DL = { 0: [], 1: [0.2], 2: [0.2, 0.15], 3: [0.2, 0.15, 0.1] },
      vb = s.vr === "x" ? 1 : s.vr === "3" && s.vy === "4" ? 2 : 0,
      ret = vb ? 0 : DL[s.vr].reduce((a, x) => a * (1 - x), 1),
      ann = s.vt[0] === "a",
      goal = ann ? Math.pow(1 + Number(s.vt.slice(1)) / 100, Number(s.vy)) : Number(s.vt.slice(1)),
      post = (x) => Math.round(((exq(x) * ret) / goal) * 100) / 100,
      pq = post(Number(s.vm)),
      own = 5000000 / pq;
    const dgT = s.dg.trim(),
      gE0 = eP(dgT.replace(NEG, ""), 1000, "2"),
      g1 = rdP(dgT.replace(NEG, ""), 1000),
      g2 = g1 === null ? null : NEG.test(dgT) ? -g1 : g1,
      rE0 = eP(s.dr, 1000, "10"),
      d1 = rdP(s.dr, 1000),
      rE1 = rE0 ? "Discount rate: " + rE0 : d1 < 1 ? "Discount rate: enter a rate above 0." : "",
      dBad = !!gE0 || !!rE1;
    const RP = {
      same: [
        "The approval still applies. The result is the same.",
        [
          ["Profit", "5", "5", "Equal"],
          ["Margin", "0.005", "0.005", "Equal"],
          ["Tax", "2", "2", "Equal"],
        ],
      ],
      eur: [
        "The approval does not carry over: revenue, costs and minimum profit changed currency.",
        [
          ["Profit", "USD 5", "EUR 5", "Not comparable: different currency"],
          ["Tax", "USD 2", "EUR 2", "Not comparable: different currency"],
          ["Margin", "0.005", "0.005", "Equal"],
        ],
      ],
      eng: [
        "The approval does not carry over: it was given for calculation engine 1.0.0. The figures match in this simulation, but someone must review them again.",
        [
          ["Profit", "5", "5", "Equal"],
          ["Margin", "0.005", "0.005", "Equal"],
          ["Tax", "2", "2", "Equal"],
        ],
      ],
      alt: ["Refused. The package no longer matches its record, so nothing is compared.", []],
    };
    const decide = (ok) => {
      const nm = PN[s.pr],
        a = apO(top),
        bad = (t) => {
          set({ rm: "", rE: "" });
          act(nm + " tried to " + (ok ? "approve" : "reject") + " version " + hv + ".", { rm: t });
          foc("rv1542");
        };
      if (s.pr === "JP") return bad("J. Park can read this model but not review it.");
      if (s.vs.some((v) => sig(v) === sig(top) && v.by === s.pr)) return bad(nm + " wrote this content, so someone else must review it.");
      if (s.pr !== "MH") return bad(nm + " does not have the reviewer permission in this demo. Choose M. Haddad under Acting as.");
      if (a) return bad("Version " + hv + " was already " + a.st.toLowerCase() + " by " + PN[a.by] + ".");
      if (ok && !solve(top.f, top.df).ok)
        return bad("Version " + hv + " " + chk1(top) + ", so it cannot be approved. Fix the draft and save a new version.");
      if (!s.rr.trim()) {
        set({ rE: "Give a reason. It is kept with the decision.", rm: "" });
        foc("rr1542");
        return;
      }
      act(nm + " " + (ok ? "approved" : "rejected") + " version " + hv + ".", {
        ap: Object.assign({}, s.ap, { [sig(top)]: { by: s.pr, st: ok ? "Approved" : "Rejected", why: s.rr.trim() } }),
        rr: "",
        rE: "",
        sm: "",
        rm:
          "Version " +
          hv +
          " is " +
          (ok ? "approved" : "rejected") +
          " in this demo. " +
          "The decision applies to every version with this same content. " +
          (ok ? "It can still not be run from here." : "Versions with other content keep their own decision."),
      });
      foc("rv1542");
    };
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
        kC: R.ok ? "USD " + usd(q1.L.cash) : "Withheld",
        kCs: R.ok ? "simulated here" : "a check failed",
        kP: np + " of " + R.ck.length,
        kPs: R.ck.some((c) => c[1] === "Not reached") ? "later checks not reached" : "from the last run",
        kV: "Version " + hv,
        kVs: apS(top) + (apO(top) ? " by " + PN[apO(top).by] + " (demo)" : ""),
        kD: mine.length ? mine.length + (mine.length === 1 ? " change" : " changes") : "No changes",
        kDs: mine.map((d) => d.l).join(", ") + (mine.length ? "; " : "") + "started from version " + s.frm,
        ro: !rw,
        rw,
        roB: rw ? "solid" : "dashed",
        roT: PN[s.pr] + " cannot change the draft. To edit it, choose R. Lindqvist or A. Okafor under Acting as.",
        prT: PN[s.pr] + " " + PT[s.pr],
        rvT: "Reviewing as " + PN[s.pr] + ". Version " + hv + ": " + apS(top) + ".",
        nxC: NX(),
        srO: R.bad === "SRC",
        srt: R.d
          ? [
              ["New debt", 40000, 0],
              ["New equity", R.d[0] - 42000, 0],
              ["Cash already held", 2000, 0],
              ["Old debt repaid", 0, 20000],
              ["Equipment bought", 0, 30000],
              ["Transaction fees", 0, R.d[1] - 50000],
              ["Total", ...R.d],
            ].map(([a, b, c], i) => ({ a, b: i > 2 && i < 6 ? "\u2014" : usd(b), c: i < 3 ? "\u2014" : usd(c) }))
          : [],
        lkT: R.bad === "BAL" ? "The fault is where the schedules feed cash flow: depreciation is added twice." : "",
        lks: [
          "Inputs \u2192 Schedules",
          "Schedules \u2192 Income",
          "Schedules \u2192 Cash flow",
          "Schedules \u2192 Balance sheet",
          "Income \u2192 Cash flow",
          "Income \u2192 Balance sheet",
          "Cash flow \u2192 Balance sheet",
        ].map((t, i) =>
          R.bad === "BAL" && i === 2 ? { t: t + " (fault: depreciation added twice)", c: "var(--bad)" } : { t, c: "var(--control-border)" },
        ),
        hT: R.ok ? "Yes. Year 1 closes at USD " + usd(q1.L.cash) + ", and both balance sheets balance." : HT[R.bad][0],
        hP: R.ok
          ? (q1.L.rev ? "The plan borrows USD " + usd(q1.L.rev) + " to keep the minimum cash. " : "") +
            "Year 2 closes at USD " +
            usd(y[1].L.cash) +
            "."
          : HT[R.bad][1],
        defO: R.bad === "BAL",
        br: R.r
          ? [
              ["Opening cash", 8000],
              ["Net income", R.r.nt],
              ["Depreciation, added back", R.r.dep],
              ["Depreciation, added again by the draft", R.r.dep, 1],
              ["Working capital", -R.r.wc],
              ["New equipment", -R.r.cx],
              ["Debt repaid", -R.r.q.d],
              ["New borrowing", R.r.dr],
              ["Closing cash shown", R.r.L.cash],
            ].map(([k, v, b]) => ({ k, v: usd(v), c: b ? "var(--bad)" : "transparent" }))
          : [],
        fixD: () => runIt(s.f, false, "Removed the second depreciation from the draft."),
        chks: R.ck.map(([a, b, c]) => ({ a, b, c: c || "\u2014" })),
        dirty: dt,
        f: s.f,
        sf: Object.fromEntries(Object.keys(F0).map((k) => [k, upd(k)])),
        ...Object.fromEntries(["fee", "eq", "cx", "min", "int", "tax"].map((k) => ["e_" + k, s.e[k] || ""])),
        taxL: "Tax rate, %",
        runF: () => runIt(s.f, s.df, "Ran the checks."),
        undo: () =>
          runIt(
            cp(from.f),
            s.df,
            "Put back the inputs of version " + s.frm + ".",
            s.df !== from.df ? "Version " + s.frm + " inputs are back. The closing-cash formula was not touched: " + dfm(s.df) + "." : "",
          ),
        scr: () =>
          go2(
            {
              im: "Refused. A model may only add, subtract, take the smaller or larger, multiply by a rate, or divide. It cannot run a script or use the network.",
            },
            "Tried to add a custom script.",
            "im1542",
          ),
        iM: s.im,
        frm: s.frm,
        inO: s.inO,
        inT: s.inO ? "shown" : "hidden",
        inP: s.inO ? "true" : "false",
        inF: () => set({ inO: !s.inO }),
        meta: mta(s.f, from),
        stO: !!R.ok,
        inc: R.ok
          ? [
              r2("Revenue", (x) => x.q.r),
              r2("Cost of sales", (x) => -x.q.c),
              r2("Operating expenses", (x) => -x.q.o),
              r2("Depreciation", (x) => -x.dep),
              r2("Operating profit", (x) => x.op),
              r2("Interest", (x) => -x.it),
              r2("Tax", (x) => -x.t),
              r2("Net income", (x) => x.nt),
            ]
          : [],
        cfl: R.ok
          ? [
              r2("Opening cash", (x) => x.o.cash),
              r2("Net income", (x) => x.nt),
              r2("Depreciation added back", (x) => x.dep),
              r2("Working capital", (x) => -x.wc),
              r2("New equipment", (x) => -x.cx),
              r2("Debt repaid", (x) => -x.q.d),
              r2("Credit line", (x) => x.dr),
              r2("Closing cash", (x) => x.L.cash),
            ]
          : [],
        bal: R.ok
          ? [
              r2("Cash", (x) => x.L.cash),
              r2("Accounts receivable", (x) => x.L.rec),
              r2("Inventory", (x) => x.L.inv),
              r2("Equipment", (x) => x.L.ppe),
              r2("Total assets", (x) => x.a),
              r2("Payables", (x) => x.L.pay),
              r2("Term debt", (x) => x.L.term),
              r2("Credit line", (x) => x.L.rev),
              r2("Paid-in capital", (x) => x.L.pi),
              r2("Retained earnings", (x) => x.L.re),
              r2("Total liabilities and equity", (x) => x.c),
            ]
          : [],
        sch: R.ok
          ? [
              ["Receivables", "rec"],
              ["Inventory", "inv"],
              ["Payables", "pay"],
              ["Credit line", "rev"],
              ["Term debt", "term"],
            ]
              .map(([a, k]) => {
                const c = (x) => {
                  const n = x.L[k] - x.o[k];
                  return usd(x.o[k]) + (n < 0 ? " \u2212 " : " + ") + usd(Math.abs(n)) + " = " + usd(x.L[k]);
                };
                return { a, b: c(y[0]), c: c(y[1]) };
              })
              .concat(
                ((c) => [{ a: "Equipment", b: c(y[0]), c: c(y[1]) }])(
                  (x) => usd(x.o.ppe) + " + " + usd(x.cx) + " \u2212 " + usd(x.dep) + " = " + usd(x.L.ppe),
                ),
              )
          : [],
        ln: s.ln,
        setLn: (e) => set({ ln: e.target.value }),
        fxT: !R.ok
          ? ""
          : {
              cash:
                "Opening " +
                usd(q1.o.cash) +
                " + operations " +
                usd(q1.ops) +
                " \u2212 equipment " +
                usd(q1.cx) +
                " \u2212 debt repaid " +
                usd(q1.q.d) +
                " + borrowing " +
                usd(q1.dr) +
                " = " +
                usd(q1.L.cash) +
                ".",
              dep: "30,000 over 3 years + 30,000 over 5 years = 10,000 + 6,000 = " + usd(q1.dep) + ". New equipment starts in Year 2.",
              int:
                s.rs.f.int +
                "% of the " +
                (s.rs.f.bs === "opening"
                  ? "opening balance, 40,000,"
                  : "average balance, (40,000 + " +
                    usd(q1.L.term + q1.L.rev) +
                    ") \u00f7 2 = " +
                    usd((40000 + q1.L.term + q1.L.rev) / 2) +
                    ",") +
                " rounded to a whole dollar = " +
                usd(q1.it) +
                ".",
              tax:
                s.rs.f.tax +
                "% of operating profit less interest (" +
                usd(q1.op) +
                " \u2212 " +
                usd(q1.it) +
                " = " +
                usd(q1.op - q1.it) +
                ") = " +
                usd(q1.t) +
                (q1.op < q1.it ? ", because a loss is not taxed." : "."),
              wc: y
                .map(
                  (x, i) =>
                    "Year " +
                    (i + 1) +
                    ": receivables " +
                    usd(x.q.r) +
                    " \u00d7 36 \u00f7 360 = " +
                    usd(x.L.rec) +
                    ", " +
                    usd(x.L.rec - x.o.rec) +
                    " more than at the start. Inventory and payables are each " +
                    usd(x.q.c) +
                    " \u00d7 36 \u00f7 360 = " +
                    usd(x.L.inv) +
                    ", so they cancel out. Growth ties up " +
                    usd(x.wc) +
                    " of cash.",
                )
                .join(" "),
            }[s.ln],
        gO: s.gr,
        gT: s.gr ? "shown" : "hidden",
        gP: s.gr ? "true" : "false",
        gF: () => set({ gr: !s.gr }),
        sfT:
          "Acting as " +
          PN[s.pr] +
          ". The draft started from version " +
          s.frm +
          (mine.length ? ". It changes:" : " and has no changes yet.") +
          (mine.length ? "" : " Saving creates a new version and never replaces an old one."),
        dfO: mine.length > 0,
        dfs: mine.map((d) => ({ a: cap(d.l), b: d.x, c: d.y })),
        why: s.why,
        setWhy: (e) => {
          if (rw) set({ why: e.target.value, wE: "", sm: "" });
        },
        wE: s.wE,
        nt: s.nt,
        setNt: (e) => {
          if (rw) set({ nt: e.target.value, sm: "" });
        },
        save: () => {
          if (!rw) {
            go2(
              { sm: "Not saved. " + PN[s.pr] + " " + PT[s.pr] + " Choose R. Lindqvist or A. Okafor under Acting as." },
              PN[s.pr] + " tried to save a version.",
              "sv1542",
            );
            return;
          }
          const e = chkF(s.f),
            b = Object.keys(e)[0];
          if (b) {
            set({ e, sm: "" });
            foc(b + "1542");
            return;
          }
          if (s.f.cur !== "USD") {
            go2(
              { sm: "Not saved. Revenue is in USD and cost of sales in EUR, so the definition mixes units." },
              "Tried to save a draft that mixes currencies.",
              "sv1542",
            );
            return;
          }
          if (!s.why.trim()) {
            set({ wE: "Say why you changed it. Others see this with the version." });
            foc("why1542");
            return;
          }
          if (s.hd !== hv) {
            go2({ cf: true, sm: "", om: "" }, "Save refused: version " + hv + " was saved first.", "cf1542");
            return;
          }
          const nv = { n: hv + 1, by: s.pr, why: s.why.trim(), f: nf(s.f), df: s.df, par: hv, from: s.frm, nt: s.nt.trim() };
          if (sig(nv) === sig(top) && nv.nt === top.nt) {
            go2(
              { sm: "Nothing changed since version " + hv + ", so no new version was made." },
              "Tried to save without a change.",
              "sv1542",
            );
            return;
          }
          const ka = apO(nv);
          go2(
            {
              vs: [...s.vs, nv],
              hd: nv.n,
              frm: nv.n,
              f: nf(s.f),
              rs: { f: nf(s.f), df: s.df },
              e: {},
              im: "",
              rm: "",
              rE: "",
              om: "",
              why: "",
              cf: false,
              sm:
                "Saved as version " +
                nv.n +
                ", in this tab only. " +
                (chk1(nv)
                  ? "It " + chk1(nv) + " and cannot be approved until " + (bads(nv) === 1 ? "it passes." : "they pass.")
                  : ka && ka.st === "Approved"
                    ? "Its content was already approved, so the approval still applies."
                    : ka
                      ? "Its content was already rejected, so it is still rejected. Change an input or the formula to ask for a new review."
                      : "It now waits for independent review. Version " +
                        hv +
                        " is unchanged. To review it, choose M. Haddad under Acting as."),
            },
            PN[s.pr] + " saved version " + nv.n + ".",
            "sv1542",
          );
        },
        cf: s.cf,
        hv,
        cfT:
          (nl > 1 ? nl + " versions were saved after you started from version " + s.frm + ". " : "") +
          PN[top.by] +
          " saved version " +
          hv +
          (nl > 1 ? "" : " after you started from version " + s.frm) +
          ". Reason: “" +
          top.why +
          "”. Changed since version " +
          s.hd +
          (s.hd === s.frm ? "" : ", the newest when you started") +
          ": " +
          (snc.map((d) => d.l + " from " + d.x + " to " + d.y).join(", ") || "nothing that differs now") +
          ". Nothing was overwritten, and your entries are still in the form.",
        cmO: cmpR.length > 0,
        cmp: cmpR.map((d) => {
          const t = thr.find((z) => z.k === d.k),
            u = mine.find((z) => z.k === d.k),
            b = both.some((z) => z.k === d.k);
          return { a: cap(d.l) + (b ? " (both changed)" : ""), b: d.x, c: t ? t.y : d.x, d: u ? u.y : d.x + " (unchanged)" };
        }),
        cbT: rpl
          ? (both.length ? "You both changed the same input" + (both.length > 1 ? "s" : "") + ". " : "") +
            "If you keep your changes: " +
            rpl +
            " To keep the version " +
            hv +
            " value" +
            (ovr.length > 1 ? "s, edit your entries" : ", edit your entry") +
            " first."
          : "If you keep your changes, version " + hv + " is loaded and your changed entries go on top.",
        merge: () => {
          const f = cp(top.f);
          mine.forEach((d) => {
            if (d.k !== "df") f[d.k] = s.f[d.k];
          });
          const df = s.df !== from.df ? s.df : top.df,
            e = chkF(f),
            b = Object.keys(e)[0];
          if (b) {
            set({ e, sm: "" });
            foc(b + "1542");
            return;
          }
          go2(
            {
              f,
              df,
              rs: { f, df },
              e: {},
              im: "",
              om: "",
              frm: hv,
              hd: hv,
              cf: false,
              sm:
                "Loaded version " +
                hv +
                " and put your changes on top: " +
                (mine.map((d) => d.l).join(", ") || "none") +
                ". " +
                (rpl ? rpl + " " : "") +
                (tkn ? "Taken from version " + hv + ": " + tkn + ". " : "") +
                "Save again when ready.",
            },
            "Loaded version " + hv + " and kept my changes.",
            "sv1542",
          );
        },
        take: () =>
          go2(
            {
              f: cp(top.f),
              df: top.df,
              rs: { f: cp(top.f), df: top.df },
              e: {},
              im: "",
              om: "",
              frm: hv,
              hd: hv,
              cf: false,
              sm: "The draft now matches version " + hv + ". Your earlier changes were dropped.",
            },
            "Started again from version " + hv + ".",
            "sv1542",
          ),
        sM: s.sm,
        vers: s.vs
          .slice()
          .reverse()
          .map((v) => ({
            n: v.n,
            st: apS(v),
            e:
              (v.n === 1 ? "Recorded demo data" : "Simulated here") +
              ". " +
              (chk1(v) ? cap(chk1(v)) : "All checks pass") +
              ". Tied to calculation engine 1.0.0 (proposed).",
            vo: s.vo === v.n,
            vh: s.vo === v.n ? "shown" : "hidden",
            vp: s.vo === v.n ? "true" : "false",
            vf: () => set({ vo: s.vo === v.n ? 0 : v.n }),
            vt:
              "Cannot be edited. " +
              Object.keys(F0)
                .map((k) => cap(FN[k]) + " " + dsp(k, v.f[k]))
                .join("; ") +
              ". Closing-cash formula: " +
              dfm(v.df) +
              ".",
            d:
              PN[v.by] +
              ": “" +
              v.why +
              "”." +
              (v.par ? " Follows version " + v.par + ", started from version " + v.from + "." : "") +
              (v.nt ? " Notes: " + v.nt + "." : "") +
              (apO(v) ? " " + apS(v) + " by " + PN[apO(v).by] + ": “" + apO(v).why + "”." : ""),
            go: () =>
              go2(
                {
                  f: cp(v.f),
                  df: v.df,
                  rs: { f: cp(v.f), df: v.df },
                  e: {},
                  im: "",
                  om: "",
                  frm: v.n,
                  hd: hv,
                  cf: false,
                  sm:
                    "The draft now starts from version " +
                    v.n +
                    ". " +
                    (mine.length ? "These unsaved changes were dropped: " + mine.map((d) => d.l + " " + d.y).join(", ") + ". " : "") +
                    "If you save it, it becomes version " +
                    (hv + 1) +
                    ".",
                },
                "Started a draft from version " + v.n + ".",
                "sv1542",
              ),
          })),
        pr: s.pr,
        setPr: (e) => set({ pr: e.target.value, rm: "", rE: "", wE: "", sm: "", im: "", om: "", cf: false }),
        rr: s.rr,
        setRr: (e) => set({ rr: e.target.value, rE: "", rm: "" }),
        rE: s.rE,
        appr: () => decide(true),
        rej: () => decide(false),
        rM: s.rm,
        rp: s.rp,
        setRp: (e) => set({ rp: e.target.value }),
        rpT: RP[s.rp][0],
        rpO: RP[s.rp][1].length > 0,
        rpr: RP[s.rp][1].map(([a, b, c, d]) => ({ a, b, c, d })),
        vm: s.vm,
        setVm: (e) => set({ vm: e.target.value }),
        vr: s.vr,
        setVr: (e) => set({ vr: e.target.value }),
        vt: s.vt,
        setVt: (e) => set({ vt: e.target.value }),
        vy: s.vy,
        setVy: (e) => set({ vy: e.target.value }),
        vT:
          vb === 1
            ? "Undefined: the investor owns nothing at exit"
            : vb === 2
              ? "Not calculated: the third round comes after the exit"
              : "Company value before the investment (pre-money): USD " + mny2(pq - 5000000),
        vP:
          vb === 1
            ? "A round that takes 100% leaves no value to work back from."
            : vb === 2
              ? "The third round is in July 2031, but a 4-year exit is in December 2030. Choose 5 or 6 years, or fewer rounds."
              : "After the investment (post-money): USD " +
                mny2(pq) +
                ". The investor needs " +
                (own * 100).toFixed(2) +
                "% now and keeps " +
                (own * ret * 100).toFixed(2) +
                "% at exit." +
                (own > 1 ? " That is more than the whole company, so the deal does not work on these terms." : "") +
                (ann ? "" : " The years until exit do not change this result, because the target is a fixed multiple."),
        vO: !vb,
        vtab: vb
          ? []
          : [4, 6, 8].map((m) => ({
              a: m + "\u00d7" + (String(m) === s.vm ? " (chosen)" : ""),
              b: usd(exq(m)),
              c: mny2(post(m) - 5000000),
              d: mny2(post(m)),
            })),
        dg: s.dg,
        setDg: (e) => set({ dg: e.target.value }),
        dr: s.dr,
        setDr: (e) => set({ dr: e.target.value }),
        dgE: gE0 ? "Growth: " + gE0 : "",
        drE: rE1,
        dT: dBad
          ? "Not calculated"
          : g2 >= d1
            ? "Refused: growth must be below the discount rate"
            : "USD " + usd(RE(10000 * 10000, d1 - g2)),
        okN: PN[oth],
        okf: () => {
          const f = cp(top.f);
          f.tax = top.f.tax === "26" ? "27" : "26";
          go2(
            {
              vs: [...s.vs, { n: hv + 1, by: oth, why: "New tax guidance", f, df: top.df, par: hv, from: hv, nt: "" }],
              sm: "",
              rm: "",
              rE: "",
              om:
                PN[oth] +
                " saved version " +
                (hv + 1) +
                ". Your draft still starts from version " +
                s.frm +
                "." +
                (rw && !s.cf ? " Try to save it." : ""),
            },
            PN[oth] + " saved version " + (hv + 1) + ".",
            "ok1542",
          );
        },
        flt: () => {
          const b = solve(s.rs.f, true);
          go2(
            {
              df: true,
              rs: { f: s.rs.f, df: true },
              sm: "",
              im: "",
              om:
                b.bad === "BAL"
                  ? "The draft adds depreciation twice again. This fault is made up for the demo."
                  : "The fault is back, but it does not show yet. An earlier check stops first: " +
                    b.ck.find((c) => c[1] === "Fails")[0].toLowerCase() +
                    ". Fix that, then run the checks.",
            },
            "Put the formula fault back.",
            "ok1542",
          );
        },
        whT: s.wh ? "shown" : "hidden",
        whP: s.wh ? "true" : "false",
        whO: s.wh,
        whF: () => set({ wh: !s.wh }),
        wht: [
          ["Closing cash, Year 1", R.ok ? "USD " + usd(q1.L.cash) : "Withheld", "cash_flow.closing_cash", "Simulated here from the inputs"],
          [
            "Depreciation, Year 1",
            R.ok || R.r ? "USD " + usd((q1 || R.r).dep) : "Withheld",
            "schedule.depreciation",
            "Simulated here from the equipment schedule",
          ],
          [
            "Interest, Year 1",
            R.ok ? "USD " + usd(q1.it) : "Withheld",
            "income.interest",
            "Simulated here from debt and the interest rate",
          ],
          ["Total assets, Year 1", R.ok ? "USD " + usd(q1.a) : "Withheld", "balance_sheet.total_assets", "Simulated here"],
          ["Money raised", R.d ? "USD " + usd(R.d[0]) : "See the checks", "transaction.total_raised", "Inputs and fixed demo amounts"],
          ["Revenue, Year 1", "USD " + usd(PER[0].r), "budget.revenue", "Recorded demo data: fictional budget"],
          ["Latest version", "Version " + hv, "definition.version", hv === 1 ? "Recorded demo data" : "Simulated here"],
          ["Its review status", apS(top), "definition.approval_status", hv === 1 ? "Recorded demo data" : "Simulated here"],
          [
            "Company value before the investment",
            vb ? "Not calculated" : "USD " + mny2(pq - 5000000),
            "valuation.pre_money",
            "Simulated here from fictional terms",
          ],
          [
            "Terminal value",
            dBad || g2 >= d1 ? "Not calculated" : "USD " + usd(RE(10000 * 10000, d1 - g2)),
            "research.terminal_value",
            "Simulated here, research only",
          ],
        ].map(([a, b, c, d]) => ({ a, b, c, d })),
        oM: s.om,
        back: {
          next: this.back({ df: false, rs: { f: cp(F1), df: false } }, "hd1542"),
          emp: this.back({ f: cp(F0), df: false, rs: { f: cp(F0), df: false } }, "fee1542"),
          den: this.back({ pr: "JP" }, "pr1542"),
          stale: this.back(
            {
              df: false,
              rs: { f: cp(F1), df: false },
              vs: [
                V0(),
                { n: 2, by: "AO", why: "New tax guidance", f: Object.assign({}, F0, { tax: "26" }), df: false, par: 1, from: 1, nt: "" },
              ],
              why: "Larger machine",
              cf: true,
            },
            "cf1542",
          ),
          rec: this.back(
            {
              df: false,
              f: Object.assign({}, F0, { min: "20,000", int: "300" }),
              rs: { f: Object.assign({}, F0, { min: "20,000", int: "300" }), df: false },
            },
            "int1542",
          ),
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
