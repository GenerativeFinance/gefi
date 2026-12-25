// #1563 Fund review with waterfall and valuation roll-forward: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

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
// amounts are whole cents (integers); shares are whole numbers
function holdings(order) {
  // 'split' first, 'transfer' first, or 'unknown'
  const run = (seq) => {
    const h = { founder: 10000, trust: 0, angel: 700 };
    for (const e of seq) {
      if (e === "split") for (const k in h) h[k] *= 2;
      else {
        if (h.founder < 1000) return null;
        h.founder -= 1000;
        h.trust += 1000;
      }
    }
    return h;
  };
  const a = run(["split", "transfer"]),
    b = run(["transfer", "split"]);
  if (order === "split") return { holdings: a, withheld: [] };
  if (order === "transfer") return { holdings: b, withheld: [] };
  const out = {},
    w = [];
  for (const k in a)
    if (a[k] === b[k]) out[k] = a[k];
    else w.push(k);
  return { holdings: out, withheld: w, options: [a, b] };
}
function convert(principal, price, policy, requests) {
  const ent = Math.floor(principal / price),
    frac = principal % price;
  let left = ent;
  const seen = {},
    log = [];
  for (const r of requests) {
    const enc = JSON.stringify(r.shares);
    if (seen[r.id]) {
      log.push(seen[r.id].enc === enc ? { ...seen[r.id].out, repeat: true } : { id: r.id, status: "conflict" });
      continue;
    }
    const want = r.shares.reduce((x, y) => x + y, 0),
      ok = want <= left;
    if (ok) left -= want;
    const out = { id: r.id, status: ok ? "accepted" : "refused", want, left };
    seen[r.id] = { enc, out };
    log.push(out);
  }
  const done = left === 0,
    pays = policy === "cash_in_lieu";
  return {
    ent,
    issued: ent - left,
    left,
    status: done ? "retired" : "open",
    cashInLieu: done && pays ? frac : 0,
    unresolved: pays ? 0 : frac,
    log,
  };
}
function payout(total, shares, claim = 10000000) {
  // cumulative; returns {id:{num,den,paid}}; num/den = exact cents
  const seed = Math.min(total, claim),
    rest = total - seed,
    ids = Object.keys(shares).sort(),
    S = ids.reduce((x, k) => x + shares[k], 0);
  const o = {};
  let used = 0;
  for (const k of ids) {
    const n = BigInt(rest) * BigInt(shares[k]),
      d = BigInt(S);
    const q = Number(n / d);
    o[k] = { rem: Number(n % d), den: S, paid: q };
    used += q;
  }
  let spare = rest - used;
  for (const k of [...ids].sort((a, b) => o[b].rem - o[a].rem || (a < b ? -1 : 1)).slice(0, spare)) {
    o[k].paid++;
    o[k].up = true;
  }
  for (const k of ids) o[k].adj = (o[k].up ? S : 0) - o[k].rem; // rounding adjustment = adj/S cents
  return { seed: { paid: seed, adj: 0, den: 1 }, ...o };
}
function installments(list, shares) {
  let t = 0,
    prev = null;
  return list.map((p) => {
    t += p;
    const c = payout(t, shares),
      chg = {};
    for (const k in c) chg[k] = c[k].paid - (prev ? prev[k].paid : 0);
    const sum = Object.values(chg).reduce((x, y) => x + y, 0),
      falls = Object.keys(chg).filter((k) => chg[k] < 0);
    prev = c;
    return { p, t, chg, c, ok: sum === p, falls };
  });
}
function roll(mark, paid, dist, moves, reported) {
  let v = mark,
    p = paid,
    d = dist;
  for (const m of moves) {
    if (m.kind === "payout") {
      v -= m.amt;
      d += m.amt;
    } else if (m.kind === "reval") {
      if (!m.evidence) return { status: "refused", code: "REVALUATION_EVIDENCE" };
      v += m.amt;
    }
    if (v < 0) return { status: "refused", code: "PAYOUT_EXCEEDS_MARK" };
  }
  const ok = reported === v;
  return {
    status: ok ? "explained" : "blocked",
    expected: v,
    unexplained: reported - v,
    tvpi: ok && p ? (d + v) / p : null,
    raw: p ? (d + reported) / p : null,
  };
}
const days = (a, b) => Math.round((Date.parse(b + "T00:00Z") - Date.parse(a + "T00:00Z")) / 864e5);
function rateCheck(flows, rate, tol = 1) {
  const f = flows.filter((x) => x[1]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    gain = f.reduce((x, y) => x + y[1], 0);
  let ch = 0;
  for (let i = 1; i < f.length; i++) if (Math.sign(f[i][1]) !== Math.sign(f[i - 1][1])) ch++;
  if (ch !== 1) return { gain, status: "unavailable", reason: ch ? "more than one sign change" : "no opposite flows", rate: null };
  if (rate === null || rate === "") return { gain, status: "unavailable", reason: "rate missing", rate: null };
  const r = Number(rate);
  if (!Number.isFinite(r) || r <= -1) return { gain, status: "refused", code: "EXPORTED_RATE", rate: null };
  const res = f.reduce((x, [d, c]) => x + c * Math.exp((-Math.log1p(r) * days(f[0][0], d)) / 365), 0);
  return { gain, residual: res, status: Math.abs(res) <= tol ? "verified" : "failed", rate: Math.abs(res) <= tol ? r : null };
}

const INS = [2e6, 9e6, 3e6],
  NM = { seed: "Seed preferred, the fund", founder: "Founder", trust: "Trust", angel: "Angel" },
  CM = ["founder", "trust", "angel"],
  PPL = { MH: "M. Haddad", RL: "R. Lindqvist", AO: "A. Okafor", JP: "J. Park" };
const FA = [
    ["2025-01-01", -1e7],
    ["2026-01-01", 1.1e7],
  ],
  FB = [
    ["2025-10-20", -1.02e7],
    ["2026-01-01", 1.1e7],
  ],
  FULL = "0.4586885265391781";
const MARK = "2026-09-30",
  ASOF = "2026-11-30",
  PAID = "2026-10-15",
  HOLD = [{ n: "NOTE-07 and its seed shares", mark: 1e7 }],
  VEH = ["FND-02-A", "FND-02-B"],
  CONV = "2026-03-12",
  DOCS = { "BM-14": "split", "Letter 7": "transfer" };
const dt = (d) => {
    const [y, m, k] = d.split("-").map(Number);
    return k + " " + MO[m - 1] + " " + y;
  },
  AT = " at " + dt(ASOF);
const n0 = (n) => n.toLocaleString("en-US"),
  sh = (n) => n0(n) + (n === 1 ? " share" : " shares"),
  shv = (n) => sh(n) + (n === 1 ? " is" : " are"),
  nv = (n) => n0(n) + (n === 1 ? " is" : " are"),
  lc = (t) => t[0].toLowerCase() + t.slice(1),
  sg = (c) => (c > 0 ? "+" : "") + c2(c),
  pct = (r) => usd(r * 100, 2) + "%",
  xx = (v) => (Math.round(Number((v * 100).toFixed(6))) / 100).toFixed(2) + "\u00d7";
const part = (r) => [r.a, r.b].filter((x) => x !== null),
  only = (r) => (r.a === null ? " to FND-02-B only" : r.b === null ? " to FND-02-A only" : "");
const cents = (t) => {
  t = t.trim().replace(/^\u2212/, "-");
  if (!/^-?(\d{1,9}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(t)) return null;
  const g = t[0] === "-",
    [a, b] = t.replace(/[-,]/g, "").split(".");
  const v = Number(a) * 100 + Number((b || "").padEnd(2, "0"));
  return g ? -v : v;
};
const whole = (t) => (/^(\d{1,7}|\d{1,3}(,\d{3}){1,2})$/.test(t.trim()) ? Number(t.replace(/,/g, "")) : null);
const left = (q) => {
  const v = q.residual / 100;
  return usd(v, q.status === "failed" && Math.abs(v) < 0.1 ? 4 : 2);
};
const late = (s) => s.rd >= PAID,
  over = (s) =>
    late(s)
      ? "The change of " + c2(s.rx) + " is larger than the " + c2(1e7 - 2e6) + " left after the payout."
      : "The payout of " + c2(2e6) + " is larger than the value left after the change of " + c2(s.rx) + ".";
const ev = (s) => {
  const h = holdings(s.ord),
    op = [holdings("split").holdings, holdings("transfer").holdings],
    un = s.ord === "unknown",
    L = s.np ? [] : INS;
  const I = installments(L, un ? op[0] : h.holdings),
    J = un ? installments(L, op[1]) : I;
  const cell = (k, i) => (I[i].chg[k] === J[i].chg[k] ? I[i].chg[k] : null),
    cum = (k, i) => (I[i].c[k].paid === J[i].c[k].paid ? I[i].c[k].paid : null);
  const cv = convert(
    1e7,
    1000,
    "cash_in_lieu",
    s.rq.map((r) => ({ id: r.id, shares: part(r) })),
  );
  const acc = s.rq.filter((r, i) => cv.log[i].status === "accepted"),
    vs = cv.left ? null : { "FND-02-A": acc.reduce((a, r) => a + r.a, 0), "FND-02-B": acc.reduce((a, r) => a + r.b, 0) };
  const VC = vs ? I.map((q) => payout(q.c.seed.paid, vs, 0)) : [],
    vc = (k, i) => VC[i][k].paid - (i ? VC[i - 1][k].paid : 0);
  const age = days(MARK, ASOF),
    old = age > Number(s.lim),
    mv = (s.np ? [] : [{ kind: "payout", amt: 2e6 }]).concat(s.rx ? [{ kind: "reval", amt: s.rx, evidence: s.re }] : []),
    dist = s.np ? 0 : 2e6;
  const V = Object.assign({ expected: null, unexplained: null, tvpi: null, raw: null }, roll(1e7, 1e7, 0, mv, s.val)),
    A = rateCheck(FA, s.x0),
    B = rateCheck(FB, s.x1),
    rt = (q, t) =>
      q.status === "verified"
        ? ""
        : q.reason === "rate missing"
          ? "No rate was exported " + t + "."
          : "The exported rate " + t + " leaves USD " + left(q) + ". Only 0.01 is allowed.";
  const rw = [rt(A, "without the facility"), rt(B, "with the facility")].filter(Boolean);
  const cks = [
    {
      k: "o",
      n: "Event order",
      ok: !un,
      w: un
        ? "Two events share 3 Mar 2026 and no document is recorded for their order. Founder and trust are withheld. M. Haddad records the order."
        : (s.ord === "split" ? "Split first" : "Transfer first") + ", from " + s.src + ".",
      id: "o1563",
      b: "See event order",
    },
    {
      k: "c",
      n: "Note conversion",
      ok: cv.left === 0,
      w:
        cv.left === 0
          ? sh(cv.issued) + " issued once. The conversion right is used up."
          : cv.issued
            ? n0(cv.left) +
              " of " +
              sh(cv.ent) +
              (cv.left === 1 ? " is" : " are") +
              " still to be issued. R. Lindqvist sends a request for " +
              (cv.left === 1 ? "it that names one vehicle." : "up to " + sh(cv.left) + ".")
            : "CR-1 asked for " + n0(20000) + " shares and only " + n0(cv.ent) + " exist. R. Lindqvist sends a request that fits.",
      id: "c1563",
      b: "See conversion",
    },
    {
      k: "v",
      n: "Value left",
      ok: !old && V.status === "explained",
      w: old
        ? "The mark is " + age + " days old" + AT + " and the limit is " + s.lim + ". The fund manager must supply a newer mark."
        : V.status === "refused"
          ? over(s) + " R. Lindqvist corrects the change."
          : V.status === "explained"
            ? "Reported USD " + c2(s.val) + " equals the expected value."
            : "Reported USD " +
              c2(s.val) +
              ", expected " +
              c2(V.expected) +
              ". USD " +
              c2(V.unexplained) +
              " is unexplained. R. Lindqvist corrects it or gives evidence.",
      id: "v1563",
      b: "See value",
    },
    {
      k: "r",
      n: "Exported rates, fund FND-01",
      y: "This is a sold holding of another fund. The draft quotes its rates, so they must pass too.",
      ok: !rw.length,
      w: rw.length ? rw.join(" ") + " R. Lindqvist enters the full rate." : "Both rates pass, with at most USD 0.01 left over.",
      id: "f1563",
      b: "See rates",
    },
  ];
  return {
    h,
    op,
    un,
    I,
    J,
    cell,
    cum,
    cv,
    vs,
    vc,
    cov:
      HOLD.filter((x) => x.mark).length +
      " of " +
      HOLD.length +
      " holding of FND-02 is marked: " +
      HOLD.map((x) => x.n).join(", ") +
      ", USD " +
      c2(HOLD.reduce((a, x) => a + x.mark, 0)) +
      " on " +
      dt(MARK) +
      (old ? ", too old to use." : "."),
    age,
    old,
    bad: old || V.status === "refused",
    V,
    A,
    B,
    cks,
    dist,
    open: cks.filter((x) => !x.ok),
  };
};
const mk = (s, n, w) => {
  const e = ev(s),
    a = payoutAll(e),
    ns = s.rn_ ? ["EV-902", "EV-201"] : ["EV-101", "EV-102"],
    vv = (i) => VEH.map((k) => k + " " + c2(e.vc(k, i))).join(", "),
    pl = (i) =>
      "USD " +
      c2(INS[i]) +
      ", not cash. Seed preferred " +
      c2(e.I[i].chg.seed) +
      (e.I[i].chg.seed ? " (" + vv(i) + ")" : "") +
      ", " +
      CM.map((k) => lc(NM[k]) + " " + c2(e.I[i].chg[k])).join(", ");
  return {
    n,
    w,
    end: false,
    d: kv([
      ["Agreement", "v3 (demo)"],
      [
        "Order used",
        (s.ord === "split" ? ns[0] + " split, then " + ns[1] + " transfer" : ns[1] + " transfer, then " + ns[0] + " split") +
          ", from " +
          s.src +
          ". Then " +
          e.cv.log
            .filter((x) => x.status === "accepted")
            .map((x) => x.id)
            .join(", ") +
          (s.np ? "" : ", then payout PO-1"),
      ],
      ["Note conversion", sh(e.cv.issued) + ", effective " + dt(CONV) + ". Entered on 15 Dec 2026."],
      ["Received", s.np ? "Nothing yet" : "USD " + c2(2e6) + " on 15 Oct 2026, all to seed preferred (" + vv(0) + ")"],
      ...(s.np
        ? [["Planned", "Nothing planned"]]
        : [
            ["Planned 15 Jan 2027", pl(1)],
            ["Planned 15 Apr 2027", pl(2)],
          ]),
      ["Before and after fees", s.np ? "No payout" : "USD " + c2(2e6) + " before, " + c2(2e6) + " after. No fees or carry on it."],
      ["Mark", dt(MARK) + ", " + e.age + " days old" + AT + ", limit " + s.lim],
      ["Valuation coverage", e.cov],
      ["Value", "Paid in " + c2(1e7) + ", paid out " + c2(e.dist) + ", left " + c2(e.V.expected) + ", " + xx(e.V.tvpi)],
      ...(s.rx ? [["Change in value", sg(s.rx) + " on " + dt(s.rd) + ", evidence " + s.re]] : []),
      [
        "FND-01 rates",
        pct(e.A.rate) +
          " without the facility, " +
          pct(e.B.rate) +
          " with it, before fee and carry. Leftover " +
          left(e.A) +
          " and " +
          left(e.B) +
          ", allowed 0.01.",
      ],
      ["FND-01 cash gains", c2(e.A.gain) + " without the facility, " + c2(e.B.gain) + " with it"],
      ["Rounding, cents", a],
    ]),
  };
};
const payoutAll = (e) =>
  e.I.length
    ? CM.map((k) => NM[k] + " " + usd(e.I[2].c[k].adj / e.I[2].c[k].den, 3)).join(", ") + " on the running total"
    : "No payout to round";
const DONE = {
  ord: "split",
  src: "BM-14",
  rq: [
    { id: "CR-1", a: 10000, b: 10000 },
    { id: "CR-2", a: 5000, b: 5000 },
  ],
  val: 8e6,
  rx: 0,
  re: "",
  rd: "",
  x0: "0.1",
  x1: FULL,
  np: "",
  lim: "90",
};
const frm = (s) => ({
  oa: s.ord === "split" ? "1" : s.ord === "transfer" ? "2" : "",
  ob: s.ord === "split" ? "2" : s.ord === "transfer" ? "1" : "",
  os: s.src,
  cN: "CR-2",
  cA: "5,000",
  cB: "5,000",
  vR: c2(s.val),
  vX: s.rx ? c2(s.rx) : "",
  vE: s.re,
  vD: s.rd,
  r0: s.x0,
  r1: s.x1,
  dW: "",
  err: {},
  oM: "",
  cM: "",
  vM: "",
  rM: "",
  dM: "",
  sM: "",
});

const START = () =>
  Object.assign(
    {
      who: "MH",
      ord: "unknown",
      src: "",
      rq: [{ id: "CR-1", a: 10000, b: 10000 }],
      val: 1e7,
      rx: 0,
      re: "",
      rd: "",
      x0: "0.1",
      x1: "0.46",
      np: "",
      lim: "90",
      dr: [],
      dO: 0,
      rn_: false,
      pt: false,
      pp: "cash_in_lieu",
      pi: "10000",
      ro: false,
      roI: "1",
      fl: false,
      fe: false,
      qo: false,
      qc: false,
      qv: false,
      qr: false,
      fN: "107,200.00",
      mx: false,
      log: [],
    },
    frm({ ord: "unknown", src: "", val: 1e7, rx: 0, re: "", rd: "", x0: "0.1", x1: "0.46" }),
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
    const e = ev(s),
      nm = PPL[s.who],
      n = e.open.length,
      W = "Withheld",
      cc = (v) => (v === null ? W : c2(v)),
      I = e.I;
    const QUIET = { sM: "", oM: "", cM: "", vM: "", rM: "", dM: "", dW: "", err: {} };
    const live = s.dr.find((d) => !d.end),
      upd = (o, y) => Object.assign({}, QUIET, { dr: s.dr.map((d) => (d.end ? d : Object.assign({}, d, { end: y }))) }, o),
      gone = live ? " Draft " + live.n + " is now out of date." : "",
      rec = (t, o, id, k) => {
        const x = o.dr ? "" : gone;
        if (k && x) o = Object.assign({}, o, { [k]: o[k] + x });
        act("15 Dec 2026, " + nm + ": " + t + x, upd(o, nm + " " + t));
        foc(id);
      };
    const cond = (k, v, t) => {
      if (v === s[k]) return;
      act("15 Dec 2026, demo condition: " + t + gone, upd({ [k]: v, sM: t + gone }, lc(t)));
    };
    const JOB = {
      o: ["record the order", "MH"],
      c: ["send a conversion request", "RL"],
      v: ["enter the reported value", "RL"],
      r: ["enter exported rates", "RL"],
      d: ["create the draft", "MH"],
    };
    const why = (k) => {
      const [w, r] = JOB[k];
      return (
        nm +
        " cannot " +
        w +
        ". " +
        (s.who === "JP"
          ? "J. Park can only read. "
          : s.who === "RL"
            ? "R. Lindqvist prepared these figures. "
            : s.who === "MH"
              ? "M. Haddad reviews these figures. "
              : "A. Okafor owns the project but does not prepare or review this. ") +
        PPL[r] +
        " can do it. Nothing changed."
      );
    };
    const deny = (k, f) => {
      if (s.who === JOB[k][1]) return false;
      set({ [k + "M"]: why(k), err: {} });
      if (f) foc(k + "m1563");
      return true;
    };
    const ed = (k, f) => (ev_) => {
      const v = ev_.target.value;
      if (deny(k)) return;
      set({ [f]: v, [k + "M"]: "", err: {} });
    };
    const bad = (k, f, t, id) => {
      set({ err: { [f]: t }, [k + "M"]: "" });
      foc(id);
    };
    const same = (k, t) => {
      set({ [k + "M"]: t, err: {} });
      foc(k + "m1563");
    };
    const st = (k, i) => e.cell(k, i),
      tot = (k) => (I.length ? e.cum(k, 2) : null);
    const E = s.err,
      Q = e.V,
      mult = !e.bad && Q.status === "explained",
      cs = !e.cv.left,
      cur = s.dr[s.dr.length - 1],
      fresh = cur && !cur.end;
    const P2 = convert(10000700, 1000, s.pp, [{ id: "T", shares: [Number(s.pi)] }]);
    const ri = Number(s.roI),
      FL = !e.un ? installments([2e6, 9e6, 3000034, 1], e.h.holdings) : null,
      down = FL ? FL[3].falls : [];
    const fn = cents(s.fN),
      fd = fn === null ? null : 1.1e7 - 1e5 - 1.8e5 - fn;
    const both = e.A.status === "verified" && e.B.status === "verified",
      shown = (q) => (q.status === "verified" ? pct(q.rate) : W);
    const mx = [
        ["2025-01-01", 1e4],
        ["2026-01-01", -23000],
        ["2027-01-01", 13200],
      ],
      fits = [0.1, 0.2].filter(
        (r) => Math.abs(mx.reduce((a, [d, c]) => a + c * Math.exp((-Math.log1p(r) * days(mx[0][0], d)) / 365), 0)) <= 1,
      );
    const go = (id) => () => foc(id),
      flip = (k) => () => set({ [k]: !s[k] }),
      tf = (b) => (b ? "true" : "false");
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
        nm: nm + { MH: ", reviewer", RL: ", analyst", AO: ", treasurer and owner", JP: ", who can only read" }[s.who],
        toWho: go("who1563"),
        kA: s.np ? "Nothing yet" : "USD " + c2(2e6),
        kAs: s.np ? "no payout on record" : "15 Oct 2026, all to fund FND-02",
        kB: s.np ? "Nothing planned" : "USD " + c2(INS[1] + INS[2]),
        kBs: s.np ? "no payout on record" : e.un ? "founder and trust shares withheld" : "15 Jan and 15 Apr 2027",
        kC: 4 - n + " of 4",
        kCs: n ? "draft and investor copy blocked" : fresh ? "draft " + cur.n + " is up to date" : "a draft can be created",
        kD: e.bad ? W : "USD " + c2(Q.expected),
        kDs: e.old
          ? "the mark is " + e.age + " days old" + AT + ", limit " + s.lim
          : e.bad
            ? "the " + (late(s) ? "change" : "payout") + " is larger than the value left"
            : mult
              ? xx(Q.tvpi) + " total value to paid-in"
              : "expected; reported " + c2(s.val) + ", multiple withheld",
        hT: s.np
          ? "Nobody has received anything yet."
          : (cs ? "Seed preferred receives" : "Fund FND-02 receives") +
            " all USD " +
            c2(2e6) +
            " paid out so far" +
            (cs ? "." : ", on its note claim."),
        hP:
          "As of " +
          dt(ASOF) +
          ". " +
          (n
            ? "The records do not agree yet: " +
              n +
              " of 4 checks " +
              (n === 1 ? "is" : "are") +
              " open. " +
              (e.cks[3].ok ? "" : (n === 1 ? "It" : "One") + " is about another fund, FND-01, because the draft quotes its rates. ") +
              (e.un && !s.np
                ? "In the planned payouts, founder and trust are withheld because nobody has recorded which of two events on 3 Mar 2026 came first. "
                : "") +
              "The draft and any investor copy stay blocked."
            : "The records agree on all 4 checks. " +
              (fresh ? "Draft " + cur.n + " matches them." : "M. Haddad can create a draft.") +
              " Sharing with investors is still unavailable in the pilot."),
        hasP: !s.np,
        who_: s.np
          ? []
          : ["seed", ...CM]
              .map((k) => ({
                n: k === "seed" && !cs ? "Fund FND-02, note claim" : NM[k],
                a: cc(st(k, 0)),
                b: cc(st(k, 1)),
                c: cc(st(k, 2)),
                t: cc(tot(k)),
              }))
              .flatMap((x, i) =>
                i
                  ? [x]
                  : [
                      x,
                      ...VEH.map((k) => {
                        const q = [0, 1, 2].map((j) => (cs ? e.vc(k, j) : null));
                        return { n: "of which " + k, a: cc(q[0]), b: cc(q[1]), c: cc(q[2]), t: cc(cs ? q[0] + q[1] + q[2] : null) };
                      }),
                    ],
              )
              .concat([{ n: "All holders", a: c2(I[0].p), b: c2(I[1].p), c: c2(I[2].p), t: c2(I[2].t) }]),
        tN: s.np
          ? ""
          : (cs && VEH.some((k) => !e.vs[k])
              ? VEH.find((k) => e.vs[k]) +
                " holds all " +
                n0(e.cv.ent) +
                " seed shares, so " +
                VEH.find((k) => !e.vs[k]) +
                " receives nothing. "
              : cs
                ? "FND-02-A and FND-02-B share by their " + n0(e.vs["FND-02-A"]) + " and " + n0(e.vs["FND-02-B"]) + " seed shares. "
                : "The fund’s amounts assume NOTE-07 converts in full. " +
                  n0(e.cv.issued) +
                  " of " +
                  sh(e.cv.ent) +
                  (e.cv.issued === 1 ? " is" : " are") +
                  " issued, so the split between FND-02-A and FND-02-B is withheld. ") +
            (e.un
              ? "Founder and trust together would get " +
                c2(I[1].chg.founder + I[1].chg.trust) +
                " and then " +
                c2(I[2].chg.founder + I[2].chg.trust) +
                ". Only their split is withheld. "
              : "") +
            "Planned amounts are not cash and nobody is owed them today.",
        trace: [
          ["1. Share events", e.un ? "Order not known" : s.ord === "split" ? "Split first" : "Transfer first", "o1563"],
          ["2. Note conversion", n0(e.cv.issued) + " of " + n0(e.cv.ent) + " shares issued", "c1563"],
          ["3. Payouts", s.np ? "None yet" : "USD " + c2(2e6) + " received", "y1563"],
          [
            "4. Value left",
            e.old
              ? W + ", mark too old"
              : e.bad
                ? W + ", " + (late(s) ? "change" : "payout") + " too large"
                : mult
                  ? "USD " + c2(Q.expected) + ", " + xx(Q.tvpi)
                  : "Reported value not explained",
            "v1563",
          ],
        ].map(([a, b, c]) => ({ n: a, v: b, go: go(c) })),
        gT: n ? n + " of 4 checks " + (n === 1 ? "is" : "are") + " open. All four must clear." : "All 4 checks are clear.",
        cks: e.cks.map((x) => ({
          n: x.n,
          s: x.ok ? "Agrees" : "Open",
          col: x.ok ? "var(--prit)" : "var(--wa)",
          w: x.w + (x.y ? " " + x.y : ""),
          b: x.b,
          go: go(x.id),
        })),
        dW: s.dW,
        setDW: ed("d", "dW"),
        mkD: () => {
          if (deny("d", 1)) return;
          if (n) {
            same("d", "No draft was created. Still open: " + e.open.map((x) => lc(x.n)).join("; ") + ".");
            return;
          }
          if (fresh) {
            same("d", "Draft " + cur.n + " already matches these records. No second copy was made.");
            return;
          }
          if (!s.dW.trim()) {
            bad("d", "dw", "Say what you checked. It is kept with the draft.", "dw1563");
            return;
          }
          const k = s.dr.length + 1;
          rec(
            "created draft " + k + " (simulated). Checked: " + s.dW.trim(),
            { dr: [...s.dr, mk(s, k, s.dW.trim())], dO: k, dM: "Draft " + k + " created in this demo. Nothing was saved, sent or shared." },
            "dm1563",
          );
        },
        dM: s.dM,
        hasD: !!s.dr.length,
        drafts: s.dr
          .slice()
          .reverse()
          .map((d) =>
            Object.assign(ex(d.n, s.dO, "dr" + d.n + "1563"), {
              t: "Draft " + d.n + " (simulated)",
              u: "M. Haddad, 15 Dec 2026. Checked: " + d.w.replace(/[.\s]+$/, "") + "." + (d.end ? " Out of date because " + d.end : ""),
              s: d.end ? "Out of date" : "Matches the records",
              col: !d.end ? "var(--prit)" : "var(--wa)",
              tog: () => set({ dO: s.dO === d.n ? 0 : d.n }),
              d: d.d,
            }),
          ),
        shW: n
          ? "Blocked: " +
            n +
            " of 4 checks " +
            (n === 1 ? "is" : "are") +
            " open. Even when they clear, sharing outside GeFi is not part of the pilot."
          : "Still unavailable. The checks are clear, but sharing outside GeFi is not part of the pilot.",
        oT: e.un
          ? "Not known, so founder and trust are withheld."
          : (s.ord === "split" ? "Split first" : "Transfer first") +
            ": founder " +
            n0(e.h.holdings.founder) +
            ", trust " +
            n0(e.h.holdings.trust) +
            ".",
        e1: s.rn_ ? "EV-902" : "EV-101",
        e2: s.rn_ ? "EV-201" : "EV-102",
        hold_: CM.map((k) => ({ n: NM[k], a: n0(e.op[0][k]), b: n0(e.op[1][k]), c: k in e.h.holdings ? n0(e.h.holdings[k]) : W })),
        hTot: n0(CM.reduce((a, k) => a + e.op[0][k], 0)),
        rn_: s.rn_,
        rnT: s.rn_ ? "Put the event names back" : "Test: rename both events",
        rnP: tf(s.rn_),
        rnF: flip("rn_"),
        oa: s.oa,
        ob: s.ob,
        os: s.os,
        setOa: ed("o", "oa"),
        setOb: ed("o", "ob"),
        setOs: ed("o", "os"),
        oM: s.oM,
        oGo: () => {
          if (deny("o", 1)) return;
          const a = s.oa,
            b = s.ob,
            t = s.os;
          if (a && a === b) {
            bad("o", "ob", "Two events cannot share a position. Make one first and the other second.", "ob1563");
            return;
          }
          if (!a !== !b) {
            bad("o", a ? "ob" : "oa", "Choose first or second here too, or set both to Not known.", a ? "ob1563" : "oa1563");
            return;
          }
          if (!a) {
            if (e.un) same("o", "The order is already recorded as not known. Nothing changed.");
            else
              rec(
                "set the event order back to not known.",
                { ord: "unknown", src: "", os: "", oM: "The order is not known again. Founder and trust are withheld." },
                "om1563",
                "oM",
              );
            return;
          }
          const o = a === "1" ? "split" : "transfer";
          if (!t) {
            bad("o", "os", "Choose the document that states the order.", "os1563");
            return;
          }
          if (DOCS[t] !== o) {
            bad("o", "os", t + " says the " + DOCS[t] + " came first. Choose that order, or the document that supports yours.", "os1563");
            return;
          }
          if (o === s.ord && t === s.src) {
            same("o", "This order is already recorded. Nothing changed.");
            return;
          }
          rec(
            "recorded " + (o === "split" ? "split" : "transfer") + " first, from " + t + ".",
            {
              ord: o,
              src: t,
              os: t,
              oM:
                (o === "split" ? "Split" : "Transfer") + " first is recorded, from " + t + ". Founder and trust amounts can now be stated.",
            },
            "om1563",
            "oM",
          );
        },
        cE: n0(e.cv.ent),
        cD: dt(CONV),
        cT:
          e.cv.left === 0
            ? "All " + n0(e.cv.ent) + " shares are issued. The conversion right is used up."
            : e.cv.issued
              ? shv(e.cv.issued) + " issued and " + nv(e.cv.left) + " left."
              : n0(e.cv.ent) + " shares, and none is issued yet. CR-1 was refused and used nothing.",
        reqs: s.rq.map((r, i) => ({
          n: r.id,
          a: only(r) ? n0(r.a + r.b) + only(r) : n0(r.a) + " + " + n0(r.b) + " = " + n0(r.a + r.b),
          s: e.cv.log[i].status === "accepted" ? "Accepted" : "Refused, too many",
          l: n0(e.cv.log[i].left),
        })),
        cN: s.cN,
        cA: s.cA,
        cB: s.cB,
        setCN: ed("c", "cN"),
        setCA: ed("c", "cA"),
        setCB: ed("c", "cB"),
        cM: s.cM,
        cGo: () => {
          if (deny("c", 1)) return;
          const id = s.cN.trim().toUpperCase(),
            a = s.cA.trim() ? whole(s.cA) : null,
            b = s.cB.trim() ? whole(s.cB) : null;
          if (!id) {
            bad("c", "cn", "Give the request a name, such as CR-2.", "cn1563");
            return;
          }
          if (a === null && s.cA.trim()) {
            bad("c", "ca", "Enter whole shares, such as 5,000.", "ca1563");
            return;
          }
          if (b === null && s.cB.trim()) {
            bad("c", "cb", "Enter whole shares, such as 5,000.", "cb1563");
            return;
          }
          if (a === null && b === null) {
            bad("c", "ca", "Enter shares for at least one vehicle.", "ca1563");
            return;
          }
          if (a === 0 || b === 0) {
            bad(
              "c",
              a === 0 ? "ca" : "cb",
              "Each vehicle needs at least one share. Leave the box empty if this vehicle is not in the request.",
              a === 0 ? "ca1563" : "cb1563",
            );
            return;
          }
          const i = s.rq.findIndex((r) => r.id === id);
          if (i >= 0) {
            const r = s.rq[i];
            if (r.a === a && r.b === b)
              same(
                "c",
                "Same request, same answer. " +
                  id +
                  " was " +
                  (e.cv.log[i].status === "accepted" ? "accepted" : "refused") +
                  " once. " +
                  shv(e.cv.issued) +
                  " issued in total.",
              );
            else bad("c", "cn", id + " was already sent with different shares. Use a new name.", "cn1563");
            return;
          }
          const rq = [...s.rq, { id, a, b }],
            z = convert(
              1e7,
              1000,
              "cash_in_lieu",
              rq.map((r) => ({ id: r.id, shares: part(r) })),
            ),
            ok = z.issued > e.cv.issued;
          rec(
            "sent " + id + " for " + sh(a + b) + only({ a, b }) + ". " + (ok ? "Accepted, effective " + dt(CONV) + "." : "Refused."),
            {
              rq,
              cM: ok
                ? id + " is accepted. " + shv(z.issued) + " issued and " + nv(z.left) + " left."
                : id +
                  " is refused whole. It asks for " +
                  sh(a + b) +
                  " and " +
                  (e.cv.left ? "only " + nv(e.cv.left) + " left" : "none are left") +
                  ". No shares were used." +
                  (e.cv.left ? " A new request for " + (e.cv.left === 1 ? "1 share" : "up to " + sh(e.cv.left)) + " still fits." : ""),
            },
            "cm1563",
            "cM",
          );
        },
        pt_: s.pt,
        ptP: tf(s.pt),
        ptF: flip("pt"),
        pp: s.pp,
        setPp: (v) => set({ pp: v.target.value }),
        pi: s.pi,
        setPi: (v) => set({ pi: v.target.value }),
        ptT:
          s.pp === "not_agreed"
            ? "USD " + c2(P2.unresolved) + " is unresolved. It is not zero owed: no rule says what happens to it."
            : P2.left
              ? "Nothing is owed yet. USD " + c2(700) + " falls due once, with the last whole share."
              : "USD " + c2(P2.cashInLieu) + " is owed in cash, once.",
        yT: s.np
          ? "There is no payout to work out yet."
          : "Yes. All three payouts match their proceeds to the cent, one by one and in total." +
            (cs ? "" : " This assumes NOTE-07 converts in full, which is still open."),
        sdP: cs ? "seed preferred" : "the fund’s note claim",
        sdH: cs ? "Seed preferred" : "Note claim",
        tiers: s.np
          ? []
          : I.map((r, i) => ({
              n: ["1, received 15 Oct 2026", "2, planned 15 Jan 2027", "3, planned 15 Apr 2027"][i],
              p: c2(r.p),
              a: c2(r.chg.seed),
              b: c2(CM.reduce((a, k) => a + r.chg[k], 0)),
              t: c2(Object.values(r.chg).reduce((a, v) => a + v, 0)),
              d: c2(Object.values(r.chg).reduce((a, v) => a + v, 0) - r.p),
            })).concat(
              [I[2]].map((r) => {
                const c = CM.reduce((a, k) => a + r.c[k].paid, 0);
                return {
                  n: "All three",
                  p: c2(r.t),
                  a: c2(r.c.seed.paid),
                  b: c2(c),
                  t: c2(c + r.c.seed.paid),
                  d: c2(c + r.c.seed.paid - r.t),
                };
              }),
            ),
        ro_: s.ro && !s.np,
        roP: tf(s.ro),
        roF: flip("ro"),
        fl_: s.fl && !s.np,
        flP: tf(s.fl),
        flF: flip("fl"),
        ...Object.fromEntries(["qo", "qc", "qv", "qr", "pt", "ro", "fl", "fe", "mx"].map((k) => [k + "R", s[k] ? "180deg" : "0deg"])),
        ...Object.fromEntries(
          ["qo", "qc", "qv", "qr"].flatMap((k) => [
            [k + "_", s[k]],
            [k + "P", tf(s[k])],
            [k + "F", flip(k)],
          ]),
        ),
        fe_: s.fe,
        feP: tf(s.fe),
        feF: flip("fe"),
        roS: [
          ["1", "After payout 2"],
          ["2", "After payout 3"],
        ].map(([a, t]) => ch(s.roI === a, t, () => set({ roI: a }))),
        rnd: s.np
          ? []
          : CM.map((k) => {
              const c = I[ri].c[k],
                w = e.cum(k, ri) === null;
              return {
                n: NM[k],
                a: w ? W : usd((c.paid - c.adj / c.den) / 100, 5),
                b: w ? W : c2(c.paid),
                c: w ? W : (c.adj > 0 ? "+" : "") + usd(c.adj / c.den, 3),
              };
            }).concat([
              {
                n: "Total",
                a: c2(CM.reduce((a, k) => a + I[ri].c[k].paid, 0)),
                b: c2(CM.reduce((a, k) => a + I[ri].c[k].paid, 0)),
                c: usd(CM.reduce((a, k) => a + I[ri].c[k].adj, 0) / 21400, 3),
              },
            ]),
        roN:
          "Everyone gets their whole cents. Spare cents go to the largest fractions, and ties go by name. Nothing is left over." +
          (e.un ? " Founder and trust are withheld until the event order is recorded." : ""),
        flOk: !!FL,
        fall: FL ? CM.map((k) => ({ n: NM[k], a: c2(FL[2].c[k].paid), b: c2(FL[3].c[k].paid), c: sg(FL[3].chg[k]) })) : [],
        flT: !FL
          ? "Not shown until the event order is recorded, because it depends on founder and trust shares."
          : down.length
            ? "Held for a reviewer. The agreed rounding makes " +
              down.map((k) => NM[k].toLowerCase() + "\u2019s change " + c2(FL[3].chg[k])).join(", ") +
              ", and no rule says how to pay that. The changes still add up to " +
              c2(FL[3].p) +
              "."
            : "No holder\u2019s total falls in this order. The changes add up to " + c2(FL[3].p) + ".",
        fees: (s.np ? [] : [{ n: "PO-1, FND-02", a: c2(2e6), b: c2(0), c: c2(0), d: c2(2e6), e: c2(0) }]).concat([
          { n: "Sold holding, FND-01", a: c2(1.1e7), b: c2(1e5), c: c2(1.8e5), d: c2(1.072e7), e: c2(1.1e7 - 1e5 - 1.8e5 - 1.072e7) },
        ]),
        fN: s.fN,
        setFN: (v) => set({ fN: v.target.value }),
        feT:
          fn === null
            ? "Not checked."
            : fd === 0
              ? "It adds up: " + c2(1.1e7) + " = " + c2(1e5) + " + " + c2(1.8e5) + " + " + c2(fn) + "."
              : "Refused. The parts differ from " + c2(1.1e7) + " by " + c2(fd) + ".",
        err: Object.assign({}, E, { fn: fn === null || fn < 0 ? "Enter dollars and cents, zero or more, such as 107,200.00." : "" }),
        vT: e.old
          ? "The mark is too old to use, so the value and the multiple are withheld."
          : e.bad
            ? "Blocked. " + over(s)
            : mult && s.np
              ? "Nothing is paid out yet. The value left is " + c2(Q.expected) + ", which is " + xx(Q.tvpi) + " of paid in."
              : mult
                ? c2(1e7) +
                  (" less " + c2(2e6) + " paid out") +
                  (s.rx ? ", and " + sg(s.rx) + " of evidenced change," : "") +
                  " leaves " +
                  c2(Q.expected) +
                  ". Counting the cash received, total value is " +
                  xx(Q.tvpi) +
                  " of paid in."
                : "Blocked. " +
                  c2(s.val) +
                  " is reported, but " +
                  c2(Q.expected) +
                  " is expected. USD " +
                  c2(Q.unexplained) +
                  " is unexplained.",
        vP: e.old
          ? "It is " +
            e.age +
            " days old" +
            AT +
            " and the limit is " +
            s.lim +
            " days. A newer mark is needed; GeFi does not look for one."
          : mult
            ? s.np
              ? s.rx
                ? "This is the mark plus an evidenced change of " + sg(s.rx) + "."
                : "It is still the mark of 30 Sep 2026."
              : xx(e.dist / 1e7) +
                " paid out + " +
                xx(Q.expected / 1e7) +
                " left = " +
                xx(Q.tvpi) +
                ". A payout moves value into cash. It does not create a gain."
            : e.bad
              ? "Both cannot be right, so the value and the multiple are withheld until R. Lindqvist corrects the change."
              : e.dist && Q.unexplained === e.dist
                ? c2(e.dist) +
                  " paid out + " +
                  c2(s.val) +
                  " still reported would give " +
                  xx(Q.raw) +
                  ", so the multiple is withheld. The mark is " +
                  e.age +
                  " days old" +
                  AT +
                  " and passes the " +
                  s.lim +
                  "-day limit, but it was made before the payout."
                : "Reported is USD " +
                  c2(Math.abs(Q.unexplained)) +
                  (Q.unexplained < 0 ? " below" : " above") +
                  " expected and nothing on record explains it, so the multiple is withheld.",
        vCov: e.cov,
        steps: [
          ["Mark", c2(1e7), dt(MARK)],
          ...[
            ...(s.np ? [] : [[PAID, "Payout PO-1", c2(-2e6), dt(PAID)]]),
            ...(s.rx ? [[s.rd, "Change in value", sg(s.rx), dt(s.rd) + ", evidence " + s.re]] : []),
          ]
            .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
            .map((x) => x.slice(1)),
          ["Expected value left", e.bad ? W : c2(Q.expected), "Calculated"],
          ["Reported value", c2(s.val), "Entered"],
          ["Unexplained", e.bad ? W : c2(Q.unexplained), "Must be 0.00"],
        ].map(([a, b, c]) => ({ n: a, a: b, c })),
        bars: [
          ["Mark, 30 Sep 2026", 1e7, "var(--control-border)"],
          ...(e.bad ? [] : [["Expected after payouts", Q.expected, "var(--prit)"]]),
          ["Reported value", s.val, mult ? "var(--prit)" : "var(--wa)"],
        ].map(([a, v, c]) => ({ n: a, v: c2(v), c, w: Math.max(0, (v / Math.max(1e7, s.val, Q.expected || 0)) * 100).toFixed(1) + "%" })),
        barAlt:
          "Mark " +
          c2(1e7) +
          ". " +
          (e.old
            ? "Expected value withheld, because the mark is too old. "
            : e.bad
              ? "Expected value withheld, because the " + (late(s) ? "change" : "payout") + " is larger than the value left. "
              : "Expected after payouts " + c2(Q.expected) + ". ") +
          "Reported value " +
          c2(s.val) +
          ", in USD.",
        vC:
          "Cash so far is " +
          c2(e.dist - 1e7) +
          ": " +
          c2(1e7) +
          " paid in" +
          (s.np ? " and nothing received." : " and " + c2(e.dist) + " received.") +
          " Value left is not cash until it is sold.",
        vR: s.vR,
        vX: s.vX,
        vE: s.vE,
        setVR: ed("v", "vR"),
        setVX: ed("v", "vX"),
        setVE: ed("v", "vE"),
        vD: s.vD,
        setVD: ed("v", "vD"),
        vM: s.vM,
        vGo: () => {
          if (deny("v", 1)) return;
          const a = cents(s.vR),
            x = s.vX.trim() === "" ? 0 : cents(s.vX),
            t = s.vE.trim(),
            d = s.vD;
          if (a === null || a < 0) {
            bad("v", "vr", "Enter dollars and cents, zero or more, such as 80,000.00.", "vr1563");
            return;
          }
          if (x === null || (s.vX.trim() && !x)) {
            bad("v", "vx", "Enter an amount other than zero, such as \u22125,000.00, or leave it empty.", "vx1563");
            return;
          }
          if (!x && (t || d)) {
            bad("v", "vx", "Enter the change in value, or clear its date and evidence.", "vx1563");
            return;
          }
          if (x && !/^\d{4}-\d\d-\d\d$/.test(d)) {
            bad("v", "vd", "Enter the date of the change.", "vd1563");
            return;
          }
          if (x && d <= MARK) {
            bad("v", "vd", "The mark of " + dt(MARK) + " may already include this change. Enter a later date.", "vd1563");
            return;
          }
          if (x && d > ASOF) {
            bad("v", "vd", "This review stops at " + dt(ASOF) + ". Enter that date or an earlier one.", "vd1563");
            return;
          }
          if (x && !t) {
            bad("v", "ve", "Name the evidence. A change in value without it is refused.", "ve1563");
            return;
          }
          if (1e7 - e.dist + x < 0) {
            bad("v", "vx", "The value left cannot fall below zero. The largest fall is " + c2(1e7 - e.dist) + ".", "vx1563");
            return;
          }
          if (a === s.val && x === s.rx && t === s.re && d === s.rd) {
            same("v", "This value is already recorded. Nothing changed.");
            return;
          }
          const z = ev(Object.assign({}, s, { val: a, rx: x, re: t, rd: d }));
          rec(
            "recorded a value of USD " + c2(a) + (x ? ", with a change of " + sg(x) + " on " + dt(d) + ", evidence " + t : "") + ".",
            {
              val: a,
              rx: x,
              re: t,
              rd: d,
              vD: d,
              vR: c2(a),
              vX: x ? c2(x) : "",
              vE: t,
              vM: z.old
                ? "Recorded, but the mark is still too old to use."
                : z.V.status === "explained"
                  ? "Recorded. The value is explained: " +
                    xx(z.V.tvpi) +
                    "." +
                    (x ? " GeFi checks that evidence is named, not that it is sound." : "")
                  : "Recorded, but USD " + c2(z.V.unexplained) + " is unexplained, so the multiple stays withheld.",
            },
            "vm1563",
            "vM",
          );
        },
        fT: both
          ? "Not in cash. The rate rises from " +
            pct(e.A.rate) +
            " to " +
            pct(e.B.rate) +
            ", but the cash gain is " +
            c2(e.A.gain - e.B.gain) +
            " lower."
          : "In cash, no: the gain is " + c2(e.A.gain - e.B.gain) + " lower. The rates cannot be compared yet.",
        fac: [
          ["Cash gain", c2(e.A.gain), c2(e.B.gain), c2(e.B.gain - e.A.gain)],
          ["Paid in", c2(1e7) + " on 1 Jan 2025", c2(1.02e7) + " on 20 Oct 2025", sg(2e5)],
          ["Received 1 Jan 2026", ...[FA, FB].map((f) => c2(f[1][1]) + " after " + days(f[0][0], f[1][0]) + " days"), c2(0)],
          ["Received \u00f7 paid in", xx(1.1), xx(110 / 102), usd(Number((110 / 102).toFixed(2)) - 1.1, 2) + "\u00d7"],
          [
            "Left over at the exported rate",
            ...[
              [s.x0, e.A],
              [s.x1, e.B],
            ].map(([x, q]) => (x === "" ? "No rate exported" : "at " + x + ": " + left(q))),
            "0.01 allowed",
          ],
          ["Annual rate of return (IRR)", shown(e.A), shown(e.B), both ? "Comparable" : "Not comparable"],
        ].map(([a, b, c, d]) => ({ n: a, a: b, b: c, c: d })),
        fNo:
          (both ? "" : e.cks[3].w + " It is never shown as zero. ") +
          "At a correct rate, all cash discounted to the first date cancels out.",
        r0: s.r0,
        r1: s.r1,
        setR0: ed("r", "r0"),
        setR1: ed("r", "r1"),
        rM: s.rM,
        rFill: () => {
          if (deny("r", 1)) return;
          set({ r1: FULL, rM: "", err: {} });
          foc("r11563");
        },
        rGo: () => {
          if (deny("r", 1)) return;
          const c = [s.r0, s.r1].map((t) => t.trim().replace("\u2212", "-")),
            b = c.findIndex((t) => t !== "" && (!/^-?\d{0,3}(\.\d{1,20})?$/.test(t) || !/\d/.test(t) || Number(t) <= -1));
          if (b >= 0) {
            bad("r", "r" + b, "Enter a decimal above \u22121, such as 0.10 for 10%, or leave it empty.", "r" + b + "1563");
            return;
          }
          if (c[0] === s.x0 && c[1] === s.x1) {
            same("r", "These rates are already recorded. Nothing changed.");
            return;
          }
          const z = ev(Object.assign({}, s, { x0: c[0], x1: c[1] }));
          rec(
            "recorded rates " + (c[0] || "missing") + " and " + (c[1] || "missing") + ".",
            {
              x0: c[0],
              x1: c[1],
              r0: c[0],
              r1: c[1],
              rM: z.cks[3].ok
                ? "Recorded. Both rates pass and can be compared."
                : "Recorded. " + z.cks[3].w.replace(/ R\. Lindqvist.*$/, ""),
            },
            "rm1563",
            "rM",
          );
        },
        mx_: s.mx,
        mxP: tf(s.mx),
        mxF: flip("mx"),
        mix: [
          {
            n: "+100.00, then \u2212230.00, then +132.00, a year apart",
            a: fits.map((r) => usd(r * 100) + "%").join(" and ") + " both fit",
            b: "None",
          },
          { n: "Money paid in, nothing received", a: "No rate fits", b: rateCheck([FA[0]], "0.1").rate === null ? "None" : "" },
        ],
        who: s.who,
        setWho: (v) => set(Object.assign({}, frm(s), { who: v.target.value, fN: START().fN })),
        np: s.np,
        setNp: (v) =>
          cond("np", v.target.value, v.target.value ? "The payouts were taken off the record." : "The payouts are on the record again."),
        lim: s.lim,
        setLim: (v) => cond("lim", v.target.value, "The mark limit changed from " + s.lim + " to " + v.target.value + " days."),
        sM: s.sM,
        back: {
          next: this.back(
            Object.assign({}, DONE, frm(DONE), {
              dr: [mk(DONE, 1, "All four checks against their sources")],
              dO: 1,
              dM: "Draft 1 created in this demo. Nothing was saved, sent or shared.",
            }),
            "dm1563",
          ),
          emp: this.back({ np: "y" }, "hd1563"),
          den: this.back({ who: "JP" }, "hd1563"),
          stale: this.back({ lim: "60" }, "v1563"),
          rec: this.back(
            {
              who: "RL",
              qc: true,
              rq: DONE.rq,
              cM: "Same request, same answer. CR-2 was accepted once. 10,000 shares are issued in total.",
            },
            "cm1563",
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
