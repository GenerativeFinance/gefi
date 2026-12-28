// #1549 Model-to-evaluation backtest setup, comparison and reopen: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const c2 = (c) => {
  const a = Math.abs(c),
    d = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (c < 0 ? "\u2212" : "") + d;
};
const kv = (a) => a.map(([k, v]) => ({ k, v }));
// ---- A. Saved study STY-0112 (same values as board #1540) ----
const FL = { 30: ["DL", "b13", "feed"], 31: ["DL", "b13", "feed"], 32: ["NL", "b13", "build"], 33: ["NL", "CR", "cause unknown"] };
const NM = 33,
  FEEDS = ["NL", "DL"],
  BUILDS = ["b13", "CR"],
  CENTS = { NLb13: 4, NLCR: 3, DLb13: 5, DLCR: 3 };
const monthEnd = (i) => new Date(Date.UTC(2024, i, 0)).toISOString().slice(0, 10); // i=1 -> 2024-01-31
const err = (f, b, i) => {
  const p = (i - 15) * 600,
    q = i % 4 === 0; // planned error; null when that run failed
  if (FL[i] && FL[i][0] === f && FL[i][1] === b) return null;
  if (b === "BASE") return 50000 + p + [0, 3000, -3000][i % 3]; // new demo value: last month's cash carried forward
  return f === "NL" ? 41200 + p + (b === "CR" ? (q ? -2100 : 9500) : 0) : 46100 + p + (b === "b13" ? (q ? -2300 : 9300) : 0);
};
const full = (i) => !FL[i]; // a month counts only when all four runs finished
const fold = (i) => Math.ceil(i / 3),
  foldMonths = (k) => [3 * k - 2, 3 * k - 1, 3 * k];
const sum = (a) => a.reduce((x, y) => x + y, 0),
  mean = (a) => (a.length ? sum(a) / a.length : null);
const T28 = 2.048407141795244;
const tint = (a) => {
  const n = a.length,
    m = mean(a),
    s = Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / (n - 1)),
    h = (T28 * s) / Math.sqrt(n);
  return { n, m, lo: m - h, hi: m + h };
}; // n must be 29
const signP = (a, b) => {
  const n = a + b;
  if (!n) return 1;
  let c = 1,
    t = 0;
  for (let k = 0; k <= Math.min(a, b); k++) {
    t += c;
    c = (c * (n - k)) / (k + 1);
  }
  return Math.min(1, (2 * t) / 2 ** n);
};
const months = [...Array(NM)].map((_, j) => j + 1),
  counted = months.filter(full);
const diff = (f, i, x = "b13", y = "CR") => err(f, x, i) - err(f, y, i);
const foldRow = (f, k) => {
  const ok = foldMonths(k).filter(full),
    d = ok.map((i) => diff(f, i));
  return {
    fold: k,
    planned: 3,
    counted: ok.length,
    state: ok.length === 3 ? "complete" : ok.length ? "part missing" : "missing",
    b13: mean(ok.map((i) => err(f, "b13", i))),
    CR: mean(ok.map((i) => err(f, "CR", i))),
    base: mean(ok.map((i) => err(f, "BASE", i))),
    d: mean(d),
    lo: d.length ? Math.min(...d) : null,
    hi: d.length ? Math.max(...d) : null,
  };
};
// ---- B. Study preview ----
const preview = ({ h, m, feeds, builds, period = "read" }) => {
  const idx = period === "read" ? months : [34, 35],
    late = idx.filter((i) => i + h > 35); // outcome month not published by 15 Dec 2026
  const short =
    period === "read" && m > 0
      ? [...Array(11)]
          .map((_, j) => j + 1)
          .filter((k) => Math.max(0, 3 * k - 2 - h) < m)
          .flatMap(foldMonths)
      : [];
  const out = new Set([...late, ...short]),
    use = idx.filter((i) => !out.has(i));
  const cents = sum(feeds.flatMap((f) => builds.map((b) => CENTS[f + b])));
  return {
    planned: idx.length,
    tooLittleHistory: short.length,
    outcomeNotKnown: late.filter((i) => !short.includes(i)).length,
    tested: use.length,
    runs: use.length * feeds.length * builds.length,
    estimateCents: use.length * cents,
    maximumCents: 2 * use.length * cents,
    label: period === "read" ? "exploratory" : "not viewed before",
  };
};
const capCheck = (p, cap) =>
  cap === null || cap === ""
    ? "enter a limit"
    : !(cap > 0)
      ? "limit must be above zero"
      : !Number.isInteger(cap)
        ? "whole cents only"
        : p.estimateCents > cap
          ? "estimate above limit"
          : "within limit";
// ---- C. Free example, live ----
const EX = {
  A: {
    f: [95, 105, 95, 105, 95, 105],
    base: [100, 100, 100, 100, 100, 100],
    first: [94, 106, 94, 106, 94, 106],
    restated: [99, 101, 99, 101, 99, 101],
  },
  B: { f: [1, 3, 3, 6], base: [2, 2, 4, 4], first: [1, 2, 3, 4] },
};
const LOSS = { absolute: (e) => Math.abs(e), squared: (e) => e * e };
const allDraws = (d) => {
  const n = d.length,
    N = n ** n,
    ms = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    let x = c,
      s = 0;
    for (let j = 0; j < n; j++) {
      s += d[x % n];
      x = Math.floor(x / n);
    }
    ms[c] = s / n;
  }
  ms.sort();
  return { lo: ms[Math.floor(0.025 * N)], hi: ms[Math.min(N - 1, Math.ceil(0.975 * N) - 1)], draws: N };
};
const runExample = ({ set = "A", vintage = "first", loss = "absolute", baseline = "fixed", missing = [] }) => {
  const e = EX[set],
    y = e[vintage],
    L = LOSS[loss],
    rows = [],
    excluded = [],
    gone = [];
  e.f.forEach((f, j) => {
    const b = baseline === "fixed" ? e.base[j] : j ? y[j - 1] : null;
    if (b === null) {
      excluded.push(j + 1);
      return;
    }
    if (missing.includes(j + 1)) {
      gone.push(j + 1);
      return;
    }
    rows.push({
      p: j + 1,
      fold: Math.floor(j / 2) + 1,
      actual: y[j],
      f,
      b,
      ml: L(y[j] - f),
      bl: L(y[j] - b),
      d: L(y[j] - f) - L(y[j] - b),
    });
  });
  const d = rows.map((r) => r.d),
    iv = d.length > 1 ? allDraws(d) : null;
  const status = gone.length
    ? "incomplete"
    : !iv
      ? "inconclusive"
      : iv.hi < 0
        ? "better than baseline"
        : iv.lo > 0
          ? "worse than baseline"
          : "inconclusive";
  return {
    status,
    n: rows.length,
    excluded,
    missing: gone,
    model: mean(rows.map((r) => r.ml)),
    base: mean(rows.map((r) => r.bl)),
    d: mean(d),
    iv,
    unit: loss === "squared" ? "points squared" : "points",
    rows,
  };
};
// ---- D. Comparability ----
const KEYS = [
  ["cutoff", "Cutoff dates"],
  ["population", "Months tested"],
  ["loss", "Error measure"],
  ["costs", "Cost rule"],
  ["runtime", "Runtime"],
  ["target", "What is forecast"],
  ["kind", "Kind of model"],
];
const comparable = (a, b) => KEYS.filter(([k]) => a[k] !== b[k]).map(([, t]) => t);

const NM_ = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  RO = {
    RL: "R. Lindqvist sets up and runs studies.",
    MH: "M. Haddad reviews studies.",
    AO: "A. Okafor approves spending.",
    JP: "J. Park can only read.",
  };
const FN = { NL: "NL-A v5", DL: "DL-B v2", D3: "DL-B v3" },
  LATE = { NL: "1 day late", DL: "9 days late" },
  BN = { b13: "b13", CR: "CR-ALT" },
  TODAY = "15 Dec 2026";
const u0 = (n) => usd(Math.round(n)),
  sg = (n) => {
    const r = Math.round(n * 1000) / 1000;
    return (r > 0 ? "+" : "") + usd(r, Number.isInteger(r) ? 0 : (r * 100) % 1 ? 3 : 2);
  },
  sr = (n) => sg(Math.round(n)),
  nf = (n) => usd(n, Number.isInteger(n) ? 0 : 2);
const mE = (i) => {
    const [y, m, d] = monthEnd(i).split("-");
    return Number(d) + " " + MO[m - 1] + " " + y;
  },
  mon = (i) => MO[(i - 1) % 12],
  yr = (i) => 2024 + Math.floor((i - 1) / 12),
  bid = (i) => "B-" + String(i).padStart(2, "0"),
  foldT = (k) => mon(3 * k - 2) + " to " + mon(3 * k) + " " + yr(3 * k);
const cell = (f, b) => tint(counted.map((i) => err(f, b, i))),
  pair = (f, x, y) => {
    const d = counted.map((i) => diff(f, i, x, y)),
      w = d.filter((v) => v < 0).length;
    return Object.assign(tint(d), { w, o: d.length - w, p: signP(w, d.length - w) });
  };
const PR = { NL: pair("NL", "b13", "CR"), DL: pair("DL", "b13", "CR") },
  CL = {};
FEEDS.forEach((f) =>
  [...BUILDS, "BASE"].forEach((b) => {
    CL[f + b] = cell(f, b);
  }),
);
const FD = { NL: [], DL: [] };
FEEDS.forEach((f) => {
  for (let k = 1; k <= 11; k++) FD[f].push(foldRow(f, k));
});
const FAILS = Object.keys(FL).map((i) => ({ i: Number(i), f: FL[i][0], b: FL[i][1], w: FL[i][2] })),
  failT = (x) => bid(x.i) + " on " + FN[x.f] + " with " + BN[x.b] + " (" + (x.w === "cause unknown" ? x.w : "cause: the " + x.w) + ")";
const read = (x) =>
  x.hi < 0 ? "Better than the baseline" : x.lo > 0 ? "Worse than the baseline" : "Not clear: the interval includes zero";
const LIM = 12000,
  ST0 = { f: "both", b: "both", v: "first", ba: "last", h: "1", m: "0", p: "read", l: "abs", c: "5.00" },
  EX0 = { d: "all", v: "first", l: "absolute", b: "fixed" };
const num = (t) => {
    const x = String(t).trim().replace("\u2212", "-");
    if (!x) return null;
    return /\d/.test(x) && /^-?(\d{1,3}(,\d{3})+|\d+)?(\.\d*)?$/.test(x) ? Number(x.replace(/,/g, "")) : NaN;
  },
  MAXC = 999999999;
const cents = (t) => {
  const x = num(t);
  if (x === null || Number.isNaN(x)) return x;
  if (x <= 0) return x < 0 ? -1 : 0;
  return /\.\d{2}\d*[1-9]/.test(String(t)) ? Math.floor(x * 100) + 0.5 : Math.round(x * 100);
};
const VN = { v13: "MDL-0007 v1.3", v12: "MDL-0007 v1.2", m9: "MDL-0009 v0.2" },
  VH = {
    v13: "MDL-0007 v1.3, Atlas cash-flow & runway, build b13. See what a saved study shows, set up a new one, and run a free example.",
    v12: "MDL-0007 v1.2, Atlas cash-flow & runway. Read its saved check, or run a free example.",
    m9: "MDL-0009 v0.2, Atlas DCF valuation. No study can run for it yet. You can run a free example.",
  };
const pvw = (u) => {
  const nop = u.f === "D3",
    fs = u.f === "both" ? FEEDS : u.f === "D3" ? ["DL"] : [u.f],
    r = preview({ h: Number(u.h), m: Number(u.m), feeds: fs, builds: u.b === "both" ? BUILDS : ["b13"], period: u.p });
  return Object.assign(r, { nop });
};
const uErr = (u) => {
  const p = pvw(u),
    e = {},
    c = cents(u.c),
    k = Number.isNaN(c) ? "" : capCheck(p, c);
  if (p.nop) e.f = "No price is known for this feed, so there is no estimate. Choose NL-A v5 or DL-B v2, or wait for a price.";
  if (u.v === "rest")
    e.v =
      "These values were published after the cutoff. Use first-published values, or score against restated outcomes as a separate study.";
  if (u.ba === "none" && u.b === "b13")
    e.ba = "One build with no baseline has nothing to be compared with. Choose the baseline or add CR-ALT 2.1.";
  if (p.tested < 2)
    e.p =
      "At least two months are needed. " +
      (p.tested ? "Only 1 can be tested" : "None can be tested") +
      " at this horizon. " +
      (u.h === "1"
        ? "Wait for the December outcome: it is due on 1 Jan 2027 for NL-A and 9 Jan 2027 for DL-B."
        : "Choose a 1-month horizon and wait for the December outcome.");
  if (Number.isNaN(c)) e.c = "Use numbers only, for example 5.00 or 1,000.00.";
  else if (c > MAXC) e.c = "The limit can be at most USD " + c2(MAXC) + ".";
  else if (k === "enter a limit") e.c = "Enter a limit.";
  else if (k === "limit must be above zero") e.c = "The limit must be above zero.";
  else if (k === "whole cents only") e.c = "Use whole cents, for example 5.00.";
  else if (k === "estimate above limit" && !p.nop) e.c = "The estimate is above the limit. Raise the limit or test less.";
  return e;
};
const scopeT = (u) =>
  (u.f === "both" ? "NL-A v5 and DL-B v2" : FN[u.f]) +
  ", " +
  (u.b === "both" ? "b13 and CR-ALT" : "b13 only") +
  ", " +
  u.h +
  (u.h === "1" ? " month" : " months") +
  " ahead, " +
  pvw(u).tested +
  " months tested, " +
  (u.m === "0" ? "no least history" : u.m + " months of history first") +
  ", " +
  (u.l === "abs" ? "absolute" : "squared") +
  " error, " +
  (u.ba === "last" ? "baseline last month\u2019s cash" : "no baseline") +
  ", limit USD " +
  c2(cents(u.c));
const FLN = {
  f: "data feed",
  b: "builds",
  v: "input values",
  ba: "baseline",
  h: "horizon",
  m: "least history",
  p: "months",
  l: "error measure",
  c: "spending limit",
};
const nrm = (e) => (e.d === "small" ? { d: "small", v: "first", l: e.l, b: "fixed" } : { d: e.d, v: e.v, l: e.l, b: e.b }),
  sigE = (e) => JSON.stringify(nrm(e)),
  mem = {};
const calc = (e) => {
  const k = sigE(e);
  return (
    mem[k] ||
    (mem[k] = runExample({ set: e.d === "small" ? "B" : "A", vintage: e.v, loss: e.l, baseline: e.b, missing: e.d === "f3" ? [5, 6] : [] }))
  );
};
const nF = (e) => (e.d === "small" ? 2 : 3),
  exT = (e) =>
    (e.d === "small"
      ? "small set, own baseline"
      : (e.d === "f3" ? "six periods, fold 3 missing" : "six periods") +
        ", outcomes " +
        (e.v === "first" ? "as first published" : "restated") +
        ", baseline " +
        (e.b === "fixed" ? "fixed at 100" : "last period\u2019s outcome")) +
    ", " +
    e.l +
    " error";
const live = (a) => ["q", "r", "c"].includes(a.st),
  lastA = (x) => x.at[x.at.length - 1];
const aT = (a, e) =>
  ({
    q: "Queued",
    r: "Running fold " + a.f + " of " + nF(e),
    c: "Cancel requested",
    k: "Cancelled",
    i: "Interrupted",
    x: "Failed",
    w: "Result withheld",
    d: e.d === "f3" ? "Finished, with gaps" : "Completed",
  })[a.st];
const aW = (a, e) =>
  ({
    q: "Waiting for a worker.",
    r: "In progress.",
    c: "Waiting for the worker to confirm.",
    k: "Cancelled by R. Lindqvist.",
    i: "The worker stopped responding.",
    x: "The worker stopped responding. No attempts left.",
    w: "Access to the data ended during the run.",
    d: e.d === "f3" ? "Fold 3 had no outcomes." : "All folds scored.",
  })[a.st];
const RES = {
  "better than baseline": "Better than the baseline",
  "worse than baseline": "Worse than the baseline",
  inconclusive: "Not clear: could be chance",
  incomplete: "Finished, with gaps: not called better or worse",
};
const NEXT = {
  cutoff: "Rerun with the same cutoffs.",
  population: "Use the months both share, as a new study.",
  loss: "Score both with the same measure, as a new study.",
  costs: "Apply one cost rule to both, as a new study.",
  runtime: "Rerun both on the same setup.",
};
const SA = {
    cutoff: "Month-end",
    population: "29 months",
    loss: "Absolute",
    costs: "No trading cost",
    runtime: "Demo runtime 1",
    target: "Month-end cash",
    kind: "Forecast",
  },
  SB_ = { cutoff: "B-05 differs", population: "27 months", loss: "Squared", costs: "10 basis points a trade", runtime: "Another setup" };
const TOLR = [
  ["Line 1", 0.3, 0.3, "0.30"],
  ["Line 2", 100, 100.01, "100.01"],
  ["Line 3", null, null, ""],
];
const START = () => ({
  who: "RL",
  rv: {},
  org: false,
  da: true,
  fd: "NL",
  ba: false,
  jM: "",
  rev: false,
  op: "",
  fm: "",
  sk: "k",
  sd: "1",
  al: false,
  mv: "v13",
  co: "",
  tol: "0.01",
  l3: true,
  bk: [],
  ls: "",
  u: Object.assign({}, ST0),
  req: null,
  ap: null,
  no: [],
  hs: [],
  dr: "",
  drE: "",
  sM: "",
  aM: "",
  e: Object.assign({}, EX0),
  ex: [],
  cur: "",
  rM: "",
  pe: false,
  so: "",
  lM: "",
  cp: {},
  dM: "",
  naM: "",
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }

  back(o, id) {
    return () => {
      {
        const z = this.state,
          kp =
            Object.values(z.rv).some(Boolean) || !z.da
              ? Object.assign({ rv: Object.assign({}, z.rv, o.rv), da: z.da }, z.rv.RL && !o.rv ? { who: z.who } : {})
              : null;
        this.setState(
          Object.assign(
            START(),
            o,
            kp,
            {
              rz: Object.assign(
                {},
                z.rz,
                Object.fromEntries(
                  Object.keys(z.rv)
                    .filter((k) => z.rv[k])
                    .map((k) => [k, true]),
                ),
              ),
            },
            {
              tab: "primary",
              log: [{ t: "Loaded this tab’s example. The demo was reset first." + (kp ? " Access that was removed stays removed." : "") }],
            },
          ),
        );
      }
      setTimeout(() => {
        const e = this.root && this.root.querySelector('[id="' + id + '"]');
        if (e) e.focus();
      }, 120);
    };
  }
  renderVals() {
    const s = this.state;
    const m = (f) => Object.fromEntries(SCREEN_TABS.map((k) => [k, f(k)]));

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const me = NM_[s.who],
      acOk = !s.org && !s.rv[s.who],
      only = (who, what) => (s.who === who ? "" : RO[s.who] + " Only " + NM_[who] + " can " + what + ". Nothing changed.");
    const msg0 = { jM: "", sM: "", aM: "", rM: "", lM: "", dM: "" },
      hist = (t) => [...s.hs, { t: TODAY + ". " + t }];
    // folds
    const F = FD[s.fd],
      P0 = PR[s.fd],
      bw = P0.m < 0 ? "b13" : "CR",
      ko = F.filter((r) => r.state === "complete").length,
      gaps = F.filter((r) => r.state !== "complete");
    const gapT = gaps
      .map((r) => "F" + r.fold + (r.counted ? " counts " + r.counted + " of " + r.planned + " months" : " has no result"))
      .join("; ");
    const alt =
      "On " +
      FN[s.fd] +
      ", " +
      BN[bw] +
      " has the lower error in " +
      Math.max(P0.w, P0.o) +
      " of " +
      P0.n +
      " months. The average difference is USD " +
      u0(Math.abs(P0.m)) +
      ". " +
      gapT +
      ".";
    const open = (k, from) => () => {
        if (s.op === k) {
          set({ op: "", fm: "" });
          return;
        }
        set({ op: k, fm: from, al: s.al || Number(k.slice(1)) < 7 });
        foc("dw1549");
      },
      close = () => {
        const f = !s.al && /^row-F[1-6]$/.test(s.fm) ? s.fm.replace("row", "bar") : s.fm;
        set({ op: "", fm: "" });
        foc(f || "alt1549");
      };
    const lbl = (r) =>
      "F" +
      r.fold +
      ", " +
      foldT(r.fold) +
      ": " +
      (r.d === null ? "no result" : "average difference " + sr(r.d) + ", lowest month " + sr(r.lo) + ", highest " + sr(r.hi)) +
      ". Show evidence";
    const pc = (v) => ((v + LIM) / (2 * LIM)) * 100,
      mk = (r, pre) => ({
        k: "F" + r.fold,
        on: s.op === "F" + r.fold ? "true" : "false",
        lb: lbl(r),
        go: open("F" + r.fold, pre + r.fold),
        bd: s.op === "F" + r.fold ? "2px solid var(--prit)" : r.d === null ? "1px dashed var(--mu)" : "1px solid var(--control-border)",
        bg: s.op === "F" + r.fold ? "var(--s3)" : "var(--bg)",
      });
    const bars = F.map((r) =>
      Object.assign(
        mk(r, "bar-F"),
        { id: "bar-F" + r.fold, ok: r.d !== null, no: r.d === null, v: r.d === null ? "None" : sr(r.d) },
        r.d === null
          ? {}
          : {
              l: pc(r.lo).toFixed(1) + "%",
              t: (100 - pc(r.hi)).toFixed(1) + "%",
              w: (((r.hi - r.lo) / (2 * LIM)) * 100).toFixed(1) + "%",
              m: "calc(" + pc(r.d).toFixed(1) + "% - 1px)",
              mt: "calc(" + (100 - pc(r.d)).toFixed(1) + "% + 0px)",
              c: r.d < 0 ? "var(--prit)" : "var(--wa)",
            },
      ),
    );
    const key = { k: (r) => r.fold, a: (r) => r.b13, b: (r) => r.CR, d: (r) => r.d }[s.sk],
      dir = Number(s.sd),
      rowsF = (s.al ? [...F] : F.slice(6))
        .sort((x, y) => {
          const a = key(x),
            b = key(y);
          return a === null && b === null ? x.fold - y.fold : a === null ? 1 : b === null ? -1 : (a - b) * dir || x.fold - y.fold;
        })
        .map((r) =>
          Object.assign(mk(r, "row-F"), {
            rid: "row-F" + r.fold,
            mo: foldT(r.fold),
            ct: r.counted + " of " + r.planned,
            a: r.b13 === null ? "No result" : u0(r.b13),
            b: r.CR === null ? "No result" : u0(r.CR),
            d: r.d === null ? "No result" : sr(r.d),
            rg:
              r.d === null
                ? "No result"
                : r.lo === r.hi
                  ? sr(r.lo) + (r.counted > 1 ? " in every month" : "")
                  : sr(r.lo) + " to " + sr(r.hi),
          }),
        );
    const SN = { k: "fold", a: "b13 error", b: "CR-ALT error", d: "difference" },
      sortBy = (k) => () => set({ al: true, sk: k, sd: s.sk === k && s.sd === "1" ? "-1" : "1" });
    const on = s.op ? Number(s.op.slice(1)) : 0,
      FR = on ? F[on - 1] : null,
      mf = on ? foldMonths(on) : [],
      val = (f, b, i) => {
        const v = err(f, b, i);
        return v === null ? "Failed: " + (FL[i][2] === "cause unknown" ? "cause unknown" : "the " + FL[i][2]) : u0(v);
      };
    const ff = FAILS.filter((x) => mf.includes(x.i)),
      fdT = (f) => {
        const r = FD[f][on - 1];
        return FN[f] + ": " + (r.d === null ? "no result" : sr(r.d)) + ".";
      };
    // baseline
    const BASR = FEEDS.flatMap((f) =>
      BUILDS.map((b) => {
        const x = pair(f, b, "BASE");
        return {
          n: FN[f] + ", " + BN[b],
          d: sr(x.m) + " (" + sr(x.lo) + " to " + sr(x.hi) + ")",
          w: x.w + " of " + x.n + " months",
          t: read(x),
        };
      }),
    );
    const pool = (b) => mean(FEEDS.flatMap((f) => counted.map((i) => err(f, b, i))));
    // capability
    const kind = "Not for this kind of model",
      CAP = {
        v13: [
          ["rec", "Reconciliation", "Does it agree with an independent calculation?", "Available", ""],
          [
            "fc",
            "Forecast evaluation",
            "How close were past forecasts?",
            "Proposed, past months only",
            "Today the product shows no accuracy score for this model; reconciliation is its check. Scoring past forecasts here is demo data. Settings: horizon and least history, in the set-up below. STY-0112 scores past cash forecasts. The 2027 to 2028 plan has no outcomes yet, so it cannot be scored.",
          ],
          [
            "di",
            "Scenario diagnostics",
            "Are generated scenarios realistic?",
            kind,
            "This model is a fixed calculation and generates no scenarios. For a model that does, the settings would be the random starting points and the tail level.",
          ],
          [
            "st",
            "Strategy replay",
            "What would a trading rule have earned?",
            kind,
            "This model has no trading rule. For one that does, the settings would be trading costs and next-day fills.",
          ],
        ],
      };
    const VR = {
      v13: [
        "Reconciliation is the check for MDL-0007 v1.3. Scoring its past forecasts is proposed.",
        "Opened from the model page in PRJ-014, Atlas Runway Plan. Saved evidence: STY-0112.",
      ],
      v12: [
        "A new study cannot start: MDL-0007 v1.2 does not record its data cutoffs.",
        "Its saved check stays readable below: a reconciliation with 2 lines compared. Next step: use v1.3 for a new study.",
      ],
      m9: [
        "Nothing can run for MDL-0009 v0.2: the valuation calculator is not connected.",
        "It has no saved studies. Next step: use MDL-0007 v1.3, or try the free example below.",
      ],
    };
    const why = {
        v12: "This version does not record its data cutoffs, so a new study cannot start.",
        m9: "The valuation calculator is not connected.",
      }[s.mv],
      caps = CAP.v13.map(([k, t, q, r, b]) => {
        const own = k === "rec" || k === "fc",
          sv = k === "rec" && s.mv === "v12",
          rr = sv ? "Saved, read only" : why && own ? "Not available" : r;
        return Object.assign(ex(k, s.co, "cap-" + k), {
          t,
          s: q,
          r: rr,
          col: /^(Avail|Saved)/.test(rr) ? "var(--prit)" : "var(--mu)",
          b: sv
            ? "2 lines compared, and both agreed. You can read this check but not run it again on v1.2."
            : why && own
              ? why
              : b || "Setting: the tolerance, the largest difference you accept.",
          sv,
          rec: !why && k === "rec",
          tog: () => set({ co: s.co === k ? "" : k }),
        });
      });
    const tn = num(s.tol),
      tolE =
        tn === null
          ? "Enter a tolerance, for example 0.01."
          : Number.isNaN(tn)
            ? "Use numbers only, for example 0.01."
            : tn < 0
              ? "The tolerance must be zero or more."
              : tn > 1e6
                ? "The tolerance can be at most 1,000,000."
                : "",
      recF = (tv) =>
        TOLR.map(([i, a, b, bt], j) => {
          if (j === 2)
            return s.l3
              ? { i, a: "50", b: "50", d: "0", t: tv === null ? "Not judged" : "Agrees", x: 0 }
              : { i, a: "Not delivered", b: "50", d: "Not known", t: "Missing", x: null };
          const d = Math.round(Math.abs(a - b) * 1e9) / 1e9;
          return { i, a: String(a), b: bt, d: String(d), t: tv === null ? "Not judged" : d <= tv ? "Agrees" : "Does not agree", x: d };
        }),
      tv = tolE ? null : tn,
      rcl = recF(tv),
      rcs = recF(0.01).slice(0, 2);
    const vOk = acOk && s.mv === "v13";
    const bad = rcl.filter((r) => r.t === "Does not agree").map((r) => r.i.toLowerCase()),
      rcT =
        tv === null
          ? "No result without a tolerance."
          : !s.l3
            ? "Finished, with gaps: line 3 is missing." + (bad.length ? " " + bad.join(" and ").replace("l", "L") + " does not agree." : "")
            : bad.length
              ? bad.join(" and ").replace("l", "L") + " does not agree at this tolerance."
              : "All three lines agree at this tolerance.";
    // set-up
    const U = s.u,
      V_ = pvw(U),
      E = uErr(U),
      bad0 = Object.keys(E),
      est = "USD " + c2(V_.estimateCents),
      most = "USD " + c2(V_.maximumCents),
      cap = cents(U.c),
      sigU = (x) => JSON.stringify(Object.assign({}, x, { c: String(cents(x.c)) }));
    const su = {};
    Object.keys(ST0).forEach((k) => {
      su[k] = (ev) => {
        const v = ev.target.value,
          d = only("RL", "change this set-up");
        if (d) {
          set(Object.assign({}, msg0, { sM: d }));
          return;
        }
        const n = Object.assign({}, U, { [k]: v });
        if (sigU(n) === sigU(U)) {
          set({ u: n });
          return;
        }
        const o = { u: n, sM: "", aM: "", dr: "", drE: "" };
        if (s.req || s.ap) {
          const t = "Scope changed. " + (s.ap ? "Approval" : "Request for approval") + " cancelled.";
          act(
            t + " Changed: " + FLN[k] + ".",
            Object.assign(o, {
              req: null,
              ap: null,
              sM: t + " Ask again when the set-up is final. Changing it back does not restore it.",
              hs: hist("R. Lindqvist changed the " + FLN[k] + ". " + t),
            }),
          );
        } else set(o);
      };
    });
    const ask = () => {
      const d = only("RL", "ask for approval");
      if (d) {
        set(Object.assign({}, msg0, { aM: d }));
        foc("am1549");
        return;
      }
      if (bad0.length) {
        set({ aM: "", sM: "" });
        foc({ f: "f1549", v: "v1549", ba: "ba1549", p: "p1549", c: "c1549" }[bad0[0]]);
        return;
      }
      if (s.no.includes(sigU(U))) {
        set(Object.assign({}, msg0, { aM: "A. Okafor declined this exact set-up. Change something before you ask again." }));
        foc("am1549");
        return;
      }
      act(
        "Asked for approval (simulated).",
        Object.assign({}, msg0, {
          req: { sig: sigU(U) },
          ap: null,
          hs: hist("R. Lindqvist asked for approval: " + scopeT(U) + ", estimate " + est + "."),
        }),
      );
      foc("ap1549");
    };
    const dec = (y) => () => {
      const d =
        s.who === "RL"
          ? "R. Lindqvist asked for this, so cannot decide it. A. Okafor can. Nothing changed."
          : only("AO", "decide on spending");
      if (d) {
        set(Object.assign({}, msg0, { aM: d, drE: "" }));
        foc("am1549");
        return;
      }
      if (!s.dr.trim()) {
        set({ drE: "Give a reason. It is kept with the decision.", aM: "" });
        foc("dr1549");
        return;
      }
      act(
        "A. Okafor " + (y ? "approved" : "declined") + " the set-up (simulated).",
        Object.assign({}, msg0, {
          req: null,
          ap: y ? { sig: sigU(U) } : null,
          no: y ? s.no : [...s.no, sigU(U)],
          dr: "",
          drE: "",
          hs: hist(
            "A. Okafor " +
              (y ? "approved" : "declined") +
              ": " +
              scopeT(U) +
              ", estimate " +
              est +
              ". Reason: \u201c" +
              s.dr.trim() +
              "\u201d.",
          ),
        }),
      );
      foc("ap1549");
    };
    // free example
    const se = {};
    ["d", "v", "l", "b"].forEach((k) => {
      se[k] = (ev) => {
        const v = ev.target.value,
          d = only("RL", "change the example");
        if (d) {
          set(Object.assign({}, msg0, { rM: d }));
          return;
        }
        set({ e: Object.assign({}, s.e, { [k]: v }), rM: "" });
      };
    });
    const cur = s.ex.find((x) => x.id === s.cur),
      match = s.ex.find((x) => sigE(x.e) === sigE(s.e)),
      LA = cur ? lastA(cur) : null,
      upd = (id, f) => s.ex.map((x) => (x.id === id ? f(x) : x)),
      setA = (o) =>
        upd(cur.id, (x) => Object.assign({}, x, { at: x.at.map((a, i) => (i === x.at.length - 1 ? Object.assign({}, a, o) : a)) }));
    const usedUp = (x) => x && x.at.length > 2 && !live(lastA(x)) && lastA(x).st !== "d",
      nxB = (q) => {
        const x = s.ex.find((y) => sigE(y.e) === sigE(q)),
          dn = x && lastA(x).st === "d",
          up = usedUp(x);
        return s.da
          ? up
            ? x.id + " has no attempts left. Change a setting to start a new study."
            : dn
              ? "Access is back. " + x.id + " already has its result."
              : "Access is back. Run the free example with these settings."
          : "Ask the data owner for access." +
              (up ? " " + x.id + " has no attempts left, so change a setting too." : dn ? " " + x.id + " already has its result." : "");
      };
    const go1 = (e) => {
      const d = only("RL", "run it");
      const to = (t, o) => {
        set(Object.assign({}, msg0, { rM: t }, o || {}));
        foc("rm1549");
      };
      if (d) return to(d);
      const bt =
        "Blocked before it started. You no longer have access to this data, so no attempt was added. " +
        nxB(e) +
        " The request is kept under Reopen a saved study.";
      if (!s.da) {
        if (s.bk.some((q) => sigE(q) === sigE(e))) return to(bt);
        act("A run was blocked before it started.", Object.assign({}, msg0, { rM: bt, bk: [...s.bk, nrm(e)] }));
        foc("rm1549");
        return;
      }
      const bk = s.bk.filter((q) => sigE(q) !== sigE(e));
      const x = s.ex.find((q) => sigE(q.e) === sigE(e));
      if (!x) {
        const id = "EX-" + String(s.ex.length + 1).padStart(2, "0");
        act(
          "Queued " + id + ", attempt 1.",
          Object.assign({}, msg0, { ex: [...s.ex, { id, e: nrm(e), at: [{ st: "q", f: 0 }] }], cur: id, pe: false, bk }),
        );
        foc("rs1549");
        return;
      }
      const a = lastA(x),
        o = { cur: x.id, pe: s.cur === x.id && s.pe, bk };
      if (live(a)) return to(x.id + " is already under way with these settings. No attempt was added.", o);
      if (a.st === "d") return to(x.id + " already finished with these settings. Its first result is shown and no attempt was added.", o);
      if (x.at.length > 2) return to(x.id + " has no attempts left. Change a setting to start a new study.", o);
      act(
        "Queued " + x.id + ", attempt " + (x.at.length + 1) + ".",
        Object.assign({}, msg0, o, { ex: upd(x.id, (q) => Object.assign({}, q, { at: [...q.at, { st: "q", f: 0 }] })) }),
      );
      foc("rs1549");
    };
    const step = () => {
      const f = nF(cur.e);
      if (LA.st === "q") act("The worker started " + cur.id + ".", Object.assign({}, msg0, { ex: setA({ st: "r", f: 1 }) }));
      else if (LA.f < f) set(Object.assign({}, msg0, { ex: setA({ f: LA.f + 1 }) }));
      else {
        act(
          "The worker finished " + cur.id + (cur.e.d === "f3" ? ", with gaps" : "") + ".",
          Object.assign({}, msg0, { ex: setA({ st: "d" }) }),
        );
        foc("rs1549");
      }
    };
    const stop = () => {
      const x = cur.at.length > 2;
      act(
        "The worker stopped responding: " + cur.id + ", attempt " + cur.at.length + " " + (x ? "failed." : "was interrupted."),
        Object.assign({}, msg0, { ex: setA({ st: x ? "x" : "i" }) }),
      );
      foc("rs1549");
    };
    const cancel = () => {
        const d = only("RL", "cancel this run");
        if (d) {
          set(Object.assign({}, msg0, { rM: d }));
          foc("rm1549");
          return;
        }
        const q = LA.st === "q";
        act(cur.id + ": " + (q ? "cancelled." : "cancel requested."), Object.assign({}, msg0, { ex: setA({ st: q ? "k" : "c" }) }));
        foc("rs1549");
      },
      conf = () => {
        act(cur.id + ": the worker confirmed the cancel.", Object.assign({}, msg0, { ex: setA({ st: "k" }) }));
        foc("rs1549");
      };
    const show = (x) => lastA(x).st === "d" && s.da,
      left = cur ? 3 - cur.at.length : 0,
      RS = cur && show(cur) ? calc(cur.e) : null,
      nxA =
        (s.da ? "Run again. Attempt " : "Ask the data owner for access. Attempt ") +
        (cur ? cur.at.length + 1 : 2) +
        (s.da ? " starts" : " then starts") +
        " from fold 1.",
      noL =
        "No attempts are left. Next step: " +
        (s.da ? "" : "ask the data owner for access, then ") +
        "change a setting to start a new study.";
    const ivT = (r) => (r.iv ? sg(r.iv.lo) + " to " + sg(r.iv.hi) : "None: fewer than two periods"),
      av = (v) => (v === null ? "None" : nf(v) + " " + (v === 1 ? RS.unit.replace("points", "point") : RS.unit));
    const crT = !cur ? "" : LA.st === "d" ? (RS ? RES[RS.status] + "." : "Result withheld. No figures are shown.") : aT(LA, cur.e) + ".";
    const crN = !cur
      ? ""
      : {
          q: "A worker has not picked it up yet.",
          r: "Progress by fold is simulated. No result is shown until every fold is done.",
          c: "It stops when the worker confirms.",
          k: left ? nxA : noL,
          i: "The worker stopped responding. " + nxA + (left === 1 ? " It is the last one." : ""),
          x: noL,
          w:
            "Access to the data ended during the run. The attempt is kept, without figures. " +
            (!left ? noL : s.da ? "Next step: run again." : "Next step: ask the data owner for access."),
          d: !RS
            ? "You no longer have access to this data. Next step: ask the data owner for access."
            : RS.status === "incomplete"
              ? "Fold 3 has no outcomes. The averages cover the " + RS.n + " periods that were scored."
              : RS.status === "inconclusive"
                ? "The interval includes zero."
                : "The interval does not include zero.",
        }[LA.st];
    const twin =
        RS &&
        cur.e.d !== "small" &&
        s.ex.find((x) => x.id !== cur.id && show(x) && x.e.d === cur.e.d && x.e.l === cur.e.l && x.e.b === cur.e.b),
      lsn = twin
        ? "Same forecasts, different published outcomes: " +
          [cur, twin]
            .sort((a, b) => (a.e.v < b.e.v ? -1 : 1))
            .map((x) => x.id + " (" + (x.e.v === "first" ? "first published" : "restated") + ") gives " + sg(calc(x.e).d))
            .join(" and ") +
          " " +
          RS.unit +
          ". They are two studies, and both stay."
        : "";
    // saved studies
    const dlF = (name, rows) => {
      try {
        const b = new Blob([rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\r\n")], {
            type: "text/csv",
          }),
          a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } catch (e) {}
      act(
        "Made the demo file " + name + ".",
        Object.assign({}, msg0, {
          lM: "Your browser was asked to save " + name + ", " + (rows.length - 1) + " rows. It is a demo file and was not shared.",
        }),
      );
      foc("lm1549");
    };
    const styF = () =>
      dlF(
        "STY-0112-demo.csv",
        [["Fold", "Months", "Feed", "Counted", "b13, USD", "CR-ALT, USD", "Difference, USD", "Reason", "Receipt, not checked"]].concat(
          FEEDS.flatMap((f) =>
            FD[f].map((r) => [
              "F" + r.fold,
              foldT(r.fold),
              FN[f],
              r.counted + " of 3",
              r.b13 === null ? "No result" : Math.round(r.b13),
              r.CR === null ? "No result" : Math.round(r.CR),
              r.d === null ? "No result" : Math.round(r.d),
              "",
              "RCP-STY-0112-F" + String(r.fold).padStart(2, "0"),
            ]),
          ),
          FAILS.map((x) => [
            "F" + fold(x.i),
            bid(x.i),
            FN[x.f],
            "Not counted",
            ...BUILDS.map((b) => (b === x.b ? "Failed" : Math.round(err(x.f, b, x.i)))),
            "Not counted",
            "Failed run: " + (x.w === "cause unknown" ? x.w : "the " + x.w),
            "RCP-STY-0112-F" + String(fold(x.i)).padStart(2, "0"),
          ]),
        ),
      );
    const exF = (x) => () => {
      const r = show(x) ? calc(x.e) : null;
      const small = x.e.d === "small",
        D = EX[small ? "B" : "A"],
        hd = ["Item", "Value", "Detail"].concat(
          r ? ["Fold", "Forecast", "Baseline", "Outcome", "Forecast error", "Baseline error", "Difference"] : [],
        ),
        fix = small || x.e.b === "fixed";
      const top = [
        ["Study", x.id, "Free example, made-up data"],
        [
          "Example data",
          small ? "Small set, four periods" : x.e.d === "f3" ? "Six periods, fold 3 missing" : "Six periods",
          "1 period ahead",
        ],
        ["Outcomes", small ? "One set only" : x.e.v === "first" ? "As first published" : "Restated later", ""],
        ["Baseline", small ? "Its own baseline" : fix ? "Fixed at 100" : "Last period\u2019s outcome", ""],
        ["Error measure", x.e.l === "squared" ? "Squared error" : "Absolute error", x.e.l === "squared" ? "points squared" : "points"],
      ].concat(x.at.map((a, i) => ["Attempt " + (i + 1), aT(a, x.e), aW(a, x.e)]));
      const res = !r
        ? [["Result", "Not included", ["d", "w"].includes(lastA(x).st) ? "No figures you may see" : "No result yet"]]
        : [
            ["Result", RES[r.status], ""],
            ["Average forecast error", r.model, r.unit],
            ["Average baseline error", r.base, r.unit],
            ["Average difference", r.d, r.unit],
            ["95% interval, low", r.iv ? r.iv.lo : "None", r.unit],
            ["95% interval, high", r.iv ? r.iv.hi : "None", r.unit],
            ["Periods scored", r.n + " of " + D.f.length, ""],
          ].concat(
            D.f.map((f, j) => {
              const q = r.rows.find((w) => w.p === j + 1),
                fo = Math.floor(j / 2) + 1;
              return q
                ? ["Period " + q.p, "Scored", "", fo, q.f, q.b, q.actual, q.ml, q.bl, q.d]
                : [
                    "Period " + (j + 1),
                    ...(r.missing.includes(j + 1)
                      ? ["Missing", "No outcome", fo, f, fix ? D.base[j] : "Not used", "Missing"]
                      : ["Left out", "No earlier period", fo, f, "None", D[x.e.v][j]]),
                    "Not scored",
                    "Not scored",
                    "Not scored",
                  ];
            }),
          );
      dlF(
        x.id + "-demo.csv",
        [hd].concat(top, res).map((w) => hd.map((_, i) => (w[i] === undefined ? "" : w[i]))),
      );
    };
    const fdf = (e) => nF(e) + " folds of 2 periods",
      res1 = (x) =>
        show(x)
          ? RES[calc(x.e).status] + ", difference " + (calc(x.e).d === null ? "none" : sg(calc(x.e).d)) + " " + calc(x.e).unit
          : lastA(x).st === "d"
            ? "Withheld: no access to the data"
            : lastA(x).st === "w"
              ? "Withheld: access ended during attempt " +
                x.at.length +
                ". " +
                (x.at.length > 2 ? "No attempts are left." : s.da ? "Run again for a result." : "Ask the data owner for access.")
              : "None yet";
    const sts = (
      vOk
        ? [
            Object.assign(ex("STY", s.so, "sv-STY"), {
              dn: true,
              t: "STY-0112",
              s: "Month-end cash, two feeds and two builds",
              r: "Finished, with gaps",
              col: "var(--wa)",
              tog: () => set({ so: s.so === "STY" ? "" : "STY", lM: "" }),
              dl: styF,
              ex: false,
              op: () => {},
              d: kv([
                ["Runs", NM * 4 + " planned, " + FAILS.length + " failed"],
                ["Failed", FAILS.map(failT).join("; ")],
                ["Folds", "11 folds of 3 months, from Jan 2024"],
                ["Unit", "USD, absolute error, 1 month ahead"],
                ["Feeds used", "NL-A v5 and DL-B v2"],
                ["Newer data", "DL-B v3 is out. This study keeps v2; v3 needs its own study."],
                ["Review", s.rev ? "Saved for review on " + TODAY + " by R. Lindqvist (demo)" : "Not saved for review yet"],
              ]),
            }),
          ]
        : []
    ).concat(
      s.ex.map((x) =>
        Object.assign(
          ex(x.id, s.so, "sv-" + x.id),
          { dn: true },
          {
            t: x.id,
            s: "Free example: " + exT(x.e),
            r: lastA(x).st === "d" && !s.da ? "Result withheld" : aT(lastA(x), x.e),
            col: "var(--prit)",
            tog: () => set({ so: s.so === x.id ? "" : x.id, lM: "" }),
            dl: exF(x),
            ex: true,
            op: () => {
              set(Object.assign({}, msg0, { cur: x.id, pe: false }, s.who === "RL" ? { e: Object.assign({}, x.e) } : {}));
              foc("rs1549");
            },
            d: kv(
              x.at
                .map((a, i) => ["Attempt " + (i + 1), aT(a, x.e) + ". " + aW(a, x.e)])
                .concat([
                  ["Folds", fdf(x.e)],
                  ["Unit", x.e.l === "squared" ? "points squared" : "points"],
                  ["Result", res1(x)],
                ]),
            ),
          },
        ),
      ),
      s.bk.map((q) => {
        const m = s.ex.find((x) => sigE(x.e) === sigE(q)),
          id = "BK-" + [q.d, q.v, q.l, q.b].join("-");
        return Object.assign(ex(id, s.so, "sv-" + id), {
          t: "Blocked request" + (m ? " for " + m.id : ""),
          s: "Free example: " + exT(q),
          r: "Blocked, no attempt used",
          col: "var(--wa)",
          tog: () => set({ so: s.so === id ? "" : id, lM: "" }),
          dn: false,
          ex: false,
          dl: () => {},
          op: () => {},
          d: kv([
            ["When", TODAY + ", by R. Lindqvist"],
            ["Reason", "No access to the example data"],
            ["Next step", nxB(q)],
          ]),
        });
      }),
    );
    const keepV = () => ({
        who: s.who,
        rv: s.rv,
        rz: s.rz,
        org: s.org,
        da: s.da,
        u: s.u,
        req: s.req,
        ap: s.ap,
        no: s.no,
        hs: s.hs,
        rev: s.rev,
        e: s.e,
        ex: s.ex,
        cur: s.cur,
        mv: s.mv,
        bk: s.bk,
        ls: s.ls,
      }),
      reload = () => {
        const l = [...(vOk ? ["STY-0112"] : []), ...s.ex.map((x) => x.id)],
          n = l.length;
        act(
          "Reloaded the page (demo).",
          Object.assign(START(), keepV(), {
            so: s.so,
            log: [...(s.log || []), { t: "Reloaded the page (demo)." }],
            lM:
              "Reloaded. " +
              (n
                ? (n === 1 ? l[0] + " is" : "All " + n + " studies are") + " still here, with the same attempts, folds, units and reasons."
                : "There are still no studies here.") +
              (s.bk.length ? " Blocked requests are kept too." : "") +
              " Kept in this demo only.",
          }),
        );
        foc("lm1549");
      };
    // compare
    const cb = Object.assign({}, SA);
    Object.keys(SB_).forEach((k) => {
      if (s.cp[k]) cb[k] = SB_[k];
    });
    const dfs = comparable(SA, cb),
      cmr = KEYS.filter(([k, t]) => dfs.includes(t)).map(([k, t]) => ({
        a: t === "Runtime" ? "Software setup" : t,
        b: SA[k],
        c: cb[k],
        d: NEXT[k],
      }));
    // access
    const wipe = (o, t, m) => {
        set(Object.assign(START(), keepV(), o, { log: [{ t }], dM: m || "" }));
      },
      acF = () => {
        const w = s.who;
        if (s.org) {
          set({ dM: "Switch back to Northwind Analytics first." });
          foc("dm1549");
          return;
        }
        if (s.rv[w]) {
          wipe(
            Object.assign(
              { rv: Object.assign({}, s.rv, { [w]: false }), rz: Object.assign({}, s.rz, { [w]: false }) },
              w === "RL" ? { ls: "" } : {},
            ),
            "Project access was given back.",
            "Access is back for " +
              me +
              ". " +
              ((s.rz || {})[w]
                ? "An example was loaded in between, which reset the demo."
                : w === "RL" && s.ls
                  ? s.ls + " Everything else you saved is unchanged."
                  : "Saved studies and attempts are unchanged."),
          );
          foc("dm1549");
          return;
        }
        const o = { rv: Object.assign({}, s.rv, { [w]: true }) };
        if (w === "RL") {
          Object.assign(o, {
            ls: [
              ...s.ex.filter((x) => live(lastA(x))).map((x) => x.id + " attempt " + x.at.length + " stays withheld."),
              s.ap ? "The approval was cancelled." : s.req ? "The approval request was cancelled." : "",
              JSON.stringify(U) !== JSON.stringify(ST0) ? "The set-up was put back to its first values." : "",
              sigE(s.e) !== sigE(EX0) ? "The example settings were put back to their first values." : "",
            ]
              .filter(Boolean)
              .join(" "),
            u: Object.assign({}, ST0),
            e: Object.assign({}, EX0),
            ex: s.ex.map((x) =>
              live(lastA(x))
                ? Object.assign({}, x, { at: x.at.map((a, i) => (i === x.at.length - 1 ? Object.assign({}, a, { st: "w" }) : a)) })
                : x,
            ),
          });
          if (s.req || s.ap)
            Object.assign(o, {
              req: null,
              ap: null,
              hs: hist("R. Lindqvist lost access. " + (s.ap ? "Approval" : "Request for approval") + " cancelled."),
            });
        }
        wipe(o, "Project access was removed.");
        foc("na1549");
      },
      orF = () => {
        const n = !s.org;
        wipe(
          { org: n },
          n ? "Switched to another organisation." : "Switched back to Northwind Analytics.",
          n ? "" : "Back in Northwind Analytics." + (s.rv[s.who] ? "" : " Saved studies are unchanged."),
        );
        foc(n ? "na1549" : s.rv[s.who] ? "na1549" : "dm1549");
      };
    const daF = () => {
      const n = !s.da,
        wh = s.ex.flatMap((x) => x.at.map((a, i) => (a.st === "w" ? x.id + " attempt " + (i + 1) : ""))).filter(Boolean),
        whT = !wh.length
          ? ""
          : wh.length > 3
            ? " " + wh.length + " attempts that lost access stay withheld."
            : " " +
              (wh.length > 1 ? wh.slice(0, -1).join(", ") + " and " : "") +
              wh[wh.length - 1] +
              (wh.length > 1 ? " stay" : " stays") +
              " withheld.";
      act(
        "Access to the example data: " + (n ? "given back." : "removed."),
        Object.assign({}, msg0, {
          da: n,
          pe: false,
          dM: n
            ? "Access to the example data is back." + (acOk ? whT : "")
            : "Access to the example data is off. Its results are hidden and a new run is blocked before it starts.",
          ex: n
            ? s.ex
            : s.ex.map((x) =>
                live(lastA(x))
                  ? Object.assign({}, x, { at: x.at.map((a, i) => (i === x.at.length - 1 ? Object.assign({}, a, { st: "w" }) : a)) })
                  : x,
              ),
        }),
      );
    };
    const old = () => {
      if (acOk) {
        act("Opened an old link to fold F11.", Object.assign({}, msg0, { mv: "v13", co: "", op: "F11", fm: "row-F11" }));
        foc("dw1549");
      } else {
        set({
          naM: "The old link was blocked. It opens nothing here and does not say what it pointed to.",
          log: [...(s.log || []), { t: "An old link was blocked." }],
        });
        foc("na1549");
      }
    };
    const bO = !bad0.filter((k) => k !== "c").length,
      naT0 = s.org ? "Nothing from the other organisation is shown here." : me + " cannot open this project.",
      naN =
        "Figures, evidence and open links were cleared. Next step: " +
        (s.org ? "switch back to your own organisation." : "ask the project owner for access.");
    // without access the activity list keeps only what says nothing about the project
    const lgN = (s.log || [])
      .filter((l) => /^(Loaded this tab|Project access was |Switched |An old link was blocked|Access to the example data: )/.test(l.t))
      .concat(acOk ? [] : [{ t: "Other actions are not listed here without access." }]);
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
        is: m((k) => s.tab === k && (k === "primary" || acOk)),
        noT: !acOk && s.tab !== "primary",
        noH: "This study is not available to you",
        noP_: naT0 + " " + naN,
        acOk,
        acNo: !acOk,
        home: !s.org,
        orgN: s.org ? "Another organisation (demo)" : "Northwind Analytics (demo)",
        hdO: acOk && !["denied", "loading"].includes(s.tab),
        hdN: !(acOk && !["denied", "loading"].includes(s.tab)),
        kM: counted.length + " of " + NM,
        kMs: NM - counted.length + " months had a failed run",
        kF: ko + " of 11",
        kFs: gaps.map((r) => foldT(r.fold) + (r.counted ? " part missing" : " no result")).join(", "),
        kE: V_.nop ? "Not known" : !V_.tested ? "No estimate" : est,
        kEs: V_.nop
          ? "no price for this feed"
          : !V_.tested
            ? "no month can be tested"
            : !bO
              ? "this set-up cannot start"
              : (s.ap ? "approved (demo)" : s.req ? "waiting for approval" : "not approved") + "; no paid run is available",
        ans:
          PR.NL.m < 0 !== PR.DL.m < 0
            ? "It depends on the data feed, so neither build wins overall."
            : "The same build is better on both feeds.",
        ansR: FEEDS.map((f) => {
          const x = PR[f],
            w = x.m < 0 ? "b13" : "CR";
          return (
            "On " +
            FN[f] +
            " (" +
            LATE[f] +
            "), " +
            (w === "CR" ? "the challenger CR-ALT" : "b13") +
            " is closer: USD " +
            u0(Math.abs(x.m)) +
            " less error on average, and better in " +
            Math.max(x.w, x.o) +
            " of " +
            x.n +
            " months."
          );
        }).join(" "),
        m22: FEEDS.map((f) => {
          const x = PR[f],
            q = (b) => u0(CL[f + b].m) + " (" + u0(CL[f + b].lo) + " to " + u0(CL[f + b].hi) + ")";
          return {
            f: FN[f] + ", " + LATE[f],
            a: q("b13"),
            b: q("CR"),
            d: sr(x.m) + " (" + sr(x.lo) + " to " + sr(x.hi) + ")",
            w: x.hi < 0 ? "b13" : x.lo > 0 ? "CR-ALT" : "Not clear",
          };
        }),
        chance:
          "A split of " +
          Math.max(PR.NL.w, PR.NL.o) +
          " to " +
          Math.min(PR.NL.w, PR.NL.o) +
          " is unlikely by chance (p = " +
          PR.NL.p.toFixed(3) +
          " on each feed).",
        baT: s.ba ? "on" : "off",
        baP: s.ba ? "true" : "false",
        baO: s.ba,
        baF: () => set({ ba: !s.ba }),
        bas: BASR,
        baN:
          "The baseline has an average error of USD " +
          u0(CL.NLBASE.m) +
          " (" +
          u0(CL.NLBASE.lo) +
          " to " +
          u0(CL.NLBASE.hi) +
          ") on both feeds. A minus sign means better than the baseline.",
        pool:
          "Averaged over both feeds, b13 is at USD " +
          u0(pool("b13")) +
          " and CR-ALT at USD " +
          u0(pool("CR")) +
          ". That would name one winner and hide a gap of USD " +
          u0(Math.abs(PR.NL.m)) +
          " one way and USD " +
          u0(Math.abs(PR.DL.m)) +
          " the other.",
        li1: NM - counted.length + " of " + NM + " months do not count, because at least one run failed.",
        li2:
          gaps
            .map(
              (r) =>
                "F" +
                r.fold +
                " (" +
                foldT(r.fold) +
                ")" +
                (r.counted ? " counts " + r.counted + " of " + r.planned + " months" : " has no result"),
            )
            .join("; ") + ". F1 to F11 are folds: groups of three test months.",
        who: s.who,
        whoN: me,
        setWho: (e) => {
          const w = e.target.value,
            was = !!s.rv[s.who],
            now = !!s.rv[w];
          set(Object.assign({}, msg0, { who: w, dr: "", drE: "", naM: "" }));
          if (was !== now) foc(now ? "na1549" : "who1549");
        },
        revN: !s.rev,
        revT: s.rev ? "Saved for M. Haddad to review, " + TODAY + " (demo). STY-0112 is fixed, so what was saved cannot change." : "",
        jM: s.jM,
        save: () => {
          const d = only("RL", "save a study for review");
          if (d) {
            set(Object.assign({}, msg0, { jM: d }));
            foc("jm1549");
            return;
          }
          act("Saved STY-0112 for review (demo). Nothing was sent.", Object.assign({}, msg0, { rev: true }));
          foc("rv1549");
        },
        feeds: FEEDS.map((f) => ch(s.fd === f, FN[f] + ", " + LATE[f], () => set({ fd: f }))),
        alt,
        bars,
        sch: "USD " + u0(-LIM) + " to " + u0(LIM),
        sc: "USD " + u0(LIM) + " to " + u0(-LIM),
        fr: rowsF,
        soT:
          (s.al ? "All 11 folds." : "The 5 latest folds of 11.") +
          " Sorted by " +
          SN[s.sk] +
          ", " +
          (s.sk === "k"
            ? dir > 0
              ? "earliest first."
              : "latest first."
            : (dir > 0 ? "lowest first." : "highest first.") + " A fold with no result is always last."),
        so: Object.fromEntries(["k", "a", "b", "d"].map((k) => [k, sortBy(k)])),
        as: Object.fromEntries(["k", "a", "b", "d"].map((k) => [k, s.sk !== k ? "none" : dir > 0 ? "ascending" : "descending"])),
        ar: Object.fromEntries(["k", "a", "b", "d"].map((k) => [k, s.sk !== k ? "" : dir > 0 ? " \u2191" : " \u2193"])),
        sk: s.sk,
        setSk: (e) => set({ al: true, sk: e.target.value }),
        sd: s.sd,
        setSd: (e) => set({ al: true, sd: e.target.value }),
        alT: s.al ? "on" : "off",
        alP: s.al ? "true" : "false",
        alF: () => set(s.al ? { al: false, sk: "k", sd: "1" } : { al: true }),
        dwO: !!on,
        dwK: (e) => {
          if (e.key === "Escape") close();
        },
        dwC: close,
        dwR: () => {
          if (!s.al && on < 7) set({ al: true });
          foc("row-" + s.op);
        },
        dw: FR
          ? {
              t: "Evidence for F" + on + ", " + foldT(on),
              s: FR.counted + " of 3 months counted. Average difference, b13 minus CR-ALT: " + fdT("NL") + " " + fdT("DL"),
              r: "RCP-STY-0112-F" + String(on).padStart(2, "0"),
              l: ff.length
                ? "It lists " +
                  (ff.length === 1 ? "1 failed run" : ff.length + " failed runs") +
                  ": " +
                  ff.map(failT).join("; ") +
                  ". Values that did finish are shown but enter no average."
                : "It lists no failed runs.",
            }
          : { t: "", s: "", r: "", l: "" },
        dwm: mf.map((i) => ({
          i: bid(i),
          c: mE(i),
          a1: val("NL", "b13", i),
          a2: val("NL", "CR", i),
          a3: val("DL", "b13", i),
          a4: val("DL", "CR", i),
          a5: u0(err("NL", "BASE", i)),
          y: full(i) ? "Yes" : "No",
        })),
        vers: [
          ["v13", "MDL-0007 v1.3"],
          ["v12", "MDL-0007 v1.2"],
          ["m9", "MDL-0009 v0.2"],
        ].map(([k, t]) =>
          ch(s.mv === k, t, () => {
            if (k === s.mv) return;
            set(Object.assign({}, msg0, { mv: k, co: "", op: "", fm: "" }));
            foc("cp1549");
          }),
        ),
        vOk,
        vNo: acOk && !vOk,
        vWhy: why || "",
        rcs,
        vH: VH[s.tab === "empty" ? "m9" : ["next", "stale", "recovery"].includes(s.tab) ? "v13" : s.mv],
        svO: !vOk,
        svN:
          "No saved studies for " +
          VN[s.mv] +
          "." +
          (s.mv === "v12" ? " Its saved reconciliation is in the card on what this model can be checked for." : "") +
          (s.ex.length + s.bk.length ? " Free examples are listed because they need no model." : ""),
        cpT: VR[s.mv][0],
        cpE: VR[s.mv][1],
        caps,
        tol: s.tol,
        setTol: (e) => set({ tol: e.target.value }),
        l3: s.l3,
        setL3: () => set({ l3: !s.l3 }),
        rcl,
        rcT,
        u: U,
        su,
        err: { f: E.f || "", v: E.v || "", ba: E.ba || "", p: E.p || "", c: E.c || "", dr: s.drE, tol: tolE },
        sM: s.sM,
        pv: kv([
          ["Left out", V_.tooLittleHistory + " with too little history, " + V_.outcomeNotKnown + " with no outcome yet"],
          ["Months tested", V_.tested + " of " + V_.planned + " planned; " + V_.runs + " runs"],
          ["Estimate", V_.nop ? "Not known: no price for DL-B v3" : !V_.tested ? "No estimate: no month can be tested" : est],
          [
            "Most it could cost",
            V_.nop
              ? "Not known"
              : !V_.tested
                ? "No estimate: no month can be tested"
                : most + ", if every run is tried twice" + (cap > 0 && V_.maximumCents > cap ? ". That is above your limit." : ""),
          ],
        ]),
        pvN:
          U.p === "read"
            ? "Exploratory: these months were already seen in STY-0112. A new study on them cannot confirm a result."
            : "These months have not been viewed, but " +
              (V_.tested ? "only " + V_.tested + " of " + V_.planned : "none") +
              " can be tested yet.",
        apT: s.ap
          ? "Approved by A. Okafor on " + TODAY + " for this exact set-up, up to USD " + c2(cap) + " (simulated)."
          : s.req
            ? "Waiting for A. Okafor to decide on this exact set-up."
            : bad0.length
              ? "Not ready to ask. Fix the marked " + (bad0.length === 1 ? "field" : "fields") + " first."
              : s.no.includes(sigU(U))
                ? "Declined by A. Okafor. Change something before you ask again."
                : "Not approved. R. Lindqvist asks and A. Okafor decides.",
        apA: !s.req && !s.ap,
        apD: !!s.req,
        ask,
        dr: s.dr,
        setDr: (e) => {
          const d =
            s.who === "AO"
              ? ""
              : s.who === "RL"
                ? "R. Lindqvist asked for this, so cannot decide it. A. Okafor can. Nothing changed."
                : only("AO", "decide on spending");
          set(d ? { aM: d } : { dr: e.target.value, drE: "", aM: "" });
        },
        appr: dec(true),
        decl: dec(false),
        aM: s.aM,
        hasH: s.hs.length > 0,
        hs: s.hs,
        e: s.e,
        se,
        eA: s.e.d !== "small",
        eS: s.e.d === "small",
        eN:
          (match ? "These settings are " + match.id + "." : "These settings would open a new study.") +
          " Folds: " +
          (s.e.d === "small" ? "periods 1 to 2 and 3 to 4." : "periods 1 to 2, 3 to 4 and 5 to 6.") +
          " Up to 3 attempts.",
        run: () => go1(s.e),
        rM: s.rM,
        lsn,
        noR: !cur,
        hasR: !!cur,
        again: () => go1(cur.e),
        step,
        stop,
        cancel,
        conf,
        cr: cur
          ? {
              id: cur.id,
              h: cur.id + ", " + exT(cur.e),
              t: crT,
              n: crN,
              can: LA.st === "q" || LA.st === "r",
              ag: ["k", "i", "w"].includes(LA.st) && left > 0,
              res: !!RS,
              wk: live(LA),
              nx: LA.st === "q" || LA.st === "r",
              nT:
                LA.st === "q"
                  ? "Worker starts the run"
                  : LA.f < nF(cur.e)
                    ? "Worker finishes fold " + LA.f
                    : "Worker finishes the last fold",
              sp: LA.st === "r",
              cf: LA.st === "c",
              u: RS ? RS.unit : "",
              z: RS
                ? RS.iv && RS.iv.lo === RS.iv.hi
                  ? "The interval has no width: this is made-up data with no variation."
                  : RS.iv
                    ? "Interval: every possible redraw of the " + RS.n + " periods was listed."
                    : ""
                : "",
              d: RS
                ? kv([
                    ["Forecast error", av(RS.model)],
                    ["Baseline error", av(RS.base)],
                    [
                      "Difference",
                      RS.d === null
                        ? "None"
                        : sg(RS.d) +
                          " " +
                          RS.unit +
                          (RS.d < 0 ? ", lower than the baseline" : RS.d > 0 ? ", higher than the baseline" : ""),
                    ],
                    ["95% interval", ivT(RS)],
                    ["Periods scored", RS.n + " of " + (RS.n + RS.excluded.length + RS.missing.length)],
                    ["Left out", RS.excluded.length ? "Period " + RS.excluded.join(", ") + ": no earlier period" : "None"],
                    ["Missing", RS.missing.length ? "Periods " + RS.missing.join(" and ") : "None"],
                  ])
                : [],
            }
          : { id: "", h: "", t: "", n: "", nT: "", u: "", z: "", d: [] },
        ats: cur
          ? cur.at.map((a, i) => ({
              n: "Attempt " + (i + 1),
              t: LA === a && a.st === "d" && !s.da ? "Finished; result withheld" : aT(a, cur.e),
              w: aW(a, cur.e),
            }))
          : [],
        peT: s.pe ? "on" : "off",
        peP: s.pe ? "true" : "false",
        perO: !!RS && s.pe,
        peF: () => set({ pe: !s.pe }),
        per: RS
          ? RS.rows.map((r) => ({
              p: String(r.p),
              f: String(r.fold),
              a: nf(r.f),
              b: nf(r.b),
              y: nf(r.actual),
              m: nf(r.ml),
              n: nf(r.bl),
              d: sg(r.d),
            }))
          : [],
        sts,
        lM: s.lM,
        reload,
        cps: [
          ["cutoff", "Other cutoff in May 2024"],
          ["population", "27 months, not 29"],
          ["loss", "Squared error"],
          ["costs", "10 basis points a trade"],
          ["runtime", "Other setup"],
        ].map(([k, t]) => ch(!!s.cp[k], t, () => set({ cp: Object.assign({}, s.cp, { [k]: !s.cp[k] }) }))),
        cmO: dfs.length > 0,
        cmr,
        cmT: dfs.length ? "These studies cannot be compared. No difference is shown." : "These studies can be compared.",
        cmP: dfs.length
          ? (dfs.length === 1 ? "1 field differs." : dfs.length + " fields differ.") +
            (s.cp.loss ? " Absolute and squared errors are not on the same scale." : "")
          : "Every field matches, so a difference may be shown.",
        naT: s.naM || naT0,
        naN,
        log: acOk ? s.log || [] : lgN,
        logNone: !(acOk ? s.log || [] : lgN).length,
        acT: s.org ? "not in this organisation" : s.rv[s.who] ? "removed" : "on",
        acP: acOk ? "true" : "false",
        acF,
        orP: s.org ? "true" : "false",
        orF,
        daT: s.da ? "on" : "off",
        daP: s.da ? "true" : "false",
        daF,
        old,
        dM: s.dM,
        back: {
          next: this.back({ op: "F11", fm: "row-F11" }, "dw1549"),
          emp: this.back({ mv: "m9" }, "cp1549"),
          den: this.back({ rv: { RL: true } }, "na1549"),
          stale: this.back({ u: Object.assign({}, ST0, { f: "D3" }) }, "f1549"),
          rec: this.back({ ex: [{ id: "EX-01", e: Object.assign({}, EX0), at: [{ st: "i", f: 2 }] }], cur: "EX-01" }, "rs1549"),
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
