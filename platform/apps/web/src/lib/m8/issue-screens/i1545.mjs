// #1545 Paper portfolio reconciliation and rebalance proposal: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const PF = [
  ["VTI", 90, 292.8, 285.4, 270.1, "2026-07-01", 274.6, 279.9, 271.3],
  ["MSFT", 40, 430.1, 421.7, 402.5, "2026-07-01", 410.2, 415, 402.9],
  ["AAPL", 70, 231.4, 224.8, 212, "2026-09-01", 0, 0, 210.4],
  ["NVDA", 95, 141.2, 133.5, 118.3, "2026-09-01", 0, 0, 120.6],
  ["BND", 160, 73.1, 73.3, 74.4, "2026-07-01", 74.1, 73.8, 73.6],
  ["GOOGL", 60, 176.5, 174.2, 181.2, "2026-09-01", 0, 0, 176.9],
].map(([s, q, n, o, c, d, j, a, e]) => ({ s, q, n, o, c, d, j, a, e }));
const CASH = 12750,
  TOT = PF.reduce((a, h) => a + h.q * h.n, CASH),
  J = [["TXN-0001", "2026-07-01", "Paper money in", 60000]].concat(
    PF.filter((h) => h.d < "2026-08")
      .sort((a, b) => ["VTI", "BND", "MSFT"].indexOf(a.s) - ["VTI", "BND", "MSFT"].indexOf(b.s))
      .map((h, i) => ["TXN-000" + (i + 2), h.d, "Buy " + h.q + " " + h.s, -h.q * h.c, h.s, h.q]),
    [["TXN-0005", "2026-09-01", "Paper money in", 42000]],
    ["AAPL", "NVDA", "GOOGL"].map((k, i) => {
      const h = PF.find((x) => x.s === k);
      return ["TXN-000" + (i + 6), h.d, "Buy " + h.q + " " + h.s, -h.q * h.c, h.s, h.q];
    }),
    [["TXN-0009", "2026-10-15", "Income from BND", 13.5]],
  );
const GAP = J.find((t) => t[0] === "TXN-0009")[3],
  TG = { VTI: 25, MSFT: 15, AAPL: 15, NVDA: 10, BND: 20, GOOGL: 10 };
const val = (k, at) =>
    J.filter((t) => t[1] <= at).reduce((a, t) => a + t[3], 0) + PF.filter((h) => h.d <= at).reduce((a, h) => a + h.q * h[k], 0),
  VE = [val("j", "2026-07-31"), val("a", "2026-08-31"), val("e", "2026-09-30"), val("o", "2026-10-31"), TOT],
  RT = [VE[0] / 60000, VE[1] / VE[0], VE[2] / (VE[1] + 42000), VE[3] / VE[2], VE[4] / VE[3]].map((x) => x - 1),
  TWR = RT.reduce((a, x) => a * (1 + x), 1) - 1;
const DD = (() => {
  let v = 1,
    hi = 1,
    d = 0;
  RT.forEach((x) => {
    v *= 1 + x;
    hi = Math.max(hi, v);
    d = Math.min(d, v / hi - 1);
  });
  return d;
})();
const MWR = (() => {
  let a = 0,
    b = 0.1;
  for (let i = 0; i < 80; i++) {
    const m = (a + b) / 2;
    if (60000 * Math.pow(1 + m, 5) + 42000 * Math.pow(1 + m, 3) > TOT) b = m;
    else a = m;
  }
  return Math.pow(1 + a, 5) - 1;
})();
const fT = (k) => {
    const h = PF.find((x) => x.s === k);
    return h.n / h.o - 1;
  },
  BE = fT("VTI"),
  BI = fT("BND"),
  RB = 0.8 * BE + 0.2 * BI,
  O = VE[3],
  EQ = PF.filter((h) => h.s !== "BND"),
  eo = EQ.reduce((a, h) => a + h.q * h.o, 0),
  en = EQ.reduce((a, h) => a + h.q * h.n, 0),
  GR = [
    { t: "Shares", wp: eo / O, wb: 0.8, rp: en / eo - 1, rb: BE },
    { t: "Bonds and cash", wp: 1 - eo / O, wb: 0.2, rp: (TOT - en) / (O - eo) - 1, rb: BI },
  ].map((x) => Object.assign(x, { a: (x.wp - x.wb) * (x.rb - RB), s: x.wb * (x.rp - x.rb), i: (x.wp - x.wb) * (x.rp - x.rb) })),
  SA = (k) => GR.reduce((a, x) => a + x[k], 0),
  ACT = RT[4] - RB;
const HO = PF.map((h) => ({ t: h.s, v: ((h.q * h.o) / O) * (h.n / h.o - 1 - (h.s === "BND" ? BI : BE)) })).concat([
  { t: "Cash", v: (CASH / O) * (0 - BI) },
]);
const pp = (x, d) => (x >= 0 ? "+" : "\u2212") + Math.abs(x * 100).toFixed(d === undefined ? 2 : d),
  r2 = (x) => Math.round(x * 1e4) / 1e4,
  m4 = (n) => usd(n, 4),
  pc = (x) => (x * 100).toFixed(2) + "%",
  DN = { RL: "R. Lindqvist", MH: "M. Haddad" },
  MX = { MSFT: 10, NVDA: 40, VTI: 20, BND: 200, GOOGL: 20 };
const START = () => ({
  ms: "3",
  ck: "5,000",
  gg: false,
  who: "MH",
  rs: "",
  rsE: "",
  aM: "",
  ap: null,
  ver: 1,
  vd: "",
  sr: false,
  hs: [],
  rk: "full",
  rM: "",
  rr: null,
  lv: "e",
  bps: false,
  bm: true,
  nv: "ok",
  dt: "2026-11-30",
  lo: false,
  stp: 0,
  rq: "con",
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

    const ok = s.nv === "ok",
      rec = !s.lo,
      rdM = (x) => (/^\d{1,3}$/.test(x.trim()) && Number(x) <= 40 ? Number(x) : null),
      rdC = (x) => (/^\d{1,3}(,\d{3})*$|^\d{1,6}$/.test(x.trim()) ? Number(x.replace(/,/g, "")) : null),
      msN = rdM(s.ms),
      ckN = rdC(s.ck),
      bad = msN === null || ckN === null,
      gap = usd(GAP, 2),
      brk = "the cash does not match the records",
      Brk = "The cash does not match the records";
    const od = [
        ["MSFT", -(msN || 0)],
        ["NVDA", -18],
        ["VTI", 2],
        ["BND", 136],
      ]
        .concat(s.gg ? [["GOOGL", 1]] : [])
        .filter((x) => x[1]),
      pr = (k) => PF.find((h) => h.s === k).n;
    const run = (o) => {
      const b = o.filter((x) => x[1] > 0).reduce((a, [k, q]) => a + q * pr(k), 0),
        l = o.filter((x) => x[1] < 0).reduce((a, [k, q]) => a - q * pr(k), 0),
        f = (b + l) / 1000,
        w = {};
      PF.forEach((h) => {
        const q = (o.find((x) => x[0] === h.s) || [0, 0])[1];
        w[h.s] = ((h.q + q) * h.n) / (TOT - f);
      });
      return { b, l, f, g: (b + l) / TOT, c: CASH + l - b - f, w };
    };
    const X = run(od),
      big = (w) => ["MSFT", "AAPL", "NVDA", "GOOGL"].reduce((a, k) => (w[k] > w[a] ? k : a), "MSFT"),
      bg = big(X.w),
      ckL = [
        ["Largest single stock", "15.00%", bg + " " + pc(X.w[bg]), X.w[bg] <= 0.15],
        ["Bought and sold, share of value", "15.00%", pc(X.g), X.g <= 0.15],
        ["Cash left after fees", "USD " + (ckN === null ? "\u2014" : usd(ckN, 2)), "USD " + m4(X.c), ckN !== null && X.c >= ckN],
        ["Restricted holdings", "GOOGL: no orders", s.gg ? "Buys 1 GOOGL" : "No GOOGL order", !s.gg],
        [
          "Cash matches the records",
          "No difference",
          rec ? "No difference" : "USD " + gap + " unexplained",
          rec,
          "Matches",
          "Does not match",
        ],
        [
          "Liquidity: order size against daily cap",
          Object.keys(MX)
            .map((k) => k + " " + MX[k])
            .join(", ") + " shares a day",
          od.map(([k, q]) => k + " " + Math.abs(q) + (Math.abs(q) > MX[k] ? " (over " + MX[k] + ")" : "")).join(", "),
          od.every(([k, q]) => Math.abs(q) <= MX[k]),
        ],
      ];
    const pass = !bad && ckL.every((x) => x[3]),
      fl = ckL.filter((x) => !x[3]).map((x) => x[0]),
      fails = fl.join("; "),
      nf1 = fl.length > 1 ? fl.length + " checks" : "a check",
      keyOf = (t) => JSON.stringify([rdM(t.ms), rdC(t.ck), t.gg]),
      apd = s.ap && s.ap.ok,
      rjd = s.ap && !s.ap.ok;
    const at = () => {
      const n = 9 * 60 + 5 * (s.hs.length + 1);
      return (
        "1 Dec 2026, " +
        String(Math.floor(n / 60)).padStart(2, "0") +
        ":" +
        String(n % 60).padStart(2, "0") +
        " (demo time). Version " +
        s.ver
      );
    };
    // a decision ends for good when anything it relied on changes
    const chg = (k, t, o, why) => {
      const L = [...(s.log || [])],
        n = Object.assign({ aM: "", rM: "", rr: null, rsE: "" }, o);
      if (s.ap && (why !== "the orders changed" || keyOf(Object.assign({}, s, o)) !== keyOf(s))) {
        L.push({ t: "The " + (s.ap.ok ? "approval" : "rejection") + " of version " + s.ver + " ended because " + why + "." });
        Object.assign(n, {
          ap: null,
          ver: s.ver + 1,
          vd: why,
          hs: [...s.hs, { t: at() + ": the " + (s.ap.ok ? "approval" : "rejection") + " ended because " + why + "." }],
        });
      }
      const l = L[L.length - 1];
      set(Object.assign(n, { log: [...(l && l.k === k && (k === "ms" || k === "ck") ? L.slice(0, -1) : L), { t, k }] }));
    };
    const oc = "the orders changed";
    const decide = (yes) => () => {
      const nm = DN[s.who],
        no = (t) => {
          act(nm + " tried to " + (yes ? "approve" : "reject") + " the proposal.", { aM: t, rsE: "" });
          foc("ap1545");
        };
      if (bad) {
        foc(msN === null ? "ms1545" : "ck1545");
        return;
      }
      if (s.who === "RL") return no("R. Lindqvist wrote this proposal, so someone else must decide.");
      if (s.ap)
        return no("Version " + s.ver + " is already " + (s.ap.ok ? "approved" : "rejected") + ". Change it to ask for a new decision.");
      if (yes && !rec) return no("Not approved. " + Brk + ": USD " + gap + " is unexplained. Find the missing record first.");
      if (yes && !pass) return no("Not approved. The proposal fails " + nf1 + ": " + fails + ". Change the orders and try again.");
      if (!s.rs.trim()) {
        set({ rsE: "Give a reason. It is kept with the decision.", aM: "" });
        foc("rs1545");
        return;
      }
      act(nm + (yes ? " approved" : " rejected") + " version " + s.ver + ".", {
        ap: { ok: yes },
        vd: "",
        rs: "",
        rsE: "",
        rM: "",
        rr: null,
        aM:
          (yes ? "Approved" : "Rejected") +
          " in this demo, for these exact orders only. Any change needs a new decision, even if you change it back.",
        hs: [
          ...s.hs,
          {
            t:
              at() +
              ": M. Haddad " +
              (yes ? "approved" : "rejected") +
              " these orders: " +
              od.map(([k, q]) => (q < 0 ? "sell " : "buy ") + Math.abs(q) + " " + k).join(", ") +
              ". Cash to keep: USD " +
              usd(ckN, 2) +
              ". Reason: “" +
              s.rs.trim() +
              "”",
          },
        ],
      });
      foc("ap1545");
    };
    const RF = s.rr
        ? s.rr.o.map(([k, q, f]) => ({
            a: (q < 0 ? "Sell " : "Buy ") + k,
            b: String(Math.abs(q)),
            c: String(Math.abs(f)),
            d: String(Math.abs(q) - Math.abs(f)),
          }))
        : [],
      Z = s.rr ? run(s.rr.o.map(([k, q, f]) => [k, f])) : null;
    const NX = !ok
      ? ["NVDA has no usable price", "No proposal is made until every holding has a price.", "Go to the NVDA price", "nv1545"]
      : !rec
        ? [
            Brk,
            "USD " + gap + " is unexplained. The proposal cannot be approved or replayed until the missing record is found.",
            "Go to the records",
            "lg1545",
          ]
        : bad
          ? [
              "The orders are not complete",
              "Correct the field that shows an error, then ask for a decision.",
              "Go to the orders",
              msN === null ? "ms1545" : "ck1545",
            ]
          : s.rr && Z.w.MSFT > 0.15
            ? [
                "MSFT is still over the limit",
                "The paper replay of version " +
                  s.ver +
                  " left MSFT at " +
                  pc(Z.w.MSFT) +
                  ", " +
                  ((Z.w.MSFT - 0.15) * 100).toFixed(2) +
                  " points over the limit. " +
                  RF[0].d +
                  " MSFT " +
                  (RF[0].d === "1" ? "share was" : "shares were") +
                  " cancelled. Prepare a new proposal for " +
                  (RF[0].d === "1" ? "it" : "them") +
                  ". Nothing was sent to a broker.",
                "See the paper result",
                "rp1545",
              ]
            : s.rr
              ? [
                  "The paper replay is finished",
                  "Version " + s.ver + " was approved and replayed on paper. Nothing was sent to a broker.",
                  "See the paper result",
                  "rp1545",
                ]
              : apd
                ? [
                    "Version " + s.ver + " is approved",
                    "The next step is to replay these exact orders on paper. Nothing is sent to a broker.",
                    "Go to the paper replay",
                    "rk1545",
                  ]
                : rjd
                  ? [
                      "Version " + s.ver + " was rejected",
                      "Change the orders to ask for a new decision. Nothing is sent to a broker.",
                      "Change the orders",
                      "ms1545",
                    ]
                  : !pass
                    ? [
                        "The proposal fails " + nf1,
                        "Failed: " + fails + ". Change the orders before you ask for approval.",
                        "Change the orders",
                        "ms1545",
                      ]
                    : [
                        "The proposal is waiting for a decision",
                        "R. Lindqvist wrote version " +
                          s.ver +
                          ". M. Haddad must approve or reject these exact orders. Nothing is sent to a broker either way.",
                        "Go to the decision",
                        "who1545",
                      ];
    const u = (x) => (s.bps ? pp(x * 100) : pp(x)),
      ds = (v) => (s.bps ? Math.round(v * 1e6) / 1e6 : r2(v)),
      rl = (v) => {
        const q = ds(ACT) - v.reduce((a, x) => a + ds(x), 0);
        return Math.abs(q) < 1e-9 ? 0 : q;
      };
    const nf = (a, b, c) => ({ a, b, c }),
      z = (x) => (Math.abs(x) < (s.bps ? 5e-7 : 5e-5) ? "0.00" : u(x)),
      att = ok && rec && s.bm;
    const BR = {
      e: [
        nf("Benchmark, BM-01", u(RB), "80% VTI and 20% BND"),
        nf("Allocation: how much in each group", z(SA("a")), "Less in shares, more in bonds and cash than BM-01, while shares rose"),
        nf("Selection: which holdings", z(SA("s")), "NVDA helped most"),
        nf("Interaction: both combined", z(SA("i")), s.bps ? "Small" : "Too small to show at two decimals"),
        nf("Rounding", z(rl([SA("a"), SA("s"), SA("i")])), "Difference left by showing two decimals"),
        nf("PF-01", u(RT[4]), "Steps add up to this"),
      ],
      g: GR.map((x) => nf(x.t, z(x.a + x.s + x.i), "Allocation " + z(x.a) + ", selection " + z(x.s) + ", interaction " + z(x.i))).concat([
        nf("Rounding", z(rl(GR.map((x) => x.a + x.s + x.i))), "Difference left by showing two decimals"),
        nf("PF-01 less benchmark", u(ACT), "Groups add up to this"),
      ]),
      h: HO.map((x) =>
        nf(
          x.t,
          z(x.v),
          x.t === "VTI" || x.t === "BND" ? "Same fund as the benchmark" : "Its weight × (its return \u2212 its group’s benchmark return)",
        ),
      ).concat([
        nf("Allocation: how much in each group", z(SA("a")), "Not from one holding"),
        nf("Rounding", z(rl(HO.map((x) => x.v).concat([SA("a")]))), "Difference left by showing two decimals"),
        nf("PF-01 less benchmark", u(ACT), "Holdings add up to this"),
      ]),
    };
    let c0 = 0;
    const LR = J.filter((t) => t[1] <= s.dt && !(s.lo && t[0] === "TXN-0009")).map((t) => {
      c0 += t[3];
      return {
        a: t[0] + ", " + Number(t[1].slice(8)) + " " + MO[Number(t[1].slice(5, 7)) - 1] + ": " + t[2],
        b: usd(t[3], 2),
        c: usd(c0, 2),
      };
    });
    const SP = [
        ["Start", 10, 100, 100, 0, "1 Feb 2026", "Before anything happens"],
        ["Split", 20, 50, 100, 0, "2 Feb 2026", "Each share becomes two at half the price"],
        ["Ex-dividend: dividend owed", 20, 48, 100, 40, "3 Feb 2026", "2.00 per share is owed; the price falls by the same amount"],
        ["Dividend received", 20, 48, 140, 0, "7 Feb 2026", "The 40.00 is now cash, not something owed"],
      ],
      Q = SP[s.stp];
    const loss = EQ.reduce((a, h) => a + h.q * h.n * 0.2, 0) + PF.find((h) => h.s === "BND").q * 73.1 * 0.05,
      es = -Math.min(...RT),
      wy = !ok ? [["Why", "NVDA has no usable price"]] : [],
      wr = !ok ? wy : !rec ? [["Why", Brk]] : [],
      ca = ok && !rec ? [["Caution", Brk + ", so the total behind this weight is not confirmed"]] : [],
      D30 = ["As of", "30 Nov 2026"],
      mt = (t) => ["Method and version", t + ", version 1 (proposed, demo)"];
    const RQ = {
      con: [
        ok ? "MSFT, " + pc((PF[1].q * PF[1].n) / TOT) : "Withheld",
        [
          ...wy,
          ...ca,
          ["Kind", "Counted from holdings"],
          D30,
          ["Limit", "15.00% (demo): " + (ok ? "breached" : "cannot be checked")],
          mt("Holding value over total value"),
        ],
      ],
      dd: [
        ok && rec ? pc(DD).replace("-", "\u2212") : "Withheld",
        [
          ...wr,
          ["Kind", "Observed, demo prices"],
          ["Window", (ok && rec ? "31 Aug to 30 Sep 2026; " : "") + "5 month ends"],
          ["Limit of this figure", "Falls within a month are not seen"],
          mt("Highest month end to lowest after it"),
        ],
      ],
      es: [
        ok && rec ? "USD " + usd(es * TOT, 2) : "Withheld",
        [
          ...wr,
          ["Kind", "Observed, indicative only"],
          ["Window", "5 months, so this is one month"],
          ["Confidence", "80%, over one month"],
          ...(ok && rec ? [["Share of value", pc(es)]] : []),
          mt("Average of the worst fifth of past months"),
        ],
      ],
      esd: [
        "Withheld",
        [
          ["Why", "There are no daily prices. Five month ends cannot support a daily figure."],
          ["Window", "None"],
          ["Confidence", "97.5%, over one day"],
          mt("Average of the worst 2.5% of past days"),
        ],
      ],
      st: [
        ok ? "USD " + usd(loss, 2) + " lost" : "Withheld",
        [
          ...wy,
          ...ca,
          ["Kind", "Simulated: a chosen shock, not a forecast"],
          D30,
          ...(ok ? [["Share of value", pc(loss / TOT)]] : []),
          ["Assumed", "All shares \u221220%, bond fund \u22125%, cash unchanged"],
          mt("Holding value times the chosen fall"),
        ],
      ],
    }[s.rq];
    const SHR = PF.map((h) => [h, J.filter((t) => t[4] === h.s && t[1] <= s.dt).reduce((a, t) => a + t[5], 0)]),
      shOk = SHR.every(([h, n]) => n === h.q),
      dn = (d) => Number(d.slice(8)) + " " + MO[Number(d.slice(5, 7)) - 1];
    const why = !ok ? "NVDA has no usable price, so " : !rec ? "The cash does not match the records, so " : "";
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
        ok,
        kV: ok ? "USD " + usd(TOT, 2) : "Withheld",
        kVs: ok ? (rec ? "30 Nov 2026, demo prices" : "cash differs from the records by " + gap) : "NVDA has no usable price",
        kM: ok ? "MSFT, " + pc((PF[1].q * PF[1].n) / TOT) : "Withheld",
        kMs: ok ? "over the 15.00% demo limit" + (rec ? "" : "; cash not confirmed") : "needs every price",
        kA: att ? pp(ACT) + " pts" : "Withheld",
        kAs: att
          ? pp(RT[4]) + "% against " + pp(RB) + "%"
          : !ok
            ? "NVDA has no usable price"
            : !rec
              ? "cash does not match"
              : "31 October benchmark missing",
        lT: !ok
          ? "Not checked: NVDA has no usable price"
          : bad
            ? "Enter the orders to check them"
            : !rec
              ? "Not ready. " + Brk + "."
              : pass
                ? "Yes. MSFT falls from " + pc((PF[1].q * PF[1].n) / TOT) + " to " + pc(X.w.MSFT) + ", and every check passes."
                : X.w.MSFT > 0.15
                  ? "No. MSFT would still be " + pc(X.w.MSFT) + ", over the 15.00% limit."
                  : "MSFT is fixed, but " + (fl.length > 1 ? "other checks fail" : "another check fails") + ": " + fails + ".",
        lP: !ok
          ? "Weights need every price, so no proposal is made. Cash of USD " + usd(CASH, 2) + " is still known."
          : !rec && !bad
            ? "MSFT would be " +
              pc(X.w.MSFT) +
              ", but every weight uses cash of USD " +
              usd(CASH, 2) +
              " and USD " +
              gap +
              " of it is unexplained. Find the missing record before you decide."
            : "It also sells 18 NVDA and buys 2 VTI and 136 BND, to move closer to the targets. Fees are assumed at 0.10%" +
              (bad ? "." : ": USD " + m4(X.f) + "."),
        ms: s.ms,
        setMs: (e) => chg("ms", "Set MSFT shares to sell to " + (e.target.value || "nothing") + ".", { ms: e.target.value }, oc),
        msE: msN === null ? "Enter whole shares from 0 to 40." : "",
        ck: s.ck,
        setCk: (e) => chg("ck", "Set cash to keep to " + (e.target.value || "nothing") + ".", { ck: e.target.value }, oc),
        ckE: ckN === null ? "Enter whole dollars, such as 5,000." : "",
        gg: s.gg,
        ggF: () => chg("gg", s.gg ? "Removed the order for 1 GOOGL share." : "Added an order for 1 GOOGL share.", { gg: !s.gg }, oc),
        cp: PF.map((h) => {
          const q = (od.find((x) => x[0] === h.s) || [0, 0])[1];
          return {
            a: h.s,
            b: q ? (q < 0 ? "Sell " : "Buy ") + Math.abs(q) : "None",
            c: pc((h.q * h.n) / TOT),
            d: bad ? "\u2014" : pc(X.w[h.s]),
            e: TG[h.s] + ".00%",
          };
        })
          .concat([
            {
              a: "Cash",
              b: "",
              c: pc(CASH / TOT),
              d: bad ? "\u2014" : pc(X.c / (TOT - X.f)),
              e: 100 - Object.values(TG).reduce((a, x) => a + x, 0) + ".00%",
            },
          ])
          .map((r) => Object.assign(r, { b: r.b || "\u2014" })),
        cks: ckL.map(([a, b, c, d, y, n]) => ({
          a,
          b,
          c: bad ? "\u2014" : c,
          d: bad ? "Not checked" : d ? y || "Within" : n || "Not allowed",
        })),
        aT: apd
          ? "Version " + s.ver + ": Approved by M. Haddad for these exact orders."
          : rjd
            ? "Version " + s.ver + ": Rejected by M. Haddad. Change the orders to ask again."
            : (s.vd ? s.vd[0].toUpperCase() + s.vd.slice(1) + ", so the decision on version " + (s.ver - 1) + " no longer applies. " : "") +
              (rec
                ? "Version " + s.ver + " is waiting for a decision by someone other than the author, R. Lindqvist."
                : "Version " + s.ver + " cannot be approved, because " + brk + "."),
        who: s.who,
        setWho: (e) => set({ who: e.target.value, aM: "", rsE: "" }),
        rs: s.rs,
        setRs: (e) => set({ rs: e.target.value, rsE: "" }),
        rsE: s.rsE,
        ap: decide(true),
        rj: decide(false),
        aM: s.aM,
        hs: s.hs,
        hN: !s.hs.length,
        rk: s.rk,
        setRk: (e) => set({ rk: e.target.value, rM: "", rr: null }),
        rp: () => {
          if (!rec) {
            act("Tried a paper replay while the cash did not match.", {
              rr: null,
              rM: "Not replayed. " + Brk + ": USD " + gap + " is unexplained. Find the missing record first.",
            });
            foc("rp1545");
            return;
          }
          if (!apd) {
            act("Tried a paper replay without approval.", { rr: null, rM: "Not replayed. These exact orders need an approval first." });
            foc("rp1545");
            return;
          }
          if (s.rk === "early") {
            const av = CASH - X.b - od.filter((x) => x[1] > 0).reduce((a, [k, q]) => a + q * pr(k), 0) / 1000;
            if (av < ckN) {
              act("Replayed: buying before the sales settled was blocked.", {
                rr: null,
                rM:
                  "Blocked. Only USD " +
                  m4(av) +
                  " would be left before the sales settle, and USD " +
                  usd(ckN, 2) +
                  " must be kept. Nothing filled.",
              });
              foc("rp1545");
              return;
            }
          }
          const o = od.map(([k, q]) => [k, q, s.rk === "part" && k === "MSFT" ? Math.max(q, -2) : q]),
            Y = run(o.map(([k, q, f]) => [k, f])),
            cut = o.some((x) => x[1] !== x[2]);
          act("Replayed the orders on paper.", {
            rr: { o },
            rM:
              "Paper result: " +
              (cut
                ? msN -
                  2 +
                  " MSFT " +
                  (msN - 2 === 1 ? "share was" : "shares were") +
                  " cancelled. MSFT is " +
                  pc(Y.w.MSFT) +
                  (Y.w.MSFT > 0.15
                    ? ", still over the limit by " + ((Y.w.MSFT - 0.15) * 100).toFixed(2) + " points."
                    : ", within the limit.")
                : "every order filled. MSFT is " + pc(Y.w.MSFT) + ".") +
              " Live orders sent: 0.",
          });
          foc("rp1545");
        },
        rM: s.rM,
        rO: !!s.rr,
        rf: RF,
        rd: Z
          ? [
              ["MSFT weight", pc(Z.w.MSFT)],
              ["Bought and sold", pc(Z.g) + " of value"],
              ["Fees", "USD " + m4(Z.f)],
              ["Cash after", "USD " + m4(Z.c)],
              ["Portfolio itself", "Unchanged: this is a replay"],
            ].map(([k, v]) => ({ k, v }))
          : [],
        tT:
          !ok || !rec
            ? "Withheld"
            : "PF-01 returned " +
              pp(RT[4]) +
              "%" +
              (s.bm ? " against " + pp(RB) + "%: " + pp(ACT) + " points." : ". No comparison is shown."),
        tP:
          !ok || !rec
            ? why + "no return is shown."
            : s.bm
              ? "Selection added " +
                pp(SA("s")).slice(1) +
                " points. Holding less in shares and more in bonds and cash than the benchmark cost " +
                pp(SA("a")).slice(1) +
                "."
              : "The benchmark has no value for 31 October, so November cannot be explained. PF-01’s own return is still known.",
        atO: att,
        mtT:
          "Method: Brinson-Fachler, by group, for November 2026. This split is proposed and not in the product. The current portfolio page shows the returns and splits the same " +
          pp(ACT) +
          " points by active weight × return, so its holding figures differ.",
        pfO: ok && rec,
        lv: [
          ["e", "Effect"],
          ["g", "Group"],
          ["h", "Holding"],
        ].map(([k, t]) => ch(s.lv === k, t, () => set({ lv: k }))),
        lvC: { e: "From the benchmark to PF-01", g: "Difference by group", h: "Difference by holding" }[s.lv],
        unit: s.bps ? "Basis points" : "Percentage points",
        br: BR[s.lv],
        gO: s.lv === "g",
        grp: GR.map((x) => ({ a: x.t, b: pc(x.wp), c: pc(x.wb), d: pp(x.rp) + "%", e: pp(x.rb) + "%" })),
        bT: s.bps ? "on" : "off",
        bP: s.bps ? "true" : "false",
        bF: () => set({ bps: !s.bps }),
        bmT: s.bm ? "present" : "missing",
        bmP: s.bm ? "true" : "false",
        bmF: () => {
          act(s.bm ? "Removed the 31 October benchmark value." : "Restored the 31 October benchmark value.", { bm: !s.bm });
          foc("at1545");
        },
        rt: [
          nf("Portfolio return (time-weighted)", pp(TWR) + "%", "How the holdings did, whatever was paid in"),
          nf("Investor return (money-weighted)", pp(MWR) + "%", "How the paper money did, given when it was paid in"),
        ],
        nv: s.nv,
        setNv: (e) =>
          chg(
            "nv",
            "Set the NVDA price to " + { ok: "priced", no: "missing", old: "out of date" }[e.target.value] + ".",
            { nv: e.target.value },
            "the NVDA price changed",
          ),
        hd: PF.map((h) => {
          const x = h.s !== "NVDA" || ok;
          return {
            a: h.s,
            b: h.q + " × " + (x ? h.n.toFixed(2) : s.nv === "old" ? h.n.toFixed(2) + " from 20 Nov, not used" : "no price"),
            c: x ? usd(h.q * h.n, 2) : "\u2014",
            d: ok ? pc((h.q * h.n) / TOT) : "\u2014",
          };
        }).concat([
          { a: "Cash", b: "\u2014", c: usd(CASH, 2), d: ok ? pc(CASH / TOT) : "\u2014" },
          { a: "Total", b: "\u2014", c: ok ? usd(TOT, 2) : "Withheld", d: ok ? "100.00%" : "\u2014" },
        ]),
        hT: ok
          ? "All six holdings have a price for 30 November."
          : s.nv === "no"
            ? "NVDA has no price, so the total and every weight are withheld."
            : "The NVDA price is 10 days old. It is shown above but not used, so the total and every weight are withheld.",
        dt: s.dt,
        setDt: (e) => set({ dt: e.target.value }),
        lo: s.lo,
        loF: () =>
          chg(
            "lo",
            s.lo ? "Put the October income record back." : "Left out the October income record.",
            { lo: !s.lo },
            "the paper records changed",
          ),
        dL: dn(s.dt) + " 2026",
        sh: SHR.map(([h, n]) => ({
          k: h.s,
          v: n + " in the records, " + h.q + " held on 30 Nov: " + (n === h.q ? "match" : "bought later, " + dn(h.d)),
        })),
        lg: LR,
        gT:
          s.dt !== "2026-11-30"
            ? "Cash after these records: USD " + usd(c0, 2) + ". The match is checked on 30 November."
            : rec && shOk
              ? "Yes. " +
                LR.length +
                " records end at USD " +
                usd(c0, 2) +
                ", the same as the portfolio. All " +
                PF.length +
                " share counts match too."
              : "No. The records end at USD " +
                usd(c0, 2) +
                " and the portfolio shows " +
                usd(CASH, 2) +
                ". The difference of " +
                usd(c0 - CASH, 2) +
                " is unexplained, so returns, approval and replay are blocked. Put the missing record back to clear this. No balancing record is added.",
        stp: SP.map((x, i) => ch(s.stp === i, x[0], () => set({ stp: i }))),
        sT: "Total: USD " + usd(Q[1] * Q[2] + Q[3] + Q[4], 2),
        sd: [
          ["Date", Q[5]],
          ["Shares", Q[1] + " at " + Q[2].toFixed(2)],
          ["Cash", usd(Q[3], 2)],
          ["Dividend owed", usd(Q[4], 2)],
          ["Event", Q[6]],
        ].map(([k, v]) => ({ k, v })),
        rq: s.rq,
        setRq: (e) => set({ rq: e.target.value }),
        qT: RQ[0],
        qd: RQ[1]
          .concat([
            [
              "In the product today",
              { con: "Yes, the weight. The 15.00% limit is proposed", dd: "Yes, as maximum drawdown" }[s.rq] || "No, proposed",
            ],
            ["Currency", "USD"],
            [
              "Covers",
              s.rq === "esd" ? "No daily prices for any holding" : ok ? "6 of 6 holdings" : "5 of 6 holdings; NVDA has no usable price",
            ],
          ])
          .map(([k, v]) => ({ k, v })),
        sr: s.sr,
        srX: s.sr ? "true" : "false",
        srF: () => set({ sr: !s.sr }),
        srs: [
          ["Paper value", "portfolioValue", "Shares × demo price, plus cash"],
          ["Largest single stock", "largestStockWeight", "Holding value ÷ paper value"],
          ["PF-01 return, November", "portfolioTimeWeightedReturn", "Calculated from month-end values"],
          ["Benchmark return", "benchmarkTimeWeightedReturn", "80% VTI and 20% BND, demo prices"],
          ["November against benchmark", "activeReturnBps", "PF-01 return less benchmark return"],
          ["Rounding", "roundingResidualBps", "Shown total less shown steps"],
          ["Cash and share counts", "ledgerEntries", "Recorded demo data: TXN-0001 to TXN-0009"],
          ["Limits and targets", "proposalLimits, targetWeights", "Demo values set for this page"],
          ["Weights after, fees, bought and sold", "proposalResult", "Proposed: calculated from the orders above"],
          ["Paper result", "replayResult", "Simulated here from the approved orders"],
          ["Live orders", "liveOrderCount", "Always 0; no broker is connected"],
        ].map((x) => nf(...x)),
        itT:
          s.tab === "denied"
            ? "Access to this portfolio is restricted."
            : s.tab === "empty"
              ? "Once the first records exist, this page shows holdings, proposal checks and returns."
              : s.tab === "loading"
                ? "Holdings, proposal checks and returns appear here when the records are rebuilt."
                : s.tab === "stale"
                  ? "November cannot be compared until the benchmark value is found."
                  : s.tab === "recovery" || (ok && !rec)
                    ? Brk + ", so no proposal can be approved."
                    : !ok
                      ? "NVDA has no usable price, so the single-stock limit cannot be checked."
                      : "One stock is over its limit. Check whether the paper proposal fixes it" +
                        (s.bm
                          ? ", and see what drove last month’s return."
                          : ". November cannot be explained until the benchmark value is found."),
        nxH: NX[0],
        nxP: NX[1],
        nxB: NX[2],
        back: {
          next: () => {
            set({ tab: "primary" });
            foc(NX[3]);
          },
          emp: this.back({ dt: "2026-07-01" }, "dt1545"),
          stale: this.back({ bm: false }, "at1545"),
          rec: this.back({ lo: true }, "lg1545"),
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
