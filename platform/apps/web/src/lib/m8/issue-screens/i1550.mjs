// #1550 Reconciled 13-week cash review by entity: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic, SCREEN_TABS } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));

// all money = whole cents (Number, safe below 2^53); rates = whole hundredths of USD per 1 unit
const D = {
  floor: { P: 1000000, O: 1000000, E: 1000000, U: 500000 },
  restricted: { P: 0, O: 4000000, E: 0, U: 0 },
  ccy: { P: "USD", O: "USD", E: "EUR", U: "GBP" },
};
const WEEKS = [
  "2027-01-10",
  "2027-01-17",
  "2027-01-24",
  "2027-01-31",
  "2027-02-07",
  "2027-02-14",
  "2027-02-21",
  "2027-02-28",
  "2027-03-07",
  "2027-03-14",
  "2027-03-21",
  "2027-03-28",
  "2027-04-04",
];
const halfEven = (n, d) => {
  const q = Math.floor(n / d),
    r = n - q * d;
  return q + (2 * r > d || (2 * r === d && q % 2 !== 0) ? 1 : 0);
};
// s = {rev:1|2, order:'payroll'|'receipt'|'unknown', sent, lands, eurRates:{date:hundredths|null}}
function events(s) {
  const e = [],
    a = (ent, id, date, delta, order = null) => e.push({ ent, id, date, delta, order });
  a("P", "RCV-0120", "2027-01-20", 3000000);
  if (s.rev === 1) a("P", "RCV-INV-204", "2027-01-20", 3000000);
  else a("P", "RCV-INV-204", "2027-02-24", 1250000);
  a("P", "PAY-0129", "2027-01-29", -33040000);
  a("P", "RCV-0217", "2027-02-17", 7080000);
  a("P", "PAY-0226", "2027-02-26", -17542400);
  a("P", "RCV-0317", "2027-03-17", 8224800);
  a("P", "PAY-0331", "2027-03-31", -34466944);
  const o = { payroll: [1, 2], receipt: [2, 1], unknown: [null, null] }[s.order];
  a("O", "PAY-0115", "2027-01-15", -12000000, o[0]);
  a("O", "RCV-0442", "2027-01-15", 12000000, o[1]);
  a("O", "RCV-0210", "2027-02-10", 12000000);
  a("O", "PAY-0212", "2027-02-12", -12000000);
  a("O", "RCV-0312", "2027-03-12", 12000000);
  a("O", "PAY-0315", "2027-03-15", -12000000);
  a("E", "PAY-0208", "2027-02-08", -15000000);
  a("P", "IC-05 out", s.sent, -10800000);
  a("E", "IC-05 in", s.lands, 10000000);
  a("U", "IC-07 out", "2027-02-03", -100000);
  a("P", "IC-07 in", "2027-02-03", 125000);
  return e;
}
const book = (s) => ({ P: 514200000 + (s.rev === 2 ? 750000 : 0), O: 12500000, E: 10000000, U: 2000000 });
function dayRange(bal, ev) {
  const known = ev.filter((x) => x.order !== null).sort((a, b) => a.order - b.order),
    free = ev.filter((x) => x.order === null).map((x) => x.delta);
  const rec = free.filter((d) => d > 0).reduce((a, b) => a + b, 0),
    pay = free.filter((d) => d < 0).reduce((a, b) => a + b, 0),
    close = bal + ev.reduce((a, x) => a + x.delta, 0);
  let worst = bal + pay,
    best = bal + rec,
    run = bal;
  for (const x of known) {
    run += x.delta;
    worst = Math.min(worst, run + pay);
    best = Math.min(best, run + rec);
  }
  return { best: Math.min(bal, best, close), worst: Math.min(bal, worst, close), close };
}
function entity(s, k, bridge = 0) {
  const ev = events(s).filter((x) => x.ent === k),
    open = book(s)[k] - D.restricted[k];
  let bal = open,
    best = open,
    worst = open,
    bd = "2027-01-01",
    wd = bd;
  const days = [];
  for (const d of [...new Set(ev.map((x) => x.date))].sort()) {
    const r = dayRange(
      bal,
      ev.filter((x) => x.date === d),
    );
    bal = r.close;
    if (r.best < best) {
      best = r.best;
      bd = d;
    }
    if (r.worst < worst) {
      worst = r.worst;
      wd = d;
    }
    days.push({ date: d, ...r });
  }
  const lo = Math.max(0, D.floor[k] - best),
    hi = Math.max(0, D.floor[k] - worst);
  return {
    open,
    days,
    close: bal,
    min: lo,
    max: hi,
    minDate: lo ? bd : null,
    maxDate: hi ? wd : null,
    uncovered: [Math.max(0, lo - bridge), Math.max(0, hi - bridge)],
    at: (c) => open + ev.filter((x) => x.date <= c).reduce((a, x) => a + x.delta, 0),
  };
}
const eur = (s, d) => (d in (s.eurRates || {}) ? s.eurRates[d] : d === "2027-02-07" ? 110 : 108);
function group(s, d) {
  const e = eur(s, d);
  if (e === null) return { refused: "RATE_MISSING", what: "EUR@" + d };
  const at = (k) => entity(s, k).at(d),
    moving = s.sent <= d && d < s.lands;
  const raw = [at("P") * 100, at("O") * 100, at("E") * e, at("U") * 125],
    tr = moving ? 10000000 * e : 0,
    lines = [...raw, tr].map((n) => halfEven(n, 100)),
    g = halfEven(raw.reduce((a, b) => a + b, 0) + tr, 100);
  return { lines: lines.slice(0, 4), transit: lines[4], group: g, rounding: g - lines.reduce((a, b) => a + b, 0), bookTotal: g + 4000000 };
}
function plan() {
  let c = 5400000;
  return Array.from({ length: 24 }, (_, k) => {
    c += 180000 * 1.06 ** k * 0.72 - 400000 * 1.01 ** k;
    return Math.round(c * 100);
  });
}
function invoice(cut) {
  const face = 5000000,
    recv = cut >= "2026-12-07" ? 750000 : 0,
    wo = cut >= "2026-12-10" ? 500000 : 0,
    p = cut >= "2026-12-02" ? [2, "2027-02-24", 2000000] : cut >= "2026-11-11" ? [1, "2027-01-20", 3000000] : null;
  const exp = p ? Math.max(0, p[2] - recv) : 0,
    out = face - recv - wo;
  return { recv, wo, out, rev: p ? p[0] : null, due: p ? p[1] : null, exp, unresolved: out - exp };
}

const M2 = (c) => {
    const a = Math.abs(c),
      t = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
    return (c < 0 ? "\u2212" : "") + t;
  },
  M = (c) => (Math.abs(c) % 100 ? M2(c) : M2(c).slice(0, -3)),
  SG = (c) => (c > 0 ? "+" : "") + M2(c);
const kv = (a) => a.map(([k, v]) => ({ k, v })),
  DN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  FM = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  DL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const U = (d) => new Date(d + "T00:00:00Z"),
  dS = (d) => +d.slice(8) + " " + MO[+d.slice(5, 7) - 1],
  dY = (d) => dS(d) + " " + d.slice(0, 4),
  dL = (d) => +d.slice(8) + " " + FM[+d.slice(5, 7) - 1],
  dW = (d) => DN[U(d).getUTCDay()] + " " + dS(d),
  dF = (d) => DL[U(d).getUTCDay()] + " " + dL(d),
  add = (d, n) => new Date(U(d).getTime() + n * 864e5).toISOString().slice(0, 10),
  KS = ["O", "E", "P", "U"];
const NM = { P: "Parent", O: "US Operations", E: "Europe", U: "UK" },
  LG = { P: "Northwind Analytics (parent)", O: "Northwind US Operations", E: "Northwind Europe", U: "Northwind UK" },
  DAYS = Array.from({ length: 94 }, (_, i) => add("2027-01-01", i)),
  FEB = "2027-02-28";
const PLAN = plan(),
  PEOPLE = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  FN = { 1: "original forecast", 2: "revised forecast" };
const cents = (t) => {
  const v = t.trim();
  if (!/^(\d{1,9}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(v)) return null;
  const [a, b] = v.replace(/,/g, "").split(".");
  return Number(a) * 100 + Number(((b || "") + "00").slice(0, 2));
};
const hund = (t) => {
  const v = t.trim();
  if (!/^\d(\.\d{1,2})?$/.test(v)) return null;
  const n = Math.round(Number(v) * 100);
  return n > 0 ? n : null;
};
const cfg = (s, rev) => ({ rev: Number(rev || s.rev), order: s.order, sent: s.sent, lands: s.lands, eurRates: { [FEB]: hund(s.rate) } });
const rngs = (c, a, b) => (a === b ? c + " " + M(b) : c + " " + M(a) + " to " + M(b));
const need = (c, k) => {
  const n = entity(c, k),
    w = n.days.reduce((a, d) => Math.min(a, d.worst), n.open),
    b = n.days.reduce((a, d) => Math.min(a, d.best), n.open);
  return Object.assign(n, { k, lo: w, hi: b, cy: D.ccy[k] });
};
const shorts = (c) =>
  KS.map((k) => need(c, k))
    .filter((n) => n.max > 0)
    .sort((a, b) => (a.maxDate < b.maxDate ? -1 : 1));
const HD = (c) => {
  const x = shorts(c);
  return x.length
    ? x.map((n) => NM[n.k] + (n.min ? " needs " : " may need up to ") + n.cy + " " + M(n.max) + " on " + dL(n.maxDate) + ".").join(" ")
    : "No company falls below its minimum in these 13 weeks.";
};
const CF = ["rev", "order", "sent", "lands", "rate", "fund", "cent"],
  pc = (s) => Object.fromEntries(CF.map((k) => [k, s[k]]));
const VK = (s) => ({
  rev: s.rev,
  order: s.order,
  fund: String(cents(s.fund)),
  sent: s.sent,
  lands: s.lands,
  rate: String(hund(s.rate)),
  cent: String(!!s.cent),
});
const WD = (s) => ({
  rev: ["Forecast", s.rev === "1" ? "original" : "revised"],
  order: ["First at the bank", { payroll: "payroll", receipt: "receipt", unknown: "not known" }[s.order]],
  sent: ["Transfer leaves", dS(s.sent)],
  lands: ["Transfer arrives", dS(s.lands)],
  rate: ["EUR rate on 28 Feb", hund(s.rate) === null ? "missing or not valid" : (hund(s.rate) / 100).toFixed(2)],
  fund: ["Test funding", cents(s.fund) === null ? "not valid" : "USD " + M2(cents(s.fund))],
  cent: ["Plan for 28 Feb", s.cent ? "raised by USD 0.01" : "as made"],
});
const difs = (a, b) => {
  const x = VK(a),
    y = VK(b);
  return CF.filter((k) => x[k] !== y[k]);
};
const evAll = (c) => events(c).sort((a, b) => (a.date === b.date ? (a.order || 0) - (b.order || 0) : a.date < b.date ? -1 : 1));
// each reviewed entry keeps th, the full record of questions, answers and agreements; nothing is removed from it
const TH = (t) => (t && t.th) || [],
  hasQ = (t) => TH(t).some((x) => x.k === "Question"),
  rid = (id) => id.replace(/ (out|in)$/, "");
const ord = (c, x) =>
  x.order === null
    ? events(c).filter((y) => y.ent === x.ent && y.date === x.date).length > 1
      ? "Order that day not known"
      : "Only entry that day"
    : x.order === 1
      ? "First that day"
      : "Second that day";
const and_ = (a) => a.join(", ").replace(/, ([^,]*)$/, " and $1"),
  ids = (x) => and_(x.map((y) => y[0])),
  pl = (x, a, b) => (x.length === 1 ? a : b);
// what the record of an entry shows, by name, so that a moved question says which of it changed
const facts = (c, id) => {
  const x = events(c).find((y) => y.id === id);
  return { date: x.date, amount: x.delta, "place in the day": ord(c, x), approval: apr(id, c.rev === 1 ? "2026-11-27" : "2026-12-14") };
};
const chgd = (a, b, id) => {
  const x = facts(a, id),
    y = facts(b, id),
    k = Object.keys(x).filter((q) => x[q] !== y[q]);
  return k.length ? ", where its " + and_(k) + pl(k, " is", " are") + " different" : ", entry unchanged";
};
const carry = (v, c, n) =>
  Object.fromEntries(
    Object.entries(v.tr)
      .filter(([, t]) => t.r === "q")
      .map(([id, t]) => [
        id,
        Object.assign({}, t, {
          mv: v.n,
          th: [...TH(t), { k: "Moved", v: "From version " + v.n + " to version " + n + chgd(cfg(v.c), c, id) }],
        }),
      ]),
  );
const QS = (v) =>
  Object.entries(v.tr)
    .filter((x) => hasQ(x[1]))
    .map(([id, t]) => ({
      a: rid(id) + ", " + EN[id] + ".",
      b:
        TH(t)
          .map((x) =>
            x.k === "Question" || x.k === "Answer"
              ? x.k + ": \u201c" + x.v + "\u201d."
              : x.k + " " + x.v[0].toLowerCase() + x.v.slice(1) + ".",
          )
          .join(" ") +
        (v.end && t.r === "q"
          ? (t.ans ? " The answer was not yet checked" : " Not yet answered") +
            " when version " +
            v.end +
            " replaced this one. It continues there."
          : ""),
    }));
const mkV = (s, n, prev) => ({
  n,
  c: pc(s),
  who: "R. Lindqvist",
  note: s.note.trim(),
  sum: HD(cfg(s)),
  tr: prev ? carry(prev, cfg(s), n) : {},
  end: 0,
});
// review progress of one version: agreed, open questions, answers to check, not reviewed
const SV = (v) => {
  const n = events(cfg(v.c)).length,
    t = Object.entries(v.tr),
    ag = t.filter((x) => x[1].r === "a").length,
    op = t.filter((x) => x[1].r === "q" && !x[1].ans),
    an = t.filter((x) => x[1].r === "q" && x[1].ans);
  return { n, ag, op, an, left: n - t.length };
};
// open questions and unchecked answers of a version, and how many of them came from the version before
const qT = (v) => {
  const t = Object.values(v.tr).filter((x) => x.r === "q"),
    k = t.filter((x) => x.mv);
  return (
    t.length +
    " questioned" +
    (k.length ? " (" + (k.length === t.length ? "" : k.length + " ") + "moved from version " + k[0].mv + ")" : "")
  );
};
const qn = (n, w) => n + " " + w + (n === 1 ? "" : "s");
const stat = (v) => {
  const q = SV(v);
  return v.end
    ? "replaced by version " + v.end
    : q.op.length
      ? qn(q.op.length, "question") + " open for R. Lindqvist"
      : q.an.length
        ? qn(q.an.length, "answer") + " for M. Haddad to check"
        : q.ag === q.n
          ? "all " + q.n + " entries agreed"
          : q.ag
            ? q.ag + " of " + q.n + " entries agreed"
            : "ready to review";
};
const nextS = (v) => {
  const q = SV(v);
  return q.op.length
    ? "Next: R. Lindqvist answers " + ids(q.op) + "."
    : q.an.length
      ? "Next: M. Haddad checks the " + pl(q.an, "answer", "answers") + " on " + ids(q.an) + "."
      : q.left
        ? "Next: M. Haddad reviews the " + (q.ag ? "other " + q.left : "entries") + "."
        : "The review is complete. Next: A. Okafor decides on any funding, outside GeFi." +
          ((aq) => (aq.length ? " Agreed after a question: " + aq.map((x) => x[0]).join(", ") + "." : ""))(
            Object.entries(v.tr).filter((x) => hasQ(x[1])),
          );
};
const EN = {
  "RCV-0120": "Other receipts",
  "RCV-INV-204": "Promised receipt for invoice INV-204",
  "PAY-0129": "Suppliers and running costs",
  "RCV-0217": "Customer receipts",
  "PAY-0226": "Suppliers and running costs",
  "RCV-0317": "Customer receipts",
  "PAY-0331": "Suppliers and running costs",
  "PAY-0115": "Payroll",
  "RCV-0442": "Customer receipt",
  "RCV-0210": "Customer receipt",
  "PAY-0212": "Payroll",
  "RCV-0312": "Customer receipt",
  "PAY-0315": "Payroll",
  "PAY-0208": "Supplier payment",
  "IC-05 out": "Transfer to Europe leaves",
  "IC-05 in": "Transfer from the parent arrives",
  "IC-07 out": "Fee paid to the parent",
  "IC-07 in": "Fee received from the UK",
};
const CUTS = ["2026-11-05", "2026-11-27", "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-10", "2026-12-14"],
  APR = { "PAY-1209": ["APR-31", "2026-12-04"], "PAY-0115": ["APR-34", "2026-12-11"] },
  SEEN = { "PAY-1209": ["BANK-88", "2026-12-09", "2026-12-10"] };
const apr = (id, cut) => (APR[id] && APR[id][1] <= cut ? "Approved " + dS(APR[id][1]) + ", " + APR[id][0] : ""),
  seen = (id, cut) =>
    SEEN[id] && SEEN[id][2] <= cut ? "Settled " + dS(SEEN[id][1]) + ", seen " + dS(SEEN[id][2]) + ", " + SEEN[id][0] : "";

const START = () => ({
  rev: "2",
  order: "payroll",
  fund: "0",
  sent: "2027-02-05",
  lands: "2027-02-09",
  rate: "1.08",
  cent: false,
  late: false,
  view: "G",
  all: "k",
  wk: "2027-01-17",
  ev: "",
  cut: "2026-12-14",
  who: "RL",
  note: "",
  why: "",
  whyE: "",
  vs: [],
  draft: null,
  kM: "",
  tM: "",
  sentE: "",
  landsE: "",
  wi: false,
  ms: false,
  nw: false,
  ic: false,
  mo: false,
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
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
    const jp = s.who === "JP",
      rfT = jp && s.tab !== "primary",
      nm = PEOPLE[s.who],
      c = cfg(s),
      c1 = cfg(s, 1),
      c2_ = cfg(s, 2),
      fu = cents(s.fund),
      rt = hund(s.rate),
      gO = rt !== null,
      cur = s.vs.find((v) => !v.end);
    const fundE =
        fu === null
          ? /^\s*[-\u2212]/.test(s.fund)
            ? "Funding cannot be below zero. Enter 0 or more."
            : /^\s*(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?\s*$/.test(s.fund)
              ? "This amount is too large. Enter 999,999,999.99 or less."
              : "Enter an amount in USD, such as 45,000.00, with up to two decimals."
          : "",
      rateE = gO
        ? ""
        : s.rate.trim() === ""
          ? "No EUR rate for 28 February 2027. Enter it, such as 1.08. The rate from an earlier day is not reused."
          : "Enter USD for one euro, above 0 and up to 9.99, with up to two decimals.";
    const gW =
      "Group figures are withheld: " +
      (s.rate.trim() === "" ? "there is no EUR rate for 28 February 2027." : "the EUR rate for 28 February 2027 cannot be read.") +
      " One missing rate stops the whole group result, so that no total rests on a guess. Company figures in their own currency still stand.";
    // the kept version never changes; the screen is R. Lindqvist's next draft, or another person's test
    const tc = cur ? cur.c : s,
      cT = cfg(tc),
      rl = s.who === "RL",
      draft = rl ? pc(s) : s.draft || pc(START()),
      base_ = cur ? cur.c : rl ? null : draft,
      dfs = base_ ? difs(s, base_) : [],
      vN = cur ? "version " + cur.n : "";
    const chg = (o) => set(Object.assign({ kM: "", tM: "", sentE: "", landsE: "", whyE: "" }, o));
    const swp = (w) =>
      set(
        Object.assign(
          { who: w, draft, note: "", why: "", whyE: "", kM: "", tM: "", sentE: "", landsE: "" },
          w === "RL" ? draft : cur ? cur.c : draft,
        ),
      );
    const dfT = cur
        ? rl
          ? "Not kept yet. V" + vN.slice(1) + " has not changed."
          : "This is a test by " + nm + ". V" + vN.slice(1) + " has not changed."
        : "This is a test by " + nm + ". It does not change what R. Lindqvist prepares.",
      wS = WD(s),
      wB = base_ ? WD(base_) : {},
      dfC = "Changed here: " + dfs.map((k) => wS[k][0] + ": " + wS[k][1] + ", was " + wB[k][1]).join("; ") + ".";
    const nO = need(c, "O"),
      nE = need(c, "E"),
      sh = shorts(c),
      day15 = nO.days.find((d) => d.date === "2027-01-15"),
      both = sh.length,
      sure = sh.filter((n) => n.min).length;
    const gl = gO ? DAYS.map((d) => ({ d, g: group(c, d).group })).reduce((a, x) => (x.g < a.g ? x : a)) : null;
    const allUp = KS.every((k) => WEEKS.every((w) => need(c, k).at(w) >= D.floor[k]));
    const hide = both === 0 ? "." : both === 1 ? ", so it hides this shortfall." : ", so it hides both shortfalls.";
    const whyO =
      s.order === "payroll"
        ? "Payroll leaves before an equal receipt arrives the same day."
        : s.order === "receipt"
          ? "The receipt of 120,000 arrives before payroll on 15 January."
          : "Payroll and an equal receipt fall on the same day. Which comes first is not known.";
    const whyE_ =
      s.lands > "2027-02-08"
        ? "It pays a supplier the day before its transfer arrives."
        : s.lands === "2027-02-08"
          ? "Its transfer arrives on the day it pays a supplier. Which comes first is not known."
          : "Its transfer arrives on " + dL(s.lands) + ", before it pays a supplier.";
    const WHY = { O: whyO, E: whyE_, P: "Holds most of the group\u2019s cash.", U: "Pays only a small fee to the parent." };
    const v = s.view,
      ve = v === "G" ? null : need(c, v),
      vc = v === "G" ? "USD" : D.ccy[v];
    const RG = { G: [0, 600000000], P: [0, 600000000], O: [-6000000, 25000000], E: [-6000000, 25000000], U: [0, 2500000] }[v],
      py = (x) => +(100 - ((x - RG[0]) * 92) / (RG[1] - RG[0]) - 4).toFixed(2),
      px = (d) => +((DAYS.indexOf(d) * 100) / 93).toFixed(2);
    const wkDays = (w) => DAYS.filter((d) => d > add(w, -7) && d <= w);
    const low = (n, w) => {
      const p0 = n.at(add(w, -7)),
        ds = n.days.filter((d) => d.date > add(w, -7) && d.date <= w);
      let a = w === "2027-01-10" ? n.open : p0,
        b = a,
        ad = "";
      ds.forEach((d) => {
        if (d.worst < a) {
          a = d.worst;
          ad = d.date;
        }
        if (d.best < b) b = d.best;
      });
      return { worst: a, best: b, d: ad };
    };
    const below = (w) =>
      KS.map((k) => {
        const n = need(c, k),
          l = low(n, w);
        return l.worst >= D.floor[k] ? "" : NM[k] + (l.best < D.floor[k] ? "" : " possibly") + (l.d ? ", " + dS(l.d) : "");
      }).filter(Boolean);
    const WK = s.all === "a" ? WEEKS : WEEKS.filter((w) => w === "2027-01-31" || w === FEB || w === "2027-04-04" || below(w).length);
    const gx = (cc, d) => (gO ? M2(group(cc, d).group) : "Withheld");
    const evA = evAll(cT),
      evL = evA.filter((x) => wkDays(s.wk).includes(x.date)),
      info = tc.rev === "1" ? "2026-11-27" : "2026-12-14",
      evC = evL.find((x) => x.id === s.ev),
      tr = cur ? cur.tr : {},
      sv = cur && SV(cur),
      evR = evC && tr[evC.id],
      asked = !!evR && evR.r === "q",
      ansY = rl && asked;
    const at_ = evC ? evA.indexOf(evC) : -1,
      nxE = !cur
        ? null
        : evA
            .map((x, i) => evA[(at_ + 1 + i) % evA.length])
            .find((x) => {
              const t = tr[x.id];
              return x !== evC && (rl ? t && t.r === "q" && !t.ans : s.who === "MH" && (!t || t.ans));
            });
    const goE = (x) => {
      const w = WEEKS.find((d) => d >= x.date);
      set({ wk: w, ev: x.id, why: "", whyE: "", tM: "" });
      foc("ev" + evA.filter((y) => wkDays(w).includes(y.date)).indexOf(x) + "1550");
    };
    const reviewer = () => {
      if (s.who !== "MH") {
        set({
          tM:
            "Refused. Only M. Haddad can review a row" +
            (s.who === "RL"
              ? ". R. Lindqvist prepared this review and cannot review it."
              : ". A. Okafor decides on funding outside GeFi.") +
            " Nothing changed.",
          whyE: "",
        });
        foc("tm1550");
        return false;
      }
      if (!cur) {
        set({ tM: "Refused. There is no kept version to review. R. Lindqvist must keep one first. Nothing changed.", whyE: "" });
        foc("tm1550");
        return false;
      }
      return true;
    };
    const say_ = (t) => {
        set({ tM: t, whyE: "" });
        foc("tm1550");
      },
      put = (o, t, m1) => {
        const v2 = Object.assign({}, cur, { tr: Object.assign({}, cur.tr, { [s.ev]: o }) }),
          q = SV(v2);
        act(
          "15 Dec 2026, " +
            nm +
            " " +
            t +
            " " +
            s.ev +
            " on version " +
            cur.n +
            (o.r === "q" ? ": " + (o.ans || o.why) : "").replace(/[.?!]?$/, (x) => x || ".") +
            (q.ag === q.n ? " All " + q.n + " entries are agreed." : ""),
          {
            vs: s.vs.map((v) => (v === cur ? v2 : v)),
            why: "",
            whyE: "",
            kM: "",
            tM: m1 + ": " + s.ev + ", version " + cur.n + ". It is kept in this page only. Nothing was sent.",
          },
        );
        foc("tm1550");
      };
    const mark = (r, w) => {
      const o = tr[s.ev];
      if (o && o.r === r && o.why === w && !o.ans)
        return say_("Already recorded for " + s.ev + " on version " + cur.n + ". Nothing was added.");
      put(
        {
          r,
          why: w,
          th: [
            ...TH(o),
            r === "q"
              ? { k: "Question", v: w }
              : { k: "Agreed", v: "By M. Haddad on 15 Dec 2026" + (o && o.r === "q" && !o.ans ? ", without an answer" : "") },
          ],
        },
        r === "a" ? "agreed" + (hasQ(o) ? ", after a question," : "") : "questioned",
        r === "a" ? "Agreed" : "Question recorded",
      );
    };
    const answer = () => {
      const w = s.why.trim();
      if (!rl) return say_("Refused. Only R. Lindqvist answers a question. Nothing changed.");
      if (!w) {
        set({ whyE: "Write an answer first.", tM: "" });
        foc("why1550");
        return;
      }
      if (evR.ans === w) return say_("This answer is already recorded. Nothing was added.");
      put(
        { r: "q", mv: evR.mv, why: evR.why, ans: w, th: [...TH(evR), { k: "Answer", v: w }] },
        "answered the question on",
        "Answer recorded",
      );
    };
    const iv = invoice(s.cut),
      I1 = invoice("2026-11-27"),
      I2 = invoice("2026-12-14"),
      cn = s.cent ? 1 : 0,
      pd = (cc, d, i) => group(cc, d).bookTotal - (PLAN[i] + (i === 1 ? cn : 0)),
      PD = [
        ["2027-01-31", 0],
        [FEB, 1],
        ["2027-03-31", 2],
      ];
    const fxE = gO ? group(c, FEB).group - group(Object.assign({}, c, { eurRates: {} }), FEB).group : 0,
      dz = (x) => (x === 0 ? "agrees" : SG(x));
    const df = gO ? PD.map(([d, i]) => pd(c, d, i)) : [],
      nd = df.filter((x) => x !== 0).length;
    const tg_ = (k) => ({ T: s[k] ? "shown" : "hidden", P: s[k] ? "true" : "false", F: () => set({ [k]: !s[k] }) }),
      wi_ = tg_("wi"),
      ms_ = tg_("ms"),
      nw_ = tg_("nw"),
      ic_ = tg_("ic"),
      mo_ = tg_("mo");
    const wiR = ["2027-01-14", "2027-01-15", "2027-01-18"].map((d) => {
      const e = events(c)
        .filter((x) => x.ent === "O")
        .concat([{ ent: "O", id: "x", date: d, delta: nO.max, order: null }]);
      let b = nO.open,
        lo = b,
        hi = b;
      [...new Set(e.map((x) => x.date))].sort().forEach((q) => {
        const r = dayRange(
          b,
          e.filter((x) => x.date === q),
        );
        b = r.close;
        lo = Math.min(lo, r.worst);
        hi = Math.min(hi, r.best);
      });
      return {
        a: dF(d) + (d === "2027-01-15" ? ", the same day" : ""),
        b: rngs("USD", Math.max(0, D.floor.O - hi), Math.max(0, D.floor.O - lo)),
      };
    });
    const icR = ["2027-02-07", "2027-02-09"].map((d) => {
      if (!gO) return {};
      const e = eur(c, d),
        paid = 10800000 + 125000,
        rec = 125000 + (s.lands <= d ? halfEven(10000000 * e, 100) : 0),
        tr = group(c, d).transit;
      return { a: dW(d), b: M(paid), c: M(rec), d: M(tr), e: (rec + tr > paid ? "+" : "") + M(rec + tr - paid) };
    });
    const line = () => {
      if (v === "G") return gO ? DAYS.map((d) => px(d) + "," + py(group(c, d).group)).join(" ") : "";
      let o = ["0," + py(ve.open)],
        b = ve.open;
      ve.days.forEach((d) => {
        const x = px(d.date),
          es = evAll(c).filter((y) => y.ent === v && y.date === d.date);
        o.push(x + "," + py(b));
        if (es.every((y) => y.order !== null))
          es.forEach((y) => {
            b += y.delta;
            o.push(x + "," + py(b));
          });
        else o.push(x + "," + py(d.worst), x + "," + py(d.close));
        b = d.close;
      });
      o.push("100," + py(b));
      return o.join(" ");
    };
    const vT =
      v === "G"
        ? gO
          ? "Group: never below USD " +
            M(gl.g) +
            (both
              ? ", while " +
                [
                  [sure, "falls", "fall"],
                  [both - sure, "may fall", "may fall"],
                ]
                  .filter((x) => x[0])
                  .map((x) => x[0] + (x[0] === 1 ? " company " : " companies ") + (x[0] === 1 ? x[1] : x[2]))
                  .join(" and ") +
                " below " +
                (both === 1 ? "its" : "their") +
                " minimum"
              : ". No company falls below its minimum") +
            "."
          : "Group total withheld"
        : NM[v] +
          ": " +
          (ve.max
            ? (ve.min ? "falls" : "may fall") +
              " to " +
              vc +
              " " +
              M(ve.lo) +
              " on " +
              dL(ve.maxDate) +
              ", below its minimum of " +
              M(D.floor[v])
            : "never below " + vc + " " + M(ve.lo) + ", above its minimum of " + M(D.floor[v])) +
          ".";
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
        noAcc: rfT,
        is: rfT ? m(() => false) : base.is,
        naH: "You cannot open this cash review",
        naP: "You have no access to this cash review, so no amounts or companies are shown, not even a group total. Ask A. Okafor, who owns the project.",
        hdP: !jp && !["denied", "loading"].includes(s.tab),
        ok: !jp,
        den: jp,
        who: s.who,
        undeny: () => {
          swp("RL");
          foc("hd1550");
        },
        setWho: (e) => swp(e.target.value),
        dfO: dfs.length > 0,
        dfT,
        dfC,
        dfV: !!cur,
        dfS: cur ? "V" + vN.slice(1) + " says: " + cur.sum : "",
        dfB: cur ? (rl ? "Go back to " + vN : "Show " + vN + " again") : "Show R. Lindqvist\u2019s settings again",
        dfG: () => {
          chg(pc(base_));
          foc("hd1550");
        },
        k1: both ? dY(sh[0].maxDate) : "None",
        k1s: both ? NM[sh[0].k] + (sh[0].min ? "" : ", if the payment goes first") : "every company keeps its minimum",
        k2: rngs("USD", nO.min, nO.max),
        k2s: nO.max
          ? (nO.min ? "" : "order not known ") +
            "on " +
            dS(nO.maxDate) +
            "; day closes at " +
            M(day15.close) +
            (fu
              ? ". With " +
                M2(fu) +
                " in place, " +
                (nO.max > fu ? (nO.min ? "" : "at most ") + M2(nO.max - fu) + " is missing" : "nothing is missing")
              : "")
          : "the receipt comes before payroll",
        k3: rngs("EUR", nE.min, nE.max),
        k3s: nE.max
          ? "on " + dS(nE.maxDate) + (s.lands === "2027-02-08" ? ", if payment goes first" : ", before its transfer")
          : "its transfer arrives in time",
        k4: gO ? "USD " + M(gl.g) : "Withheld",
        k4s: gO
          ? "first on " + dS(gl.d) + (both ? "; hides " + (both > 1 ? "both" : "one") + " above" : "")
          : "EUR rate for 28 Feb is " + (s.rate.trim() === "" ? "missing" : "not valid"),
        hT: HD(c),
        hP:
          (both
            ? (both > 1 ? "In both companies a payment " : "A payment ") +
              (sh.every((n) => n.min) ? "leaves" : "leaves, or may leave,") +
              " before the money for it arrives."
            : "With these choices, money arrives before each large payment.") +
          " " +
          (gO
            ? "The group total never falls below USD " + M(gl.g) + hide
            : "The group total is withheld because the EUR rate for 28 February is " +
              (s.rate.trim() === "" ? "missing" : "not valid") +
              ".") +
          (both && allUp
            ? " No company is below its minimum at a week-end, so week-end balances do not show " +
              (both > 1 ? "these shortfalls" : "this shortfall") +
              " either."
            : ""),
        cos: KS.map((k) => {
          const n = need(c, k);
          return {
            a: LG[k],
            b: rngs(n.cy, n.lo, n.hi),
            c: n.cy + " " + M(D.floor[k]),
            d: n.max ? rngs(n.cy, n.min, n.max) : "None",
            e: n.max ? dS(n.maxDate) : "None",
            f: WHY[k],
          };
        }),
        chO: both > 0,
        chs: sh.map((n) =>
          n.k === "O"
            ? {
                a: "US Operations:",
                b:
                  "have USD " +
                  M(n.max) +
                  " in place before 15 January, bring the receipt forward, pay later, or confirm with the bank that the receipt is posted first.",
              }
            : {
                a: "Europe:",
                b: "have EUR " + M(n.max) + " in place before 8 February, have the transfer arrive earlier, or pay the supplier later.",
              },
        ),
        rev: s.rev,
        setRev: (e) => {
          const n = cur ? evL : events(cfg(s, e.target.value)),
            o = wkDays(s.wk);
          chg({ rev: e.target.value, ev: n.some((x) => x.id === s.ev && o.includes(x.date)) ? s.ev : "" });
        },
        late: s.late,
        setLate: () => set({ late: !s.late }),
        cent: s.cent,
        setCent: () => chg({ cent: !s.cent }),
        ords: [
          ["payroll", "Payroll first"],
          ["receipt", "Receipt first"],
          ["unknown", "Order not known"],
        ].map(([k, t]) => ch(s.order === k, t, () => chg({ order: k }))),
        uT:
          (nO.max === 0 ? "Need USD 0. " : "Need " + rngs("USD", nO.min, nO.max) + ". ") +
          "The day " +
          (nO.max ? "still " : "") +
          "closes at USD " +
          M(day15.close) +
          ".",
        ust: (() => {
          const o = nO.open,
            L = [
              { a: "Opening book cash", b: M(book(c).O), c: M(book(c).O) },
              { a: "Restricted, not usable", b: M(-D.restricted.O), c: M(o) },
            ],
            P_ = { a: "Payroll PAY-0115", b: M(-12000000) },
            R_ = { a: "Receipt RCV-0442", b: "+" + M(12000000) };
          if (s.order === "payroll") L.push(Object.assign(P_, { c: M(o - 12000000) }), Object.assign(R_, { c: M(o) }));
          else if (s.order === "receipt") L.push(Object.assign(R_, { c: M(o + 12000000) }), Object.assign(P_, { c: M(o) }));
          else L.push(Object.assign(P_, { c: M(o - 12000000) + " if first" }), Object.assign(R_, { c: M(o + 12000000) + " if first" }));
          L.push({ a: "Close, 15 January", b: "", c: M(day15.close) });
          return L.map((x) => Object.assign(x, { b: x.b || "No change" }));
        })(),
        fund: s.fund,
        setFund: (e) => chg({ fund: e.target.value }),
        fundE,
        fT:
          fu === null
            ? "Not calculated until the amount is corrected."
            : (() => {
                const a = Math.max(0, nO.min - fu),
                  b = Math.max(0, nO.max - fu);
                return b === 0 ? "Nothing is still missing." : "Still missing: USD " + (a === b ? M2(b) : M2(a) + " to " + M2(b)) + ".";
              })(),
        uP: "A balance exactly at the minimum of " + M(D.floor.O) + " passes.",
        wiT: wi_.T,
        wiP: wi_.P,
        wiF: wi_.F,
        wiO: s.wi,
        wiN: nO.max === 0,
        wiY: nO.max > 0,
        wi: wiR,
        wiC: "If USD " + M(nO.max) + " came from the parent",
        msT: ms_.T,
        msP: ms_.P,
        msF: ms_.F,
        msO: s.ms,
        nwT: nw_.T,
        nwP: nw_.P,
        nwF: nw_.F,
        nwO: s.nw,
        st: [
          {
            a: "13-week shortfall",
            b: "Failed. USD 9,339.56 against 6,868.98, so it was worse by " + M2(247058) + " (95% range 1,242.74 to 3,780.84).",
          },
          { a: "Weekly receipts", b: "Passed. Error lower by USD 7,763.04." },
          { a: "Weekly payments", b: "Passed. Error lower by USD 2,672.55." },
        ],
        ms: [
          ["Real shortfalls missed", 169, 316, 426],
          ["False alarms", 119, 3, 1682],
        ].map(([a, x, y, n]) => ({
          a: a + ", of " + n.toLocaleString("en-US"),
          b: x + " (" + ((x * 100) / n).toFixed(1) + "%)",
          c: y + " (" + ((y * 100) / n).toFixed(1) + "%)",
        })),
        eT:
          nE.max === 0
            ? "Europe keeps its minimum: the transfer arrives before the payment."
            : "Europe " +
              (nE.min ? "needs EUR " : "may need up to EUR ") +
              M(nE.max) +
              " on " +
              dF(nE.maxDate) +
              "." +
              (nE.min
                ? " The transfer arrives on " + dF(s.lands) + "."
                : " The transfer arrives the same day, and the order is not known."),
        sent: s.sent,
        lands: s.lands,
        sentE: s.sentE,
        landsE: s.landsE,
        setSent: (e) => {
          const d = e.target.value;
          if (d > s.lands) {
            set({
              sentE:
                "It cannot leave on " +
                dL(d) +
                " and arrive on " +
                dL(s.lands) +
                ". Choose a later arrival first. It still leaves on " +
                dL(s.sent) +
                ".",
              landsE: "",
              kM: "",
              tM: "",
            });
            return;
          }
          chg({ sent: d });
        },
        setLands: (e) => {
          const d = e.target.value;
          if (U(d).getUTCDay() % 6 === 0) {
            set({
              landsE: "Banks do not settle on a Sunday. Choose a weekday. It still arrives on " + dF(s.lands) + ".",
              sentE: "",
              kM: "",
              tM: "",
            });
            return;
          }
          if (d < s.sent) {
            set({
              landsE:
                "It cannot arrive on " +
                dL(d) +
                " because it leaves on " +
                dL(s.sent) +
                ". Choose an earlier departure first. It still arrives on " +
                dF(s.lands) +
                ".",
              sentE: "",
              kM: "",
              tM: "",
            });
            return;
          }
          chg({ lands: d });
        },
        gO,
        gN: !gO,
        gW,
        tr: gO
          ? [...new Set([s.sent, "2027-02-07", "2027-02-08", s.lands])].sort().map((d) => {
              const q = group(c, d);
              return { a: dW(d), b: M(q.lines[0]), c: M(q.lines[1]), d: M(q.lines[2]), e: M(q.lines[3]), f: M(q.transit), g: M(q.group) };
            })
          : [],
        trP: gO
          ? (() => {
              const a = group(c, "2027-02-07").group - group(c, "2027-02-05").group;
              return (
                "EUR 100,000 (IC-05) is counted once: on its way, then with Europe. " +
                (a ? "The " + M(a) + " rise on 7 February is a currency effect, not cash: EUR 1.10, not 1.08. " : "") +
                "Bank holidays are not known here."
              );
            })()
          : "",
        icT: ic_.T,
        icP: ic_.P,
        icF: ic_.F,
        icO: s.ic,
        ic: icR,
        views: [
          ["G", "Group"],
          ["P", "Parent"],
          ["O", "US Operations"],
          ["E", "Europe"],
          ["U", "UK"],
        ].map(([k, t]) => ch(v === k, t, () => set({ view: k }))),
        vG: v === "G",
        vE: v !== "G",
        wT: vT,
        chartO: v !== "G" || gO,
        pA: line(),
        zy: py(0),
        fy: v === "G" ? 0 : py(D.floor[v]),
        flO: v !== "G",
        mkO: !!(ve && ve.max),
        mx: ve && ve.max ? px(ve.maxDate) : 0,
        my: ve && ve.max ? py(ve.lo) : 0,
        mt: ve && ve.max ? M(ve.lo) + (ve.min ? "" : " at worst") : "",
        ticks: {
          G: [
            [500000000, "5 million"],
            [250000000, "2.5 million"],
            [0, "0"],
          ],
          O: [
            [20000000, "200,000"],
            [10000000, "100,000"],
            [0, "0"],
          ],
          U: [
            [2000000, "20,000"],
            [1000000, "10,000"],
            [0, "0"],
          ],
        }[v === "P" ? "G" : v === "E" ? "O" : v].map(([a, t]) => ({ y: py(a), t })),
        lgA: (v === "G" ? "Group" : NM[v]) + " spendable cash, " + vc + ", " + FN[s.rev],
        lgB: v === "G" ? "" : "Minimum " + M(D.floor[v]),
        chartAlt:
          v === "G"
            ? gO
              ? "Group spendable cash in USD. It opens at " +
                M(group(c, "2027-01-01").group) +
                ", is lowest at " +
                M(gl.g) +
                " from " +
                dY(gl.d) +
                " and stays above zero. " +
                (both
                  ? "Below their minimum during the 13 weeks: " +
                    sh.map((n) => NM[n.k] + " on " + dL(n.maxDate) + ", need " + rngs(n.cy, n.min, n.max)).join("; ") +
                    "."
                  : "No company falls below its minimum.")
              : ""
            : NM[v] +
              " spendable cash in " +
              vc +
              ". It opens at " +
              M(ve.open) +
              ". The minimum is " +
              M(D.floor[v]) +
              ". " +
              (v === "O" && s.order === "receipt"
                ? "On 15 January the receipt lifts it to " + M(ve.open + 12000000) + " before payroll. "
                : "") +
              "The lowest balance is " +
              (ve.lo === ve.hi ? M(ve.lo) : "between " + M(ve.lo) + " and " + M(ve.hi)) +
              (ve.lo !== ve.hi ? ", depending on what the bank posts first" : "") +
              (ve.max ? " on " + dY(ve.maxDate) + ", so the funding need is " + rngs(vc, ve.min, ve.max) : ", so no funding is needed") +
              ". It closes at " +
              M(ve.close) +
              ".",
        rate: s.rate,
        setRate: (e) => chg({ rate: e.target.value }),
        rateE,
        unit:
          v === "G" || D.ccy[v] === "USD"
            ? "USD, 2 decimals, baseline scenario." +
              (v === "G"
                ? " Demo rates by date: EUR 1.08, but 1.10 on 7 February" +
                  (gO && rt !== 108 ? " and " + (rt / 100).toFixed(2) + " on 28 February" : "") +
                  "; GBP 1.25."
                : " No exchange rate is needed.")
            : vc + ", 2 decimals, baseline scenario. No exchange rate is needed.",
        wC: v === "G" ? "" : LG[v] + ", spendable cash, " + vc,
        alls: [
          ["k", "Key weeks"],
          ["a", "All 13"],
        ].map(([k, t]) => ch(s.all === k, t, () => set({ all: k }))),
        wkP:
          (s.all === "k" ? WK.length + " of 13 weeks: month-ends, any shortfall and the last week. " : "") +
          "* Also a month-end. " +
          (v === "G" ? "Shortfalls use" : "The lowest point uses") +
          " the forecast chosen at the top.",
        wks: WK.map((w) => {
          const a = dY(w) + (w === "2027-01-31" || w === FEB ? " *" : "");
          if (v === "G") {
            const b = below(w);
            return { a, b: gx(c1, w), c: gx(c2_, w), d: gO ? M2(group(c, w).transit) : "Withheld", e: b.length ? b.join("; ") : "None" };
          }
          const l = low(ve, w),
            f = D.floor[v];
          return {
            a,
            b: M2(need(c1, v).at(w)),
            c: M2(need(c2_, v).at(w)),
            d: M2(l.worst),
            e:
              l.worst >= f
                ? "Above"
                : (l.best < f ? "Below by " + M2(f - l.worst) : "May be below by up to " + M2(f - l.worst)) + (l.d ? " on " + dS(l.d) : ""),
          };
        }),
        pT: !gO
          ? "Not compared: group figures are withheld."
          : nd === 0
            ? "The " + FN[s.rev] + " agrees with the plan on all 3 shared dates."
            : "The " +
              FN[s.rev] +
              " does not match the plan. Difference, USD: " +
              PD.map(([d], i) => (df[i] ? SG(df[i]) + " on " + dS(d) : ""))
                .filter(Boolean)
                .join(", ") +
              ".",
        pls: gO
          ? PD.map(([d, i]) => ({
              a: dS(d) + (i === 2 ? " **" : ""),
              b: M2(PLAN[i] + (i === 1 ? cn : 0)),
              c: M2(group(c1, d).bookTotal),
              d: dz(pd(c1, d, i)),
              e: M2(group(c2_, d).bookTotal),
              f: dz(pd(c2_, d, i)),
            }))
          : [],
        pP:
          "Why the revision is lower: a customer paid " +
          M(I2.recv) +
          " early, but " +
          M(I1.exp) +
          " is no longer due in January (" +
          SG(I2.recv - I1.exp).replace(".00", "") +
          "). Another " +
          M(I2.exp) +
          " is due on 24 February, leaving " +
          SG(I2.recv + I2.exp - I1.exp).replace(".00", "") +
          ", the cut in the promise." +
          (fxE ? " The EUR rate on 28 February changes both forecasts by USD " + SG(fxE) + " that day. That is currency, not cash." : "") +
          (cn
            ? " The plan\u2019s 28 February figure was raised by USD 0.01, so each difference that day moves by USD \u22120.01. The cent is not rounded away."
            : ""),
        moT: mo_.T,
        moP: mo_.P,
        moF: mo_.F,
        moO: s.mo,
        mos: PLAN.slice(3).map((x, i) => ({ a: lab(i + 3), b: M2(x) })),
        cut: s.cut,
        setCut: (e) => set({ cut: e.target.value }),
        iT: dL(s.cut) + ": USD " + M(iv.out) + " owed, " + (iv.unresolved === iv.out ? "all of it" : M(iv.unresolved)) + " unresolved.",
        iP:
          s.cut < "2026-11-27"
            ? "The customer had promised nothing yet, so no receipt could be expected. No forecast had been made either: the balances elsewhere on this screen were forecast later."
            : s.cut === "2026-11-27"
              ? "This is what the original forecast knew: one promise of 30,000. Later changes are left out."
              : s.cut === "2026-12-02"
                ? "The customer lowered the promise to 20,000. It replaces the first promise and is counted once."
                : s.cut === "2026-12-04"
                  ? "A payment of 7,500 left the customer\u2019s bank that day but was not yet seen at ours, so it is not counted as cash."
                  : s.cut === "2026-12-07"
                    ? "The bank record for 7,500 was seen, so it counts as cash. The promise now has 12,500 left to come."
                    : "The 5,000 write-off lowered the debt but brought in no cash.",
        iv: CUTS.filter((d) => d <= s.cut)
          .slice(-3)
          .map((d) => {
            const q = invoice(d);
            return {
              a: dS(d),
              b: M(q.recv),
              c: M(q.wo),
              d: M(q.out),
              e: q.rev ? M(q.exp) + " on " + dS(q.due) : "None promised",
              f: M(q.unresolved),
            };
          }),
        py: [
          ["PAY-1209", "supplier", "USD 18,400", "9 Dec"],
          ["PAY-0115", "payroll", "USD 120,000", "15 Jan"],
          ["PAY-0208", "supplier", "EUR 150,000", "8 Feb"],
        ].map(([i, t, a, d]) => ({
          a: i + ", " + t,
          t: a + ", due " + d,
          d: apr(i, s.cut) || "No approval recorded",
          e: seen(i, s.cut) || "Not seen",
        })),
        wk: s.wk,
        setWk: (e) => set({ wk: e.target.value, ev: "", why: "", whyE: "", tM: "" }),
        twT: evL.length
          ? (evL.length === 1 ? "1 entry" : evL.length + " entries") +
            " in the " +
            FN[tc.rev] +
            (cur ? ", as kept in " + vN : "") +
            ". Open one to see its record."
          : "No payments or receipts fall in this week in the " +
            FN[tc.rev] +
            (cur ? ", as kept in " + vN : "") +
            ". Balances do not change.",
        evs: evL.map((x, i) => {
          const t = tr[x.id],
            pay = x.delta < 0,
            cy = D.ccy[x.ent],
            e = cy === "EUR" ? eur(cT, x.date) : 125;
          return Object.assign(ex(x.id, s.ev, "ev" + i + "1550"), {
            t: EN[x.id] + ", " + cy + " " + (pay ? "" : "+") + M(x.delta),
            s: NM[x.ent] + ", " + dW(x.date) + ", " + x.id.replace(/ (out|in)$/, ""),
            st: t ? (t.r === "a" ? (hasQ(t) ? "Agreed after a question" : "Agreed") : t.ans ? "Answered" : "Questioned") : "Not reviewed",
            col: t && t.r === "q" ? "var(--wa)" : "var(--prit)",
            tog: () => set({ ev: s.ev === x.id ? "" : x.id, why: "", whyE: "", tM: "" }),
            d: kv([
              ["Record", x.id.replace(/ (out|in)$/, "")],
              ["Company", LG[x.ent]],
              ["Date", dW(x.date) + " " + x.date.slice(0, 4)],
              ["Amount", cy + " " + M2(x.delta)],
              [
                "In USD",
                cy === "USD"
                  ? "Already in USD"
                  : M2(halfEven(x.delta * e, 100)) + " at " + (e / 100).toFixed(2) + ", demo rate for " + dS(x.date),
              ],
              ["Place in the day", ord(cT, x)],
              ["Approval", !pay ? "Not needed for money coming in" : apr(x.id, info) || "None recorded by " + dY(info)],
              ["Settlement", "Not yet: this is a forecast"],
              [
                "Information",
                x.id === "RCV-INV-204"
                  ? tc.rev === "1"
                    ? "Promise 1, known on 11 Nov 2026"
                    : "Promise 2, known on 2 Dec 2026, less 7,500 seen on 7 Dec"
                  : "Same date and amount in both forecasts",
              ],
              ...TH(t).map((x) => [x.k, x.v]),
            ]),
          });
        }),
        evO: !!evC,
        evN: evC ? s.ev : "",
        anN: !ansY,
        anY: ansY,
        ans: answer,
        evP: ansY
          ? "M. Haddad asked: " +
            evR.why.replace(/[^.?!]$/, "$&.") +
            " You can change the choices on this screen, such as the forecast or the transfer days, but not the amount of an entry. A new version does not close the question."
          : "For M. Haddad. A review covers one kept version only.",
        whyL: ansY ? "Your answer" : "What is wrong with it? (needed for a question)",
        nxO: !!nxE,
        nxT: nxE ? (rl ? "Open the question on " : tr[nxE.id] ? "Open the answer on " : "Open the next entry: ") + nxE.id : "",
        nxG: () => nxE && goE(nxE),
        why: s.why,
        setWhy: (e) => set({ why: e.target.value, whyE: "", tM: "" }),
        whyE: s.whyE,
        agr: () => {
          if (!reviewer()) return;
          if (s.why.trim()) {
            set({ whyE: "You wrote a question. Press Question this row, or clear the text to agree.", tM: "" });
            foc("why1550");
            return;
          }
          mark("a", "");
        },
        qst: () => {
          if (!reviewer()) return;
          const w = s.why.trim();
          if (!w) {
            set({ whyE: "Say what is wrong before you question the row.", tM: "" });
            foc("why1550");
            return;
          }
          mark("q", w);
        },
        tM: s.tM,
        trN: cur
          ? sv.ag +
            " of " +
            sv.n +
            " entries agreed on version " +
            cur.n +
            (sv.op.length + sv.an.length ? ", " + qT(cur) : "") +
            ". " +
            nextS(cur)
          : "No version is ready to review. R. Lindqvist must keep one first.",
        note: s.note,
        setNote: (e) => set({ note: e.target.value, kM: "" }),
        kM: s.kM,
        keep: () => {
          if (s.who !== "RL") {
            set({
              kM:
                "Refused. Only R. Lindqvist prepares and keeps versions. " +
                (s.who === "MH" ? "M. Haddad reviews them." : "A. Okafor decides on funding outside GeFi.") +
                " Nothing changed.",
            });
            foc("km1550");
            return;
          }
          if (fu === null) {
            set({ kM: "Refused. Correct the test funding first. Nothing was kept." });
            foc("fund1550");
            return;
          }
          if (!gO) {
            set({ kM: "Refused. Enter a valid EUR rate for 28 February first. Nothing was kept." });
            foc("rate1550");
            return;
          }
          if (cur && !dfs.length) {
            set({
              kM:
                "Version " +
                cur.n +
                " already holds exactly this. Nothing was added." +
                (sv.op.length
                  ? " Answer the open " + pl(sv.op, "question", "questions") + " under \u201cTrace a payment or receipt\u201d."
                  : "") +
                (s.note.trim() !== cur.note ? " Its note cannot be changed after it is kept." : ""),
            });
            foc("km1550");
            return;
          }
          const x = mkV(s, s.vs.length + 1, cur),
            op = cur ? sv.op : [],
            an = cur ? sv.an : [],
            oq = op.length ? "with " + pl(op, "a question", "questions") + " open on " + ids(op) : "";
          act(
            "15 Dec 2026, R. Lindqvist kept version " +
              x.n +
              " in this page" +
              (cur
                ? ", replacing version " +
                  cur.n +
                  (oq ? ", " + oq : "") +
                  (an.length ? ", with " + pl(an, "an answer", "answers") + " to check on " + ids(an) : "")
                : "") +
              (x.note ? ". Note: " + x.note : "") +
              ".",
            {
              vs: [...s.vs.map((v) => (v === cur ? Object.assign({}, v, { end: x.n }) : v)), x],
              note: "",
              tM: "",
              whyE: "",
              why: "",
              kM:
                "Version " +
                x.n +
                " is ready for M. Haddad to trace." +
                (cur ? " Agreements start again; the review of version " + cur.n + " stays in the list." : "") +
                (oq
                  ? " Version " + cur.n + " was replaced " + oq + ". " + pl(op, "It stays", "They stay") + " open on version " + x.n + "."
                  : "") +
                (an.length
                  ? " The " +
                    pl(an, "answer", "answers") +
                    " on " +
                    ids(an) +
                    " still " +
                    pl(an, "needs", "need") +
                    " a check by M. Haddad, now on version " +
                    x.n +
                    "."
                  : "") +
                " It was not sent and is not stored.",
            },
          );
          foc("km1550");
        },
        vsN: !s.vs.length,
        vsY: s.vs.length > 0,
        vers: s.vs
          .slice()
          .reverse()
          .map((x) => ({
            t: "Version " + x.n + ": " + stat(x),
            s: x.sum,
            c:
              Object.values(WD(x.c))
                .map((q) => q.join(": "))
                .join("; ") + ".",
            qs: QS(x),
            r: ((q) =>
              "Review: " +
              q.ag +
              " agreed" +
              ((aq) => (aq ? " (" + aq + " after a question)" : ""))(Object.values(x.tr).filter((t) => t.r === "a" && hasQ(t)).length) +
              ", " +
              qT(x) +
              ", " +
              q.left +
              " not reviewed.")(SV(x)),
            d: "Kept by " + x.who + " on 15 Dec 2026. " + (x.note ? "Note: " + x.note : "No note."),
          })),
        back: {
          next: this.back(
            { who: "MH", vs: [mkV(START(), 1)], kM: "Version 1 is ready for M. Haddad to trace. It was not sent and is not stored." },
            "km1550",
          ),
          emp: this.back({ cut: "2026-11-05" }, "iv1550"),
          den: this.back({ who: "JP" }, "den1550"),
          stale: this.back({ late: true }, "late1550"),
          rec: this.back({ rate: "" }, "rate1550"),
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
