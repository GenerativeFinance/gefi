// #1559 Forecast revision comparison with linked review: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const PN = { RL: "R. Lindqvist", AO: "A. Okafor", MH: "M. Haddad", JP: "J. Park" },
  CLOCK = "2026-12-15 11:00",
  CUT0 = "2026-12-14 17:00",
  SIGNED = "2026-12-14 18:05";
const FLOOR = 10000,
  FLOORC = 1000000,
  OPENC = 12500000 - 4000000,
  T0 = "2026-12-14",
  WEEKS = 13,
  LASTD = "2027-03-14";
const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const weeks = Array.from({ length: WEEKS }, (_, i) => ({ from: add(T0, 7 * i), to: add(T0, 7 * i + 6) }));
function path({ receiptOn, payroll = 12000000, draw = 0, drawOn = "2026-12-15" }) {
  const ev = [
    { id: "PAY-0115", on: "2027-01-15", amt: -payroll, order: 1 },
    { id: "BILL-0288", on: "2027-01-26", amt: -2000000, order: null },
    { id: "RCV-0442", on: receiptOn, amt: 12000000, order: receiptOn === "2027-01-15" ? 2 : null },
  ];
  if (draw) ev.push({ id: "draw", on: drawOn, amt: draw, order: null });
  let bal = OPENC;
  const days = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const d = add(T0, i),
      t = ev.filter((e) => e.on === d),
      open = bal;
    bal += t.reduce((a, e) => a + e.amt, 0);
    const known = t.filter((e) => e.order !== null).sort((a, b) => a.order - b.order),
      free = t.filter((e) => e.order === null).map((e) => e.amt);
    const rec = free.filter((x) => x > 0).reduce((a, b) => a + b, 0),
      pay = free.filter((x) => x < 0).reduce((a, b) => a + b, 0);
    let worst = open + pay,
      best = open + rec,
      run = open;
    for (const e of known) {
      run += e.amt;
      worst = Math.min(worst, run + pay);
      best = Math.min(best, run + rec);
    }
    days.push({ d, close: bal, lowWorst: Math.min(open, worst, bal), lowBest: Math.min(open, best, bal) });
  }
  const wk = weeks.map((w) => {
    const x = days.filter((q) => q.d >= w.from && q.d <= w.to);
    return { ...w, low: Math.min(...x.map((q) => q.lowWorst)), close: x[x.length - 1].close };
  });
  const lo = Math.min(...days.map((q) => q.lowBest)),
    hi = Math.min(...days.map((q) => q.lowWorst)),
    fb = days.find((q) => q.lowWorst < FLOORC);
  return {
    id: [receiptOn, payroll, draw, draw ? drawOn : ""].join(),
    wk,
    needMin: Math.max(0, FLOORC - lo),
    needMax: Math.max(0, FLOORC - hi),
    lowest: hi,
    firstBelow: fb ? fb.d : null,
    weeksLow: wk.filter((w) => w.low < FLOORC).map((w) => w.from),
    weeksClose: wk.filter((w) => w.close < FLOORC).map((w) => w.from),
    below: days.filter((q) => q.close < FLOORC).map((q) => q.d),
    daysClose: days.filter((q) => q.close < FLOORC).length,
    end: bal,
  };
}
const ROWS = [
  ["F01", "Alder", "forecast", 30000, 24000, 8000, 6000, 6000, 12],
  ["F02", "Alder", "forecast", 40000, 40000, 34000, 36000, 36000, 6],
  ["F03", "Birch", "forecast", 5000, 5000, 14000, 4000, 4000, 9],
  ["F04", "Cedar", "forecast", 28000, 28000, 9000, 25000, 25000, 15],
  ["F05", "Cedar", "forecast", 22000, 15000, 12000, 8000, 8000, null],
  ["F06", "Dune", "forecast", 18000, 12000, 7000, 9000, 11000, 10],
  ["F07", "Elm", "forecast", 50000, 50000, 44000, 41000, 41000, 4],
  ["F08", "Birch", "needs_rerun", 26000, 11000, 9000, 10000, 10000, 8],
  ["F09", "Dune", "intervention", 4000, 3000, 2000, 48000, 48000, 14],
  ["F10", "Elm", "scenario", null, null, 20000, 20000, 20000, null],
  ["F11", "Alder", "not_observed", 25000, 21000, 17000, null, null, 5],
].map((r) => ({ id: r[0], co: r[1], kind: r[2], orig: r[3], rerun: r[4], adj: r[5], first: r[6], latest: r[7], min: r[8] }));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const med = (a) => {
  if (!a.length) return null;
  a = [...a].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
function score({ vintage = "first", rerun = false, rows = ROWS } = {}) {
  if (new Set(rows.map((r) => r.id)).size !== rows.length) return { refused: "duplicate" };
  const s = rows.filter((r) => r.kind === "forecast" || (rerun && r.kind === "needs_rerun"));
  const one = (k) => {
    const v = {
      bias: mean(s.map((r) => r[k] - r[vintage])),
      mae: mean(s.map((r) => Math.abs(r[k] - r[vintage]))),
      gaps: 0,
      missed: 0,
      alerts: 0,
      falseAlerts: 0,
      caught: 0,
    };
    for (const r of s) {
      const g = r[vintage] < FLOOR,
        a = r[k] < FLOOR;
      v.gaps += g;
      v.alerts += a;
      v.missed += g && !a;
      v.falseAlerts += a && !g;
      v.caught += a && g;
    }
    return v;
  };
  const d = s.map((r) => ({ co: r.co, x: Math.abs(r.adj - r[vintage]) - Math.abs(r.rerun - r[vintage]) }));
  const cos = [...new Set(d.map((x) => x.co))].sort(),
    sum = cos.map((c) => d.filter((x) => x.co === c).reduce((a, x) => a + x.x, 0)),
    n = cos.map((c) => d.filter((x) => x.co === c).length);
  const G = cos.length,
    N = G ** G,
    out = [];
  for (let i = 0; i < N; i++) {
    let k = i,
      a = 0,
      b = 0;
    for (let j = 0; j < G; j++) {
      const q = k % G;
      k = (k - q) / G;
      a += sum[q];
      b += n[q];
    }
    out.push(a / b);
  }
  out.sort((a, b) => a - b);
  const lo = out[Math.max(0, Math.floor(0.025 * N + 1e-9))],
    hi = out[Math.min(N - 1, Math.ceil(0.975 * N - 1e-9) - 1)];
  const mins = s.map((r) => r.min).filter((x) => x !== null);
  return {
    scored: s.map((r) => r.id),
    original: one("rerun"),
    adjusted: one("adj"),
    diff: mean(d.map((x) => x.x)),
    byCompany: cos.map((c, i) => [c, n[i], sum[i] / n[i]]),
    companies: G,
    interval: [lo, hi],
    review: { median: med(mins), timed: mins.length, of: s.length, total: mins.reduce((a, b) => a + b, 0) },
  };
}
// fingerprint: SHA-256 of the canonical demo inputs
const sha = (t) => {
  const R = (x, n) => (x >>> n) | (x << (32 - n)),
    k = [],
    h = [],
    P = Math.pow(2, 32),
    fr = (x) => ((x - Math.floor(x)) * P) | 0;
  for (let c = 2; k.length < 64; c++) {
    let q = true;
    for (let i = 2; i * i <= c; i++)
      if (c % i === 0) {
        q = false;
        break;
      }
    if (q) {
      if (h.length < 8) h.push(fr(Math.pow(c, 1 / 2)));
      k.push(fr(Math.pow(c, 1 / 3)));
    }
  }
  const b = [...t].map((x) => x.charCodeAt(0)),
    L = b.length * 8;
  b.push(128);
  while (b.length % 64 !== 56) b.push(0);
  for (let i = 7; i >= 0; i--) b.push(i > 3 ? 0 : (L >>> (i * 8)) & 255);
  for (let o = 0; o < b.length; o += 64) {
    const w = [];
    for (let i = 0; i < 64; i++) {
      if (i < 16) w.push((b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3]);
      else {
        const x = w[i - 15],
          y = w[i - 2];
        w.push((w[i - 16] + (R(x, 7) ^ R(x, 18) ^ (x >>> 3)) + w[i - 7] + (R(y, 17) ^ R(y, 19) ^ (y >>> 10))) | 0);
      }
    }
    let [A, B, C, D, E, F, G, I] = h;
    for (let i = 0; i < 64; i++) {
      const x = (I + (R(E, 6) ^ R(E, 11) ^ R(E, 25)) + ((E & F) ^ (~E & G)) + k[i] + w[i]) | 0,
        y = ((R(A, 2) ^ R(A, 13) ^ R(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
      I = G;
      G = F;
      F = E;
      E = (D + x) | 0;
      D = C;
      C = B;
      B = A;
      A = (x + y) | 0;
    }
    [A, B, C, D, E, F, G, I].forEach((v, i) => {
      h[i] = (h[i] + v) | 0;
    });
  }
  return h.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
};
const FPC = {},
  print = (cut, pay, date) => {
    const key = cut + pay + date;
    return (
      FPC[key] ||
      (FPC[key] = sha(
        "gefi/domain/v1/demo-cash-run\u0000" +
          JSON.stringify({
            bill: "20000",
            billOn: "2027-01-26",
            caseId: "CR-0021",
            cutoff: cut.replace(" ", "T") + ":00Z",
            floor: "10000",
            openingSpendable: "85000",
            payroll: String(pay),
            payrollOn: "2027-01-15",
            receipt: "120000",
            receiptOn: date,
          }),
      ))
    );
  };
const EV = [
  { id: "EV-104", pub: "2026-12-10 09:00", rec: "2026-12-10 09:30", date: "2027-01-15" },
  { id: "EV-118", pub: "2026-12-15 07:40", rec: "2026-12-15 08:05", date: "2027-01-22" },
  { id: "EV-121", pub: "2026-12-15 08:20", rec: "2026-12-15 09:10", date: "2027-01-27" },
];
const known = (c) => EV.filter((e) => e.pub <= c && e.rec <= c),
  method = (c) => known(c).slice(-1)[0];
const dt = (d) => Number(d.slice(8, 10)) + " " + MO[Number(d.slice(5, 7)) - 1],
  dy = (d) => dt(d) + " " + d.slice(0, 4),
  tm = (c) => dy(c) + ", " + c.slice(11),
  ts = (c) => dt(c) + " " + c.slice(11);
const realD = (x) => {
    const t = new Date(x + "T00:00:00Z");
    return /^\d{4}-\d\d-\d\d$/.test(x) && !isNaN(t) && t.toISOString().slice(0, 10) === x;
  },
  realT = (x) => /^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d$/.test(x) && realD(x.slice(0, 10));
const cy = (c) => usd(c / 100, c % 100 ? 2 : 0),
  sgn = (n, f) => (n > 0 ? "+" + f(n) : f(n)),
  plus = (n) => (n === 0 ? "+0" : sgn(n, usd)),
  plc = (c) => (c === 0 ? "+0" : sgn(c, cy)),
  pl = (n, w) => usd(n) + " " + w + (Math.abs(n) === 1 ? "" : "s"),
  pp = (n, w) => (n >= 0 ? "+" : "") + pl(n, w);
const need = (q) => (q.needMin === q.needMax ? cy(q.needMax) : cy(q.needMin) + " to " + cy(q.needMax)),
  dneed = (a, b) => {
    if (a.id === b.id) return plc(0);
    const x = a.needMin - b.needMax,
      y = a.needMax - b.needMin;
    return x === y ? plc(x) : plc(x) + " to " + plc(y);
  };
const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const aff = (a, b) => a.wk.map((w, i) => (w.low !== b.wk[i].low || w.close !== b.wk[i].close ? i : -1)).filter((i) => i >= 0);
const affT = (a) =>
  !a.length
    ? "None"
    : a.length > 3 && a[a.length - 1] - a[0] === a.length - 1
      ? dt(weeks[a[0]].from) + " to " + dt(weeks[a[a.length - 1]].from) + " (" + a.length + " weeks)"
      : list(a.map((i) => dt(weeks[i].from)));
const runs = (q, k) => {
  const o = [];
  q.wk.forEach((w, i) => {
    if (!i || w[k] !== q.wk[i - 1][k]) o.push(cy(w[k]) + " from " + dt(w.from));
  });
  return o.join(", ");
};
const KN = { c: "Data correction", n: "New information", s: "Scenario", a: "Executed action" },
  JN = { s: "What-if" };
const BL = () => ({ k: "", date: "", ev: "", cut: "", why: "", ref: "", amt: "", dec: "", stl: "", db: "", base: "" });
const D0 = () =>
    Object.assign(BL(), {
      k: "n",
      date: "2027-01-29",
      ev: "EV-118",
      cut: "2026-12-15 08:30",
      why: "This customer paid a week late twice before.",
      base: "REV-0001",
    }),
  OK0 = () =>
    Object.assign(BL(), {
      k: "n",
      date: "2027-01-22",
      ev: "EV-118",
      cut: "2026-12-15 08:30",
      why: "Use the customer\u2019s own date.",
      base: "REV-0001",
    });
const R1 = () => ({
  n: "REV-0001",
  k: "c",
  pay: [118000, 120000],
  date: "2027-01-15",
  from: "2027-01-15",
  ev: "EV-109, payroll register, 14 Dec 15:00",
  cut: CUT0,
  by: "RL",
  at: "2026-12-14",
  why: "The payroll register shows 120,000.",
  st: "approved",
  dby: "MH",
  dat: SIGNED,
  dwhy: "",
});
const H0 = () => [
  R1(),
  {
    n: "REV-0002",
    k: "s",
    on: "REV-0001",
    ref: "REV-0001",
    date: "2027-02-12",
    from: "2027-01-15",
    ev: "EV-118",
    cut: "2026-12-15 08:30",
    by: "RL",
    at: "2026-12-15",
    why: "What if RCV-0442 arrives on 12 Feb?",
    st: "scenario",
  },
  {
    n: "ACT-0003",
    k: "a",
    amt: 4500000,
    ref: "Held outside GeFi",
    dec: "2026-12-15 09:40",
    stl: "2026-12-15 10:15",
    db: "AO",
    on: "REV-0001",
    by: "AO",
    at: "2026-12-15 10:15",
    why: "Cash needed on 15 Jan in the signed forecast.",
    st: "recorded",
  },
];
// every typed value is normalised here, once, before it is checked, compared, stored or fingerprinted
const tidy = (v) => v.trim().replace(/\s+/g, " "),
  clean = (y) => Object.fromEntries(Object.entries(y).map(([k, v]) => [k, tidy(v)]));
const S0 = "2027-01-15";
const live = (h) => h.filter((x) => (x.k === "c" || x.k === "n") && (x.st === "approved" || x.st === "pending")),
  tipOf = (h) => live(h).slice(-1)[0];
const newer = (h, b) => {
  const i = h.findIndex((x) => x.n === b);
  return live(h)
    .filter((x) => h.indexOf(x) > i)
    .slice(-1)[0];
};
const isF_ = (k) => k === "c" || k === "n",
  revOf = (h, n) => h.find((x) => x.n === n),
  currOf = (h) => h.filter((x) => isF_(x.k) && x.st === "approved").slice(-1)[0];
// where a change starts: the forecast it was based on while a newer one exists, unless that already uses the same date; otherwise the latest pending or signed one
const baseOf = (h, y) => {
  const b = isF_(y.k) && y.base && newer(h, y.base) && revOf(h, y.base);
  return y.k === "s" ? currOf(h) : b && b.date !== y.date ? b : tipOf(h);
};
// the signed forecast rerun with what was known at a cutoff: a newer customer date replaces its date
const rerun = (r, cut) => (cut < r.cut ? null : method(cut).date !== method(r.cut).date ? method(cut).date : r.date);
// the one meaning of judgement: a change whose date is not the date of the forecast it is compared with, rerun at its own cutoff
const judged = (q, y) => y.k === "n" && y.date !== rerun(q, y.cut);
// the entry whose judgement a signed forecast still carries, or null when its date came from the customer
const judgeOf = (h, y) => {
  const q = h.find((x) => x.n === y.ref);
  return !q ? null : judged(q, y) ? y : method(y.cut).date === method(q.cut).date && y.date === q.date ? judgeOf(h, q) : null;
};
const corrBad = (y, h) => {
  const r = currOf(h),
    j = judgeOf(h, r),
    v = EV.find((q) => q.id === y.ev),
    c = y.cut,
    ok = realT(c) && c >= r.cut && c <= CLOCK;
  if (y.k !== "c" || !v) return null;
  if (v.rec > r.cut)
    return [
      "k",
      "This is not a correction. " +
        v.id +
        " arrived after the signed forecast\u2019s cutoff, so that forecast was right for what was known. Choose New information.",
    ];
  if (j)
    return [
      "k",
      "This is not a correction. " +
        r.n +
        " uses " +
        dt(r.date) +
        (j === r ? " as a judgement" : ", which " + j.n + " set as a judgement") +
        ", so nothing was recorded wrongly. Choose New information.",
    ];
  const l = method(ok ? c : r.cut);
  if (l.id !== v.id)
    return ["ev", "This is not a correction. " + l.id + " replaced " + v.id + " and says " + dt(l.date) + ". Choose New information."];
  // here the evidence is the one the signed forecast used, and its date is already in it
  return [
    "date",
    y.date !== v.date
      ? "A correction only fixes a value recorded wrongly. " +
        v.id +
        " says " +
        dy(v.date) +
        ". " +
        r.n +
        " already uses it. Choose New information."
      : "Nothing to correct. " + r.n + " already uses " + dy(r.date) + ".",
  ];
};
const kindT = (h, y) => {
  if (y.k !== "n") return KN[y.k];
  const q = revOf(h, y.ref),
    i = rerun(q, y.cut),
    j = judged(q, y);
  return i !== q.date && j
    ? "New information and judgement"
    : i !== q.date
      ? "New information"
      : j
        ? "Judgement only"
        : "Same date as the signed forecast";
};
const land = (h, d, by) => {
  const t = d.k === "s" ? currOf(h) : tipOf(h),
    n = "REV-" + String(h.length + 1).padStart(4, "0");
  return h
    .map((x) => (x.st === "pending" && d.k !== "s" ? Object.assign({}, x, { st: "replaced", rby: n }) : x))
    .concat([
      {
        n,
        k: d.k,
        date: d.date,
        from: t.date,
        on: t.n,
        ref: currOf(h).n,
        ev: d.ev,
        cut: d.cut,
        by,
        at: CLOCK,
        why: d.why,
        st: d.k === "s" ? "scenario" : "pending",
      },
    ]);
};
const money = (x) => {
    const a = /^([-\u2212+]?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(x);
    if (!a) return { e: "Use digits, such as 45,000 or 45,000.50." };
    const v = Math.round(Number(a[2].replace(/,/g, "") + "." + (a[3] || "0")) * 100);
    return !v || (a[1] && a[1] !== "+")
      ? { e: "Enter an amount above zero." }
      : v > 99999999999
        ? { e: "The largest amount accepted here is USD 999,999,999.99." }
        : { c: v };
  },
  cents = (x) => money(x).c || null;
const ANS = () => ({ fm: "", rm: "", om: "", e: {}, re: "", conf: false });
const LOW = {
  needs_rerun: "The original used older information than the edit. Rerun it at the edit\u2019s cutoff first.",
  intervention: "A facility draw settled before the date. Counted apart, as an alert answered by an action.",
  scenario: "A scenario. It stays a scenario, although it matched the actual exactly.",
  not_observed: "The outcome has not been observed yet.",
};
const START = () =>
  Object.assign(
    {
      hist: H0(),
      dr: { RL: D0(), AO: BL(), MH: BL(), JP: BL() },
      who: "RL",
      sub: "d:RL",
      rr: "",
      ms: "low",
      tv: false,
      hf: "all",
      op: "",
      fd: false,
      vz: "first",
      rer: false,
      sc: "ok",
      co: false,
      cs: false,
      log: [],
    },
    ANS(),
  );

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const h = s.hist,
      w = s.who,
      nm = PN[w],
      raw = s.dr[w],
      dz = Object.fromEntries(Object.entries(s.dr).map(([a, y]) => [a, clean(y)])),
      d = dz[w],
      rr = tidy(s.rr),
      tip = tipOf(h),
      pend = h.find((x) => x.st === "pending"),
      curr = currOf(h),
      prev = h
        .slice(0, h.indexOf(curr))
        .filter((x) => isF_(x.k) && x.st === "approved")
        .slice(-1)[0],
      sd = curr.date,
      rN = prev ? "Signed forecast rerun" : "Original rerun",
      sN = "Signed forecast" + (prev ? ", " + curr.n : "");
    const log1 = (t, o) => {
      const L = s.log || [];
      if (L.length && L[L.length - 1].t === t) set(o);
      else act(t, o);
    };
    const eqv = (x, y) => ["k", "date", "ev", "cut", "why"].every((k) => x[k] === y[k]),
      same = (x, y, by) => x.by === by && x.k !== "a" && eqv(x, y);
    // a repeat is the same content as the waiting or signed entry, or one saved or refused against this same signed forecast
    const twin = (y, by, hh = h) => {
      const c = currOf(hh);
      return hh
        .slice()
        .reverse()
        .find(
          (x) => same(x, y, by) && (x.st === "pending" || x.n === c.n || ((x.st === "scenario" || x.st === "rejected") && x.ref === c.n)),
        );
    };
    // the entry that already holds a draft: its repeat, or its author's last entry if that was replaced under this same signed forecast
    const holds = (y, by, hh = h) =>
      twin(y, by, hh) ||
      hh
        .filter((x) => x.by === by && x.k !== "a")
        .slice(-1)
        .find((x) => x.st === "replaced" && x.ref === currOf(hh).n && same(x, y, by));
    // the change being compared: a draft or a numbered entry
    let sid = s.sub;
    if (sid.startsWith("d:")) {
      const t = holds(dz[sid.slice(2)], sid.slice(2));
      if (t) sid = t.n;
    }
    const isD = sid.startsWith("d:"),
      by = isD ? sid.slice(2) : "",
      x = isD ? dz[by] : h.find((y) => y.n === sid),
      own = PN[isD ? by : x.by],
      vN = isD ? own + "’s draft" : sid,
      isC = !isD && x.n === curr.n,
      cBad = isD && x.k === "c";
    const cIn = realT(x.cut) && x.cut <= CLOCK && x.cut >= CUT0,
      cOk = cIn && x.cut >= curr.cut,
      dOk = realD(x.date) && x.date >= "2026-12-15" && x.date <= LASTD,
      act_ = x.k === "a",
      cutV = x.cut,
      datV = x.date;
    const S = path({ receiptOn: sd }),
      rd = cOk && !act_ ? rerun(curr, cutV) : null,
      R = rd ? path({ receiptOn: rd }) : null,
      V_ = dOk && !act_ ? path({ receiptOn: datV }) : null;
    const noR = act_
        ? "an action changes no forecast"
        : cIn
          ? "its cutoff is before the signed forecast’s, " + ts(curr.cut)
          : "the cutoff is missing or not allowed",
      noV = act_ ? "an action changes no forecast" : "the draft has no usable receipt date",
      jN = JN[x.k] || "Judgement";
    const md = (c) => method(c).date;
    const iT = !R
      ? "Not shown: " + noR + "."
      : rd === sd
        ? "Nothing changed. By " + ts(cutV) + " the customer’s date was still " + dt(md(cutV)) + "."
        : "By " +
          ts(cutV) +
          " the customer had moved the receipt from " +
          dt(md(curr.cut)) +
          " to " +
          dt(rd) +
          "." +
          (md(curr.cut) !== sd ? " The signed forecast uses " + dt(sd) + "." : "");
    const jT = isC
      ? "Nothing changed. " + x.n + " is now the signed forecast."
      : !V_
        ? "Not shown: " + noV + "."
        : !R
          ? "Not shown: " + noR + ", so its share cannot be separated."
          : datV === rd
            ? "Nothing changed. This version uses the same date as the original rerun."
            : own + " moved it from " + dt(rd) + " to " + dt(datV) + (x.why ? ": “" + x.why + "”" : ".");
    const who2 = (a) => (a === "AO" ? "M. Haddad" : "M. Haddad or A. Okafor"),
      stlD = isD && isF_(x.k) && x.base ? newer(h, x.base) : null;
    const aT = isD
      ? x.k === "s"
        ? "No. This is a scenario, and a scenario never replaces a forecast."
        : act_
          ? "No. An action is kept in the history and changes no forecast."
          : cBad
            ? "No. This does not fix a wrongly recorded value, so it is not a correction."
            : !dOk
              ? "Not yet. The draft has no usable receipt date."
              : stlD
                ? "Not yet. The draft is out of date: " + stlD.n + " was submitted first."
                : "Not yet. This is a draft, and someone other than " + own + " must approve it."
      : x.st === "scenario"
        ? "No. " + x.n + " is a scenario, and a scenario never replaces a forecast."
        : x.st === "pending"
          ? "Not yet. " + x.n + " waits for " + who2(x.by) + " to decide."
          : x.st === "rejected"
            ? "No. " + PN[x.dby] + " rejected " + x.n + ": “" + x.dwhy + "”"
            : x.st === "replaced"
              ? "No. " + x.rby + " replaced " + x.n + " before anyone decided."
              : curr.n === x.n
                ? "Yes. " + PN[x.dby] + " approved " + x.n + ": “" + x.dwhy + "”"
                : "It did, until " +
                  h.slice(h.indexOf(x) + 1).find((y) => isF_(y.k) && y.st === "approved").n +
                  " was approved. Its own sign-off is kept.";
    const kD = isD
      ? x.k === "s"
        ? ["Scenario", "not a forecast"]
        : act_
          ? ["Action", "not a forecast"]
          : cBad
            ? ["Draft", "not a correction"]
            : !dOk
              ? ["Draft", "not complete"]
              : stlD
                ? ["Out of date", stlD.n + " came first"]
                : ["Draft", "not submitted"]
      : {
          scenario: ["Scenario", "never replaces a forecast"],
          pending: ["Waiting", "for " + who2(x.by)],
          rejected: ["Rejected", "by " + (PN[x.dby] || "")],
          replaced: ["Replaced", "by " + x.rby],
          approved: ["Approved", "by " + (PN[x.dby] || "") + (curr.n === x.n ? ", now current" : ", no longer current")],
        }[x.st];
    // what one entry changed, always against the signed forecast of its time, in separate parts
    const split = (y) => {
      const q = revOf(h, y.ref),
        i = rerun(q, y.cut),
        A = path({ receiptOn: q.date }),
        C = path({ receiptOn: y.date }),
        B = i ? path({ receiptOn: i }) : null,
        part = (f, t, u, v) =>
          f === t ? "None" : dt(f) + " → " + dt(t) + ": USD " + dneed(v, u) + ", " + pp(v.weeksLow.length - u.weeksLow.length, "week"),
        late = "Not shown: its cutoff is before the signed forecast’s";
      return {
        q,
        A,
        C,
        rows: [
          ["Compared with", q.n + ", " + (q.n === curr.n ? "the signed forecast, " : "the signed forecast then, ") + dt(q.date)],
          ["New information", B ? part(q.date, i, A, B) : late],
        ].concat([[JN[y.k] || "Judgement", B ? part(i, y.date, B, C) : late]]),
      };
    };
    const splitT = (y) => {
      const z = split(y),
        v = (k) => z.rows.filter((o) => o[0] === k)[0][1].replace(/^None$/, "none"),
        l = JN[y.k] || "Judgement";
      return (
        "Before approval it changed " +
        z.q.n +
        " by USD " +
        dneed(z.C, z.A) +
        ". New information: " +
        v("New information") +
        ". " +
        l +
        ": " +
        v(l) +
        "."
      );
    };
    const nope = "Not shown",
      fcRow = (a, q, rc, cu, why) =>
        q
          ? { a, b: dt(rc), c: cu ? ts(cu) : "Not set", d: need(q), e: cy(q.lowest), f: String(q.weeksLow.length), g: String(q.daysClose) }
          : { a, b: nope + ": " + why, c: nope, d: nope, e: nope, f: nope, g: nope };
    const cg = (a, p1, p0, why) =>
      p1 && p0
        ? {
            a,
            b: dneed(p1, p0),
            c: plus(p1.weeksLow.length - p0.weeksLow.length),
            d: plus(p1.daysClose - p0.daysClose),
            e: affT(aff(p1, p0)),
          }
        : { a, b: nope + ": " + why, c: nope, d: nope, e: nope };
    const whyJ = !V_ ? noV : noR,
      cw = x.k === "s" ? "the what-if" : "judgement",
      crT = isC
        ? x.n + " is the signed forecast, so there is no further change. " + splitT(x)
        : act_
          ? "An action changes cash, not a forecast. See “What the recorded draw does” below."
          : !V_
            ? "The signed forecast stays visible while the change is not complete."
            : !R
              ? isD
                ? "Enter an allowed cutoff to separate new information from judgement."
                : "Its entry in the history keeps its own split."
              : rd !== sd
                ? "Without the rerun, all of the change (USD " +
                  dneed(V_, S) +
                  ", " +
                  pp(V_.weeksLow.length - S.weeksLow.length, "week") +
                  ") would look like " +
                  cw +
                  ". Both forecasts being compared use the same cutoff."
                : "No new information had arrived, so the whole change comes from " + cw + ".";
    // draws
    const acts = h
        .filter((y) => y.k === "a" && !y.of)
        .map((y) => {
          const z = h.filter((q) => q.of === y.n).slice(-1)[0];
          return z ? Object.assign({}, y, { stl: z.stl, sn: z.n }) : y;
        }),
      settled = acts.filter((y) => y.stl <= CLOCK),
      sumD = settled.reduce((a, y) => a + y.amt, 0),
      dq = (dte) => path({ receiptOn: dte, draw: sumD }),
      VD = V_ && sumD ? dq(datV) : null;
    // chart
    const mk = s.ms,
      mN = mk === "low" ? "Lowest point in the week" : "Weekly close",
      four = [S, isC ? null : R, isC ? null : V_, VD],
      vals = four.filter(Boolean).reduce((a, q) => a.concat(q.wk.map((y) => y[mk] / 100)), [0]),
      mx = Math.max(...vals),
      mi = Math.min(...vals),
      stp = [25e3, 5e4, 1e5, 25e4, 5e5, 1e6, 25e5, 5e6, 1e7, 25e6, 5e7, 1e8, 25e7, 1e9, 5e9].find((q) => (mx - mi) / q <= 5) || 1e10,
      hiY = Math.ceil(mx / stp + 0.2) * stp,
      loY = Math.floor(mi / stp) * stp,
      yy = (v) => 100 - ((v - loY) * 100) / (hiY - loY),
      pt = (q) =>
        q
          ? pts(
              q.wk.map((y) => y[mk] / 100),
              loY,
              hiY,
            )
          : "";
    const wkN = (q) => (mk === "low" ? q.weeksLow : q.weeksClose).length,
      ticks = [];
    for (let v = loY + stp; v < hiY; v += stp) ticks.push({ y: yy(v).toFixed(2) + "%", t: usd(v) });
    const wT =
      (mk === "low" ? "Weeks below minimum cash at their lowest point: " : "Weeks that close below minimum cash: ") +
      ["signed forecast " + wkN(S), !isC && R && rN.replace(/^./, (z) => z.toLowerCase()) + " " + wkN(R), !isC && V_ && vN + " " + wkN(V_)]
        .filter(Boolean)
        .join(", ") +
      "." +
      (mk === "low" ? "" : " A weekly close can hide a low point inside the week.") +
      (!V_ && !act_ ? " The draft line is not shown: " + noV + "." : "") +
      (!R ? " The rerun line is not shown: " + noR + "." : "");
    // form
    const editor = w === "RL" || w === "AO",
      can = "R. Lindqvist or A. Okafor can make a change.",
      deny = (k, id, t) => {
        log1(t.split(". Nothing")[0] + ".", Object.assign(ANS(), { [k]: t }));
        foc(id);
      };
    const noEdit = () =>
      deny(
        "fm",
        "fm1559",
        (w === "JP" ? "J. Park can only read. " : "M. Haddad reviews changes and does not make them. ") + can + " Nothing changed.",
      );
    const sf = (k) => (e) => {
      const v = e.target.value;
      if (!editor) {
        noEdit();
        return;
      }
      const n = Object.assign({}, raw, { [k]: v });
      if (!n.base) n.base = tip.n;
      set(Object.assign(ANS(), { dr: Object.assign({}, s.dr, { [w]: n }), sub: "d:" + w }));
    };
    const nw = d.base ? newer(h, d.base) : null,
      frc = isF_(d.k),
      stl = !!nw && frc && !twin(d, w),
      bs = baseOf(h, d),
      b0 = revOf(h, d.base),
      hd = holds(d, w),
      keptT = hd ? hd.n + " still holds your change." : "Your draft is kept.";
    const IDS = { k: "kd", date: "dt", ev: "ev", cut: "cu", amt: "am", dec: "de", stl: "se", db: "db", ref: "rf", why: "wy" };
    const refOf = (z) => acts.find((y) => z.ref && y.ref.toLowerCase() === z.ref.toLowerCase()),
      // a recorded draw is known by its amount and times, whatever reference, person or reason is typed; with its own reference, only the settlement time may differ
      drawOf = (z) => {
        const a = cents(z.amt),
          q = (y) => y.amt === a && y.dec === z.dec,
          o = refOf(z);
        return o && q(o) ? o : acts.find((y) => q(y) && h.some((u) => (u.n === y.n || u.of === y.n) && u.stl === z.stl));
      },
      settlesOf = (z) => {
        const o = drawOf(z);
        return !!o && o === refOf(z) && o.stl > CLOCK && o.stl !== z.stl;
      },
      sameRef = refOf(d),
      held = d.k === "a" ? drawOf(d) : null,
      settles = !!held && settlesOf(d),
      sHeld = !!held && !settles;
    // the one meaning of a new draft: something is typed and no entry holds it. The history lists it once it is complete
    const isNew = (y, by, hh = h) =>
        Object.keys(y).some((k) => k !== "base" && y[k]) && !(y.k === "a" ? drawOf(y) && !settlesOf(y) : holds(y, by, hh)),
      listed = (y, by, hh = h) =>
        (y.k === "n" || y.k === "s") &&
        !!y.ev &&
        !!y.why &&
        realD(y.date) &&
        y.date >= "2026-12-15" &&
        y.date <= LASTD &&
        realT(y.cut) &&
        y.cut >= CUT0 &&
        y.cut <= CLOCK &&
        isNew(y, by, hh);
    const check = (base) => {
      const e = {},
        T = (k) => d[k];
      if (!d.k) e.k = "Choose what kind of change this is.";
      if (d.k === "a") {
        if (!T("ref")) e.ref = "Enter the reference of the draw.";
        const a = cents(d.amt);
        if (!T("amt")) e.amt = "Enter the amount drawn.";
        else if (!a) e.amt = money(d.amt).e;
        if (!d.db) e.db = "Choose who decided the draw.";
        [
          ["dec", "decision"],
          ["stl", "settlement"],
        ].forEach(([k, n]) => {
          if (!T(k)) e[k] = "Enter the " + n + " time.";
          else if (!realT(T(k))) e[k] = "Enter a real date and time, such as 2026-12-15 09:40.";
        });
        if (!e.dec && T("dec") > CLOCK) e.dec = "The decision cannot be later than now, " + tm(CLOCK) + ".";
        else if (!e.dec && T("dec") < SIGNED)
          e.dec = "Use " + tm(SIGNED) + " or later. The warning did not exist before the forecast was signed.";
        if (!e.dec && !e.stl && T("stl") < T("dec")) e.stl = "Settlement cannot come before the decision.";
        if (sameRef && !held && !e.amt && !e.dec)
          e.ref =
            sameRef.n +
            " already has this reference, for USD " +
            cy(sameRef.amt) +
            " decided on " +
            ts(sameRef.dec) +
            " by " +
            PN[sameRef.db] +
            ". Give each draw its own reference.";
      } else {
        if (!T("date")) e.date = "Enter the expected receipt date.";
        else if (!realD(T("date"))) e.date = "Enter a real date, such as 2027-01-29.";
        else if (T("date") < "2026-12-15" || T("date") > LASTD)
          e.date = "Use a date from 15 Dec 2026 to 14 Mar 2027, the end of this review.";
        else if (base && T("date") === base.date) e.date = "Nothing changed. " + base.n + " already uses " + dy(base.date) + ".";
        if (!d.ev) e.ev = "Choose the evidence you had.";
        if (!T("cut")) e.cut = "Enter the time by which you knew this.";
        else if (!realT(T("cut"))) e.cut = "Enter a real date and time, such as 2026-12-15 08:30.";
        else if (T("cut") > CLOCK) e.cut = "The cutoff cannot be later than now, " + tm(CLOCK) + ".";
        else if (T("cut") < curr.cut)
          e.cut = "Use " + tm(curr.cut) + " or later. The signed forecast already used everything known by then.";
        const v = EV.find((q) => q.id === d.ev);
        if (v && !e.cut && v.rec > T("cut"))
          e.ev =
            v.id +
            " reached Northwind on " +
            dt(v.rec) +
            " at " +
            v.rec.slice(11) +
            ", after your " +
            ts(T("cut")) +
            " cutoff. Choose earlier evidence or a later cutoff.";
        const cb = corrBad(d, h);
        if (cb && !e[cb[0]]) e[cb[0]] = cb[1];
      }
      if (!T("why")) e.why = "Give a reason. It is kept with the entry.";
      return e;
    };
    const submit = (re) => {
      if (!editor) {
        noEdit();
        return;
      }
      const t = twin(d, w);
      if (t) {
        set(
          Object.assign(ANS(), {
            sub: t.n,
            fm:
              "Already " +
              (t.k === "s" ? "saved" : "submitted") +
              " as " +
              t.n +
              ". No second entry was made." +
              (t.st === "rejected"
                ? " It was rejected, so change it before you submit again."
                : t.st === "approved"
                  ? " It is the signed forecast."
                  : ""),
          }),
        );
        foc("fm1559");
        return;
      }
      if (sHeld) {
        set(
          Object.assign(ANS(), {
            fm:
              "Already recorded as " +
              held.n +
              (held.stl === d.stl
                ? "."
                : held.stl > CLOCK
                  ? ", now due to settle on " + ts(held.stl) + "."
                  : ", settled on " + ts(held.stl) + ". A settled draw cannot be changed.") +
              " No second entry was made.",
          }),
        );
        foc("fm1559");
        return;
      }
      const behind = !re && !!nw && frc,
        e = check(behind ? null : re ? tip : bs),
        k = Object.keys(IDS).find((q) => e[q]);
      if (k) {
        set(Object.assign(ANS(), { e }));
        foc(IDS[k] + "1559");
        return;
      }
      if (d.k === "a") {
        const a = cents(d.amt),
          dec = d.dec,
          st = d.stl,
          open1 = settles ? held : null;
        const n = "ACT-" + String(h.length + 1).padStart(4, "0"),
          late = st > CLOCK;
        if (open1) {
          act(
            nm + " recorded " + n + ", the settlement of " + open1.n + ".",
            Object.assign(ANS(), {
              hist: h.concat([
                {
                  n,
                  k: "a",
                  of: open1.n,
                  amt: a,
                  ref: open1.ref,
                  dec,
                  stl: st,
                  db: d.db,
                  on: open1.on,
                  by: w,
                  at: CLOCK,
                  why: d.why,
                  st: "recorded",
                },
              ]),
              fm:
                n +
                " is added to " +
                open1.n +
                " in this demo. " +
                (late
                  ? "The draw is now due to settle on " + ts(st) + ", so it adds no cash yet."
                  : "The draw is settled and counted once."),
              op: n,
              hf: "all",
            }),
          );
          foc("fm1559");
          return;
        }
        const ans = h.filter((y) => isF_(y.k) && y.st === "approved" && (y.dat || "") <= dec).slice(-1)[0];
        act(
          nm + " recorded " + n + ", a draw of USD " + cy(a) + " made outside GeFi.",
          Object.assign(ANS(), {
            hist: h.concat([
              { n, k: "a", amt: a, ref: d.ref, dec, stl: st, db: d.db, on: ans.n, by: w, at: CLOCK, why: d.why, st: "recorded" },
            ]),
            fm:
              n +
              " is in the history of this demo. " +
              (late ? "It is decided, not settled, so it adds no cash yet." : "No money was moved by GeFi."),
            op: n,
            hf: "all",
          }),
        );
        foc("fm1559");
        return;
      }
      if (behind) {
        log1(
          nm + "’s change was refused as out of date. " + nw.n + " came first. " + (hd ? hd.n + " still holds it." : "The draft was kept."),
          Object.assign(ANS(), { conf: true, sub: "d:" + w }),
        );
        foc("cf1559");
        return;
      }
      const nh = land(h, d, w),
        z = nh[nh.length - 1];
      act(
        nm + (d.k === "s" ? " saved " : " submitted ") + z.n + (d.k === "s" ? " as a scenario." : " for review."),
        Object.assign(ANS(), {
          hist: nh,
          sub: z.n,
          rr: "",
          dr: Object.assign({}, s.dr, { [w]: Object.assign({}, d, { base: d.k === "s" ? d.base : z.n }) }),
          fm:
            d.k === "s"
              ? z.n + " is saved as a scenario in this demo. It needs no approval and never replaces a forecast."
              : z.n + " is submitted in this demo. It waits for " + who2(w) + ". The signed forecast has not changed.",
        }),
      );
      foc("fm1559");
    };
    const mineP = realD(d.date) && d.date >= "2026-12-15" && d.date <= LASTD ? path({ receiptOn: d.date }) : null,
      ac = cents(d.amt),
      tot = sumD + (sHeld ? 0 : ac || 0),
      pvT =
        d.k === "a"
          ? ac
            ? (sHeld
                ? "This is what " + held.n + " holds. " + (held.stl > CLOCK ? "It is not settled, so it adds no cash. " : "") + "With"
                : "Preview: after") +
              " USD " +
              cy(tot) +
              " of draws in total, the signed forecast " +
              (sHeld ? "needs" : "would need") +
              " USD " +
              need(path({ receiptOn: sd, draw: tot })) +
              (sHeld
                ? "."
                : ", if settled by now. " +
                  (settles
                    ? "This would " + (realT(d.stl) && d.stl > CLOCK ? "change when " + held.n + " settles." : "settle " + held.n + ".")
                    : "Nothing is stored yet."))
            : "Preview: enter an amount to see its effect."
          : mineP
            ? "Preview: USD " +
              need(mineP) +
              " needed, " +
              pl(mineP.weeksLow.length, "week") +
              " below minimum cash. Affected weeks: " +
              affT(aff(mineP, S)) +
              ", against the signed forecast, " +
              curr.n +
              " (" +
              dt(sd) +
              "). " +
              (hd ? "This is what " + hd.n + " holds." : "Nothing is stored yet.")
            : "Preview: enter a date to see its effect. Nothing is stored yet.";
    // review
    const pz = pend ? split(pend) : null;
    const decide = (y) => () => {
      if (!pend) return;
      const o = who2(pend.by);
      if (w === "JP") {
        deny("rm", "rm1559", "J. Park can only read. " + o + " can decide. Nothing changed.");
        return;
      }
      if (w === pend.by) {
        deny("rm", "rm1559", nm + " wrote " + pend.n + " and cannot decide on their own change. " + o + " can. Nothing changed.");
        return;
      }
      if (w === "RL") {
        deny("rm", "rm1559", "R. Lindqvist is an analyst and cannot decide on changes. " + o + " can. Nothing changed.");
        return;
      }
      if (!rr) {
        set(Object.assign(ANS(), { re: "Give a reason. It is kept with the decision." }));
        foc("rr1559");
        return;
      }
      const nh = h.map((q) =>
          q.n === pend.n ? Object.assign({}, q, { st: y ? "approved" : "rejected", dby: w, dat: CLOCK, dwhy: rr }) : q,
        ),
        lv = live(nh).map((q) => q.n),
        lost = (a) => !y && s.dr[a].base && !lv.includes(s.dr[a].base) && !newer(nh, s.dr[a].base),
        dr = Object.fromEntries(Object.keys(s.dr).map((a) => [a, lost(a) ? Object.assign({}, s.dr[a], { base: tipOf(nh).n }) : s.dr[a]])),
        freed = y
          ? ""
          : ["RL", "AO"]
              .filter(
                (a) =>
                  a !== pend.by &&
                  isF_(dz[a].k) &&
                  dz[a].base &&
                  (lost(a) || newer(h, dz[a].base)) &&
                  !newer(nh, dr[a].base) &&
                  listed(clean(dr[a]), a, nh),
              )
              .map((a) => " " + PN[a] + "’s draft now starts from " + dr[a].base + ".")
              .join("");
      act(
        nm + (y ? " approved " : " rejected ") + pend.n + ".",
        Object.assign(ANS(), {
          hist: nh,
          dr,
          rr: "",
          sub: pend.n,
          rm: y
            ? pend.n +
              " is approved in this demo and is now the signed forecast. " +
              curr.n +
              " stays in the history with its own sign-off."
            : pend.n + " is rejected. " + curr.n + " stays the current forecast." + freed,
        }),
      );
      foc("rm1559");
    };
    // history
    const evOld = (y) => {
      const v = EV.find((q) => q.id === y.ev),
        l = realT(y.cut) && y.cut >= CUT0 ? method(y.cut) : null;
      return v && l && v.rec < l.rec && v.id !== l.id ? "It was out of date: " + l.id + " had arrived by then and says " + dt(l.date) : "";
    };
    const chg = (y) =>
        y.of
          ? "Settlement of " + y.of + ", USD " + cy(y.amt)
          : y.k === "a"
            ? "Facility draw, USD " + cy(y.amt)
            : y.pay
              ? "Payroll " + usd(y.pay[0]) + " → " + usd(y.pay[1]) + " USD"
              : "RCV-0442 receipt " + dt(y.from) + " → " + dt(y.date),
      stat = (y) =>
        ({
          approved: "Approved" + (y.n === curr.n ? ", current" : ""),
          pending: "Waiting for review",
          rejected: "Rejected",
          replaced: "Replaced by " + y.rby,
          scenario: "Scenario, not a forecast",
          recorded: y.of
            ? y.stl > CLOCK
              ? "New settlement time"
              : "Settled"
            : (acts.find((q) => q.n === y.n) || y).stl > CLOCK
              ? "Decided, not settled"
              : "Outcome not observed",
          draft: "Not submitted",
        })[y.st],
      det = (y) => {
        const o = [["Kind", kindT(h, y)]];
        if (y.of)
          return kv(
            o.concat([
              ["Belongs to", y.of + ", a draw of USD " + cy(y.amt)],
              ["Reference", y.ref],
              [y.stl > CLOCK ? "Settlement due" : "Settled", tm(y.stl)],
              ["Reason", "“" + y.why + "”"],
              ["Recorded by", PN[y.by] + ", " + tm(y.at)],
            ]),
          );
        const av = y.k === "a" ? acts.find((q) => q.n === y.n) : null,
          fbd = y.k === "a" ? path({ receiptOn: revOf(h, y.on).date }) : null;
        if (y.k === "a")
          return kv(
            o.concat(
              [
                ["Amount", "USD " + cy(y.amt) + ", taken outside GeFi"],
                ["Reference", y.ref],
                ["Decided", tm(y.dec) + ", by " + PN[y.db]],
                [y.stl > CLOCK ? "Settlement due" : "Settled", tm(y.stl) + (av.sn ? ". Now " + ts(av.stl) + ", see " + av.sn : "")],
                [
                  "Answers",
                  fbd.firstBelow
                    ? "The warning in the signed forecast, " + y.on + ": USD " + need(fbd) + " needed on " + dy(fbd.firstBelow)
                    : "No warning. " + y.on + " showed no cash needed",
                ],
                ["Reason", "“" + y.why + "”"],
              ],
              y.n === "ACT-0003" ? [] : [["Recorded by", PN[y.by] + ", " + tm(y.at)]],
              [["Outcome", "Not observed yet." + (fbd.firstBelow ? " " + dy(fbd.firstBelow) + " has not come" : "")]].concat(
                fbd.firstBelow ? [["Counted as", "An alert answered by an action, not a false alert"]] : [],
              ),
            ),
          );
        const sp = y.pay ? null : split(y),
          a = y.pay ? path({ receiptOn: y.from, payroll: y.pay[0] * 100 }) : sp.A,
          b = y.pay ? path({ receiptOn: y.date }) : sp.C;
        o.push(
          ...[
            ["Original value", y.pay ? usd(y.pay[0]) + " USD" : dy(y.from) + (y.on !== "REV-0001" ? ", from " + y.on : "")],
            ["Revised value", y.pay ? usd(y.pay[1]) + " USD" : dy(y.date)],
            ["Unit", y.pay ? "USD" : "Calendar date"],
            ["Evidence", y.ev + (evOld(y) ? ". " + evOld(y) : "")],
            ["What we knew by", tm(y.cut)],
            ["By", PN[y.by] + (y.st === "draft" ? ", not submitted" : ", " + (y.at.length > 10 ? tm(y.at) : dy(y.at)))],
            ["Reason", "“" + y.why + "”"],
          ].concat(
            sp
              ? sp.rows
              : [
                  ["New information", "None"],
                  ["Judgement", "None"],
                ],
            [
              ["Cash needed", "USD " + need(a) + " → " + need(b)],
              ["Weeks affected", affT(aff(a, b))],
            ],
          ),
        );
        if (y.pay) o.push(["Final balance", "USD " + cy(a.end) + " → " + cy(b.end)]);
        o.push([
          "Approval",
          y.k === "s"
            ? "Not needed. It never replaces a forecast"
            : y.st === "draft"
              ? "None. Not submitted"
              : y.st === "pending"
                ? "Waiting for " + who2(y.by)
                : y.st === "replaced"
                  ? "None. " + y.rby + " came before a decision"
                  : (y.st === "approved" ? "Approved" : "Rejected") +
                    " by " +
                    PN[y.dby] +
                    ", " +
                    tm(y.dat) +
                    (y.dwhy ? ": “" + y.dwhy + "”" : ""),
        ]);
        return kv(o);
      };
    const drafts = ["RL", "AO"]
      .filter((a) => listed(dz[a], a))
      .map((a) => {
        const y = dz[a],
          b = baseOf(h, y);
        return {
          n: "d" + a,
          ref: curr.n,
          k: y.k,
          date: y.date,
          from: b.date,
          on: b.n,
          ev: y.ev,
          cut: y.cut,
          by: a,
          at: CLOCK,
          why: y.why,
          st: "draft",
        };
      });
    const all = h.concat(drafts),
      shown = all.filter((y) => s.hf === "all" || y.k === s.hf),
      FN = { c: "corrections", n: "new information", s: "scenarios", a: "actions" };
    // sign-offs
    const fpz = (t) => (s.fd ? t : t.slice(0, 4) + "…" + t.slice(-4)),
      sg = [
        { a: "Before the payroll correction, 15 Jan", c: fpz(print(CUT0, 118000, S0)), d: "Never signed" },
        {
          a: (prev ? "Earlier signed" : "Signed") + " forecast, REV-0001, 15 Jan",
          c: fpz(print(CUT0, 120000, S0)),
          d: "M. Haddad, " + tm(SIGNED) + (curr.n === "REV-0001" ? ". Current" : ". Kept, no longer current"),
        },
      ].concat(
        h
          .slice(1)
          .filter((y) => y.k !== "a")
          .map((y) => ({
            a: (y.n === curr.n ? "Signed forecast, " : "") + y.n + ", " + dt(y.date),
            c: fpz(print(y.cut, 120000, y.date)),
            d:
              y.k === "s"
                ? "None. A scenario is not signed"
                : y.st === "approved"
                  ? PN[y.dby] + ", " + tm(y.dat) + (y.n === curr.n ? ". Current" : ". Kept, no longer current")
                  : y.st === "rejected"
                    ? "Refused by " + PN[y.dby]
                    : y.st === "replaced"
                      ? "None. Replaced by " + y.rby
                      : "Waiting for " + who2(y.by),
          })),
      );
    // draw
    const dRow = (a, q, dte, why) => {
        if (!q) return { a, b: nope + ": " + why, c: nope, d: nope };
        const z = dq(dte);
        return { a, b: need(q), c: need(z), d: cy(z.lowest) };
      },
      SD = dq(sd),
      open_ = acts.length - settled.length;
    const dwT = !acts.length
      ? "No action is recorded."
      : !sumD
        ? "The recorded draw is decided, not settled, so it adds no cash."
        : "With USD " +
          cy(sumD) +
          " drawn, the signed forecast " +
          (SD.needMax === 0
            ? SD.lowest === FLOORC
              ? "just reaches minimum cash."
              : "stays above minimum cash."
            : "still needs USD " + need(SD) + ".") +
          (VD && !isC
            ? " " +
              vN +
              " " +
              (VD.needMax === 0
                ? VD.lowest === FLOORC
                  ? SD.needMax === 0 && SD.lowest === FLOORC
                    ? "also just reaches it."
                    : "just reaches minimum cash."
                  : SD.needMax === 0
                    ? "stays above it."
                    : "stays above minimum cash."
                : "still needs USD " + need(VD) + ".")
            : "");
    const vD = isC ? "The signed forecast" : vN,
      warnT = acts
        .map((y) => y.on)
        .filter((n, i, a) => a.indexOf(n) === i)
        .map((n) => {
          const z = path({ receiptOn: revOf(h, n).date });
          return z.firstBelow ? "USD " + need(z) + " needed on " + dt(z.firstBelow) + (prev ? " in " + n : "") : "";
        })
        .filter(Boolean);
    const dwP =
      (sumD && VD && VD.below.length
        ? (VD.below.length > 5
            ? vD + " closes below minimum cash on " + VD.below.length + " days, the first on " + dt(VD.below[0]) + "."
            : vD + " closes below minimum cash on " + list(VD.below.map(dt)) + ".") +
          (VD.weeksClose.length ? "" : " Every weekly close still looks fine.") +
          " "
        : "") +
      settled.map((y) => y.n + " was decided on " + ts(y.dec) + " and settled on " + ts(y.stl) + ".").join(" ") +
      (open_ ? " " + pl(open_, "draw") + " decided but not settled " + (open_ === 1 ? "is" : "are") + " not counted." : "") +
      (acts.length
        ? " " +
          (warnT.length
            ? (acts.length === 1 ? "It answers" : "They answer") + " the warning in the signed forecast: " + list(warnT) + ". "
            : "") +
          "The outcome has not been observed yet."
        : "Record a draw as a change of kind “Action already taken”.");
    // past cases
    const rows =
      s.sc === "dup" || s.sc === "two"
        ? [...ROWS, s.sc === "two" ? Object.assign({}, ROWS[1], { first: 35000, latest: 35000 }) : ROWS[1]]
        : s.sc === "miss"
          ? ROWS.map((r) => (r.id === "F04" ? Object.assign({}, r, { adj: null }) : r))
          : s.sc === "one"
            ? ROWS.filter((r) => r.co === "Cedar")
            : s.sc === "none"
              ? ROWS.filter((r) => r.kind !== "forecast" && r.kind !== "needs_rerun")
              : ROWS;
    const bad =
      s.sc === "dup"
        ? ["Refused: F02 appears twice.", "Each case may count once. No figures are shown until one copy is removed."]
        : s.sc === "two"
          ? [
              "Refused: F02 has two different actuals.",
              "One version of the actual may hold only one figure for a case. No figures are shown.",
            ]
          : s.sc === "unit"
            ? ["Refused: F07 is in EUR and the others are in USD.", "Nothing is converted. No figures are shown until the units match."]
            : s.sc === "miss"
              ? [
                  "Incomplete: F04 has no edited forecast.",
                  "The case stays in the list. Dropping it would change the result, so no figures are shown.",
                ]
              : null;
    const q = bad ? null : score({ vintage: s.vz, rerun: s.rer, rows }),
      nS = q ? q.scored.length : 0,
      qa = q && q.original,
      qb = q && q.adjusted,
      out_ = rows.filter(
        (r, i) => rows.findIndex((z) => z.id === r.id) === i && r.kind !== "forecast" && !(s.rer && r.kind === "needs_rerun"),
      );
    const hasF8 = out_.some((r) => r.id === "F08") || (s.rer && rows.some((r) => r.id === "F08")),
      f8 = ROWS[7],
      mis = (k) => Math.abs(f8[k] - f8[s.vz]),
      bi = (v) => (Math.round(v) === 0 ? "Neither" : (v > 0 ? "Too optimistic by " : "Too cautious by ") + usd(Math.abs(v))),
      ga = (v) => (v.gaps ? v.missed + " of " + v.gaps : "None to miss (0 of 0)"),
      two_ = q && q.companies > 1,
      cr = two_ && q.interval[0] < 0 && q.interval[1] > 0;
    const scT = bad
      ? bad[0]
      : !nS
        ? "Not available. No case can be scored yet."
        : !two_
          ? "No answer. A likely range needs at least two companies."
          : "Inconclusive. The edits were " +
            (q.diff < 0 ? "USD " + usd(Math.abs(q.diff)) + " closer" : q.diff > 0 ? "USD " + usd(q.diff) + " further away" : "no closer") +
            " on average, but the likely range is wide.";
    const scP = bad
      ? bad[1]
      : !nS
        ? "A missing result is not zero."
        : !two_
          ? "The cases come from one company, so their difference of " +
            plus(q.diff) +
            " on average may say only something about that company."
          : "The likely range runs from " +
            plus(q.interval[0]) +
            " to " +
            plus(q.interval[1]) +
            " USD" +
            (cr ? ", so the edits could have helped or harmed" : "") +
            ". Minus means the edit was closer. This is the 95% range from drawing whole companies again. " +
            q.companies +
            " companies are too few: at least 20 are needed.";
    const cf = nw
      ? {
          h: "Refused as out of date. " + keptT,
          p:
            PN[nw.by] +
            " submitted " +
            nw.n +
            " after you started. " +
            (nw.date === d.date
              ? nw.n + " already uses " + dy(nw.date) + ", so there is nothing to resubmit. Keep it, or change your date."
              : "Both change the same date, so GeFi does not merge them. Choose one."),
          l: b0.by === w && b0.n !== "REV-0001" ? "Your earlier entry" : nw.on === d.base ? "Both started from" : "You started from",
          a: dy(b0.date) + ", " + b0.n,
          b: dy(nw.date) + ", " + nw.n + " by " + PN[nw.by] + ". USD " + need(path({ receiptOn: nw.date })) + " needed. “" + nw.why + "”",
          c: mineP ? dy(d.date) + ". USD " + need(mineP) + " needed. “" + d.why + "” Evidence " + d.ev + ", known by " + ts(d.cut) : "",
          k: "Keep " + nw.n,
          r: nw.date === d.date ? "" : "Resubmit mine on top of " + nw.n,
        }
      : { h: "", p: "", l: "", a: "", b: "", c: "", k: "", r: "" };
    const okaf = () => {
      const o = OK0(),
        ao = dz.AO,
        mine = eqv(ao, o);
      if (mine && ao.base) o.base = ao.base;
      const n = newer(h, o.base),
        t = twin(o, "AO") || (n && holds(o, "AO"));
      if (t) {
        set(
          Object.assign(ANS(), {
            om: "A. Okafor’s change is already " + t.n + (t.rby ? ", which " + t.rby + " replaced" : "") + ". No second entry was made.",
          }),
        );
        foc("om1559");
        return;
      }
      if (!mine && isNew(ao, "AO")) {
        set(
          Object.assign(ANS(), {
            om:
              ao.k === "c"
                ? "A. Okafor already has a draft marked Data correction. It was kept, and nothing was submitted. It cannot be submitted as a correction: choose New information, or use Reset demo."
                : "A. Okafor already has a draft that was not submitted. It was kept, and nothing was submitted. Submit that draft first, or use Reset demo." +
                  (listed(ao, "AO") ? "" : " It stays in the form and is not in the history yet."),
          }),
        );
        foc("om1559");
        return;
      }
      if (n) {
        log1(
          "A. Okafor’s change was refused as out of date. " + n.n + " came first. The draft was kept.",
          Object.assign(ANS(), {
            dr: Object.assign({}, s.dr, { AO: o }),
            om: "Refused as out of date: " + n.n + " came first. A. Okafor’s draft is kept. Choose A. Okafor under Acting as to see it.",
          }),
        );
        foc("om1559");
        return;
      }
      const nh = land(h, o, "AO"),
        z = nh[nh.length - 1];
      act(
        "A. Okafor submitted " + z.n + " for review.",
        Object.assign(ANS(), {
          hist: nh,
          rr: "",
          dr: Object.assign({}, s.dr, { AO: Object.assign(o, { base: z.n }) }),
          om:
            z.n +
            " is submitted by A. Okafor: receipt on 22 Jan 2027." +
            (isF_(dz.RL.k) && dz.RL.base && newer(nh, dz.RL.base) && isNew(dz.RL, "RL", nh)
              ? " R. Lindqvist’s draft is now out of date."
              : ""),
        }),
      );
      foc("om1559");
    };
    const opt = (id, t) => ch(sid === id, t, () => set({ sub: id })),
      dOpts = ["RL", "AO"]
        .filter((a) => sid === "d:" + a || isNew(dz[a], a))
        .map((a) => opt("d:" + a, PN[a] + "’s draft" + (realD(dz[a].date) && dz[a].k !== "a" ? ": " + dt(dz[a].date) : "")));
    const on = (k, f) => ({
        [k + "T"]: s[f] ? "on" : "off",
        [k + "P"]: s[f] ? "true" : "false",
        [k + "F"]: () => set({ [f]: !s[f] }),
        [k + "O"]: s[f],
      }),
      ev0 = EV.find((y) => y.id === d.ev),
      dc = d.cut,
      dcOk = realT(dc) && dc >= curr.cut && dc <= CLOCK,
      dv = d.date,
      cb0 = corrBad(d, h);
    const evW =
      d.k === "c"
        ? cb0
          ? cb0[1]
          : ""
        : !dcOk
          ? ""
          : (ev0 && ev0.rec < method(dc).rec
              ? ev0.id + " is out of date: " + method(dc).id + " had arrived by your cutoff and says " + dt(method(dc).date) + ". "
              : "") +
            (!mineP || !judged(curr, d)
              ? ""
              : dv === method(dc).date
                ? "By your cutoff, " +
                  ts(dc) +
                  ", the customer’s date was " +
                  dt(dv) +
                  ", the same as yours. The signed forecast uses " +
                  dt(sd) +
                  " by judgement and no newer date had arrived by then, so changing it back also counts as judgement."
                : "Your date, " +
                  dt(dv) +
                  ", is not the customer’s " +
                  dt(method(dc).date) +
                  (rerun(curr, dc) === sd && sd !== method(dc).date ? " or the signed " + dt(sd) : "") +
                  ". The difference counts as judgement.");
    const rgT = [S, R, V_].some((q) => q && q.needMin !== q.needMax)
      ? "On 26 Jan the receipt and the USD 20,000 bill fall on the same day and their order is not known, so cash needed is a range. The lowest cash and the chart assume the bill is paid first."
      : "";
    const nextS = () => ({
        hist: land(H0(), D0(), "RL"),
        dr: { RL: Object.assign(D0(), { base: "REV-0004" }), AO: BL(), MH: BL(), JP: BL() },
        sub: "REV-0004",
      }),
      okS = () => ({
        hist: land(H0(), OK0(), "AO"),
        dr: { RL: D0(), AO: Object.assign(OK0(), { base: "REV-0004" }), MH: BL(), JP: BL() },
        sub: "d:RL",
      });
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
        kS: "USD " + need(S),
        kSs: pl(S.weeksLow.length, "week") + " below minimum cash" + (prev ? ", " + curr.n + " at " + dt(sd) : ""),
        rgT,
        evW,
        fcC: isC ? "Signed forecasts, kept side by side" : prev ? "Forecasts, kept side by side" : "Three forecasts, kept side by side",
        cgO: !isC,
        toR: () => foc("rv1559"),
        toC: () => foc("kd1559"),
        kI: R ? "USD " + dneed(R, S) : "Not shown",
        kIs: R ? pp(R.weeksLow.length - S.weeksLow.length, "week") + " below minimum cash" : noR,
        kJ: R && V_ ? "USD " + dneed(V_, R) : "Not shown",
        kJs: R && V_ ? pp(V_.weeksLow.length - R.weeksLow.length, "week") + " below minimum cash" : whyJ,
        kD: kD[0],
        kDs: kD[1],
        aT,
        iT,
        jT,
        jN,
        vN,
        rN,
        crT,
        subs: dOpts.concat(
          h
            .filter((y) => y.k !== "a" && y.n !== "REV-0001")
            .map((y) => opt(y.n, y.n + (y.k === "s" ? ", scenario" : "") + ": " + dt(y.date))),
        ),
        fc: [fcRow(sN, S, sd, curr.cut)].concat(
          prev ? [fcRow("Earlier signed, " + prev.n, path({ receiptOn: prev.date }), prev.date, prev.cut)] : [],
          isC
            ? []
            : [
                fcRow(prev ? curr.n + " rerun at this cutoff" : "Original rerun, same method", R, rd, cutV, noR),
                fcRow(vN, V_, datV, cIn ? cutV : "", noV),
              ],
        ),
        cg: [cg("New information", R, S, noR), cg(jN, V_, R, whyJ), cg("Total", V_, S, noV)],
        meas: [
          ["low", "Lowest point in the week"],
          ["close", "Weekly close"],
        ].map(([a, t]) => ch(mk === a, t, () => set({ ms: a }))),
        ...on("tv", "tv"),
        vC: !s.tv,
        mN,
        ticks,
        zy: yy(FLOOR).toFixed(2),
        zt: "calc(" + yy(FLOOR).toFixed(2) + "% - 18px)",
        pS: pt(S),
        pR: isC ? "" : pt(R),
        pV: isC ? "" : pt(V_),
        pD: pt(VD),
        hR: !!R && !isC,
        hV: !!V_ && !isC,
        hD: !!VD,
        wT,
        chartAlt:
          mN +
          " for 13 weeks, USD. " +
          [
            ["Signed forecast", S],
            [rN, isC ? null : R],
            [vN, isC ? null : V_],
            [vN + " with the recorded draw", VD],
          ]
            .filter((y) => y[1])
            .map((y) => y[0] + ": " + runs(y[1], mk))
            .join(". ") +
          ". Minimum cash is 10,000." +
          (R ? "" : " The rerun is not shown: " + noR + ".") +
          (V_ ? "" : " The changed forecast is not shown: " + noV + "."),
        wk: weeks.map((y, i) => ({
          a: dt(y.from),
          b: cy(S.wk[i][mk]),
          c: R ? cy(R.wk[i][mk]) : "Not shown: " + noR,
          d: V_ ? cy(V_.wk[i][mk]) : "Not shown: " + noV,
          e: VD ? cy(VD.wk[i][mk]) : V_ ? "No settled draw" : "Not shown: " + noV,
        })),
        who: w,
        setWho: (e) => set(Object.assign(ANS(), { who: e.target.value, rr: "" })),
        d: raw,
        sf: Object.fromEntries(Object.keys(BL()).map((k) => [k, sf(k)])),
        isF: d.k !== "a",
        isA: d.k === "a",
        kC: d.k === "c",
        stl: stl && !s.conf,
        stT: stl
          ? "Out of date. " +
            PN[nw.by] +
            " submitted " +
            nw.n +
            " (" +
            dt(nw.date) +
            ") after you started from " +
            d.base +
            ". If you submit now, it is refused. " +
            keptT
          : "",
        baT:
          "Original value: " +
          dy(bs.date) +
          ", from " +
          bs.n +
          (bs.st === "pending" ? ", which is not signed yet" : "") +
          ". Unit: calendar date.",
        evT: ev0
          ? ev0.id + " published " + ts(ev0.pub) + ", received " + ts(ev0.rec) + "."
          : "Evidence counts only if it had reached Northwind by your cutoff.",
        cuts: [CUT0, "2026-12-15 08:30", "2026-12-15 09:30"]
          .filter((c) => c >= curr.cut)
          .map((c) => ch(d.cut === c, ts(c), () => sf("cut")({ target: { value: c } }))),
        eK: s.e.k || "",
        eDate: s.e.date || "",
        eEv: s.e.ev || "",
        eCut: s.e.cut || "",
        eWhy: s.e.why || "",
        eRef: s.e.ref || "",
        eAmt: s.e.amt || "",
        eDec: s.e.dec || "",
        eStl: s.e.stl || "",
        eDb: s.e.db || "",
        pvT,
        sbT: d.k === "s" ? "Save as a scenario" : d.k === "a" ? "Record the action" : "Submit for review",
        sbF: () => submit(false),
        fm: s.fm,
        cfO: s.conf && !!nw,
        cf,
        cfK: () => {
          act(
            nm + " kept " + nw.n + ". Nothing was submitted.",
            Object.assign(ANS(), { fm: nw.n + " stays. " + (hd ? keptT : "Your draft is still in the form and was not submitted.") }),
          );
          foc("fm1559");
        },
        cfR: () => submit(true),
        rvT: pend
          ? pend.n + " waits for a decision by " + who2(pend.by) + ". Current forecast: " + curr.n + "."
          : "Nothing waits for a decision. Current forecast: " + curr.n + ".",
        rvO: !!pend,
        rvD: pend
          ? kv(
              [
                ["Kind", kindT(h, pend)],
                ["Change", chg(pend)],
                ["By", PN[pend.by] + ", " + tm(pend.at)],
                ["Reason", "“" + pend.why + "”"],
                ["Evidence", pend.ev + ", known by " + ts(pend.cut) + (evOld(pend) ? ". " + evOld(pend) : "")],
              ].concat(pz.rows, [
                ["Weeks affected", affT(aff(pz.C, S))],
                ["Fingerprint", fpz(print(pend.cut, 120000, pend.date))],
              ]),
            )
          : [],
        rr: s.rr,
        setRr: (e) => set({ rr: e.target.value, re: "", rm: "" }),
        eRr: s.re,
        apF: decide(true),
        rjF: decide(false),
        rm: s.rm,
        hfs: [
          ["all", "All"],
          ["c", "Corrections"],
          ["n", "New information"],
          ["s", "Scenarios"],
          ["a", "Actions"],
        ].map(([a, t]) => ch(s.hf === a, t, () => set({ hf: a }))),
        hiT: shown.length
          ? "Showing " +
            shown.length +
            " of " +
            pl(all.length, "entr")
              .replace(/entrs$/, "entries")
              .replace(/entr$/, "entry") +
            ", oldest first. Entries are never overwritten."
          : "This filter hides everything. There are no " +
            FN[s.hf] +
            " among the " +
            (all.length === 1 ? "one entry" : all.length + " entries") +
            ".",
        hist: shown.map((y) =>
          Object.assign(ex(y.n, s.op, "h" + y.n), {
            t: (y.st === "draft" ? PN[y.by] + "’s draft" : y.n) + " · " + kindT(h, y),
            s: chg(y),
            r: stat(y),
            col: ["approved", "recorded"].includes(y.st) ? "var(--prit)" : "var(--wa)",
            tog: () => set({ op: s.op === y.n ? "" : y.n }),
            d: det(y),
          }),
        ),
        sg,
        ...on("fd", "fd"),
        dwT,
        dwP,
        dwA: acts.length > 0,
        dwO: sumD > 0,
        dw: [dRow("Signed forecast", S, sd)].concat(isC ? [] : [dRow(rN, R, rd, noR), dRow(vN, V_, datV, noV)]),
        scT,
        scP,
        vers: [
          ["first", "First reported actual"],
          ["latest", "Corrected actual"],
        ].map(([a, t]) => ch(s.vz === a, t, () => set({ vz: a }))),
        ...on("re", "rer"),
        scO: nS > 0,
        scC: pl(nS, "case") + " scored, " + out_.length + " left out, USD",
        ms: nS
          ? [
              { a: "Bias (average lean)", b: bi(qa.bias), c: bi(qb.bias) },
              { a: "Average miss", b: usd(qa.mae), c: usd(qb.mae) },
              { a: "Missed gaps", b: ga(qa), c: ga(qb) },
              { a: "Alerts raised", b: qa.alerts + " of " + nS, c: qb.alerts + " of " + nS },
              { a: "False alerts", b: String(qa.falseAlerts), c: String(qb.falseAlerts) },
            ]
          : [],
        rtT: nS
          ? "Review time: " +
            (q.review.timed
              ? "median " +
                usd(q.review.median, q.review.median % 1 ? 1 : 0) +
                " minutes, " +
                usd(q.review.total) +
                " in total, " +
                q.review.timed +
                " of " +
                pl(q.review.of, "case") +
                " timed."
              : "not measured.") +
            " Alerts answered by an action, counted apart: " +
            rows.filter((r) => r.kind === "intervention").length +
            "."
          : "",
        lo: out_.length
          ? out_.map((r) => ({ a: r.id + ", " + r.co, c: LOW[r.kind] }))
          : [{ a: "None", c: "Every case in this list is scored." }],
        f8T:
          hasF8 && !bad
            ? s.rer
              ? "F08 is now compared at one cutoff. The original rerun misses by " +
                usd(mis("rerun")) +
                " and the edit by " +
                usd(mis("adj")) +
                (mis("rerun") === mis("adj") ? ": no gain from the edit." : ".")
              : "Why F08 waits: against its older signed forecast the edit looks " +
                usd(mis("orig") - mis("adj")) +
                " closer (a miss of " +
                usd(mis("orig")) +
                " against " +
                usd(mis("adj")) +
                "). That may be newer information, not a better edit."
            : "",
        coT: s.co ? "on" : "off",
        coP: s.co ? "true" : "false",
        coF: () => set({ co: !s.co }),
        coO: s.co && nS > 0,
        ...on("cs", "cs"),
        bc: nS ? q.byCompany.map(([a, n, v]) => ({ a, b: String(n), c: plus(v) })) : [],
        cs: rows.map((r) => ({
          a: r.id,
          b: r.co,
          c: r.orig === null ? "None" : usd(r.orig),
          d: r.kind === "needs_rerun" && !s.rer ? "Not rerun yet" : r.rerun === null ? "None" : usd(r.rerun),
          e: r.adj === null ? "Missing" : usd(r.adj),
          f: r[s.vz] === null ? "Not yet" : usd(r[s.vz]) + (s.sc === "unit" && r.id === "F07" ? " EUR" : ""),
          g: r.min === null ? "Not timed" : String(r.min),
          h: bad ? "No result yet" : q.scored.includes(r.id) ? "Scored" : "Left out",
        })),
        sc: s.sc,
        setSc: (e) => set({ sc: e.target.value }),
        okF: okaf,
        om: s.om,
        back: {
          next: this.back(Object.assign(nextS(), { who: "MH" }), "rv1559"),
          empty: this.back({ hist: [R1()], dr: { RL: BL(), AO: BL(), MH: BL(), JP: BL() } }, "kd1559"),
          den: this.back(
            Object.assign(nextS(), {
              rm: "R. Lindqvist wrote REV-0004 and cannot decide on their own change. M. Haddad or A. Okafor can. Nothing changed.",
            }),
            "rm1559",
          ),
          stale: this.back(okS(), "st1559"),
          rec: this.back(Object.assign(okS(), { conf: true }), "cf1559"),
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
