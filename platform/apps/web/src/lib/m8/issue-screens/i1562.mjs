// #1562 Paper-only replay panel with funded quantities: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const O1 = { n: 1n, d: 1n };

// Exact reference arithmetic for the board (BigInt fractions). Checked against the repository functions by check.py.
const g = (a, b) => {
  a = a < 0n ? -a : a;
  while (b) {
    [a, b] = [b, a % b];
  }
  return a || 1n;
};
const Q = (n, d = 1n) => {
  n = BigInt(n);
  d = BigInt(d);
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const k = g(n, d);
  return { n: n / k, d: d / k };
};
const P = (s) => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s));
  const f = m[3] || "";
  const v = Q(BigInt(m[2] + f), 10n ** BigInt(f.length));
  return m[1] ? neg(v) : v;
};
const neg = (a) => Q(-a.n, a.d),
  add = (a, b) => Q(a.n * b.d + b.n * a.d, a.d * b.d),
  sub = (a, b) => add(a, neg(b)),
  mul = (a, b) => Q(a.n * b.n, a.d * b.d),
  div = (a, b) => Q(a.n * b.d, a.d * b.n);
const cmp = (a, b) => {
    const x = a.n * b.d - b.n * a.d;
    return x < 0n ? -1 : x > 0n ? 1 : 0;
  },
  min = (...x) => x.reduce((a, b) => (cmp(a, b) <= 0 ? a : b)),
  floor = (a) => (a.n >= 0n ? a.n / a.d : -((-a.n + a.d - 1n) / a.d));
const Z = Q(0),
  O = Q(1);
// half-even text with k decimals
const show = (a, k = 2) => {
  const s = a.n < 0n,
    m = (s ? -a.n : a.n) * 10n ** BigInt(k);
  let q = m / a.d,
    r = m % a.d;
  if (2n * r > a.d || (2n * r === a.d && q % 2n)) q++;
  const t = q.toString().padStart(k + 1, "0");
  return (s && q ? "-" : "") + t.slice(0, t.length - k).replace(/\B(?=(\d{3})+$)/g, ",") + (k ? "." + t.slice(-k) : "");
};
function size({ cash, price, feeBps, lot, want, depth }) {
  cash = P(cash);
  const each = mul(P(price), add(O, div(P(feeBps), Q(10000))));
  const afford = floor(div(cash, each));
  const m = [BigInt(want), BigInt(depth), afford].reduce((a, b) => (a < b ? a : b));
  const n = (m / BigInt(lot)) * BigInt(lot);
  const cost = mul(Q(n), P(price)),
    fee = div(mul(cost, P(feeBps)), Q(10000));
  return { funded: n, residual: BigInt(want) - n, afford, cost, fee, cash: sub(cash, add(cost, fee)) };
}
function windows(planned, rows) {
  const seen = {};
  let dup = 0;
  for (const r of rows) {
    if (seen[r.id]) {
      if (seen[r.id].key !== r.key) return { refused: "REPLAY_OBSERVATION_CONFLICT" };
      dup++;
    }
    seen[r.id] = r;
  }
  let out = null,
    f = [];
  const list = planned.map((id) => {
    const r = seen[id];
    if (out) return { id, status: "excluded_after_equity_exhaustion" };
    if (!r) return { id, status: "missing" };
    const a = r.open,
      b = r.close;
    if (cmp(a, Z) <= 0 || cmp(b, Z) <= 0) {
      out = id;
      return { id, status: "equity_exhausted" };
    }
    const x = div(b, a);
    f.push(x);
    return { id, status: "scored", ret: sub(x, O) };
  });
  const done = f.length === planned.length,
    link = f.reduce(mul, O);
  return {
    planned: planned.length,
    received: rows.length,
    distinct: Object.keys(seen).length,
    dup,
    first: out,
    list,
    status: out ? "equity_exhausted" : done ? "complete" : "incomplete",
    linked: done ? sub(link, O) : null,
    partial: f.length ? sub(link, O) : null,
  };
}
const BOOK = {
  eu: {
    asks: [
      ["1.2", "500"],
      ["1.25", "1000"],
    ],
  },
  eg: {
    bids: [
      ["0.8", "300"],
      ["0.76", "1000"],
    ],
  },
  gu: { bids: [["1.6", "10000"]] },
};
const walk = (lv, buy, x) => {
  let out = Z,
    left = x;
  for (const [p, s] of lv) {
    const cap = buy ? mul(P(p), P(s)) : P(s),
      t = min(left, cap);
    out = add(out, buy ? div(t, P(p)) : mul(t, P(p)));
    left = sub(left, t);
  }
  return left.n > 0n ? null : out;
};
function fx({ start, funded, ts, asOf = 1100, latency = 400, maxAge = 500, maxSkew = 75, floor: fl = "0", fills = ["1", "1", "1"] }) {
  const t = [1000, 1000, ts],
    s = P(start);
  if (cmp(P(funded), s) < 0) return { status: "blocked", reason: "FX_START_AMOUNT_UNFUNDED" };
  if (ts > asOf) return { refused: "QUOTE_AFTER_AS_OF" };
  const ages = t.map((x) => asOf + latency - x),
    skew = Math.max(...t) - Math.min(...t),
    b = (reason) => ({ status: "blocked", reason, ages, skew });
  if (ages.some((a) => a > maxAge)) return b("PARENT_STALE_QUOTE");
  const top = sub(mul(mul(div(O, P("1.2")), P("0.8")), P("1.6")), O);
  if (cmp(mul(top, Q(10000)), P(fl)) <= 0) return b("PARENT_NOT_ELIGIBLE");
  if (skew > maxSkew) return b("BOOK_CLOCK_SKEW");
  const legs = [(x) => walk(BOOK.eu.asks, true, x), (x) => walk(BOOK.eg.bids, false, x), (x) => walk(BOOK.gu.bids, false, x)];
  let v = s;
  const path = [s];
  for (const l of legs) {
    v = l(v);
    if (!v) return b("SIZE_EXCEEDS_DISPLAYED_DEPTH");
    path.push(v);
  }
  const bps = mul(div(sub(v, s), s), Q(10000));
  if (cmp(bps, P(fl)) <= 0) return Object.assign(b("SIZE_SPECIFIC_EDGE_BELOW_FLOOR"), { bps });
  const ccy = ["USD", "EUR", "GBP"],
    left = {};
  let a = s;
  legs.forEach((l, i) => {
    const u = mul(a, P(fills[i])),
      r = sub(a, u);
    if (r.n) left[ccy[i]] = r;
    a = l(u);
  });
  const home = add(a, left.USD || Z),
    open = Object.keys(left).filter((c) => c !== "USD");
  return { status: "eligible_paper_quote", ages, skew, path, bps, home, left, pnl: open.length ? null : sub(home, s) };
}
// Cost replay: buy 100 MAR, roll to JUN, short 100 XYZ, `days` later cover and sell. Prices in USD.
function costs({ cash = "100000", feeBps = "10", borrowBps = "360", days = 10 } = {}) {
  const fee = (x) => div(mul(x, P(feeBps)), Q(10000)),
    H = Q(100);
  let c = P(cash),
    spread = Z,
    fees = Z,
    turn = Z,
    roll = Z;
  const fill = (sign, px, mid, isRoll) => {
    const v = mul(H, P(px)),
      d = sub(P(px), P(mid)),
      s = mul(H, d.n < 0n ? neg(d) : d),
      f = fee(v);
    c = sub(sign > 0 ? sub(c, v) : add(c, v), f);
    spread = add(spread, s);
    fees = add(fees, f);
    turn = add(turn, v);
    if (isRoll) roll = add(roll, add(s, f));
    return c;
  };
  const cashSteps = [fill(1, "101", "100")];
  fill(-1, "99", "100", true);
  cashSteps.push(fill(1, "111", "110", true), fill(-1, "100", "100"));
  const borrow = mul(div(mul(mul(H, P("100")), P(borrowBps)), Q(10000)), Q(days, 360));
  c = sub(c, borrow);
  cashSteps.push(c);
  cashSteps.push(fill(1, "90", "90"), fill(-1, "115", "116"));
  const gross = add(mul(H, sub(P("116"), P("110"))), mul(H, sub(P("100"), P("90"))));
  const total = add(add(spread, fees), borrow);
  return {
    cashSteps,
    gross,
    spread,
    fees,
    borrow,
    roll,
    turn,
    total,
    close: c,
    check: sub(sub(gross, total), sub(c, P(cash))),
    net: sub(div(c, P(cash)), O),
  };
}
const gap = ({ lowBid = "15", highAsk = "5", k1 = "100", k2 = "110", disc = "0.95", bidSize = 1, askSize = 1 } = {}) => {
  const credit = sub(P(lowBid), P(highAsk)),
    bound = mul(P(disc), sub(P(k2), P(k1)));
  return { credit, bound, rejected: !!(bidSize && askSize) && cmp(credit, bound) > 0 };
};
function curve(cs) {
  const d = [];
  for (const c of cs.map((c) => div(P(c), Q(100)))) {
    const x = div(sub(O, mul(c, d.reduce(add, Z))), add(O, c));
    if (x.n <= 0n) return { refused: "NONPOSITIVE_BOOTSTRAPPED_DISCOUNT" };
    d.push(x);
  }
  return { d, zero: d.map((x, i) => ((Number(x.d) / Number(x.n)) ** (1 / (i + 1)) - 1) * 100) };
}
const accrual = (rate, days, basis) => {
  const f = add(O, mul(div(P(rate), Q(100)), Q(days, basis)));
  return f.n <= 0n ? { refused: "NONPOSITIVE_ACCRUAL_FACTOR", f } : { f };
};

const PN = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  JB = { MH: "is the reviewer", AO: "is the treasurer and owner", JP: "can only read" },
  DAY = "15 Dec 2026",
  kv = (a) => a.map(([k, v]) => ({ k, v })),
  H1 = Q(100);
const neat = (x) => {
    const a = x.replace("-", "\u2212");
    return /^\u2212[0.,]+$/.test(a) ? a.slice(1) : a;
  },
  mon = (x, k) => neat(show(x, k === undefined ? 2 : k)),
  ab = (x) => (x.n < 0n ? neg(x) : x);
// percentage: k decimals, trailing zeros trimmed to two, never rounded to a full loss or to zero when it is not
const pct = (x, k = 2) => {
  let t = show(mul(x, H1), k);
  while (k < 9 && /^-100\.?0*$/.test(t) && cmp(x, Q(-1)) > 0) t = show(mul(x, H1), ++k);
  while (x.n && k < 9 && !/[1-9]/.test(t)) t = show(mul(x, H1), ++k);
  t = t.replace(/(\.\d\d\d*?)0+$/, "$1");
  return (x.n > 0n && /[1-9]/.test(t) ? "+" : "") + neat(t) + "%";
};
const dec = (x, k) => neat(show(x, k).replace(/(\.\d\d\d*?)0+$/, "$1"));
const ORD = { ca: "100,000.00", px: "100.00", fe: "10", wa: "1,000", lo: "1", sh: "2,000" },
  ORN = { ca: "opening cash", px: "the price", fe: "the fee", wa: "shares requested", lo: "the smallest lot", sh: "shares on offer" };
// an amount that is not zero is never shown as 0.00
const tiny = (x) => x.n !== 0n && !/[1-9]/.test(show(x, 2)),
  amt = (x) => (tiny(x) ? (x.n < 0n ? "just below 0.00" : "less than 0.01") : mon(x)),
  usd2 = (x) => (tiny(x) ? (x.n < 0n ? "just below USD 0.00" : "less than USD 0.01") : "USD " + mon(x)),
  cost = (x, w, a) => (tiny(x) ? a + w + " of less than USD 0.01" : "a USD " + mon(x) + " " + w);
const PL = [
    { id: "W-1", p: "1 Jan to 1 Feb 2026", c: 0 },
    { id: "W-2", p: "1 Feb to 1 Mar 2026", c: 1 },
    { id: "W-3", p: "1 Mar to 1 Apr 2026", c: 0 },
    { id: "W-4", p: "1 Apr to 1 May 2026", c: 0 },
  ],
  FPR = {
    4: "d276c5e8f5fe4428114c63d8613afb72a1ff91e6952cfa2b3cb1ceddd6295f7a",
    2: "16b703e1055864b21217e41f6226820e4003a1efbc661d1557895f90785156b3",
  };
// a record holds a price move (by) or a price (to) and any late charge (fee); the account values come from the order
const R1 = { id: "W-1", rc: "first", pos: "", by: "1.1" },
  R2 = { id: "W-2", rc: "second", pos: "POS-W-1", by: "0.9" },
  wi = (r, o) => Object.assign({}, r, o),
  R0 = wi(R2, { to: "0", fee: "0.10" });
const RS = {
  base: [R1, R2, R1],
  nodup: [R1, R2],
  none: [],
  conf: [R1, R2, wi(R1, { by: "1.105" })],
  confR: [R1, R2, wi(R1, { rc: "other" })],
  nopos: [R1, wi(R2, { pos: "" })],
  pos1: [wi(R1, { pos: "POS-W-1" }), R2],
  cent: [R1, wi(R2, { to: "0.01", fee: "10.08" })],
  zero: [R1, R0],
  neg: [R1, wi(R0, { fee: "1400.10" })],
  late: [R1, R0, { id: "W-3", rc: "third", pos: "", by: "1.2" }],
};
const RN = {
  base: "the first records",
  nodup: "W-1 and W-2 once each",
  none: "no records",
  conf: "W-1 again with another closing price",
  confR: "W-1 again with another receipt",
  nopos: "W-2 without its position receipt",
  pos1: "a position receipt on W-1",
  cent: "a W-2 price of 0.01 and a late charge of 10.08",
  zero: "a W-2 price of 0.00 and a late charge of 0.10",
  neg: "a W-2 price of 0.00 and a late charge of 1,400.10",
  late: "a W-2 price of 0.00, a late charge of 0.10 and a later W-3 gain",
};
// one account: the first window opens with the order's cash, the second opens where the first closed
const book = (rows, cash, ask, z) => {
  let o = cash,
    p0 = ask;
  const d = {};
  return rows.map((r) => {
    const w = d[r.id];
    const a = w ? w.a : o,
      b = w ? w.b : p0,
      q = r.to ? P(r.to) : mul(b, P(r.by)),
      f = r.fee ? P(r.fee) : Z,
      c = r.id === "W-3" ? Z : sub(add(z.cash, mul(Q(z.funded), q)), f);
    if (!w) {
      d[r.id] = { a, b };
      if (r.id !== "W-3") {
        o = c;
        p0 = q;
      }
    }
    return Object.assign({}, r, { open: a, close: c, p0: b, p1: q, late: f, key: JSON.stringify(r) });
  });
};
const audit = (n, rows) => {
  const ids = PL.slice(0, n).map((x) => x.id);
  for (const r of rows) {
    const w = PL.find((x) => x.id === r.id);
    if (!ids.includes(r.id)) return { no: "A record came for " + r.id + ", which is not in this plan." };
    if (w.c && !r.pos) return { no: r.id + " carries positions but has no position receipt." };
    if (!w.c && r.pos) return { no: r.id + " starts from cash, but its record has a position receipt." };
  }
  let a = windows(ids, rows);
  if (a.refused) return { no: "W-1 arrived twice with different details. That is a conflict, not a repeat." };
  const x = rows.filter((r) => r.id !== "W-3");
  if (!a.first || a.first === "W-3")
    a = Object.assign(windows(ids, x), { received: rows.length, distinct: new Set(rows.map((r) => r.id)).size });
  return a;
};
const RFD = "The locked four-window plan is unchanged. It has no reading because ";
const QN = ["EUR/USD", "EUR/GBP", "GBP/USD"],
  DROP =
    "Refused. The plan changed after it was locked, so the edited plan gives no result. The reading here still belongs to the four-window plan, fingerprint " +
    FPR[4].slice(0, 8) +
    "\u2026.";
const FXD = () => ({ ts: "999", sz: "1000", fd: "2000", fl: "0" }),
  fxr = (q) => fx({ start: q.sz, funded: q.fd, ts: Number(q.ts), floor: q.fl }),
  nn = (x) => Number(x).toLocaleString("en-US");
const fxw = (q, r) => {
  const c = r.reason || r.refused;
  return !c
    ? "Passes on paper"
    : {
        FX_START_AMOUNT_UNFUNDED: "Refused: USD " + nn(q.sz) + " asked for, USD " + nn(q.fd) + " funded",
        QUOTE_AFTER_AS_OF: "Refused: the GBP/USD quote is later than the decision",
        PARENT_STALE_QUOTE: "Rejected: the GBP/USD quote was " + (r.ages || [0, 0, 0])[2] + " ms old, limit 500 ms",
        PARENT_NOT_ELIGIBLE: "Rejected: the best prices do not beat the smallest gain",
        BOOK_CLOCK_SKEW: "Rejected: the quotes were " + r.skew + " ms apart, limit 75 ms",
        SIZE_EXCEEDS_DISPLAYED_DEPTH: "Rejected: not enough on offer for USD " + nn(q.sz),
        SIZE_SPECIFIC_EDGE_BELOW_FLOOR: "Rejected: the gain at this size is " + (r.bps ? mon(r.bps) : "") + " basis points",
      }[c];
};
const fxp = (q, r) => {
  const c = r.reason || r.refused;
  return !c
    ? "USD " +
        r.path
          .map((x) => mon(x))
          .join(" \u2192 ")
          .replace(/ \u2192 /, " \u2192 EUR ")
          .replace(/(EUR [\d,.]+) \u2192 /, "$1 \u2192 GBP ")
          .replace(/(GBP [\d,.]+) \u2192 /, "$1 \u2192 USD ") +
        ". A gain of USD " +
        mon(r.pnl) +
        ", or " +
        mon(r.bps) +
        " basis points, if every trade fills."
    : {
        FX_START_AMOUNT_UNFUNDED: "The amount is all or nothing. The quote and size checks were not run, so there is no amount to show.",
        QUOTE_AFTER_AS_OF: "It is stamped " + nn(q.ts) + " ms and the decision was at 1,100 ms. Nothing was calculated.",
        SIZE_EXCEEDS_DISPLAYED_DEPTH: "The quotes were in time, but at least one trade does not fit. There is no amount to show.",
        SIZE_SPECIFIC_EDGE_BELOW_FLOOR:
          "It must be more than " + q.fl + ". Equal is not enough. The trades fit, but the result is refused.",
      }[c] || "The size check was not run, so there is no amount to show. No later calculation can bring this quote back.";
};
const OX = {
  def: { lb: "15", z: 1, iv: ["41.19%", "21.19%"] },
  eq: { lb: "14.5", z: 1 },
  over: { lb: "14.51", z: 1 },
  nosz: { lb: "15", z: 0, iv: ["41.19%", "21.19%"] },
  fin: { f: 1, iv: ["22.47%"] },
  split: {
    no: "the call and put of one group would sit on different sides",
    w: "Prices taken together must all be used for calibration or all for testing. Otherwise the test has already seen its answer.",
  },
  chr: { no: "the test period is dated before calibration", w: "Calibration must end before the test period begins." },
};
const g3 = (v, k, lo, what) => {
  const t = v.trim();
  if (!(k ? new RegExp("^(\\d{1,12}|\\d{1,3}(,\\d{3}){1,3})(\\.\\d{1," + k + "})?$") : /^(\d{1,9}|\d{1,3}(,\d{3}){1,2})$/).test(t))
    return [null, what];
  const x = t.replace(/,/g, "");
  return lo && cmp(P(x), Z) <= 0 ? [null, what] : [x, ""];
};
const START = () => ({
  o: Object.assign({}, ORD),
  oc: Object.assign({}, ORD),
  pl: 4,
  rec: "base",
  op: "",
  plO: false,
  w3: [],
  ts: "999",
  sz: "1000",
  fd: "2000",
  fl: "0",
  xf: "0",
  cf: "10",
  cb: "360",
  cd: "10",
  zp: "200",
  stO: false,
  os: "def",
  ogO: false,
  r1: "4",
  r2: "5",
  ar: "-100",
  ab: "365",
  ad: "365",
  who: "RL",
  oM: "",
  wM: "",
  qM: "",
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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const nm = PN[s.who],
      say0 = { oM: "", wM: "", qM: "" },
      chg = (o) => set(Object.assign({}, say0, o)),
      note = (t) => nm + ", " + DAY + ": " + t;
    const tell = (key, t, id, log, o) => {
      if (s[key] === t) {
        if (id) foc(id);
        return;
      }
      act(note(log), Object.assign({}, say0, { [key]: t }, o || {}));
      if (id) foc(id);
    };
    const only = (key, id, what) => {
      if (s.who === "RL") return false;
      tell(
        key,
        nm +
          " " +
          JB[s.who] +
          ". Only the analyst, R. Lindqvist, can " +
          what +
          ". Nothing changed. Choose who you are under Demo conditions.",
        id,
        "tried to " + what + ". Refused.",
      );
      return true;
    };
    // order
    const whole = "Enter a whole number of shares, 1 or more.",
      feeM = "Enter a fee from 0 to 10,000 basis points.",
      RO = {
        ca: (v) => g3(v, 2, 0, "Enter opening cash of zero or more, such as 100,000.00."),
        px: (v) => g3(v, 4, 1, "Enter a price above zero, such as 100.00."),
        fe: (v) => {
          const x = g3(v, 2, 0, feeM);
          return x[0] && cmp(P(x[0]), Q(10000)) > 0 ? [null, feeM] : x;
        },
        wa: (v) => g3(v, 0, 1, whole),
        lo: (v) => g3(v, 0, 1, whole),
        sh: (v) => g3(v, 0, 0, "Enter a whole number of shares, zero or more."),
      };
    const [oc, op, of, ow, ol, os] = ["ca", "px", "fe", "wa", "lo", "sh"].map((k) => RO[k](s.o[k]));
    const okO = [oc, op, of, ow, ol, os].every((x) => x[0] !== null),
      z = okO ? size({ cash: oc[0], price: op[0], feeBps: of[0], lot: ol[0], want: ow[0], depth: os[0] }) : null,
      sh = (n) => n + (n === "1" ? " share" : " shares");
    const nf = z && show(Q(z.funded), 0),
      nw = z && show(Q(BigInt(ow[0])), 0),
      ask = z && P(op[0]),
      cash0 = z && P(oc[0]),
      fv = z && mul(P(ow[0]), ask),
      ffe = z && div(mul(fv, P(of[0])), Q(10000)),
      full = z && add(fv, ffe),
      short = z && sub(full, cash0);
    const cap = z && [BigInt(ow[0]), BigInt(os[0]), z.afford].reduce((a, b) => (a < b ? a : b)),
      by =
        z &&
        (z.residual === 0n
          ? ""
          : (cap === BigInt(ow[0])
              ? ""
              : cap === BigInt(os[0])
                ? cap === 0n
                  ? "No shares are on offer."
                  : "Only " + show(Q(cap), 0) + (cap === 1n ? " is" : " are") + " on offer."
                : "Cash is the limit: it covers " +
                  show(Q(cap), 0) +
                  " at " +
                  mon(mul(ask, add(O1, div(P(of[0]), Q(10000)))), 4).replace(/(\.\d\d\d*?)0+$/, "$1") +
                  " each with the fee.") + (z.funded !== cap ? " Whole lots of " + ol[0] + " bring that down to " + nf + "." : ""));
    const ocm = () => {
      const add1 = [],
        cl = (x) => {
          const v = x.trim();
          return v === "" ? "empty" : v.length > 24 ? v.slice(0, 24) + "\u2026" : v;
        };
      for (const k in ORN) {
        const a = s.oc[k],
          b = s.o[k],
          x = RO[k](a)[0],
          y = RO[k](b)[0],
          same = a.trim() === b.trim() || (x !== null && y !== null && cmp(P(x), P(y)) === 0);
        if (!same)
          add1.push({
            t:
              PN.RL +
              ", " +
              DAY +
              ": changed " +
              ORN[k] +
              " from " +
              cl(a) +
              " to " +
              cl(b) +
              "." +
              (y === null ? " It cannot be used, so the results are withheld." : ""),
          });
      }
      if (JSON.stringify(s.o) !== JSON.stringify(s.oc)) set({ oc: Object.assign({}, s.o), log: [...s.log, ...add1] });
    };
    // windows
    const z0 = z || size({ cash: "100000", price: "100", feeBps: "10", lot: "1", want: "1000", depth: "2000" }),
      rows = book(RS[s.rec], z ? cash0 : P("100000"), z ? ask : P("100"), z0),
      A = audit(s.pl, rows),
      ref = A.no,
      got = {};
    rows.forEach((r) => {
      got[r.id] = r;
    });
    const L = ref
        ? PL.slice(0, s.pl).map((x) => ({ id: x.id, status: "refused" }))
        : okO
          ? A.list
          : PL.slice(0, s.pl).map((x) => ({ id: x.id, status: got[x.id] && x.id !== "W-3" ? "held" : "missing" })),
      done = !ref && okO && A.status === "complete",
      stop = !ref && okO && A.first,
      z0s = stop === "W-1",
      nS = L.filter((x) => x.status === "scored").length,
      both = nS >= 2;
    const pr = [ask],
      bf = [cash0],
      af = [cash0],
      lc = both ? got["W-2"].late : Z;
    if (z && both)
      ["W-1", "W-2"].forEach((id) => {
        const r = got[id];
        pr.push(r.p1);
        bf.push(add(cash0, mul(Q(z.funded), sub(r.p1, ask))));
        af.push(r.close);
      });
    const rt = (a, i, j) => sub(div(a[j], a[i]), O1),
      has = !!(z && both),
      hasR = has,
      earn = has ? sub(af[2], cash0) : null,
      move = has ? sub(bf[2], cash0) : null,
      sgn = earn && (earn.n < 0n ? "lost " + usd2(neg(earn)) : earn.n > 0n ? "made " + usd2(earn) : "");
    const rd = (x) => P(show(x, 2).replace(/,/g, "")),
      rnd = has && (cmp(rd(earn), sub(sub(rd(move), rd(z.fee)), rd(lc))) !== 0 || cmp(rd(af[2]), add(cash0, rd(earn))) !== 0);
    const cap1 = (x) => x[0].toUpperCase() + x.slice(1),
      CS = !has
        ? []
        : [z.fee.n ? cost(z.fee, "entry fee", "an ") : "", lc.n ? cost(lc, "late charge", "a ") + " in W-2" : ""].filter(Boolean);
    const zT = z0s ? "the account starts at zero" : "the account reached zero in " + stop;
    const at = s.w3[s.w3.length - 1],
      D0 = FXD(),
      r0 = fxr(D0),
      off = () => (!okO ? "the order has a mistake" : ref ? "the records were refused" : stop ? zT : "no records arrived");
    const stat = (x) =>
      x.status === "refused"
        ? "No reading: records refused"
        : x.status === "held"
          ? "Not worked out: order mistake"
          : x.status === "scored"
            ? "Counted: " + pct(x.ret) + " after costs"
            : x.status === "equity_exhausted"
              ? "Stopped: account at zero"
              : x.status === "excluded_after_equity_exhaustion"
                ? "Not counted: account already at zero"
                : x.id === "W-3"
                  ? at
                    ? "No result: values missing"
                    : "Rejected: quote too old"
                  : "Empty: no data";
    const why = ref
      ? [["The records were refused.", ref]]
      : stop
        ? [
            [
              z0s ? "The account starts at zero." : "The account reached zero in " + stop + ".",
              (z0s
                ? "Opening cash is 0.00, so no shares were bought and there is nothing to replay."
                : "It closed at " +
                  amt(got[stop].close) +
                  ", a shortfall of " +
                  amt(ab(got[stop].close)) +
                  ", after a price of " +
                  amt(got[stop].p1) +
                  " and a late charge of " +
                  mon(got[stop].late) +
                  ".") +
                (s.pl === 4
                  ? " " + (z0s ? "W-2, W-3 and W-4" : "W-3 and W-4") + " are not counted, whatever they hold."
                  : z0s
                    ? " W-2 is not counted."
                    : ""),
            ],
          ]
        : L.filter((x) => x.status === "missing").map((x) =>
            x.id === "W-3"
              ? at
                ? [
                    "W-3 still has no result.",
                    "Its quote now passes, but " +
                      (got["W-3"]
                        ? "its record was made with the rejected quote and is not used."
                        : "no opening and closing values were supplied."),
                  ]
                : [
                    "W-3 was rejected.",
                    "It also tests a currency trade, and its GBP/USD quote was " +
                      r0.ages[2] +
                      " ms old when used; the limit is 500 ms. The size check was not run, so there is no amount to show.",
                  ]
              : [x.id + " is empty.", "No data was supplied."],
          );
    if (!okO) why.unshift(["The order has a mistake.", "Correct the marked field below."]);
    const fW = stop || (s.pl === 4 && !ref ? "W-3" : ""),
      scored = nS + " of " + s.pl + " windows " + (nS === 1 ? "has" : "have") + " a result";
    // quote test
    const q = { ts: s.ts, sz: s.sz, fd: s.fd, fl: s.fl },
      qr = fxr(q),
      qok = qr.status === "eligible_paper_quote",
      tq = (k) => (e) => chg({ [k]: e.target.value }),
      xr = fx({ start: "1000", funded: "2000", ts: 1000, fills: ["1", "1", s.xf] }),
      xg = xr.left.GBP;
    const C = costs({ feeBps: s.cf, borrowBps: s.cb, days: Number(s.cd) }),
      net = sub(C.close, P("100000"));
    const zq = sub(P("200000"), mul(Q(1000), P(s.zp === "late" ? "200" : s.zp)));
    // options and rates
    const X = OX[s.os],
      G = X.lb ? gap({ lowBid: X.lb, bidSize: X.z }) : null,
      ovr = G && sub(G.credit, G.bound),
      us = G ? (G.rejected ? 0 : 2) : 1,
      vf = X.f ? 1 : 2;
    const rp = (v, w) => {
        const t = v.trim();
        return !t && w === 2
          ? [null, "The two-year rate is missing, so nothing can be worked out."]
          : /^\d{1,3}(\.\d{1,6})?$/.test(t) && Number(t) <= 100
            ? [t, ""]
            : [null, "Enter a rate from 0 to 100, such as " + (w === 1 ? 4 : 5) + "."];
      },
      a1 = rp(s.r1, 1),
      a2 = rp(s.r2, 2),
      rk = a1[0] !== null && a2[0] !== null,
      cu = rk ? curve([a1[0], a2[0]]) : null,
      cg = cu && !cu.refused,
      ac = s.ad === "0" ? null : accrual(s.ar, 365, Number(s.ab));
    const wd = (w, x) => {
      const g0 = got[w.id],
        n = rows.filter((r) => r.id === w.id).length,
        d = [
          ["Period", w.p + ", UTC, end not included"],
          ["Starts from", w.c ? "Confirmed positions, receipt " + (g0 && !g0.pos ? "missing" : "POS-W-1") : "Cash"],
        ];
      if (ref) d.push(["Reading", "None. " + ref]);
      else {
        if (g0 && w.id !== "W-3" && okO)
          d.push(
            [
              "Price",
              ((p1) => "USD " + p1 + (g0.p0.n ? " (" + pct(sub(div(g0.p1, g0.p0), O1)) + ")" : ""))(
                dec(g0.p0, 6) + " to " + dec(g0.p1, 6),
              ) + (n > 1 ? ". Arrived twice, counted once" : ""),
            ],
            ["Account", usd2(g0.open) + " to " + amt(g0.close)],
          );
        if (g0 && g0.late.n && okO) d.push(["Late charge", "USD " + mon(g0.late)]);
        if (x.status === "scored") d.push(["After costs", pct(x.ret)]);
        if (x.status === "held") d.push(["Reason", "The order has a mistake, so the account cannot be worked out."]);
        if (g0 && w.id === "W-3") d.push(["Record", "A price gain of 20.00% arrived. Not used"]);
        if (x.status === "equity_exhausted")
          d.push([
            "Reason",
            z0s
              ? "Opening cash is 0.00. The replay stops here."
              : "Closed at or below zero. Shortfall " + usd2(ab(g0.close)) + ". The replay stops here.",
          ]);
        else if (x.status === "excluded_after_equity_exhaustion")
          d.push([
            "Reason",
            "The account was already at zero in " +
              stop +
              ". Later gains cannot bring it back." +
              (w.id === "W-3" ? " A quote in time would not change this." : ""),
          ]);
        else if (x.status === "missing" && w.id !== "W-3") d.push(["Reason", "No data was supplied. This is not a zero return."]);
      }
      if (w.id === "W-3") {
        d.push(["Why a quote", "W-3 also tests a currency trade, USD to EUR to GBP and back to USD. Linking that test to W-3 is proposed"]);
        d.push(["First quote", fxw(D0, r0) + ". The size check was not run"]);
        d.push(["Quote times", "EUR/USD 1,000 ms, EUR/GBP 1,000 ms, GBP/USD 999 ms. Used at 1,500 ms"]);
        s.w3.forEach((a, i) =>
          d.push([
            "Later quote" + (s.w3.length > 1 ? " " + (i + 1) : ""),
            "GBP/USD at " + nn(a.ts) + " ms for USD " + nn(a.sz) + " passes. Attached by " + a.by + ", " + DAY + " (simulated)",
          ]),
        );
        if (at && x.status === "missing")
          d.push([
            "Still needed",
            (got["W-3"] ? "New opening" : "Opening") +
              " and closing values for this window, recorded outside this demo" +
              (got["W-3"] ? ". The record that arrived was made with the rejected quote" : ""),
          ]);
      }
      d.push(["Parent study", "STU-0120 (demo). The link from window to study is proposed"]);
      return kv(d);
    };
    const bmax = hasR
      ? Math.max(...[0, 1].map((i) => Math.abs(Number(show(mul(rt(af, i, i + 1), H1), 6).replace(/,/g, "")))), 0.000001)
      : 1;
    const bars = L.map((x, i) => {
      if (x.status !== "scored" || !hasR)
        return {
          id: x.id,
          t: x.id === "W-3" && !at ? "Rejected" : "No result",
          st: "dashed var(--control-border)",
          y: "50%",
          h: "0%",
          c: "transparent",
        };
      const r = rt(af, i, i + 1),
        h = (Math.abs(Number(show(mul(r, H1), 6).replace(/,/g, ""))) / bmax) * 46;
      return {
        id: x.id,
        t: pct(r),
        st: "solid var(--ln)",
        y: (r.n > 0n ? 50 - h : 50).toFixed(1) + "%",
        h: h.toFixed(1) + "%",
        c: r.n < 0n ? "var(--wa)" : "var(--prit)",
      };
    });
    const ln = (a, arr) => ({ a, b: pct(rt(arr, 0, 1)), c: pct(rt(arr, 1, 2)), d: pct(rt(arr, 0, 2), 4) }),
      pp = has ? rt(pr, 0, 2) : null,
      dup = pp && A.dup ? sub(mul(add(pp, O1), div(pr[1], pr[0])), O1) : null;
    const vals = s.w3.length && got["W-3"] ? "new opening and closing values" : "opening and closing values",
      four = s.pl === 4 ? "four" : "two";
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
        cashT: oc[0] === null ? "opening cash not set" : "USD " + mon(P(oc[0])) + " opening cash",
        pn: s.pl,
        kA: has ? "After costs, W-1 and W-2" : "Earned after costs",
        kAv: has ? (tiny(earn) ? (earn.n < 0n ? "Loss" : "Gain") + " under 0.01" : (earn.n > 0n ? "+" : "") + mon(earn)) : "Withheld",
        kAs: has ? "USD" + ", " + pct(rt(af, 0, 2), 4) + (done ? "" : ", not the result of the plan") : "because " + off(),
        kBv: done ? pct(rt(af, 0, 2), 4) : "Withheld",
        kBs: done ? "after costs; " + pct(pp, 4) + " on price alone" : ref || !okO || stop ? "because " + off() : scored,
        kCv: z ? nf + " of " + nw : "Withheld",
        kCs: z ? usd2(z.cash) + " cash left" : "because the order has a mistake",
        kD: stop ? "Replay stopped in" : at && s.pl === 4 && !ref ? "First window without a result" : "First rejected window",
        kDv: stop ? stop : ref ? "No reading" : s.pl === 2 ? "None" : at && !okO ? "Withheld" : at && nS ? "W-3" : at ? "W-1" : "W-3",
        kDs: stop
          ? z0s
            ? "opening cash is zero"
            : "the account reached zero"
          : ref
            ? "the records were refused"
            : s.pl === 2
              ? done
                ? "both windows have a result"
                : okO
                  ? "both windows are empty"
                  : "the order has a mistake"
              : at && !okO
                ? "the order has a mistake"
                : at
                  ? nS
                    ? "its quote passes; values are missing"
                    : "no data was supplied"
                  : "quote " + r0.ages[2] + " ms old; limit 500 ms",
        hT: has
          ? (sgn ? "It " + sgn + " after costs" : "It made no gain and no loss after costs") +
            (done
              ? ". Both planned windows have a result."
              : ", in two of " + (s.pl === 4 ? "four" : "two") + " windows. The combined result is withheld.")
          : !okO
            ? "No figure: the order has a mistake."
            : ref
              ? "No figure: the records were refused."
              : stop
                ? "No return: " + zT + (z0s ? "." : " and the replay stopped.")
                : "No figure yet: no records arrived.",
        hP: done
          ? "The plan is complete, but this is still a paper test and no reviewer has signed it."
          : !okO
            ? "The earnings and every window are withheld until the order is corrected."
            : stop || ref
              ? "The combined result is withheld. Do not use this replay yet."
              : "Do not use it yet. A combined result needs all " +
                four +
                " planned windows, and " +
                (nS === 0 ? "none has" : nS === 1 ? "only one has" : "only two have") +
                " a result.",
        hasY: why.length > 0,
        why: why.map(([t, d]) => ({ t, d })),
        nxT:
          "Next: " +
          (!okO
            ? "correct the order."
            : ref
              ? "go back to the first records. A corrected record would be sent outside this demo."
              : z0s
                ? "enter opening cash above zero."
                : stop
                  ? "look at the stop point, or go back to the first records."
                  : done
                    ? "the market research reviewer checks the replay, outside this demo. Not yet signed."
                    : !nS
                      ? "go back to the first records. New records would be sent outside this demo."
                      : at
                        ? "supply " + vals + " for W-3 and data for W-4. Neither can be done here."
                        : "try a quote in time for W-3 in the trial below. W-3 and W-4 would then still need values, which cannot be supplied here."),
        needV: okO && !ref && !stop && !done && s.pl === 4,
        hasW3: !!fW,
        fW,
        openW: () => {
          set({ op: fW });
          foc(fW + "1562");
        },
        shT: hasR,
        bars,
        chartAlt: hasR
          ? "Result of each window after costs. " + L.map((x, i) => x.id + ": " + bars[i].t).join(". ") + "."
          : "No chart: the figures are withheld.",
        lines: hasR ? [ln("Price path", pr), ln("Before costs", bf), ln("After costs", af)] : [],
        feT: has
          ? (!z.funded
              ? "No shares were bought. The price moves had no effect and no entry fee was charged." +
                (lc.n ? " The only cost was " + cost(lc, "late charge", "a ") + " in W-2." : "")
              : cap1(cost(ab(move), "price " + (move.n < 0n ? "loss" : "gain"), "a "))
                  .replace(/^A USD/, "USD")
                  .replace(/^.*$/, (x) => (move.n ? x : "No price change")) +
                (CS.length ? (move.n > 0n ? ", less " : " plus ") + CS.join(" and ") : "") +
                ".") +
            " The account closes at " +
            usd2(af[2]) +
            ". " +
            (rnd ? "Amounts are rounded, so they may not add up to the cent. " : "") +
            (!z.funded
              ? ""
              : cmp(cash0, z.cost) > 0
                ? "Before costs it differs from the price path because cash not in shares earns nothing. "
                : "") +
            (!z.funded
              ? ""
              : "No sale is assumed, so " +
                (CS.length > 1
                  ? "these are the only costs"
                  : !CS.length
                    ? "there are no costs"
                    : z.fee.n
                      ? "the fee is the only cost"
                      : "the late charge is the only cost") +
                " here. ") +
            "Spread, borrowing and roll costs are in the separate example below."
          : "",
        fT: !z
          ? "Not calculated"
          : z.residual === 0n
            ? "All " + sh(nw) + " funded"
            : nf + " of " + nw + " shares funded, " + show(Q(z.residual), 0) + " not funded",
        fP: !z
          ? "Correct the marked field. Until then the earnings above are withheld too."
          : (cmp(short, Z) > 0
              ? "The full order costs " + usd2(full) + ", " + usd2(short) + " more than the cash. "
              : "Cash covers the full order at " + usd2(full) + ". ") + (by || "Nothing is left unfunded."),
        o: s.o,
        so: Object.fromEntries(
          Object.keys(s.o).map((k) => [
            k,
            (e) => {
              if (only("oM", "", "change the order")) return;
              chg({ o: Object.assign({}, s.o, { [k]: e.target.value }) });
            },
          ]),
        ),
        eCa: oc[1],
        ePx: op[1],
        eFe: of[1],
        eWa: ow[1],
        eLo: ol[1],
        eSh: os[1],
        oM: s.oM,
        ordOk: !!z,
        ord: z
          ? [
              {
                a: "Requested",
                b: nw,
                c: amt(fv),
                d: amt(ffe),
                e: amt(full),
                f: cmp(short, Z) > 0 ? "Short by " + amt(short) : amt(neg(short)),
              },
              { a: "Funded", b: nf, c: amt(z.cost), d: amt(z.fee), e: amt(add(z.cost, z.fee)), f: amt(z.cash) },
            ]
          : [],
        ocm,
        oke: (e) => {
          if (e.key === "Enter") ocm();
        },
        plans: [
          ch(s.pl === 4, "Four windows, January to April", () => {
            if (s.pl === 4 || only("wM", "wm1562", "change the plan shown")) return;
            act(note("opened the four-window plan."), Object.assign({ pl: 4, op: "" }, say0));
          }),
          ch(s.pl === 2, "Separate plan: W-1 and W-2 only", () => {
            if (s.pl === 2 || only("wM", "wm1562", "change the plan shown")) return;
            act(note("opened the separate two-window plan."), Object.assign({ pl: 2, op: "" }, say0));
          }),
        ],
        four: s.pl === 4,
        wT: ref
          ? "No reading. " + ref
          : !okO
            ? "Not worked out: the order has a mistake."
            : done
              ? "Complete: " + scored + "."
              : stop
                ? (z0s ? "Stopped: the account starts at zero, so " : "Stopped at zero in " + stop + ": ") + scored + "."
                : "Incomplete: " + scored + ".",
        cntOk: !ref,
        cnt: ref
          ? []
          : kv([
              ["Planned", A.planned],
              ["With data", A.distinct],
              ["With a result", okO ? nS : "Withheld"],
              ["Records received", A.received],
              ["Repeats, not counted", A.dup],
            ]),
        duT: ref
          ? "The records are refused as a whole. Nothing is counted, and nothing is guessed."
          : dup
            ? "W-1 arrived twice and was counted once. Counting it twice would have turned the price result of " +
              pct(pp) +
              " into " +
              pct(dup) +
              "."
            : A.dup
              ? "W-1 arrived twice and was counted once."
              : rows.length
                ? "No record was repeated."
                : "No records arrived. All " + (s.pl === 4 ? "four" : "two") + " windows stay visible.",
        wins: L.map((x, i) => {
          const w = PL[i];
          return Object.assign(ex(x.id, s.op, x.id + "1562"), {
            t: x.id + ", " + ["January", "February", "March", "April"][i] + " 2026",
            s: w.c ? "Carries confirmed positions" : w.id === "W-3" ? "Starts from cash, tests currency" : "Starts from cash",
            r: stat(x),
            col: x.status === "scored" ? "var(--prit)" : "var(--wa)",
            d: wd(w, x),
            tog: () => set({ op: s.op === x.id ? "" : x.id }),
          });
        }),
        pl: Object.assign(ex("pl", s.plO ? "pl" : "", "pl1562"), {
          r: FPR[s.pl].slice(0, 8) + "\u2026",
          col: "var(--prit)",
          tog: () => set({ plO: !s.plO }),
          d: kv([
            ["Fingerprint", FPR[s.pl]],
            ["Study", "STU-0120 (demo)"],
            ["Calibration", "CAL-1, 1 Oct 2025 to 1 Jan 2026. It must end before the replay starts"],
            [
              "Windows",
              PL.slice(0, s.pl)
                .map((w) => w.id + (w.c ? " carries positions" : " from cash"))
                .join(", "),
            ],
          ]),
        }),
        rec: s.rec,
        setRec: (e) => {
          const v = e.target.value;
          if (v === s.rec || only("wM", "", "change the records")) return;
          act(note("loaded a test set: " + RN[v] + "."), Object.assign({ rec: v }, say0));
        },
        notB: s.rec !== "base",
        reB: () => {
          if (only("wM", "wm1562", "change the records")) return;
          act(
            note("went back to the first records."),
            Object.assign({}, say0, { rec: "base", wM: "The first records are back, under the same locked plan." }),
          );
          foc("wm1562");
        },
        edGo: () => {
          if (only("wM", "wm1562", "change the plan")) return;
          tell(
            "wM",
            ref ? "Refused. " + RFD + "the records were refused." : !okO ? "Refused. " + RFD + "the order has a mistake." : DROP,
            "wm1562",
            "tried to drop W-3 and W-4 from the locked plan. Refused.",
          );
        },
        wM: s.wM,
        qT: qok ? "Passes on paper: every quote is in time" : fxw(q, qr),
        qP: fxp(q, qr) + (qok ? " Attached or not, it does not give W-3 a result." : ""),
        ts: s.ts,
        setTs: tq("ts"),
        sz: s.sz,
        setSz: tq("sz"),
        fd: s.fd,
        setFd: tq("fd"),
        fl: s.fl,
        setFl: tq("fl"),
        ages: QN.map((a, i) => {
          const t = i === 2 ? Number(s.ts) : 1000,
            g0 = qr.ages ? qr.ages[i] : null;
          return {
            a,
            b: nn(t) + " ms",
            c: g0 === null ? "Not calculated" : g0 + " ms",
            d: g0 === null ? "Not run" : g0 > 500 ? "Too old" : "In time",
          };
        }),
        qM: s.qM,
        hoT:
          "W-3 now holds " +
          (at
            ? "the quote attached here, stamped " + nn(at.ts) + " ms for USD " + nn(at.sz) + ". It passes."
            : "the first quote, stamped 999 ms. It was rejected: " + r0.ages[2] + " ms old, limit 500 ms."),
        atGo: () => {
          if (only("qM", "qm1562", "attach a quote")) return;
          if (s.pl === 2) {
            tell(
              "qM",
              "W-3 is not in the two-window plan. Open the four-window plan first. Nothing changed.",
              "qm1562",
              "tried to attach a quote to W-3 while the two-window plan was open. Refused.",
            );
            return;
          }
          if (!qok) {
            tell(
              "qM",
              "Not attached. " + fxw(q, qr) + ". W-3 is unchanged.",
              "qm1562",
              "tried to attach a quote stamped " + nn(s.ts) + " ms to W-3. " + fxw(q, qr) + ".",
            );
            return;
          }
          if (at && at.ts === s.ts && at.sz === s.sz) {
            chg({ qM: "This quote is already attached to W-3. Nothing changed." });
            foc("qm1562");
            return;
          }
          act(
            note("attached a quote stamped " + nn(s.ts) + " ms to W-3, because the first was too old (simulated)."),
            Object.assign({}, say0, {
              w3: [...s.w3, { ts: s.ts, sz: s.sz, by: nm }],
              qM:
                "Attached to W-3 in this demo; nothing is stored. " +
                (ref
                  ? "It gives W-3 no result, because the records were refused."
                  : !okO
                    ? "W-3 still has no result, and nothing can be worked out until the order is corrected."
                    : stop
                      ? "It cannot give W-3 a result, because " +
                        (z0s ? zT : "the account was already at zero in " + stop) +
                        ". Supplying values would not change that."
                      : "W-3 still has no result: it needs " +
                        (got["W-3"] ? "new " : "") +
                        "opening and closing values, recorded outside this demo.") +
                " The combined result stays withheld.",
            }),
          );
          foc("qm1562");
        },
        xf: s.xf,
        setXf: (e) => set({ xf: e.target.value }),
        xT: xg ? "GBP " + mon(xg) + " still held. Profit withheld." : "Nothing left over. Profit USD " + mon(xr.pnl) + " on paper.",
        xd: kv(
          [
            ["USD returned", mon(xr.home)],
            ["GBP still held", xg ? mon(xg) + ", not converted: no usable exit price" : "0.00"],
            ["Profit", xg ? "Withheld: the GBP has no value yet. Not zero, not a full loss" : "USD " + mon(xr.pnl)],
          ].concat(xg ? [["If all had filled", "USD " + mon(xr.path[3]) + " returned"]] : []),
        ),
        cT:
          "USD " +
          mon(C.gross) +
          " before costs. " +
          (net.n < 0n ? "A loss of USD " + mon(neg(net)) : "USD " + mon(net)) +
          " after costs, or " +
          pct(C.net, 4) +
          " of opening cash.",
        cf: s.cf,
        setCf: (e) => set({ cf: e.target.value }),
        cb: s.cb,
        setCb: (e) => set({ cb: e.target.value }),
        cd: s.cd,
        setCd: (e) => set({ cd: e.target.value }),
        brg: [
          ["Result at mid prices", mon(C.gross)],
          ["Spread", mon(neg(C.spread))],
          ["Fees", mon(neg(C.fees))],
          ["Borrowing", mon(neg(C.borrow))],
          ["Result after costs", mon(net)],
          ["Closing cash", mon(C.close)],
          ["Difference from the cash record", mon(C.check)],
        ].map(([a, b]) => ({ a, b })),
        rlT: "Moving from March to June cost USD " + mon(C.roll) + ". It is already in spread and fees, so it is not taken off again.",
        tuT: "Turnover was USD " + mon(C.turn) + ", or " + pct(div(C.turn, P("100000"))).slice(1) + " of opening cash.",
        zp: s.zp,
        setZp: (e) => set({ zp: e.target.value }),
        zT:
          zq.n > 0n
            ? "Equity is USD " + mon(zq) + ". The replay continues."
            : "Equity is USD " +
              mon(zq) +
              ". The replay stops and no return is given." +
              (s.zp === "late" ? " The later price of 0.01 is not counted." : ""),
        stO: s.stO,
        stT: s.stO ? "on" : "off",
        stP: s.stO ? "true" : "false",
        stF: () => set({ stO: !s.stO }),
        steps: [
          ["Day 0: buy 100 March", "at 101.00 (99.00 / 101.00)"],
          ["Day 0: move 100 to June", "sell at 99.00, buy at 111.00"],
          ["Day 0: sell 100 XYZ short", "at 100.00; USD 10,000.00 is pledged"],
          ["Day " + s.cd + ": pay for borrowing", "USD " + mon(C.borrow)],
          ["Day " + s.cd + ": buy back 100 XYZ", "at 90.00"],
          ["Day " + s.cd + ": sell 100 June", "at 115.00 (115.00 / 117.00)"],
        ].map(([a, b], i) => ({ a, b, c: mon(C.cashSteps[i]) })),
        pT: X.no
          ? "Refused: " + X.no
          : X.f
            ? "One of two prices has no volatility"
            : G.rejected
              ? "Rejected: this spread pays more than it can ever be worth"
              : X.z
                ? "Accepted: the spread is at its limit, not above it"
                : "Not executable: no size on offer at the 15.00 price",
        pP: X.no
          ? X.w
          : X.f
            ? "Two prices were seen, but only one gives a usable volatility. The two counts are kept apart, so a price never passes as a result."
            : "Sell strike 100 at " +
              mon(P(X.lb)) +
              ", buy strike 110 at 5.00: takes in " +
              mon(G.credit) +
              ". The most it can be worth is 0.95 \u00d7 10 = " +
              mon(G.bound) +
              (cmp(ovr, Z) > 0 ? ", over by " + mon(ovr) : cmp(ovr, Z) === 0 ? ", the same amount" : "") +
              "." +
              (X.z ? "" : " With no size it cannot be traded, so the limit test raises no objection. That does not make the prices sound."),
        os: s.os,
        setOs: (e) => set(Object.assign({ os: e.target.value }, OX[e.target.value].no ? { ogO: true } : {})),
        ogO: s.ogO,
        ogT: s.ogO ? "on" : "off",
        ogP: s.ogO ? "true" : "false",
        ogF: () => set({ ogO: !s.ogO }),
        opN: X.no ? "No prices are counted." : "Prices 2, volatility found " + vf + ", usable " + us,
        grp: (s.os === "split"
          ? [
              ["Call, strike 100", "Calibration", 2025],
              ["Put, strike 100", "Test period", 2025],
            ]
          : s.os === "chr"
            ? [
                ["Call, strike 100", "Calibration", 2026],
                ["Put, strike 100", "Test period", 2025],
              ]
            : [
                ["Call and put, strike 100", "Calibration", 2025, "2", "2 (14.52% each)", "2"],
                [
                  X.f ? "Separate example: calls, strikes 100 and 110" : "Calls, strikes 100 and 110",
                  X.f ? "Counting only" : "Test period",
                  2026,
                  "2",
                  vf + (X.iv ? " (" + X.iv.join(", ") + ")" : ""),
                  String(us),
                ],
              ]
        ).map(([a, b, y, c, d, e]) => ({
          a,
          d: kv(
            [
              ["Underlying", "SYN-INDEX"],
              [
                "Priced",
                "1 Jan " +
                  y +
                  (s.os === "chr"
                    ? y === 2026
                      ? ", after the test period"
                      : ", before calibration"
                    : s.os === "split"
                      ? ", same time as the " + (b === "Calibration" ? "put" : "call")
                      : ""),
              ],
              ["Expires", X.f && y === 2026 ? "1 Jan 2027 and 1 Jan 2028" : "1 Jan " + (y + 1)],
              ["Used for", b],
            ].concat(
              c
                ? [
                    ["Prices seen", c],
                    ["Volatility found", d],
                    ["Usable", e],
                  ]
                : [["Prices", "Not counted"]],
            ),
          ),
        })),
        r1: s.r1,
        setR1: (e) => set({ r1: e.target.value }),
        r2: s.r2,
        setR2: (e) => set({ r2: e.target.value }),
        eR1: a1[1],
        eR2: a2[1],
        rT: !rk
          ? "Not calculated"
          : cg
            ? cu.zero[1].toFixed(8) + "% a year for two years"
            : "Refused: the two-year discount factor is zero or below",
        rOk: !!cg,
        rd: cg
          ? kv([
              ["Discount factors", mon(cu.d[0], 8) + " and " + mon(cu.d[1], 8)],
              [
                "Check",
                dec(P(a2[0]), 6).replace(/\.00$/, "") +
                  " \u00d7 " +
                  mon(cu.d[0], 8) +
                  " + " +
                  dec(add(H1, P(a2[0])), 6).replace(/\.00$/, "") +
                  " \u00d7 " +
                  mon(cu.d[1], 8) +
                  " = " +
                  mon(add(mul(P(a2[0]), cu.d[0]), mul(add(H1, P(a2[0])), cu.d[1])), 0),
              ],
            ])
          : [],
        ar: s.ar,
        setAr: (e) => set({ ar: e.target.value }),
        ab: s.ab,
        setAb: (e) => set({ ab: e.target.value }),
        ad: s.ad,
        setAd: (e) => set({ ad: e.target.value }),
        aT: !ac
          ? "Refused: the period must end after it starts."
          : ac.refused
            ? "Refused: 1.00 would become " + dec(ac.f, 8) + " over the period. It must stay above zero."
            : "Accepted: 1.00 becomes " + dec(ac.f, 8) + " over the period.",
        who: s.who,
        setWho: (e) => chg({ who: e.target.value }),
        back: {
          next: this.back({ w3: [{ ts: "1000", sz: "1000", by: PN.RL }], ts: "1000", op: "W-3" }, "W-31562"),
          empty: this.back({ rec: "none" }, "out1562"),
          load: () => {
            set({ tab: "primary" });
            setTimeout(() => foc("out1562"), 60);
          },
          stale: this.back({ wM: DROP }, "wm1562"),
          rec: this.back({ rec: "zero", op: "W-2" }, "W-21562"),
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
