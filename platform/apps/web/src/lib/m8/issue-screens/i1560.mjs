// #1560 Project financing gap view with draft funding handoff: records, rules and page state.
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
// All money is whole cents (Number). Dates are 'YYYY-MM-DD' strings.
const DAY = 86400000,
  T = (d) => Date.parse(d + "T00:00:00Z"),
  days = (a, b) => Math.round((T(b) - T(a)) / DAY);
const addDays = (d, n) => new Date(T(d) + n * DAY).toISOString().slice(0, 10);
// 1. What a facility may lend. asOf = date of the evidence, settle = date the money would arrive.
function drawable(fs, asOf, settle) {
  if (settle < asOf) return { refused: "DRAW_SETTLEMENT_BEFORE_SNAPSHOT" };
  if (fs.length < 1 || fs.length > 20) return { refused: "FACILITY_LIMIT" };
  const pools = new Set(),
    certs = new Set(),
    rows = [];
  for (const f of fs) {
    const nominal = Math.max(0, f.commitment - f.outstanding);
    const used = f.redrawable ? f.outstanding : Math.max(f.outstanding, f.lifetimeDraws);
    const contract = Math.max(0, f.commitment - used),
      blockers = [];
    let cap = contract,
      base = null,
      room = null;
    if (asOf < f.effective || settle >= f.maturity) blockers.push("outside_draw_term");
    if (!f.conditions) blockers.push("draw_conditions_unconfirmed");
    const c = f.collateral;
    if (c) {
      if (pools.has(c.pool)) return { refused: "DUPLICATE_COLLATERAL_POOL", at: c.pool };
      pools.add(c.pool);
      if (certs.has(c.cert)) return { refused: "DUPLICATE_COLLATERAL_CERTIFICATE", at: c.cert };
      certs.add(c.cert);
      if (!(c.from <= asOf && settle < c.expires)) blockers.push("collateral_certificate_not_current");
      base = Math.max(0, Math.floor((c.eligible * c.advancePpm) / 1e6) - c.reserve);
      room = Math.max(0, base - f.outstanding);
      cap = Math.min(cap, room);
    }
    const can = blockers.length ? 0 : cap,
      short = Math.max(0, f.request - can);
    rows.push({
      id: f.id,
      nominal,
      contract,
      base,
      room,
      blockers,
      drawable: can,
      short,
      netIfSettles: f.request && !short ? f.request - f.fee : null,
    });
  }
  return { rows };
}
// 2. One period: fees, then interest, then principal. Ratio leaves fees out.
function period(p) {
  let cash = p.opening + p.cfads;
  const due = { fees: p.fees, interest: p.interest, principal: p.principal },
    paid = {};
  for (const k of ["fees", "interest", "principal"]) {
    paid[k] = Math.min(due[k], Math.max(0, cash));
    cash -= paid[k];
  }
  const service = due.interest + due.principal,
    unpaid = due.fees + service - paid.fees - paid.interest - paid.principal;
  const ratio = service ? p.cfads / service : null,
    breach = service > 0 && p.cfads * 1e6 < p.minPpm * service;
  const short = unpaid + Math.max(0, p.reserve - cash),
    held = breach || short > 0;
  const paidOut = held ? 0 : Math.min(p.maxOut, Math.max(0, cash - p.reserve));
  return {
    paid,
    service,
    unpaid,
    ratio,
    test: service ? (breach ? "breach" : "met") : "no_debt_service",
    short,
    held,
    paidOut,
    closing: cash - paidOut,
  };
}
// 3. Dated balances. events: {id,date,order,amount(+in,-out)}; order is unique within a day.
function ledger(events, opening, floor) {
  let b = opening,
    low = opening;
  const rows = [];
  if (opening < floor) rows.push({ id: null, date: null, short: floor - opening });
  const steps = [...events]
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.order - y.order))
    .map((e) => {
      b += e.amount;
      low = Math.min(low, b);
      if (b < floor) rows.push({ id: e.id, date: e.date, short: floor - b });
      return { ...e, balance: b };
    });
  return { steps, short: rows, first: rows[0] || null, peak: Math.max(0, ...rows.map((r) => r.short)), closing: b, low };
}
// 4. Least draw. d: {settle,order,fee,ratePpm,pays:[{date,order}]}. Interest = simple, actual days/360, running total rounded up.
function drawEvents(d, p) {
  if (!p) return [];
  const ev = [{ id: "draw", date: d.settle, order: d.order, amount: p }];
  if (d.fee) ev.push({ id: "draw fee", date: d.settle, order: d.order + 0.5, amount: -d.fee });
  let paid = 0;
  for (const s of d.pays) {
    const owed = Number((BigInt(p) * BigInt(d.ratePpm * days(d.settle, s.date)) + 359999999n) / 360000000n);
    if (owed > paid) ev.push({ id: "draw interest", date: s.date, order: s.order, amount: -(owed - paid) });
    paid = owed;
  }
  return ev;
}
function leastDraw(events, opening, floor, d) {
  const run = (p) => ledger([...events, ...drawEvents(d, p)], opening, floor),
    zero = run(0);
  if (!zero.short.length) return { least: 0, zero };
  const before = (s) => !s.date || s.date < d.settle || (s.date === d.settle && events.find((e) => e.id === s.id).order < d.order);
  if (zero.short.some(before)) return { least: null, reason: "deficit_before_draw_settles", zero };
  let lo = 0,
    hi = zero.peak;
  while (run(hi).short.length) {
    lo = hi;
    hi *= 2;
  }
  while (hi - lo > 1) {
    const m = Math.floor((lo + hi) / 2);
    if (run(m).short.length) lo = m;
    else hi = m;
  }
  return {
    least: hi,
    zero,
    at: run(hi),
    below: run(hi - 1),
    costs: -drawEvents(d, hi)
      .filter((e) => e.amount < 0)
      .reduce((s, e) => s + e.amount, 0),
  };
}

const NOW = "2026-12-15",
  D2 = (d) => Number(d.slice(8)) + " " + MO[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4),
  U = (c) => "USD " + c2(c),
  NC = "Not calculated",
  J = 100000;
const num = (t) => {
  t = t.trim();
  if (!/^(\d{1,8}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(t)) return null;
  const [a, b = ""] = t.replace(/,/g, "").split("."),
    c = Number(a) * 100 + Number((b + "00").slice(0, 2));
  return c <= 1e9 ? c : null;
};
const dn = (t) => (/^\d{1,3}$/.test(t.trim()) && Number(t) <= 366 ? Number(t) : null),
  PV = { dl: dn, xc: num, ci: num, col: num };
// what a prepared version rests on, as values and not as typed text
const SN = (q) => [q.cert, dn(q.dl), num(q.xc), num(q.ci), num(q.col), q.rv, q.cond, q.pl, q.opp].join("|");
const EV = 125 * J,
  CARD = { cert: "A", dl: "A", xc: "A", ci: "B", rv: "B", col: "C", cond: "C", pl: "C", opp: "D" };
const EA = "Enter an amount from 0 to 10,000,000.00, such as 125,000.00.";
const CT = {
  23: { cert: "CERT-23", from: "2026-12-01", expires: "2027-07-01", last: "2027-06-30" },
  22: { cert: "CERT-22", from: "2026-11-01", expires: "2026-12-01", last: "2026-11-30" },
};
const FAC = (o) => ({
  id: "FAC-03",
  effective: "2026-01-01",
  maturity: "2028-01-01",
  redrawable: true,
  commitment: 600 * J,
  outstanding: 400 * J,
  lifetimeDraws: 500 * J,
  conditions: o.cond ? "CND-03" : "",
  request: o.ask,
  fee: 25000,
  collateral: {
    pool: "COL-9",
    cert: CT[o.cert].cert,
    from: CT[o.cert].from,
    expires: CT[o.cert].expires,
    eligible: o.col,
    advancePpm: 700000,
    reserve: 60 * J,
  },
});
const TL = (left) => ({
  id: "TL-07",
  effective: "2026-01-01",
  maturity: "2027-03-31",
  redrawable: false,
  commitment: 400 * J,
  outstanding: left,
  lifetimeDraws: 400 * J,
  conditions: "CND-07",
  request: 0,
  fee: 0,
  collateral: null,
});
const F5 = () =>
  Object.assign(FAC({ cond: true, cert: "23", ask: 0, col: 800 * J }), {
    id: "FAC-05",
    collateral: Object.assign({}, FAC({ cond: true, cert: "23", ask: 0, col: 800 * J }).collateral, { cert: "CERT-24" }),
  });
const e_ = (id, date, order, amount) => ({ id, date, order, amount });
const SC = {
  mar: {
    t: "March payment",
    req: "2027-03-01",
    pay: "2027-03-31",
    ev: (ci) => [
      e_("Cash comes in", "2027-03-31", 2, ci),
      e_("Senior fees", "2027-03-31", 3, -35 * J),
      e_("Debt payment, TL-07", "2027-03-31", 4, -100 * J),
    ],
  },
  std: {
    t: "One open gap",
    req: "2027-04-01",
    pay: "2027-06-30",
    ev: () => [
      e_("April payment", "2027-04-30", 1.5, -60 * J),
      e_("Cash in May", "2027-05-31", 2, 10 * J),
      e_("May payment", "2027-05-31", 3, -10 * J),
      e_("Cash in June", "2027-06-30", 2, 5 * J),
      e_("June payment", "2027-06-30", 3, -5 * J),
    ],
  },
  dep: {
    t: "Growing gap",
    req: "2027-04-01",
    pay: "2027-06-30",
    ev: () => [
      e_("April payment", "2027-04-30", 2, -60 * J),
      e_("May payment", "2027-05-31", 2, -50 * J),
      e_("June payment", "2027-06-30", 2, -40 * J),
    ],
  },
};
const ME = ["2027-04-30", "2027-05-31", "2027-06-30"],
  atEnd = (l, d) => Math.max(0, -l.steps.filter((x) => x.date <= d).pop().balance);
const R4 = (a, b) => (Math.floor((a * 10000) / b) / 10000).toFixed(4).replace(/0{1,2}$/, "") + "x";
const NM = { RL: "R. Lindqvist", MH: "M. Haddad", AO: "A. Okafor", JP: "J. Park" },
  RO = { RL: "analyst", MH: "reviewer", AO: "treasurer and owner", JP: "read-only" };
const li = (a) => a.map((t) => ({ t })),
  yn = (b) => (b ? "on" : "off"),
  tf = (b) => (b ? "true" : "false");
const V1 = () => ({
  br: { v: 1, by: "RL", old: false, rv: "", sn: SN(START()) },
  hs: ["15 Dec 2026, R. Lindqvist: prepared version 1. It asks for 10,000.00 in cash, or 10,353.54 borrowed, by 31 Mar 2027."],
  bo: true,
});
const START = () => ({
  who: "RL",
  none: false,
  cert: "23",
  dl: "0",
  xc: "0.00",
  ci: "125,000.00",
  rv: false,
  od: false,
  st: false,
  cond: true,
  pl: false,
  col: "800,000.00",
  ask: "200,000.00",
  opp: true,
  oc: false,
  op: "",
  tl: "100",
  sch: "mar",
  how: "draw",
  lv: false,
  lw: "at",
  bo: false,
  br: null,
  hs: [],
  bm: "",
  nm: "",
  lk: null,
  lt: "",
  an: "",
  rvw: "",
  rsn: "",
  rE: {},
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
    const park = s.who === "JP",
      rfT = park && s.tab !== "primary",
      see = !park && !s.none,
      nm = NM[s.who];
    const ci = num(s.ci),
      xc = num(s.xc),
      ask = num(s.ask),
      co = num(s.col),
      dl = dn(s.dl);
    const gOk = ci !== null && xc !== null,
      dOk = dl !== null,
      arr = (k) => addDays(SC[k].req, dl || 0),
      rs = s.rv ? 5 * J : 0;
    const wG = "an amount marked on this page needs correcting",
      wF = s.pl
        ? "COL-9 is pledged to two loans"
        : !dOk
          ? "the number of days needs correcting"
          : co === null
            ? "the collateral value needs correcting"
            : "";
    const pd = (op, c) =>
      period({ opening: op, cfads: c, fees: 35 * J, interest: 0, principal: 100 * J, minPpm: 1250000, reserve: rs, maxOut: EV });
    // P counts the test cash. E is the draft brief: only cash with evidence, so nothing typed here can close the gap in it
    const P = gOk ? pd(xc, ci) : null,
      ec = ci === null ? 0 : Math.min(ci, EV),
      EP = pd(0, ec),
      tc = gOk ? xc + Math.max(0, ci - EV) : 0,
      tst = gOk && (xc > 0 || ci !== EV),
      tn = tst ? " (test)" : "",
      tr_ = ci !== null && ci !== EV ? " (test)" : "";
    // what FAC-03 can lend at the arrival date of a schedule, with every reason that stops it
    const lend = (k, br) => {
      const d = arr(k),
        f = drawable([FAC({ cond: s.cond, cert: s.cert, ask: ask || 0, col: co === null ? 0 : co }), TL(100 * J)], NOW, d).rows[0],
        why = [];
      if (f.blockers.includes("draw_conditions_unconfirmed"))
        why.push("The draw conditions CND-03 are not confirmed. Nothing can be drawn on FAC-03 until they are.");
      if (f.blockers.includes("collateral_certificate_not_current"))
        why.push(
          s.cert === "22"
            ? "CERT-22 was last valid on 30 Nov 2026. Nothing can be drawn on FAC-03 until a current certificate is supplied."
            : "CERT-23 is last valid on 30 Jun 2027, but the money would arrive on " + D2(d) + ". A certificate must cover that day too.",
        );
      if (f.blockers.includes("outside_draw_term")) why.push("FAC-03 falls due on 1 Jan 2028. It cannot lend on or after that day.");
      if (k === "mar" && br && d >= "2027-03-31")
        why.push("The ratio is already below its minimum on the day the money arrives. The proposed rule then stops the draw.");
      const can = why.length ? 0 : f.drawable;
      return { f, why, can, short: Math.max(0, (ask || 0) - can) };
    };
    const RB = ci !== null && EP.test === "breach",
      FM = lend("mar", RB),
      FE = FM,
      twice = s.pl && drawable([FAC({ cond: s.cond, cert: s.cert, ask: 0, col: co || 0 }), F5()], NOW, arr("mar")).refused,
      fOk = !wF && !twice;
    const DR = (k, how) =>
      how === "cash"
        ? { settle: arr(k), order: 1, fee: 0, ratePpm: 0, pays: [] }
        : { settle: arr(k), order: 1, fee: 25000, ratePpm: 120000, pays: arr(k) <= SC[k].pay ? [{ date: SC[k].pay, order: 5 }] : [] };
    const cost = (k, how, q) =>
      -drawEvents(DR(k, how), q)
        .filter((x) => x.amount < 0)
        .reduce((t, x) => t + x.amount, 0);
    // size the money for one schedule; every answer below reads from here
    const size = (k, how, op0, cin, q) => {
      if (k === "mar" && !gOk) return { no: wG };
      const mar = k === "mar",
        ev = SC[k].ev(cin),
        op = mar ? op0 : 0,
        base0 = ledger(ev, op, 0),
        br = mar && how === "draw" && q.test === "breach",
        w = [];
      if (!base0.peak) return { base0, ev, op, none: true, least: 0, w };
      if (!dOk) return { base0, ev, op, no: "the number of days needs correcting" };
      if (how === "draw" && s.pl) return { base0, ev, op, no: wF };
      const L = how === "draw" ? lend(k, br) : null,
        low = () => {
          if (br && !w.some((t) => /ratio/.test(t)))
            w.push("The ratio is already " + R4(cin, 100 * J) + ", below 1.25x, before any new interest.");
        },
        r = leastDraw(ev, op, 0, DR(k, how));
      if (L) w.push(...L.why);
      if (r.least === null) {
        w.push("The money arrives on " + D2(arr(k)) + ", after the payment on " + D2(base0.first.date) + ". No amount fixes that.");
        low();
        return { base0, ev, op, late: true, least: null, w };
      }
      const c = cost(k, how, r.least),
        o = { base0, ev, op, least: r.least, c, w, r };
      if (L) {
        if (co === null) return { base0, ev, op, no: wF };
        o.can = L.can;
        o.over = Math.max(0, r.least - L.can);
        if (o.over && !L.why.length)
          w.push("You would need " + c2(r.least) + ". FAC-03 can lend " + c2(L.can) + ". " + c2(o.over) + " is not covered.");
        if (mar) {
          const i = c - 25000;
          o.i = i;
          o.ratio = R4(cin, 100 * J + i);
          o.br = cin * 1000000 < 1250000 * (100 * J + i);
          low();
          if (o.br && !br)
            w.push((o.over ? "The" : "The gap would be covered, but the") + " interest lowers the ratio to " + o.ratio + ", below 1.25x.");
        }
      }
      return o;
    };
    const M = size("mar", "draw", xc, ci, P),
      E = size("mar", "draw", 0, ec, EP),
      gap = M.base0 ? M.base0.peak : null,
      eg = E.base0 ? E.base0.peak : null,
      Z = size(s.sch, s.how, xc, ci, P),
      by = "31 Mar 2027";
    // any change to what the brief rests on ends the prepared version and its review
    const canE = ["RL", "AO"].includes(s.who),
      b = s.br,
      off = !!(b && !b.old && b.sn !== SN(s)),
      old = !!b && (b.old || off);
    const ul = (s.log || []).map((x) => ({ t: x.t })),
      odL = ". The prepared draft is out of date.";
    const endP = (who, what, wy) =>
      b && !b.old
        ? {
            br: Object.assign({}, b, { old: true, wy: wy || what + " changed" }),
            hs: [
              ...s.hs,
              "15 Dec 2026, " +
                who +
                ": changed " +
                what +
                ". Version " +
                b.v +
                " is out of date" +
                (b.rv ? ", and the review by M. Haddad ended with it" : "") +
                ".",
            ],
            rvw: "",
            rsn: "",
          }
        : {};
    const lock = (k, what) => {
      const t =
          "Only R. Lindqvist or A. Okafor can change " +
          what +
          ". " +
          nm +
          " reviews the draft, so cannot change what it rests on. Nothing changed.",
        o = { lk: { c: CARD[k], t }, bm: "" };
      if (s.lk && s.lk.t === t) set(o);
      else act(nm + " was refused: " + t, o);
    };
    const chg = (k, v, what) => {
      if (s[k] === v) return;
      const dm = k === "none";
      if (!canE && !dm) {
        lock(k, what);
        return;
      }
      const x = Object.assign(
        { bm: "", nm: "", lk: null, rE: {}, [k]: v },
        off ? endP(nm, s.lt) : endP(dm ? "demo condition" : nm, what, dm ? "the loan terms were removed" : ""),
      );
      const t = (dm ? "Demo condition: " : nm + " ") + "changed " + what + (b && !b.old && !off ? odL : ".");
      act(t, Object.assign(x, { log: [...ul, { t }] }));
    };
    // typing: compare amounts, not text. The version ends for good when the field is left with a different amount.
    // The history and list lines appear while typing (p: may still be undone), so leaving the field never moves a button under a click
    const ty = (k, what) => (e) => {
        const v = e.target.value;
        if (!canE) {
          lock(k, what);
          return;
        }
        set(
          PV[k](v) === PV[k](s[k])
            ? { [k]: v, lk: null }
            : Object.assign(
                { [k]: v, bm: "", nm: "", lk: null, rE: {}, lt: what },
                b && !b.old
                  ? {
                      log: [
                        ...(s.log || []).filter((x) => !x.p),
                        ...(SN(Object.assign({}, s, { [k]: v })) !== b.sn ? [{ t: nm + " changed " + what + odL, p: true }] : []),
                      ],
                    }
                  : {},
              ),
        );
      },
      tk = (k, what) => () => chg(k, !s[k], what);
    const endTyped = () => {
      if (off) set(Object.assign({ log: ul }, endP(nm, s.lt)));
    };
    const badF = [
      [dOk, "Days until the money arrives"],
      [xc !== null, "Test cash added"],
      [ci !== null, "Cash that comes in"],
      [co !== null, "Collateral value"],
    ]
      .filter((x) => !x[0])
      .map((x) => x[1]);
    const ks = (t) => (see ? t : park ? "J. Park has no access to loan terms" : "no loan terms recorded"),
      kn = (t) => (see ? t : park ? "Not shown" : NC);
    const cashOnly = gap
      ? "Cash of " +
        c2(gap) +
        " by " +
        by +
        " would cover it" +
        (P.test === "met" ? " and leaves the ratio at " + R4(ci, 100 * J) + "." : ". It would not repair the ratio.")
      : "";
    const verd = !gOk
      ? NC + ", because " + wG + "."
      : M.none
        ? "No borrowing is needed in this test."
        : M.no
          ? NC + ", because " + M.no + "."
          : M.late
            ? "No. The money would arrive too late."
            : M.over && !M.can
              ? "No. FAC-03 can lend nothing. The gap needs " + U(M.least) + " if borrowed."
              : M.over
                ? "Only in part. FAC-03 cannot lend enough."
                : M.w.length
                  ? "Not without breaching the ratio."
                  : "Yes, if FAC-03 lends " +
                    U(M.least) +
                    " and the money arrives on " +
                    D2(arr("mar")) +
                    ". " +
                    (M.i === 0
                      ? "The ratio stays at " + M.ratio + "."
                      : "The interest lowers the ratio " +
                        (M.ratio === R4(ci, 100 * J)
                          ? "very slightly. It still reads " + M.ratio
                          : "from " + R4(ci, 100 * J) + " to " + M.ratio) +
                        ", which meets the 1.25x minimum.");
    const asks = eg ? c2(eg) + " in cash" + (E.least ? ", or " + c2(E.least) + " borrowed" : "") : "";
    const next = !gOk
      ? "Next step: correct the amount marked on this page."
      : M.none
        ? "Next step: get evidence that the test cash will arrive. Until then the draft brief still asks for " +
          c2(eg) +
          "." +
          (P.test === "breach"
            ? " Also settle the ratio breach under TRM-08. Added cash does not repair it."
            : P.short
              ? " Add a further " + c2(P.short) + " if the reserve must be full before owners are paid."
              : "")
        : s.pl
          ? "Next step: remove the second pledge of COL-9. " + cashOnly
          : M.no
            ? "Next step: correct the entry marked on this page."
            : M.late
              ? "Next step: find money that arrives by " +
                by +
                "." +
                (FM.why.length ? " FAC-03 also cannot lend until the other points above are settled. " : " ") +
                cashOnly
              : M.over && !M.can
                ? "Next step: settle " +
                  (M.w.length > 1 ? "the points above" : "the point above") +
                  " before relying on FAC-03. " +
                  cashOnly
                : M.over
                  ? "Next step: find the part FAC-03 cannot lend. " + cashOnly
                  : M.w.length
                    ? "Next step: choose between cash and borrowing. " + cashOnly
                    : "Next step: preview the draft brief, then ask M. Haddad to review it." +
                      (tc ? " The draft leaves the test cash out, so it asks for " + asks + "." : "");
    const left0 = gOk ? Math.max(0, ci + xc - 35 * J) : 0;
    const sumN = gOk
      ? period({ opening: 0, cfads: ci, fees: 35 * J, interest: 0, principal: 100 * J, minPpm: 1250000, reserve: 0, maxOut: 0 }).unpaid
      : 0;
    const rsN = Math.max(0, 135 * J + rs - (ci || 0)),
      cR = gOk
        ? [...new Set([sumN - 1, sumN, sumN + 1].concat(rs ? [rsN - 1, rsN, rsN + 1] : []))]
            .filter((x) => x >= 0)
            .sort((x, y) => x - y)
            .map((x) => {
              const q = pd(x, ci);
              return {
                a: c2(x),
                b: c2(q.unpaid),
                c: rs ? c2(q.short - q.unpaid) : "No reserve required",
                d: c2(q.paidOut),
                e: q.unpaid
                  ? c2(q.unpaid) + " is still unpaid, so distributions stay on hold"
                  : q.test === "breach"
                    ? "Paid, but the ratio is below 1.25x, so distributions stay on hold"
                    : q.short
                      ? "Paid, but the reserve is not full, so distributions stay on hold"
                      : q.paidOut === EV && q.closing > rs
                        ? "Paid. Owners can get the 125,000.00 limit, and " + c2(q.closing) + " stays in the account"
                        : q.paidOut
                          ? "Paid. The rest can go to owners"
                          : "Paid. Not on hold, but nothing is left to pay out",
              };
            })
        : [];
    const f = fOk ? FM.f : null,
      mxB = f ? Math.max(co, f.base, ask || 0, f.contract, 1) : 1,
      base70 = co === null ? 0 : Math.floor(co * 0.7 + 1e-6),
      adv = f ? Math.floor((co * 700000) / 1e6) : base70;
    const stp = f
      ? [
          ["Collateral value, COL-9", "Demo term", co],
          ["Counted at 70%", "Collateral x 70%", adv],
          ["Borrowing base", "Less the 60,000.00 reserve", f.base],
          ["Room under the base", "Less 400,000.00 already drawn", f.room],
          ["Unused limit", "600,000.00 less 400,000.00 drawn", f.contract],
          ["Can be drawn", FM.why.length ? "Stopped, for the reason above" : "The smaller of the last two", FM.can],
        ]
      : [];
    const TV = TL(Number(s.tl) * J),
      tr = s.pl ? null : drawable([TV], NOW, "2027-03-01").rows[0];
    const L1 = ledger(SC.std.ev(), 0, 0),
      L2 = ledger(SC.dep.ev(), 0, 0),
      L3 = ledger([...SC.dep.ev(), e_("x", "2027-04-01", 1, L1.peak)], 0, 0),
      gs = ME.map((d) => ({ m: D2(d).slice(0, -5), d, A: atEnd(L1, d), B: atEnd(L2, d) }));
    const at = (q) => {
        const l = ledger([...Z.ev, ...drawEvents(DR(s.sch, s.how), q)], Z.op, 0),
          c = cost(s.sch, s.how, q),
          i = c - 25000;
        return { l, c, ra: R4(ci || 0, 100 * J + i), b: (ci || 0) * 1000000 < 1250000 * (100 * J + i) };
      },
      zOn = !Z.no && !Z.none && !Z.late,
      A0 = zOn ? at(Z.least) : null,
      A1 = zOn ? at(Z.least - 1) : null,
      row3 = (a, fn) => ({ a, b: fn(A0, Z.least), c: fn(A1, Z.least - 1) });
    const lw = zOn ? s.lw : "no",
      LL = Z.base0 ? (lw === "no" ? Z.base0 : (lw === "at" ? A0 : A1).l) : null,
      NMV = {
        draw: s.how === "cash" ? "Cash added" : "Money borrowed on FAC-03",
        "draw fee": "Draw fee",
        "draw interest": "Interest on the new borrowing",
      };
    // everything not resolved in the brief: entries, pledge, lending reasons, lateness, ratio, reserve, then assumed amounts
    const id = (t) => t + (/^The money arrives/.test(t) ? "" : /ratio/.test(t) ? " (TRM-08)" : " (TRM-03)"),
      wE = E.w || FE.why;
    const wn = [
      ...(badF.length ? ["Some figures are not calculated until these entries are corrected: " + badF.join(", ") + "."] : []),
      ...(s.pl ? ["COL-9 is pledged to two loans, so borrowing is not calculated (TRM-03)."] : []),
      ...wE.map(id),
      ...(dOk && arr("mar") > "2027-03-31" && !E.late
        ? ["The money arrives on " + D2(arr("mar")) + ", after the payment on " + by + ". No amount fixes that."]
        : []),
      ...(E.over && FE.why.length ? ["The " + c2(E.least) + " needed is more than FAC-03 can lend now, which is 0.00 (TRM-03)."] : []),
      ...(ci !== null && EP.test === "breach" && !wE.some((t) => /ratio/.test(t))
        ? ["The ratio is " + R4(ec, 100 * J) + ", below 1.25x (TRM-08)."]
        : []),
      ...(rs && gOk ? ["The reserve is " + c2(EP.short - EP.unpaid) + " short. The amounts above do not include it (TRM-08)."] : []),
      ...(tc ? ["Cash of " + c2(tc) + " is assumed, not confirmed. No evidence supports it, so it is not counted."] : []),
      ...(ci !== null && ci < EV
        ? ["Cash that comes in is entered as " + c2(ci) + ". The evidence SRC-operating-cash-in says 125,000.00."]
        : []),
      ...(co !== null && co !== 800 * J
        ? ["The collateral value is entered as " + c2(co) + ". The demo terms say 800,000.00 (TRM-03)."]
        : []),
    ];
    const refuse = (t, id) => {
        act(nm + " was refused: " + t, { bm: t, rE: {} });
        foc(id || "bm1560");
      },
      bad = (k, t) => {
        set({ rE: { [k]: t }, bm: "" });
        foc(k + "1560");
      };
    const LK = (c) => (s.lk && s.lk.c === c ? s.lk.t : "");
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
        hdP: !rfT && !["denied", "loading"].includes(s.tab),
        naH: "Loan terms are not open to J. Park",
        naP: "No amount, ratio or limit is shown to J. Park, because each one reveals the loan terms. A. Okafor grants access. This rule is part of the demo, not the product.",
        see,
        park,
        noP: !park,
        noT: s.none && !park,
        canN: !park,
        whoN: nm + ", " + RO[s.who],
        lkA: LK("A"),
        lkB: LK("B"),
        lkC: LK("C"),
        lkD: LK("D"),
        endTyped,
        tn,
        k1: kn(!gOk ? NC : gap ? U(gap) : "Nothing in this test"),
        k1s: ks(!gOk ? wG : (gap ? "on " + by : "") + (tc ? (gap ? " in this test. " : "") + U(eg) + " without the test cash" : tn)),
        k2: kn(!gOk || M.no ? NC : M.none ? U(0) : M.late ? "No amount works" : U(M.least)),
        k2s: ks(
          !gOk
            ? wG
            : M.no
              ? M.no
              : M.none
                ? "no gap to fill in this test"
                : (M.late
                    ? "arrives " + D2(arr("mar")) + ", too late"
                    : "arriving " + D2(arr("mar")) + ", with " + c2(M.c) + " of costs (proposed sizing)") +
                  ". In cash: " +
                  c2(gap) +
                  " by 31 Mar" +
                  tn,
        ),
        k3: kn(!fOk ? NC : U(FM.can)),
        k3s: ks(
          !fOk
            ? wF
            : FM.why.length
              ? (s.cert === "22"
                  ? "the certificate has expired"
                  : !s.cond
                    ? "conditions are not confirmed"
                    : /certificate/.test(FM.why[0])
                      ? "the certificate ends too early"
                      : /due/.test(FM.why[0])
                        ? "the loan has ended by then"
                        : "the ratio is already failed") + (FM.why.length > 1 ? ", and more" : "")
              : "on FAC-03, if its conditions hold. TL-07: 0.00",
        ),
        k4: kn(ci === null ? NC : R4(ci, 100 * J)),
        k4s: ks(
          ci === null
            ? wG
            : (RB ? "below the 1.25x minimum" : "meets the 1.25x minimum") +
                (!P ? "" : P.unpaid ? ", yet " + c2(P.unpaid) + " is unpaid" : P.held ? ", owners’ payments on hold" : "") +
                tr_,
        ),
        hT: !gOk
          ? NC + ", because " + wG + "."
          : gap
            ? "No. " +
              U(gap) +
              " is unpaid on " +
              by +
              (tst ? " in this test." : ".") +
              (tc ? " Without the test cash it is " + U(eg) + "." : "")
            : "Only in this test. Every payment on " +
              by +
              " is covered, counting " +
              c2(tc) +
              " of test cash that has not been received. Without it, " +
              U(eg) +
              " is unpaid." +
              (P.test === "breach" ? " The ratio is " + R4(ci, 100 * J) + ", below 1.25x, so distributions stay on hold." : ""),
        hP: !gOk
          ? "Correct it to see the answer."
          : c2(ci) +
            " comes in" +
            (ci !== EV ? " (a test; the evidence says 125,000.00)" : "") +
            (xc ? ", and " + c2(xc) + " is added as a test" : "") +
            ". Senior fees of 35,000.00 are paid first. That leaves " +
            c2(left0) +
            " for a debt payment of 100,000.00.",
        vT: verd,
        hasV: !!(M.w && M.w.length),
        why: li(M.w || []),
        nx: next,
        srcM: [["Settled cash", "Cash", c2(0), "The account opens at zero (CASH-15DEC)"]]
          .concat(
            tc
              ? [
                  [
                    "Test cash, not received",
                    "Assumed in this test",
                    c2(tc),
                    "No evidence supports it, so the draft brief does not count it",
                  ],
                ]
              : [],
            [
              [
                "Line FAC-03",
                "Conditional borrowing",
                !fOk ? NC : FM.can ? "up to " + c2(FM.can) : c2(0),
                !fOk ? "Because " + wF : FM.why.length ? FM.why[0] : "Counts only once it is drawn and received",
              ],
              [
                "Term loan TL-07",
                "Conditional borrowing",
                s.pl ? NC : c2(0),
                s.pl ? "Because " + wF : "Repaid money cannot be borrowed again",
              ],
              ["Introduction OPP-0019", "Opportunity, not cash", c2(0), "150,000.00 is only indicative. It adds no cash"],
            ],
          )
          .map(([a, b, c, d]) => ({ a, b, c, d })),
        cert: s.cert,
        setCert: (e) => chg("cert", e.target.value, "the certificate"),
        dl: s.dl,
        setDl: ty("dl", "the arrival delay"),
        eDl: dOk ? "" : "Enter whole days from 0 to 366, such as 3.",
        xc: s.xc,
        setXc: ty("xc", "the test cash"),
        eXc: xc === null ? EA : "",
        goB: () => {
          set({ bo: true, bm: "" });
          foc("br1560");
        },
        gOk,
        ords: gOk
          ? [
              { a: "1. Senior fees", b: c2(35 * J), c: c2(P.paid.fees), d: c2(35 * J - P.paid.fees) },
              {
                a: "2. Debt payment on TL-07 (principal; no interest is due)",
                b: c2(100 * J),
                c: c2(P.paid.principal),
                d: c2(100 * J - P.paid.principal),
              },
              { a: "Total", b: c2(135 * J), c: c2(P.paid.fees + P.paid.principal), d: c2(P.unpaid) },
            ]
          : [],
        uT: !gOk ? NC : (P.unpaid ? U(P.unpaid) + " on " + by : "Nothing is unpaid") + tn,
        uP: !gOk
          ? "Because " + wG + "."
          : P.unpaid
            ? "The cash runs out before the last payment is met in full."
            : "Fees and debt are both paid in full.",
        rT: ci === null ? NC : R4(ci, 100 * J) + (RB ? ", breaches the 1.25x minimum" : ", meets the 1.25x minimum") + tr_,
        rP:
          ci === null
            ? "Because " + wG + "."
            : "Debt service coverage ratio (DSCR): cash that comes in, divided by the debt payment due. The terms (TRM-08) leave senior fees out, so the ratio cannot show that fees took cash first. Cash added by owners does not count either.",
        dT: !gOk
          ? NC
          : (P.held ? "On hold: 0.00" : P.paidOut ? "Up to " + c2(P.paidOut) + " can be paid out" : "Not on hold, but 0.00 is left") + tn,
        dP: !gOk
          ? "Because " + wG + "."
          : P.unpaid
            ? "Held on " +
              by +
              ". Later periods are not calculated until default terms are supplied, so no distribution is released in them."
            : P.test === "breach"
              ? "Held because the ratio is below its minimum."
              : P.short
                ? "Held because the reserve is " + c2(P.short) + " short."
                : "The terms limit distributions to 125,000.00" +
                  (P.closing > rs ? ", so " + c2(P.closing) + " stays in the account." : ".") +
                  " Later periods are not part of this demo.",
        ci: s.ci,
        setCi: ty("ci", "the cash that comes in"),
        eCi: ci === null ? EA : "",
        rv: s.rv,
        setRv: tk("rv", "the reserve rule"),
        ocO: s.oc,
        odO: s.od,
        odT: yn(s.od),
        odP: tf(s.od),
        odF: () => set({ od: !s.od }),
        stO: s.st,
        stT: yn(s.st),
        stP: tf(s.st),
        stF: () => set({ st: !s.st }),
        hasB: !!b,
        ocT: yn(s.oc),
        ocP: tf(s.oc),
        ocF: () => set({ oc: !s.oc }),
        cents: cR,
        fOk,
        hasC: fOk ? FM.why.length > 0 : s.pl,
        cwhy: li(
          fOk
            ? FM.why
            : s.pl
              ? [
                  "COL-9 is already pledged to FAC-03. The same collateral cannot back two loans, so nothing was calculated. Remove the second pledge to see the figures again.",
                ]
              : [],
        ),
        cT: !fOk
          ? s.pl
            ? "Refused. No figure is shown for any loan."
            : NC + ", because " + wF + "."
          : (FM.can ? "FAC-03 can lend up to " + U(FM.can) + "." : "FAC-03 can lend nothing.") +
            (ask === null
              ? " The shortfall is not calculated, because the amount requested needs correcting."
              : ask === 0
                ? " Nothing is requested."
                : FM.short
                  ? " The request for " + c2(ask) + " is " + c2(FM.short) + " short."
                  : " That covers the request for " + c2(ask) + "."),
        cP: !fOk
          ? ""
          : ask === null || ask === 0
            ? ""
            : FM.short
              ? "A request above the limit is not cut down to a smaller loan, so no net amount is shown."
              : "After the 250.00 fee, the request would bring " +
                c2(Math.max(0, ask - 25000)) +
                (ask < 25000 ? ". The fee is larger than the request" : "") +
                ".",
        bars: stp.map(([t, , v], i) => ({ t, v: c2(v), w: ((v * 100) / mxB).toFixed(2) + "%", c: i === 5 ? "var(--wa)" : "var(--prit)" })),
        steps: stp.map(([a, b, v]) => ({ a, b, c: c2(v) })),
        stepAlt: "Bar chart of the borrowing base in USD. " + stp.map(([t, , v]) => t + " " + c2(v)).join(". ") + ".",
        ask: s.ask,
        setAsk: (e) => set({ ask: e.target.value, bm: "" }),
        eAsk: ask === null ? EA : "",
        colv: s.col,
        setCol: ty("col", "the collateral value"),
        eCol: co === null ? EA : "",
        cond: s.cond,
        setCond: tk("cond", "the draw conditions"),
        pl: s.pl,
        setPl: tk("pl", "the second pledge"),
        loans: [
          Object.assign(ex("FAC", s.op, "lf1560"), {
            t: "FAC-03, receivables line",
            s: "Can be borrowed again after repayment. Falls due 1 Jan 2028",
            r: !fOk ? NC : c2(FM.can) + " available",
            k: "FAC",
            d: kv([
              ["Available to draw", !fOk ? NC + ", because " + wF : c2(FM.can)],
              ["Unused limit", c2(200 * J)],
              ["Limit", c2(600 * J)],
              ["Drawn now", c2(400 * J)],
              ["Drawn over its life", c2(500 * J)],
              ["Starts", "1 Jan 2026"],
              ["Falls due", "1 Jan 2028"],
              ["Conditions", s.cond ? "CND-03, confirmed (demo)" : "CND-03, not confirmed"],
              ["Collateral", "COL-9, under " + CT[s.cert].cert + ", valid " + D2(CT[s.cert].from) + " to " + D2(CT[s.cert].last)],
              ["Draw fee", c2(25000)],
              ["Interest", "12% a year, simple, on actual days over 360"],
              ["Terms", "TRM-03"],
            ]),
          }),
          Object.assign(ex("TL", s.op, "lt1560"), {
            t: "TL-07, term loan",
            s: "Cannot be borrowed again after repayment. Falls due 31 Mar 2027",
            r: s.pl ? NC : c2(tr.drawable) + " available",
            k: "TL",
            d: kv([
              ["Available to draw", s.pl ? NC + ", because " + wF : c2(tr.drawable)],
              ["Unused limit", c2(300 * J)],
              ["Limit", c2(400 * J)],
              ["Left to repay", c2(100 * J)],
              ["Drawn over its life", c2(400 * J)],
              ["Starts", "1 Jan 2026"],
              ["Falls due", "31 Mar 2027"],
              ["Conditions", "CND-07"],
              ["Collateral", "None"],
              ["Fees", "Senior fees of 35,000.00 are paid before this loan"],
              ["Terms", "TRM-08, which also define the ratio"],
            ]),
          }),
        ].map((v) => Object.assign(v, { col: "var(--prit)", tog: () => set({ op: s.op === v.k ? "" : v.k }) })),
        tls: [
          ["400", "Before any repayment"],
          ["200", "After 200,000.00 repaid"],
          ["100", "Now, after 300,000.00 repaid"],
        ].map(([k, t]) => ch(s.tl === k, t, () => set({ tl: k }))),
        tlT: s.pl
          ? NC + ", because " + wF + "."
          : "Unused limit " +
            c2(TV.commitment - TV.outstanding) +
            ". Available to draw " +
            c2(tr.drawable) +
            ". " +
            (TV.outstanding < TV.commitment ? "Repaying raised the first figure, not the second." : "The loan was drawn in full once."),
        gaps: gs.map((x) => ({
          m: x.m,
          a: usd(x.A / J),
          b: usd(x.B / J),
          ah: Math.round((x.A * 120) / L2.peak) + "px",
          bh: Math.round((x.B * 120) / L2.peak) + "px",
        })),
        gapT: gs.map((x) => ({ a: D2(x.d), b: c2(x.A), c: c2(x.B) })).concat([{ a: "Largest gap", b: c2(L1.peak), c: c2(L2.peak) }]),
        gapAlt:
          "Bar chart of the cash gap at each month end, below a zero line, in USD. " +
          gs.map((x) => D2(x.d) + ": one gap still open " + c2(x.A) + ", growing gap " + c2(x.B)).join(". ") +
          ".",
        gapP:
          "The first schedule has one gap of " +
          c2(L1.peak) +
          ", still open at three month ends. " +
          c2(L1.peak) +
          " of cash clears all three. It is not " +
          c2(L1.peak) +
          " three times. The same cash would leave the growing gap at " +
          c2(L3.peak) +
          " on 30 Jun 2027.",
        schs: Object.keys(SC).map((k) => ch(s.sch === k, SC[k].t, () => set({ sch: k }))),
        hows: [
          ["draw", "Borrowed on FAC-03"],
          ["cash", "Cash added, no cost"],
        ].map(([k, t]) => ch(s.how === k, t, () => set({ how: k }))),
        szP: !dOk
          ? ""
          : "The money is asked for on " +
            D2(SC[s.sch].req) +
            " and arrives " +
            (dl === 0 ? "the same day" : dl + (dl === 1 ? " day" : " days") + " later, on " + D2(arr(s.sch))) +
            "." +
            (s.how === "draw"
              ? s.sch === "mar"
                ? " Interest is counted to 31 Mar 2027 only."
                : " Interest is counted to 30 Jun 2027 only. No ratio is set for this test."
              : "") +
            (s.sch !== "mar" ? " Test cash entered above applies only to the March payment, so it is not counted here." : ""),
        szT:
          (s.sch !== "mar" ? "Test schedule, not the March payment: " : tst && gOk ? "With the test figures: " : "") +
          (Z.no
            ? NC + ", because " + Z.no + "."
            : Z.none
              ? "Nothing is needed. There is no gap in this schedule."
              : Z.late
                ? "No amount works."
                : U(Z.least) +
                  " is the smallest amount that covers every payment." +
                  (Z.w.length ? "" : s.how === "draw" ? " FAC-03 can lend it." : "")),
        szV: !!(Z.w && Z.w.length),
        szW: li(Z.w || []),
        szO: zOn,
        szR: zOn
          ? [row3("Amount, USD", (a, q) => c2(q))].concat(
              s.how === "draw"
                ? [row3("Fee and interest", (a) => c2(a.c)), row3("Beyond what FAC-03 can lend", (a, q) => c2(Math.max(0, q - Z.can)))]
                : [],
              [row3("Still unpaid", (a) => c2(a.l.peak) + (a.l.first ? ", first on " + D2(a.l.first.date) : ""))],
              s.how === "draw" && s.sch === "mar" ? [row3("Ratio after interest", (a) => a.ra + (a.b ? ", breach" : ", met"))] : [],
            )
          : [],
        lOk: !!LL,
        lvO: s.lv,
        lvT: yn(s.lv),
        lvP: tf(s.lv),
        lvF: () => set({ lv: !s.lv }),
        lws: [
          ["no", "Without new money"],
          ["at", "Smallest amount"],
          ["less", "One cent less"],
        ].map(([k, t]) => ch(s.lw === k, t, () => set({ lw: k }))),
        lvC: SC[s.sch].t + ", " + { no: "without new money", at: "with the smallest amount", less: "with one cent less" }[lw],
        led: LL
          ? (s.sch === "mar" && xc ? [{ a: "Opening", b: "Test cash added, not received", c: c2(xc), d: c2(xc) }] : []).concat(
              LL.steps.map((x) => ({ a: D2(x.date), b: NMV[x.id] || x.id, c: (x.amount > 0 ? "+" : "") + c2(x.amount), d: c2(x.balance) })),
            )
          : [],
        bT: !gOk
          ? NC + ", because " + wG + "."
          : U(eg) + " is needed by " + by + ", before the debt payment." + (tc ? " The test cash is not counted." : ""),
        bS: !b
          ? "No version is prepared yet. The preview follows the figures above."
          : old
            ? "Version " +
              b.v +
              " is out of date, because " +
              (off ? s.lt + " changed" : b.wy) +
              "." +
              (b.rv ? " The review ended with it." : "") +
              " Prepare the draft again."
            : "Version " +
              b.v +
              ", prepared by " +
              NM[b.by] +
              " on 15 Dec 2026. Draft, not sent. " +
              (b.rv === "ok"
                ? "M. Haddad: the figures agree. “" + b.rs + "”"
                : b.rv === "no"
                  ? "M. Haddad asked for changes: “" + b.rs + "”"
                  : "Not reviewed yet.") +
              (b.an && !old ? " Answer to the last review: “" + b.an + "”" : ""),
        anS: canE && !!b && b.rv === "no",
        an: s.an,
        setAn: (e) => set({ an: e.target.value, rE: {}, bm: "" }),
        rEan: s.rE.an || "",
        bo: s.bo,
        boT: yn(s.bo),
        boP: tf(s.bo),
        boF: () => set({ bo: !s.bo }),
        brf: kv(
          [
            ["State", "Draft, not sent, not saved"],
            ["Needed in cash", !gOk ? NC : c2(eg) + " by " + by],
            [
              "Needed if borrowed",
              !gOk || E.no
                ? NC
                : E.late
                  ? "No amount works: the money arrives " + D2(arr("mar")) + ", too late"
                  : c2(E.least) + " on FAC-03, arriving " + D2(arr("mar")) + ", including " + c2(E.c) + " of costs",
            ],
            ["Largest gap", gOk ? c2(eg) : NC],
            ["Settled cash", c2(0)],
          ].concat(tc ? [["Cash assumed in this test, not received", c2(tc) + ", not counted"]] : [], [
            ["Conditional borrowing", !fOk ? NC : FE.can ? "Up to " + c2(FE.can) + ", not received" : c2(0)],
            ["Opportunities", "0.00 settled" + (s.opp ? ". OPP-0019 is indicative only" : "")],
            [
              "Coverage",
              ci === null
                ? NC
                : R4(ec, 100 * J) + " against 1.25x" + (E.least ? "; " + E.ratio + " if borrowed" : "") + ". Not ready to rely on",
            ],
          ]),
        ),
        unr: li(wn.length ? wn : ["Nothing is unresolved in these figures. The gap stays open until money is received."]),
        asm: li([
          "Exact cents. Interest is simple, on actual days over 360, rounded up.",
          "The money arrives whole or not at all. Delay is in calendar days.",
          "Assumed, conditional, indicative and restricted money adds nothing.",
          "Terms for default, waiver or repair of a breach are not included.",
          "Interest after 31 Mar 2027 is outside these figures.",
        ]),
        evd:
          ["CASH-15DEC", CT[s.cert].cert]
            .concat(s.cond ? ["CND-03"] : [], s.opp ? ["NOTE-0019"] : [], [
              "TRM-03",
              "TRM-08",
              "SRC-operating-cash-in",
              "SRC-senior-fees",
              "SRC-TL-07-debt-service",
            ])
            .join(", ") + ". All fictional.",
        opp: s.opp,
        setOpp: tk("opp", "the list of opportunities"),
        prep: () => {
          if (!["RL", "AO"].includes(s.who)) {
            refuse(
              "Only R. Lindqvist or A. Okafor can prepare the draft. " + nm + " reviews it, so cannot also write it. Nothing changed.",
            );
            return;
          }
          if (badF.length) {
            refuse(
              "The draft cannot be prepared yet. Correct the marked " +
                (badF.length > 1 ? "entries" : "entry") +
                " first: " +
                badF.join(", ") +
                ". Nothing changed.",
            );
            return;
          }
          if (s.pl) {
            refuse(
              "The draft cannot be prepared while COL-9 is pledged to two loans. Remove the second pledge under How much FAC-03 can lend. Nothing changed.",
            );
            return;
          }
          const an = b && b.rv === "no" ? s.an.trim() : "";
          if (b && !old) {
            if (b.rv !== "no") {
              refuse("Version " + b.v + " already holds these figures. Nothing was added.");
              return;
            }
            if (!an) {
              bad(
                "an",
                "M. Haddad asked for changes, and the figures are the same. Say how the new version answers the review, or change an entry.",
              );
              return;
            }
          }
          const v = b ? b.v + 1 : 1;
          act("", {
            log: [...ul, { t: nm + " prepared version " + v + " of the draft (proposed, not saved)." }],
            br: { v, by: s.who, old: false, rv: "", an, sn: SN(s) },
            hs: [
              ...(off ? endP(nm, s.lt).hs : s.hs),
              "15 Dec 2026, " +
                nm +
                ": prepared version " +
                v +
                ". It asks for " +
                asks +
                ", by " +
                by +
                "." +
                (an ? " Answer to the review: “" + an + "”" : ""),
            ],
            an: "",
            rvw: "",
            rsn: "",
            lk: null,
            rE: {},
            bo: true,
            bm: "Version " + v + " is prepared on this page only. It is not saved or sent. M. Haddad reviews it next.",
          });
          foc("bm1560");
        },
        bm: s.bm,
        rvw: s.rvw,
        setRvw: (e) => set({ rvw: e.target.value, rE: {}, bm: "" }),
        rsn: s.rsn,
        setRsn: (e) => set({ rsn: e.target.value, rE: {}, bm: "" }),
        rErw: s.rE.rw || "",
        rErn: s.rE.rn || "",
        revGo: () => {
          if (s.who !== "MH") {
            refuse("Only M. Haddad can review the draft. " + nm + " is the " + RO[s.who] + ". Nothing changed.");
            return;
          }
          if (!b || old) {
            refuse("There is no current draft to review. R. Lindqvist or A. Okafor must prepare one first. Nothing changed.");
            return;
          }
          if (b.rv) {
            refuse("Version " + b.v + " is already reviewed. A new review needs a new version. Nothing changed.");
            return;
          }
          if (!s.rvw) {
            bad("rw", "Choose a review result.");
            return;
          }
          if (!s.rsn.trim()) {
            bad("rn", "Give a reason. It is kept with the review.");
            return;
          }
          const rt = s.rsn.trim();
          act("M. Haddad reviewed version " + b.v + ".", {
            br: Object.assign({}, b, { rv: s.rvw, rs: rt }),
            hs: [
              ...s.hs,
              "15 Dec 2026, M. Haddad: " + (s.rvw === "ok" ? "figures agree" : "changes needed") + " for version " + b.v + ". “" + rt + "”",
            ],
            rvw: "",
            rsn: "",
            rE: {},
            bm: "Review recorded for version " + b.v + ". It covers these figures only and approves no borrowing.",
          });
          foc("bm1560");
        },
        hasH: s.hs.length > 0,
        hist: li(off ? endP(nm, s.lt).hs : s.hs),
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who)
            set(
              Object.assign({ log: ul }, off ? endP(nm, s.lt) : {}, {
                who: e.target.value,
                bm: "",
                nm: "",
                lk: null,
                an: "",
                rvw: "",
                rsn: "",
                rE: {},
              }),
            );
        },
        none: s.none,
        setNone: tk("none", "whether loan terms exist"),
        nm: s.nm,
        addT: () => {
          if (!["RL", "AO"].includes(s.who)) {
            const t = "Only R. Lindqvist or A. Okafor can add loan terms. Nothing changed.";
            act(nm + " was refused: " + t, { nm: t });
            foc("nm1560");
            return;
          }
          act(nm + " added the demo loan terms.", { none: false, nm: "" });
          foc("out1560");
        },
        back: {
          next: this.back(V1(), "br1560"),
          empty: this.back({ none: true }, "nt1560"),
          denied: this.back({ who: "JP" }, "x1560"),
          stale: this.back({ cert: "22" }, "ver1560"),
          rec: this.back({ cert: "23" }, "can1560"),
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
