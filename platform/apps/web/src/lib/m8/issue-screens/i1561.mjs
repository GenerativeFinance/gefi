// #1561 Credit validation by cohort, exit and recovery date: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const wilson = (d, n) => {
  const z = 1.959963984540054,
    r = d / n,
    q = (z * z) / n,
    c = r + q / 2,
    h = z * Math.sqrt((r * (1 - r)) / n + q / (4 * n));
  return [Math.max(0, (c - h) / (1 + q)), (c + h) / (1 + q)];
};
const brier = (d, n, p) => (d * (1 - p) ** 2 + (n - d) * p * p) / n;
const exits = (n, rows) => {
  let risk = n,
    surv = 1,
    d = 0;
  for (const r of rows) {
    surv *= 1 - (r.def || 0) / risk;
    risk -= (r.def || 0) + (r.pre || 0);
    d += r.def || 0;
  }
  return { observed: d / n, net: 1 - surv, left: risk };
};
function exact(e, pd, w) {
  const T = e.reduce((a, b) => a + b),
    m = new Map();
  const add = (k, p) => p && m.set(k, (m.get(k) || 0) + p);
  add(0, w * (1 - pd));
  add(T, w * pd);
  for (let i = 0; i < 1 << e.length; i++) {
    let k = 0,
      x = 0;
    e.forEach((v, j) => {
      if ((i >> j) & 1) {
        k++;
        x += v;
      }
    });
    add(x, (1 - w) * pd ** k * (1 - pd) ** (e.length - k));
  }
  return m;
}
function tail(m, T, sev, mass) {
  let rem = mass,
    s = 0,
    q = null,
    mean = 0;
  for (const [x, p] of m) mean += x * p;
  for (const [x, p] of [...m].sort((a, b) => b[0] - a[0])) {
    if (rem <= 0) {
      q = x;
      break;
    }
    const t = Math.min(rem, p);
    s += t * x;
    rem -= t;
    if (p > t) {
      q = x;
      break;
    }
  }
  return { el: (mean * sev) / T, q99: (q * sev) / T, worst1: ((s / mass) * sev) / T };
}
function rng(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sim(e, pd, w, N, seed) {
  const r = rng(seed),
    T = e.reduce((a, b) => a + b),
    m = new Map();
  for (let i = 0; i < N; i++) {
    let x = 0;
    if (r() < w) {
      if (r() < pd) x = T;
    } else for (const v of e) if (r() < pd) x += v;
    m.set(x, (m.get(x) || 0) + 1);
  }
  const o = tail(m, T, 0.6, N / 100);
  return { el: o.el / N, q99: o.q99, worst1: o.worst1 };
}
const PQ = { e: "ten equal borrowers", c: "the portfolio with one borrower at 55%" },
  PF = { e: Array(10).fill(1000), c: [5500, ...Array(9).fill(500)] },
  PN = { e: "ten equal borrowers", c: "one borrower with 55%" },
  WS = ["0", "10", "25", "100"],
  TOL = [0.0015, 0.065, 0.04],
  SK = ["el", "q99", "worst1"];
const XT = {};
Object.keys(PF).forEach((k) =>
  WS.forEach((w) => {
    XT[k + w] = tail(exact(PF[k], 0.02, w / 100), 10000, 0.6, 0.01);
  }),
);
const RS = {
  e0: [1.1884, 12, 12.612],
  e25: [1.2076, 12, 36.762],
  e100: [1.2, 60, 60],
  c0: [1.2055, 33, 34.029],
  c25: [1.202, 33, 46.989],
  c100: [1.1916, 60, 60],
};
const U = (t) => Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8)),
  dt = (t) => +t.slice(8) + " " + MO[+t.slice(5, 7) - 1] + " " + t.slice(0, 4),
  days = (a, b) => Math.round((U(b) - U(a)) / 864e5),
  plus = (t, n) => {
    const i = +t.slice(5, 7) - 1 + n;
    return +t.slice(0, 4) + Math.floor(i / 12) + "-" + String((i % 12) + 1).padStart(2, "0") + t.slice(7);
  };
const pc = (x) => (x * 100).toFixed(1).replace(/\.0$/, "") + "%",
  p4 = (x) => (x * 100).toFixed(4) + "%",
  sg = (x) => (x < 0 ? "\u2212" : "+") + Math.abs(x).toFixed(4),
  and = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  sp = (x, d) => (x > 0 ? "+" : "") + usd(x, d);
const AS = { 1: "2026-11-30", 2: "2026-12-15" },
  NOW = "15 Dec 2026",
  CK = ["a", "b", "c", "d"],
  TR = { 24: [2, 20], 12: [1, 20] },
  LATE = "2026-12-08";
const CO = {
  a: {
    m: "Jan 2024",
    o: "2024-01-01",
    n: 100,
    pre: [["2024-05-01", 50]],
    p: [
      ["2024-11-01", 8],
      ["2025-08-01", 12],
    ],
    c: [
      ["2024-12-15", 3],
      ["2025-11-01", 9],
    ],
    q: { 24: 0.2, 12: 0.08 },
    dup: 0,
    am: 0,
    tr: 0,
  },
  b: {
    m: "Mar 2024",
    o: "2024-03-01",
    n: 100,
    pre: [["2024-09-01", 30]],
    p: [
      ["2025-01-10", 9],
      ["2025-10-01", 5],
      ["2026-01-15", 4, 1],
    ],
    c: [
      ["2025-02-20", 2],
      ["2025-10-20", 3],
    ],
    late: 6,
    q: { 24: 0.11, 12: 0.07 },
    dup: 6,
    am: 2,
    tr: 1,
  },
  c: {
    m: "Jun 2024",
    o: "2024-06-01",
    n: 12,
    pre: [["2025-01-01", 4]],
    p: [["2025-09-01", 1]],
    c: [],
    q: { 24: 0.6, 12: 0.3 },
    dup: 0,
    am: 0,
    tr: 0,
  },
  d: {
    m: "Mar 2025",
    o: "2025-03-01",
    n: 40,
    pre: [["2025-09-01", 10]],
    p: [["2026-01-05", 6]],
    c: [["2026-02-20", 2]],
    q: { 12: 0.14 },
    dup: 0,
    am: 0,
    tr: 0,
  },
};
const coh = (k, hz, df, at) => {
  const x = CO[k],
    end = plus(x.o, +hz),
    as = AS[at],
    mat = end <= as,
    aside = x.dup + x.am + x.tr,
    r = { k, m: x.m, end, mat, n: x.n, rows: x.n + aside, aside, dup: x.dup, am: x.am, tr: x.tr };
  if (!mat) return Object.assign(r, { known: 0, early: x.n, unp: 0, def: null });
  const lt = hz === "24" && x.late && LATE > as,
    ev = [
      ...x.pre.map((e) => ({ d: e[0], pre: e[1] })),
      ...x[df].filter((e) => e[0] <= end && !(e[2] && LATE > as)).map((e) => ({ d: e[0], def: e[1] })),
    ]
      .filter((e) => e.d <= end)
      .sort((a, b) => (a.d < b.d ? -1 : 1));
  const sum = (f) => ev.reduce((a, e) => a + (e[f] || 0), 0),
    unp = lt ? x.late : 0;
  return Object.assign(r, {
    early: 0,
    unp,
    known: x.n - unp,
    ev,
    pre: sum("pre"),
    def: sum("def"),
    act: x.n - unp - sum("pre") - sum("def"),
  });
};
const score = (k, hz, at) => {
  const x = coh(k, hz, "p", at),
    bs = TR[hz][0] / TR[hz][1],
    q = CO[k].q[hz],
    sh = x.known / (x.known + x.early + x.unp),
    few = x.known < 30,
    inc = sh < 0.95;
  Object.assign(x, { sh, few, inc, q });
  if (x.known) {
    x.ci = wilson(x.def, x.known);
    x.b = brier(x.def, x.known, q);
    x.bb = brier(x.def, x.known, bs);
    x.out = q < x.ci[0] || q > x.ci[1];
  }
  x.v = few || inc ? "inc" : x.out ? "rej" : "nr";
  return x;
};
const VW = { inc: "Inconclusive", rej: "Contradicted", nr: "Not contradicted" };
const total = (hz, at) => {
  const a = CK.map((k) => score(k, hz, at)),
    f = (v) => a.filter((x) => x.v === v).map((x) => x.m),
    inc = f("inc"),
    rej = f("rej");
  return {
    a,
    inc,
    rej,
    nr: f("nr"),
    v: rej.length ? "rej" : inc.length ? "inc" : "nr",
    cnt: and(
      [
        rej.length ? rej.length + " contradicted cohort" + (rej.length > 1 ? "s" : "") : "",
        inc.length ? inc.length + " inconclusive cohort" + (inc.length > 1 ? "s" : "") : "",
      ].filter(Boolean),
    ),
  };
};
const WD = { 0: "2024-11-01", 365: "2025-11-01", 730: "2026-11-01" };
const wk = (e, rc, dy, x, rt) => {
  const pv = rc / (1 + ((rt / 100) * dy) / 365),
    net = pv - x;
  return { pv, net, loss: e - net, sev: (e - net) / e };
};
const cash = (d) => {
  const ev = [
      ["2024-11-01", -10000],
      ["2025-06-30", -60000],
      [d, 66000],
    ].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    end = (t) => 25000 + ev.filter((e) => e[0] <= t).reduce((a, e) => a + e[1], 0),
    ds = [...new Set(ev.map((e) => e[0]))],
    bl = ds.map(end),
    low = Math.min(...bl),
    i = bl.findIndex((v) => v < 0);
  return {
    end,
    need: Math.max(0, -low),
    days:
      i < 0
        ? 0
        : days(
            ds[i],
            ds.find((t, j) => j > i && bl[j] >= 0),
          ),
    fin: bl[bl.length - 1],
  };
};
const WHO = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" };
const FR = {
  pd: () => "The column is only called \u201cpd\u201d. It does not say which period the probability covers.",
  hz: (h) => "The file states " + (h === "24" ? 12 : 24) + " months, but this evaluation is for " + h + " months.",
  big: () => "It contains a probability of 1.1. A probability must be from 0 to 1.",
  mis: () => "One loan has no prediction. A missing prediction is not treated as zero.",
  rep: () => "One loan is predicted twice, so it is not clear which value applies.",
  xtra: () => "It has an extra column, \u201cpd_raw\u201d, with no stated meaning.",
};
const ftx = (f, h) =>
  "Refused. " +
  FR[f](h) +
  " The whole file was rejected and no result was made from it. The earlier predictions and results are unchanged. Ask the supplier for a corrected file.";
const ptx = (at, hz) => "attempt " + at + " at " + hz + " months, with " + total(hz, at).cnt;
const HP = (at, hz) => NOW + ": R. Lindqvist proposed " + ptx(at, hz) + ", to M. Haddad.";
const H0 = { t: "Attempt 1: evaluated by R. Lindqvist with data as of 30 Nov 2026. Both periods were scored." };

const START = () => ({
  co: "a",
  hz: "24",
  df: "p",
  at: 1,
  last: 1,
  view: "c",
  ord: "f",
  fl: "pd",
  mF: "",
  fBad: false,
  pr: {},
  why: "",
  whyE: "",
  mP: "",
  mE: "",
  hist: [H0],
  d1: "365",
  d2: "730",
  rt: "10",
  pf: "e",
  w: "25",
  np: "100000",
  runs: [],
  mS: "",
  spv: false,
  otv: false,
  smv: false,
  odv: false,
  alv: false,
  who: "RL",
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

    const nm = WHO[s.who],
      T = total(s.hz, s.at),
      S = T.a.find((x) => x.k === s.co),
      X = coh(s.co, s.hz, s.df, s.at),
      cmp = s.df === "p",
      hzT = s.hz + " months",
      asT = dt(AS[s.at]),
      cN = S.m,
      NC = "The predictions are for 90 or more days past due. They cannot be compared with charge-offs.";
    const pick1 = (o) => set(Object.keys(o).some((q) => o[q] !== s[q]) ? Object.assign({}, "co" in o ? {} : clr, o, { ord: "f" }) : {}),
      rng2 = (x) => pc(x.ci[0]) + " to " + pc(x.ci[1]),
      clr = { mP: "", mE: "", mF: "", fBad: false, why: "", whyE: "" };
    const why1 = !cmp
      ? NC
      : !S.mat
        ? "No loan in this cohort has reached " + hzT + ". The first possible date is " + dt(S.end) + "."
        : S.few
          ? "Only " +
            S.known +
            " borrowers have a known outcome, and 30 are needed. The predicted " +
            pc(S.q) +
            " is " +
            (S.out ? "outside" : "inside") +
            " the likely range of " +
            rng2(S) +
            ", but this cohort is too small to rely on that."
          : S.inc
            ? S.known +
              " of " +
              S.n +
              " outcomes are known (" +
              pc(S.sh) +
              "), and 95% are needed. The other " +
              S.unp +
              " were not published by " +
              asT +
              "."
            : "The predicted " +
              pc(S.q) +
              " is " +
              (S.out ? "outside" : "inside") +
              " the likely range of " +
              rng2(S) +
              " around the observed " +
              pc(S.def / S.known) +
              "." +
              (S.out ? "" : " This is not a pass. It only means these loans do not disprove the prediction.");
    const hT = !cmp
      ? "No answer: predictions and outcomes use different definitions"
      : (!S.mat
          ? "Loans made in " + cN + " are too recent to test at " + hzT + "."
          : S.v === "inc"
            ? "Loans made in " + cN + " cannot settle whether the predicted " + pc(S.q) + " is right."
            : "Loans made in " + cN + (S.v === "rej" ? " contradict" : " do not contradict") + " the predicted " + pc(S.q) + ".") +
        " Overall, " +
        (T.v === "rej" ? "the predictions are contradicted." : "the evidence is inconclusive.");
    const isare = (a) => and(a) + (a.length > 1 ? " are" : " is") + " inconclusive";
    const hO = !cmp
      ? "Choose 90 or more days past due to compare them. The loan outcomes below use charge-offs."
      : T.v === "rej"
        ? "Overall: " +
          and(T.rej) +
          " contradicts its prediction, and one contradicted cohort decides the whole result. " +
          isare(T.inc) +
          "."
        : "Overall: " + isare(T.inc) + ". One inconclusive cohort is enough to keep the whole result inconclusive.";
    const old = s.at < s.last,
      PK = s.at + "|" + s.hz,
      PR = s.pr[PK],
      pst = !PR ? "" : PR.st,
      pv = (PR && PR.prev) || [],
      qt = (w) => "\u201c" + w + "\u201d" + (/[.!?]$/.test(w) ? "" : "."),
      cov = old ? " This review covers attempt 1 only." : "";
    const no = (t, key, msg, id) => {
      if (s[key] !== msg) act(nm + " tried to " + t + ". Refused.", { [key]: msg });
      foc(id);
    };
    const only = (t, key, id, f) => () => {
      if (s.who === "RL") f();
      else
        no(
          t,
          key,
          nm +
            (s.who === "JP"
              ? " can only read"
              : s.who === "MH"
                ? " is the reviewer"
                : " owns the project but does not prepare evaluations") +
            " and cannot " +
            t +
            ". R. Lindqvist can. Nothing changed.",
          id,
        );
    };
    const er0 = pv.length ? " Earlier return by M. Haddad: " + pv.map(qt).join(" ") : "";
    const addH = (h, t) => {
      const l = h.find((x) => x.f);
      return l && l.t === t ? h : [{ t, f: 1 }, ...h];
    };
    const dec = (st) => () => {
      const w = s.why.trim();
      if (s.who !== "MH") {
        no(
          "review the result",
          "mP",
          s.who === "RL"
            ? "R. Lindqvist created this evaluation and cannot review it. M. Haddad can. Nothing changed."
            : nm +
                (s.who === "JP" ? " can only read" : " is not the reviewer") +
                " and cannot review the result. M. Haddad can. Nothing changed.",
          "mp1561",
        );
        return;
      }
      if (!w) {
        set({ whyE: "Give a reason. It is kept with the review.", mP: "" });
        foc("why1561");
        return;
      }
      const t = (st === "ok" ? "agreed with the result of " : "returned ") + "attempt " + s.at + " at " + s.hz + " months";
      act("M. Haddad " + t + ".", {
        pr: Object.assign({}, s.pr, { [PK]: { st, why: w, prev: pv } }),
        hist: [{ t: NOW + ": M. Haddad " + t + ". Reason: " + qt(w) }, ...s.hist],
        why: "",
        whyE: "",
        mP: "",
      });
      foc("pr1561");
    };
    const xNo = !X.mat,
      wh = X.unp > 0,
      oa = s.ord === "l" && !xNo && !wh && X.pre > 0 && X.def > 0,
      evs = xNo ? [] : oa ? [...X.ev.filter((e) => e.def), ...X.ev.filter((e) => e.pre)] : X.ev,
      EX = xNo ? null : exits(X.n, evs),
      dw = cmp ? "defaulted" : "charged off",
      aw = cmp ? "still active" : "neither prepaid nor charged off";
    let rk = X.n;
    const A1 = wk(1e5, 66000, +s.d1, 10000, +s.rt),
      A2 = wk(1e5, 66000, +s.d2, 10000, +s.rt),
      C1 = cash(WD[s.d1]),
      C2 = cash(WD[s.d2]),
      same = s.d1 === s.d2,
      u2 = (x) => usd(x, 2),
      n1 = dt(WD[s.d1]),
      n2 = dt(WD[s.d2]);
    const L93 = AS[s.at] >= LATE,
      ol = [
        ["L-091", "Open. Still being worked out.", 80000, wk(80000, 12000, days("2025-08-01", "2026-02-01"), 3000, +s.rt), 0],
        [
          "L-093",
          L93 ? "Closed. Final payment and closing published 8 Dec 2026." : "Open. No recovery had been published by " + asT + ".",
          50000,
          wk(50000, L93 ? 35000 : 0, days("2025-08-01", "2026-11-20"), 4000, +s.rt),
          L93,
        ],
        ["L-085", "Closed. More was recovered than was owed.", 40000, wk(40000, 43000, 0, 1000, +s.rt), 1],
      ];
    const xt = XT[s.pf + s.w],
      RK = s.pf + s.w + "|" + s.np,
      RN = s.runs.find((r) => r.k === RK),
      er3 = (o) => SK.map((k) => Math.abs(o[k] - xt[k])),
      inT = (e, i) => e <= TOL[i] + 1e-12,
      rs = RS[s.pf + s.w],
      wN = (w) => (w === "0" ? "no" : w + "%");
    const out = Object.assign(
      base,
      {
        hdP: !["denied", "loading"].includes(s.tab),
        rootRef: this.rootRef,
        wfO: !!s.wf,
        wfX: s.wf ? "true" : "false",
        wfF: () => set({ wf: !s.wf }),
        reset: () => set(Object.assign({ wf: false }, START())),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        hzT,
        cN,
        asT,
        cmp,
        co: s.co,
        setCo: (e) => pick1({ co: e.target.value }),
        hz: s.hz,
        setHz: (e) => pick1({ hz: e.target.value }),
        df: s.df,
        setDf: (e) => pick1({ df: e.target.value }),
        k1: cmp ? VW[T.v] : "Not compared",
        k1s: !cmp
          ? "definitions differ"
          : T.v === "rej"
            ? and(T.rej) + " contradicts its prediction"
            : T.inc.length + " of 4 cohorts cannot decide it",
        k2: cmp ? VW[S.v] : "Not compared",
        k2s: !cmp
          ? "definitions differ"
          : S.v === "nr"
            ? "predicted " + pc(S.q) + "; this is not a pass"
            : S.v === "rej"
              ? "predicted " + pc(S.q) + ", outside " + rng2(S)
              : !S.mat
                ? "no loan has reached " + hzT
                : S.few
                  ? S.known + " borrowers, 30 needed"
                  : pc(S.sh) + " of outcomes known, 95% needed",
        k3: xNo ? "None yet" : wh ? "Withheld" : pc(EX.observed),
        k3s: xNo
          ? "first possible " + dt(X.end)
          : wh
            ? X.unp + " of " + X.n + " outcomes not published by " + asT
            : X.def + " of " + X.n + " loans " + dw,
        k4: X.known + " of " + X.n,
        k4s: X.aside ? X.aside + " more rows set aside" : "no rows set aside",
        hT,
        hP: why1,
        hO,
        two: s.last > 1,
        atl: [1, 2].map((n) => ch(s.at === n, "Attempt " + n + ": data as of " + dt(AS[n]), () => pick1({ at: n }))),
        atP: old
          ? "Attempt 1 is kept as it was. Attempt 2 is the current one."
          : "This is the current attempt. Attempt 1 is kept as it was.",
        late: s.last === 1,
        lateT:
          "6 outcomes for Mar 2024 were published on 8 Dec 2026, after this evaluation\u2019s data date of 30 Nov 2026." +
          (s.hz === "12" ? " They concern 24 months, so the 12-month result will not change." : "") +
          " Attempt 1 will be kept.",
        again: only("evaluate again", "mE", "me1561", () => {
          const ks = (w) =>
              Object.keys(s.pr)
                .filter((k) => (s.pr[k].st === "wait") === w)
                .sort((a, b) => (b < a ? -1 : 1)),
            mth = (a) => " attempt 1 at " + and(a.map((k) => k.split("|")[1] + " months")),
            g1 = ks(true),
            g2 = ks(false),
            PE = Object.assign({}, s.pr);
          g1.forEach((k) => {
            PE[k] = { st: "end", prev: s.pr[k].prev };
          });
          act(
            "Evaluated again as attempt 2, data as of 15 Dec 2026.",
            Object.assign({}, clr, {
              at: 2,
              last: 2,
              ord: "f",
              pr: PE,
              hist: [
                {
                  t:
                    NOW +
                    ": R. Lindqvist evaluated attempt 2 with data as of 15 Dec 2026, because 6 more outcomes were published." +
                    (g1.length ? " This ended the open proposal" + (g1.length > 1 ? "s" : "") + " for" + mth(g1) + "." : "") +
                    (g2.length
                      ? " The review" +
                        (g2.length > 1 ? "s" : "") +
                        " of" +
                        mth(g2) +
                        (g2.length > 1 ? " do" : " does") +
                        " not carry over."
                      : ""),
                },
                ...s.hist,
              ],
            }),
          );
          foc("hd1561");
        }),
        mE: s.mE,
        views: [
          ["c", "Chart"],
          ["t", "Exact figures"],
        ].map(([k, t]) => ch(s.view === k, t, () => set({ view: k }))),
        vC: s.view === "c",
        vT: s.view === "t",
        bas: pc(TR[s.hz][0] / TR[s.hz][1]),
        cal: T.a.map((x) => {
          const y = !!x.known,
            f = (v) => ((v / 0.7) * 100).toFixed(2) + "%";
          return {
            m: x.m,
            v: VW[x.v],
            ok: y,
            no: !y,
            bd: x.k === s.co ? "var(--prit)" : "var(--ln)",
            tx: !y
              ? "0 of " + x.n + " outcomes known. No loan has reached " + hzT + "."
              : (x.unp
                  ? x.def + " of " + x.known + " known outcomes defaulted; " + x.unp + " not yet known"
                  : "Observed " + pc(x.def / x.known) + " (" + x.def + " of " + x.known + ")") +
                ", likely range " +
                rng2(x) +
                ", predicted " +
                pc(x.q) +
                ", " +
                (x.out ? "outside" : "inside") +
                " the range.",
            l: y ? f(x.ci[0]) : "0%",
            w: y ? f(x.ci[1] - x.ci[0]) : "0%",
            o: y ? f(x.def / x.known) : "0%",
            p: y ? f(x.q) : "0%",
            d: !y
              ? "0 of " + x.n + " outcomes known"
              : x.unp
                ? x.def + " of " + x.known + " known; " + x.unp + " not yet known"
                : x.def + " of " + x.known + " (" + pc(x.def / x.known) + ")",
            ci: y ? rng2(x) + (x.unp ? ", known only" : "") : "None",
            pr: y ? pc(x.q) : "Not scored",
            b: y ? x.b.toFixed(4) : "None",
            bb: y ? x.bb.toFixed(4) : "None",
            go: () => {
              pick1({ co: x.k });
              foc("ev1561");
            },
          };
        }),
        evT: (cmp ? VW[S.v] : "Not compared") + ". " + hzT + (S.mat ? " reached on " : " will be reached on ") + dt(S.end) + ".",
        evL: [
          ["Data date", asT + " (attempt " + s.at + ")"],
          ...(cmp
            ? [
                [
                  "Observed",
                  !S.known
                    ? "None. No loan has reached " + hzT + "."
                    : (S.unp
                        ? S.def + " of " + S.known + " known outcomes; " + S.unp + " not yet known"
                        : pc(S.def / S.known) + " (" + S.def + " of " + S.known + " loans)") +
                      ". Likely range " +
                      rng2(S) +
                      (S.unp ? ", known outcomes only" : "") +
                      ".",
                ],
                ["Predicted", S.known ? pc(S.q) + ", " + (S.out ? "outside" : "inside") + " the likely range" : "Not scored"],
              ]
            : [["Observed and predicted", "Not compared. " + NC]]),
          [
            "Rows not scored",
            !cmp
              ? "All " + S.rows + ", because the definitions differ."
              : ((n) =>
                  n
                    ? n +
                      " of " +
                      S.rows +
                      ": " +
                      [
                        [S.early, "too early"],
                        [S.unp, "not published by " + asT],
                        [S.dup, "duplicate rows"],
                        [S.am, "changed later"],
                        [S.tr, "with a borrower also in training"],
                      ]
                        .filter((z) => z[0])
                        .map((z) => z.join(" "))
                        .join(", ") +
                      "."
                    : "None of " + S.rows)(S.rows - S.known),
          ],
          ...(cmp ? [["How it was checked", "Proposed check: open pull request #1867, revision 588f2e930. Not in the product."]] : []),
        ].map(([k, v]) => ({ k, v })),
        rules: [
          { a: "30 borrowers or more", b: S.known + " borrowers", c: S.few ? "No" : "Yes" },
          { a: "95% of outcomes known", b: S.known + " of " + S.n + " (" + pc(S.sh) + ")", c: S.inc ? "No" : "Yes" },
          { a: "One loan per borrower", b: S.known ? S.known + " of " + S.known : "No known outcome", c: S.known ? "Yes" : "Not checked" },
          { a: "Training outcomes exist for the simple guess", b: TR[s.hz][1] + " loans, " + TR[s.hz][0] + " defaulted", c: "Yes" },
        ],
        brT: !S.known
          ? "No known outcome, so there is no error score."
          : "Better than a simple guess? " +
            (S.b < S.bb ? "Yes" : "No") +
            ". The model\u2019s error score (Brier; lower is better) is " +
            S.b.toFixed(4) +
            ". Always predicting the training default rate, " +
            pc(TR[s.hz][0] / TR[s.hz][1]) +
            ", scores " +
            S.bb.toFixed(4) +
            ". The difference is " +
            sg(S.bb - S.b) +
            "." +
            (S.v === "rej"
              ? " It beats the simple guess and is still contradicted. These are separate tests."
              : S.v === "inc"
                ? " This does not change the inconclusive result."
                : ""),
        rw: T.a
          .map((x) => ({
            a: x.m,
            b: String(x.rows),
            c: String(x.known),
            d: String(x.early),
            e: String(x.unp),
            f: String(x.aside),
            g: dt(x.end),
            h: !x.mat
              ? "None yet"
              : CO[x.k].late && s.hz === "24"
                ? x.n - CO[x.k].late + " by " + dt(AS[1]) + ", " + CO[x.k].late + " on " + dt(LATE)
                : "All by " + dt(AS[1]),
          }))
          .concat(
            [["rows", "known", "early", "unp", "aside"].map((k) => String(T.a.reduce((a, x) => a + x[k], 0)))].map((z) => ({
              a: "Total",
              b: z[0],
              c: z[1],
              d: z[2],
              e: z[3],
              f: z[4],
              g: "\u2013",
              h: "\u2013",
            })),
          ),
        rwT:
          "Mar 2024 has 9 rows set aside: " +
          CO.b.dup +
          " duplicate rows (3 loans, both copies), " +
          CO.b.am +
          " changed later and " +
          CO.b.tr +
          " whose borrower was also used in training. All stay in the row count.",
        xNo,
        xOk: !xNo,
        xnT:
          "No loan in this cohort has reached " + hzT + ", so there are no counts or rates. The first possible date is " + dt(X.end) + ".",
        to12: () => {
          pick1({ hz: "12" });
          foc("hd1561");
        },
        seg: xNo
          ? []
          : [
              [X.pre, "var(--control-border)"],
              [X.def, "var(--wa)"],
              [X.act, "var(--ln)"],
              [X.unp, "var(--bg)"],
            ]
              .filter((z) => z[0])
              .map((z) => ({ w: (z[0] / X.n) * 100 + "%", c: z[1] })),
        xT: xNo
          ? ""
          : "Left to right: of " +
            X.n +
            " loans, " +
            X.pre +
            " prepaid, " +
            X.def +
            " " +
            (cmp ? "defaulted" : X.def === 1 ? "was charged off" : "were charged off") +
            " and " +
            X.act +
            (X.act === 1 ? " was " : " were ") +
            aw +
            " at " +
            hzT +
            (wh ? ". " + X.unp + " outcomes were not published by " + asT : "") +
            ".",
        xr: xNo
          ? []
          : [
              ["Prepaid", X.pre],
              [cmp ? "Defaulted" : "Charged off", X.def],
              [cmp ? "Still active" : "Neither prepaid nor charged off", X.act],
              ...(wh ? [["Not published yet", X.unp]] : []),
              ["Total", X.n],
            ].map(([a, b]) => ({ a, b: String(b), c: wh && a !== "Total" ? "Withheld" : pc(b / X.n) })),
        xe: evs.map((e) => {
          const b = rk;
          rk -= (e.def || 0) + (e.pre || 0);
          return { a: oa && e.pre ? "After the last default" : dt(e.d), b: e.pre ? e.pre + " prepaid" : e.def + " " + dw, c: String(b) };
        }),
        obs: xNo ? "" : wh ? "Withheld" : pc(EX.observed),
        obsT: xNo
          ? ""
          : wh
            ? X.unp + " of " + X.n + " outcomes are missing. A rate now could change."
            : X.def + " of all " + X.n + " loans. A prepaid loan counts as not " + dw + " and stays in the " + X.n + ".",
        net: xNo ? "" : wh ? "Withheld" : pc(EX.net),
        netH: oa
          ? "What if prepayments came last? Hypothetical default rate if no loan could prepay"
          : "Hypothetical: default rate if no loan could prepay",
        xTag: oa ? "Recorded demo data, with a what-if order" : "Recorded demo data",
        xeC: oa ? "In the what-if order" : "In date order",
        netT: xNo
          ? ""
          : wh
            ? "It needs every outcome too."
            : "Not observed. Assumes prepaying loans were no riskier or safer than the rest, which is not tested. " +
              (!X.def
                ? "There were no defaults, so it is zero."
                : oa
                  ? "It equals the observed rate here. The recorded order gives " + pc(exits(X.n, X.ev).net) + "."
                  : "Loans that prepaid earlier are no longer counted when later loans default."),
        ordO: !xNo && !wh && X.pre > 0 && X.def > 0,
        ords: [
          ["f", "Prepayments first, as recorded"],
          ["l", "Prepayments after the defaults"],
        ].map(([k, t]) => ch(s.ord === k, t, () => set({ ord: k }))),
        fl: s.fl,
        setFl: (e) => set({ fl: e.target.value, mF: "", fBad: false }),
        mF: s.mF,
        fBad: s.fBad,
        chk: only("check a predictions file", "mF", "mf1561", () => {
          const t =
            s.fl === "ok"
              ? "Accepted. Every loan has one probability of default over " +
                hzT +
                ". The values match those already in use, so the result is unchanged."
              : ftx(s.fl, s.hz);
          if (t !== s.mF)
            act("Checked a predictions file: " + (s.fl === "ok" ? "accepted" : "refused") + ".", {
              mF: t,
              fBad: s.fl !== "ok",
              hist: addH(
                s.hist,
                NOW +
                  ": R. Lindqvist checked a file for attempt " +
                  s.at +
                  " at " +
                  hzT +
                  ". " +
                  (s.fl === "ok" ? "Accepted, same values." : "Refused. " + FR[s.fl](s.hz)),
              ),
            });
          foc("mf1561");
        }),
        fix: only("load predictions", "mF", "mf1561", () => {
          act("Loaded corrected predictions.", {
            fl: "ok",
            fBad: false,
            mF:
              "Corrected file accepted. It states a probability of default over " +
              hzT +
              " for every loan. The values match those already in use, so the result is unchanged.",
            hist: addH(
              s.hist,
              NOW + ": R. Lindqvist loaded a corrected file for attempt " + s.at + " at " + hzT + ". Accepted, same values.",
            ),
          });
          foc("mf1561");
        }),
        prT: !cmp
          ? "There is no result to propose for charge-offs. A proposal covers 90 or more days past due only."
          : old && pst === "end" && pv.length
            ? "M. Haddad returned attempt 1 at " +
              hzT +
              (pv.length > 1 ? " " + pv.length + " times. Reasons: " : ". Reason: ") +
              pv.map(qt).join(" ") +
              " It was proposed again, and attempt 2 ended that proposal before it was reviewed. A proposal can only cover the current attempt."
            : old && (!PR || pst === "end")
              ? "Attempt 1 was replaced by attempt 2" +
                (PR ? " before M. Haddad reviewed the proposal for " + hzT + ", so that proposal ended" : "") +
                ". A proposal can only cover the current attempt."
              : !PR
                ? "Not proposed yet. M. Haddad would review " + ptx(s.at, s.hz) + "."
                : pst === "wait"
                  ? "Proposed by R. Lindqvist to M. Haddad: " +
                    ptx(s.at, s.hz) +
                    ". Waiting for review." +
                    (s.last === 1 && s.hz === "24" ? " The 6 newer outcomes are not included." : "") +
                    er0 +
                    " Demo only; nothing was sent."
                  : pst === "ok"
                    ? "M. Haddad agreed that " +
                      hzT +
                      " is " +
                      VW[T.v].toLowerCase() +
                      " for attempt " +
                      s.at +
                      ", on " +
                      NOW +
                      ". Reason: " +
                      qt(PR.why) +
                      cov +
                      " This does not approve the model or any use of it." +
                      er0
                    : "M. Haddad returned " +
                      ptx(s.at, s.hz) +
                      ", on " +
                      NOW +
                      ". Reason: " +
                      qt(PR.why) +
                      er0 +
                      (old ? cov : " R. Lindqvist can propose it again."),
        canP: !old && cmp && pst !== "wait" && pst !== "ok",
        prop: only("propose a review", "mP", "mp1561", () => {
          act("Proposed " + ptx(s.at, s.hz) + " for review.", {
            pr: Object.assign({}, s.pr, { [PK]: { st: "wait", prev: pst === "back" ? [...pv, PR.why] : pv } }),
            hist: [{ t: HP(s.at, s.hz) }, ...s.hist],
            mP: "",
            why: "",
            whyE: "",
          });
          foc("pr1561");
        }),
        wait: cmp && pst === "wait",
        why: s.why,
        setWhy: (e) => set({ why: e.target.value, whyE: "", mP: "" }),
        whyE: s.whyE,
        agree: dec("ok"),
        ret: dec("back"),
        mP: s.mP,
        hist: s.hist,
        d1: s.d1,
        setD1: (e) => set({ d1: e.target.value }),
        d2: s.d2,
        setD2: (e) => set({ d2: e.target.value }),
        rt: s.rt,
        setRt: (e) => set({ rt: e.target.value }),
        n1,
        n2,
        wdT: same
          ? "Both dates are the same, so there is no difference."
          : "Paid " +
            n2 +
            " instead of " +
            n1 +
            ": " +
            (Math.abs(A2.loss - A1.loss) < 0.005 ? "the loss is the same at " + s.rt + "%." : sp(A2.loss - A1.loss, 2) + " USD of loss."),
        wr: [
          ["Recovery, discounted to the default date", (x) => u2(x.pv)],
          ["After expenses", (x) => u2(x.net)],
          ["Loss", (x) => u2(x.loss)],
          ["Share lost", (x) => pc(x.sev)],
        ].map(([a, f]) => ({ a, b: f(A1), c: f(A2) })),
        wP:
          n1 +
          ": 100,000.00 \u2212 (" +
          u2(A1.pv) +
          " \u2212 10,000.00) = " +
          u2(A1.loss) +
          ". Simple interest, actual days. The rate is a demo value.",
        caT: same
          ? "Both dates are the same, so there is no difference."
          : "Paid " +
            n2 +
            " instead of " +
            n1 +
            ": " +
            (C1.need === C2.need ? "no change in cash needed" : sp(C2.need - C1.need) + " USD of cash needed") +
            ", " +
            sp(C2.days - C1.days) +
            " days short of cash.",
        cr: [
          ["End of 1 Nov 2024", (x) => usd(x.end("2024-11-01"))],
          ["End of 30 Jun 2025", (x) => usd(x.end("2025-06-30"))],
          ["Cash needed", (x) => usd(x.need)],
          ["Days short of cash", (x) => String(x.days)],
        ].map(([a, f]) => ({ a, b: f(C1), c: f(C2) })),
        ol: ol.map(([a, b, e, x, c]) => ({
          a,
          b,
          c: u2(e),
          d: u2(x.net),
          e: c ? u2(x.loss) + (x.loss < 0 ? " (a gain)" : "") : "Not known yet",
          f: c ? pc(x.sev).replace("-", "\u2212") : "Not known yet",
        })),
        pfs: ["e", "c"].map((k) =>
          ch(s.pf === k, k === "e" ? "Ten equal borrowers" : "One borrower with 55% of the total", () => set({ pf: k, mS: "" })),
        ),
        wss: WS.map((w) => ch(s.w === w, w === "0" ? "No shared shock" : w + "%", () => set({ w, mS: "" }))),
        pfN: PN[s.pf],
        wN: wN(s.w),
        tlT:
          "Expected loss: " +
          pc(xt.el) +
          ". At least 99 of 100 outcomes lose no more than " +
          pc(xt.q99) +
          ". Average of the worst 1%: " +
          pc(xt.worst1) +
          ".",
        tlP:
          "Expected loss is 2% \u00d7 60% at any shared shock. " +
          (s.w === "0"
            ? "Add a shared shock to see the worst outcomes grow."
            : "Without a shared shock, the worst 1% would lose " +
              pc(XT[s.pf + "0"].worst1) +
              " on average, and at least 99 of 100 outcomes would lose " +
              pc(XT[s.pf + "0"].q99) +
              " or less.") +
          " With " +
          wN(s.w) +
          " shared shock, " +
          PQ[s.pf === "e" ? "c" : "e"] +
          " would lose " +
          pc(XT[(s.pf === "e" ? "c" : "e") + s.w].worst1) +
          " in the worst 1%.",
        tr: WS.map((w) => {
          const x = XT[s.pf + w];
          return { a: (w === "0" ? "None" : w + "%") + (w === s.w ? " (selected)" : ""), b: p4(x.el), c: pc(x.q99), d: p4(x.worst1) };
        }),
        np: s.np,
        setNp: (e) => set({ np: e.target.value, mS: "" }),
        sim: () => {
          if (s.who === "JP") {
            no(
              "run a simulation",
              "mS",
              "J. Park can only read and cannot run a simulation. Any of the other three people can. Nothing changed.",
              "ms1561",
            );
            return;
          }
          const o = sim(PF[s.pf], 0.02, s.w / 100, +s.np, 15612026),
            e = er3(o),
            ok = e.every(inT);
          if (RN) {
            set({ mS: "Repeated. The same seed gave exactly the same result, so it is not listed twice." });
            foc("ms1561");
            return;
          }
          act("Ran a simulation: " + (ok ? "within the limits" : "outside the limits") + ".", {
            runs: [
              {
                k: RK,
                o,
                t:
                  NOW +
                  ", " +
                  nm +
                  ": " +
                  PN[s.pf] +
                  ", " +
                  wN(s.w) +
                  " shared shock, " +
                  usd(+s.np) +
                  " outcomes. " +
                  (ok ? "Within the limits." : "Outside the limits, not accepted."),
              },
              ...s.runs,
            ],
            mS: ok
              ? "Within all three limits. Simulated here; the recorded sample is unchanged."
              : "Outside the limits, not accepted. " +
                usd(+s.np) +
                " outcomes are too few. Draw more outcomes; do not try other seeds until one passes.",
          });
          foc("ms1561");
        },
        mS: s.mS,
        rnO: s.runs.length > 0,
        rn: s.runs,
        sr: [
          "Expected loss",
          "At least 99 of 100 outcomes lose no more than (99% loss, VaR)",
          "Average of the worst 1% (expected shortfall)",
        ].map((a, i) => {
          const k = SK[i];
          return {
            a,
            b: p4(xt[k]),
            c: rs ? rs[i].toFixed(4) + "%" : "None recorded",
            d: RN ? p4(RN.o[k]) : "Not run",
            e: TOL[i] * 100 + " points",
            f: RN ? (inT(er3(RN.o)[i], i) ? "Within" : "Outside") : "Not run",
          };
        }),
        spO: s.spv,
        spX: s.spv ? "true" : "false",
        spR: s.spv ? "180deg" : "0deg",
        spF: () => set({ spv: !s.spv }),
        otO: s.otv,
        otX: s.otv ? "true" : "false",
        otR: s.otv ? "180deg" : "0deg",
        otF: () => set({ otv: !s.otv }),
        smO: s.smv,
        smX: s.smv ? "true" : "false",
        smR: s.smv ? "180deg" : "0deg",
        smF: () => set({ smv: !s.smv }),
        odO: s.odv,
        odX: s.odv ? "true" : "false",
        odR: s.odv ? "180deg" : "0deg",
        odF: () => set({ odv: !s.odv }),
        alO: s.alv,
        alX: s.alv ? "true" : "false",
        alR: s.alv ? "180deg" : "0deg",
        alF: () => set({ alv: !s.alv }),
        odT: oa
          ? "What-if order is on. See or change it"
          : xNo || wh || !X.pre || !X.def
            ? "See the dates"
            : "See the dates, and why the order matters",
        otT:
          (L93 ? "1 of 3 cases is" : "2 of 3 cases are") +
          " still open on " +
          asT +
          ", so " +
          (L93 ? "its loss is" : "their losses are") +
          " not known yet.",
        smT:
          "Check against a simulation: " +
          (RN ? (er3(RN.o).every(inT) ? "within the limits" : "outside the limits") : "not run here for this choice"),
        who: s.who,
        setWho: (e) => set(Object.assign({ who: e.target.value, mS: "" }, clr)),
        back: {
          next: this.back({ pr: { "1|24": { st: "wait" } }, hist: [{ t: HP(1, "24") }, H0] }, "pr1561"),
          emp: this.back({ co: "d", hz: "12" }, "hd1561"),
          den: this.back({ who: "JP" }, "hd1561"),
          stale: this.back({ co: "b" }, "late1561"),
          rec: this.back(
            {
              fl: "pd",
              mF: ftx("pd", "24"),
              fBad: true,
              hist: [{ f: 1, t: NOW + ": R. Lindqvist checked a file for attempt 1 at 24 months. Refused. " + FR.pd() }, H0],
            },
            "mf1561",
          ),
        },
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      const q = out[k];
      if (typeof q === "string") out.inv[k] = q && q !== "false" ? "true" : "false";
      else if (k === "err" && q) out.inv.err = Object.fromEntries(Object.keys(q).map((j) => [j, q[j] ? "true" : "false"]));
    });
    return out;
  }
}
