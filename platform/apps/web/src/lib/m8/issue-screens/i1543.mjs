// #1543 Model inventory and overdue validation case: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const US = {
  U1: {
    t: "Runway: does closing cash add up?",
    v: "MDL-0007 v1.3",
    c: "Fixed calculation",
    cl: "Arithmetic only",
    imp: "High: supports the cash plan",
    lim: "One project; no prediction",
    ml: "Difference of exactly USD 0.00",
    own: "A. Okafor",
    dev: "A. Ribeiro",
    val: "M. Haddad",
    vd: "10 Dec 2026",
    nx: "10 Mar 2027",
    ex: "None",
    dn: "Runway plan",
    exp: "10 Jun 2027",
    chk: "CHK-0036, 1 to 30 Nov 2026",
  },
  U2: {
    t: "Late payments in the cash plan",
    v: "Payment delay model v2.1",
    c: "Prediction",
    cl: "Predicts",
    imp: "High: moves the cash forecast",
    lim: "Business customers only",
    ml: "Error at most 0.90 of the baseline",
    own: "A. Okafor",
    dev: "D. Moreau",
    val: "M. Haddad",
    vd: "1 Sep 2026",
    nx: "1 Dec 2026",
    ex: "None",
    dn: "Cash plan",
    exp: "1 Mar 2027",
    chk: "CHK-0018, 4 to 28 Aug 2026",
  },
  U3: {
    t: "Order of the collections call list",
    v: "Payment delay model v2.1",
    c: "Prediction",
    cl: "Predicts",
    imp: "Low: only changes who is called first",
    lim: "Not for credit decisions",
    ml: "Error at most 0.90 of the baseline",
    own: "A. Okafor",
    dev: "D. Moreau",
    val: "M. Haddad",
    vd: "20 Nov 2026",
    nx: "20 Feb 2027",
    ex: "Accents missing from some names, until 31 Jan 2027",
    dn: "Call list",
    exp: "20 May 2027",
    chk: "CHK-0033, 19 Oct to 13 Nov 2026",
  },
  U4: {
    t: "Late payments, approved backup",
    v: "Payment delay model v1.8",
    c: "Prediction",
    cl: "Predicts",
    imp: "High: stands in for v2.1",
    lim: "Business customers only",
    ml: "Error at most 0.90 of the baseline",
    own: "A. Okafor",
    dev: "D. Moreau",
    val: "M. Haddad",
    vd: "20 Nov 2026",
    nx: "20 Feb 2027",
    ex: "None",
    dn: "Cash plan, only while v2.1 is suspended",
    exp: "20 May 2027",
    chk: "CHK-0034, 19 Oct to 13 Nov 2026",
  },
  U5: {
    t: "Cash sweep test, research only",
    v: "Cash sweep test v0.9",
    c: "Strategy backtest",
    cl: "Tests past data",
    imp: "Low: research only",
    lim: "No trading",
    ml: "Loss of at most USD 10,000.00",
    own: "A. Okafor",
    dev: "D. Moreau",
    val: "M. Haddad",
    vd: "20 Nov 2026",
    nx: "20 Feb 2027",
    ex: "None",
    dn: "Research note",
    exp: "20 May 2027",
    chk: "CHK-0035, 19 Oct to 13 Nov 2026",
  },
};
const LB = {
    t: "Order of reminder letters to borrowers",
    v: "Payment delay model v2.1",
    c: "Prediction",
    cl: "Predicts",
    imp: "Low: only changes who is written to first",
    lim: "Not for lending decisions",
    ml: "Error at most 0.90 of the baseline",
    own: "T. Eriksen",
    dev: "An outside supplier",
    val: "N. Varga",
    vd: "12 Nov 2026",
    nx: "12 Feb 2027",
    ex: "None",
    dn: "Letter queue",
    exp: "12 May 2027",
    chk: "CHK-B-04, 12 Oct to 6 Nov 2026",
  },
  LBR = [{ id: "REL-B-07", u: "LB", st: "sch", dt: "7 Jan 2027" }];
const IDS = ["U2", "U1", "U3", "U4", "U5"],
  RL0 = () =>
    [
      ["REL-0030", "U4", "out", "8 Dec 2026"],
      ["REL-0031", "U2", "sch", "5 Jan 2027"],
      ["REL-0032", "U3", "sch", "6 Jan 2027"],
      ["REL-0033", "U1", "sch", "8 Jan 2027"],
      ["REL-0034", "U5", "sch", "12 Jan 2027"],
    ].map(([id, u, st, dt]) => ({ id, u, st, dt }));
const T0 = Date.UTC(2026, 11, 15, 9, 0),
  fd = (c, n) => {
    const d = new Date(T0 + c * 6e4);
    d.setUTCMonth(d.getUTCMonth() + (n || 0));
    return d.getUTCDate() + " " + MO[d.getUTCMonth()] + " " + d.getUTCFullYear();
  },
  tm = (c) => fd(c) + ", " + new Date(T0 + c * 6e4).toISOString().slice(11, 16),
  lateD = (c) => Math.floor((T0 + c * 6e4 - Date.UTC(2026, 11, 1)) / 864e5);
const LOSS = { v: 1000001, l: 1000000 },
  cts = (n) => "USD " + usd(n / 100, 2),
  pl = (n, a, b) => n + " " + (n === 1 ? a : b);
const M0 = [
  ["Age of the data", "at most 2 days", "1 day", "Days since the newest record"],
  ["Cases checked", "at least 100", "412", "Number of invoices"],
  ["Known outcomes", "at least 50, within 3 days", "388", "Invoices whose payment date is known"],
  ["Error against the baseline", "at most 0.90", "0.74", "1.00 is the same error as the baseline; lower is better"],
  ["Outcomes outside the forecast range", "at most 0.05", "0.02", "Gap to the promised share; 0.05 is 5 percentage points"],
  ["Change in customer mix", "at most 0.20", "0.06", "0 is the same mix; 1 is a completely different one"],
  ["Results overridden", "at most 10%", "4%", "Share changed by a person"],
  ["Width of the forecast range", "at most 0.50", "0.31", "0.50 is half the forecast amount"],
];
const NA = "Not applicable",
  LK = {
    rec: {
      c: "Limits for a fixed calculation",
      p: "Used for: Runway, does closing cash add up? It is judged only on whether the figures add up.",
      r: [
        ["Difference after adding up", "exactly USD 0.00", "Every cent must be explained"],
        ["Error against the baseline", NA, "It forecasts nothing"],
        ["Outcomes outside the forecast range", NA, "It gives no range"],
        ["Change in customer mix", NA, "It does not learn from customers"],
        ["Results overridden", NA, "The sum cannot be overridden"],
        ["Width of the forecast range", NA, "It gives no range"],
      ],
    },
    strat: {
      c: "Limits for a strategy backtest",
      p: "Used for: Cash sweep test, research only.",
      r: [
        ["Loss", "at most " + cts(LOSS.l), "Judged even when data is old or cases are few"],
        ["Age of the data", "at most 2 days", "Old data cannot support it"],
        ["Cases checked", "at least 100", "Fewer cannot settle it"],
        ["Error against the baseline", "at most 0.90", "1.00 is the same error as the baseline"],
        ["Change in market mix", "at most 0.20", "0 is the same mix as when approved"],
        ["Width of the forecast range", "at most 0.50", "0.50 is half the forecast amount"],
        ["Outcomes outside the forecast range", NA, "The test promises no range of outcomes"],
        ["Results overridden", NA, "Nobody overrides a test on past data"],
      ],
    },
    gen: {
      c: "Limits for written explanations",
      p: "No use of this kind is in the inventory. Its limits must be set before its first check.",
      r: [
        ["Quality of the text", "Not set", "Needed before first use"],
        ["Change in the inputs", "Not set", "Needed before first use"],
        ["Results overridden", "Not set", "Needed before first use"],
        ["Outcomes outside the forecast range", NA, "It gives no forecast"],
        ["Width of the forecast range", NA, "It gives no range"],
      ],
    },
  };
const OB = {
  due: {
    id: "CHK-0041",
    per: "1 to 14 Dec 2026",
    t: "Not decided yet: the outcomes are not known",
    p: "They are due by 17 Dec 2026. ",
    v: ["1 day", "340", "0, not due yet", "Not judged", "Not judged", "0.09, within", "6%, within", "Not judged"],
  },
  ok: {
    id: "CHK-0042",
    per: "16 Nov to 11 Dec 2026",
    t: "Within every limit",
    p: "This check could support a renewed approval by M. Haddad.",
    v: ["1 day", "340", "320", "0.78, within", "0.03, within", "0.09, within", "6%, within", "0.33, within"],
    ok: 1,
  },
  small: {
    id: "CHK-0043",
    per: "9 to 11 Dec 2026",
    t: "Not decided: too few cases",
    p: "8 cases cannot show whether the model still works. ",
    v: ["1 day", "8, too few", "8, too few", "Not judged", "Not judged", "Not judged", "Not judged", "Not judged"],
  },
  edge: {
    id: "CHK-0044",
    per: "16 Nov to 11 Dec 2026",
    t: "Not clear: the range crosses a limit",
    p: "The error is 0.86, but it could be anywhere from 0.80 to 0.92. The limit is 0.90. ",
    v: ["1 day", "340", "320", "0.86 (0.80 to 0.92), unclear", "0.03, within", "0.09, within", "6%, within", "0.33, within"],
  },
  stale: {
    id: "CHK-0045",
    per: "16 Aug to 11 Sep 2026, on data last updated 14 Sep 2026",
    t: "The data is too old to judge",
    p: "Recording this pauses the version straight away, because old data cannot support it.",
    v: ["92 days, too old", "340", "320", "Not judged", "Not judged", "Not judged", "Not judged", "Not judged"],
    sus: "the data was 92 days old; the limit is 2 days",
  },
  worse: {
    id: "CHK-0046",
    per: "16 Nov to 11 Dec 2026",
    t: "Worse than the limit",
    p: "The error is 0.97 (0.93 to 1.01), all above the limit of 0.90. Recording this pauses the version straight away.",
    v: ["1 day", "340", "320", "0.97, worse", "0.03, within", "0.09, within", "6%, within", "0.33, within"],
    sus: "the error was 0.97; the limit is 0.90",
  },
};
/* Figures of a check recorded after a fix, in the order of M0. */
const NV = ["1 day", "352", "331", "0.77", "0.03", "0.08", "5%", "0.32"],
  DUE = Date.UTC(2026, 11, 18);
const reach = (o) => IDS.filter((k) => US[k].v === US[o].v).sort((a, b) => (b === o) - (a === o));
const CLR = { cf: false, rcm: "", pm: "", iM: "", rlm: "", cm: "", om: "", mE: "", pE: "", puE: "" };
/* Suspend use o for fault f. A fault in the version reaches every use of it; expired evidence reaches only its own use. */
const SU = (st, o, f, only, more) => {
  const ck = st.ck + 5,
    at = tm(ck),
    tg = only ? [o] : reach(o),
    cs = Object.assign({}, st.cs),
    h = [];
  let n = st.n;
  tg.forEach((k) => {
    const w = Object.assign({ at }, f);
    if (cs[k]) {
      cs[k] = Object.assign({}, cs[k], only ? {} : { o, oid: cs[o].id }, { why: [...cs[k].why, w], fix: "", fixBy: "", obs: null });
      h.push(cs[k].id + ": another fault, " + f.t + ". Any earlier fix or check no longer counts.");
    } else {
      n++;
      cs[k] = { id: "CASE-00" + n, o, oid: k === o ? "CASE-00" + n : cs[o].id, why: [w], fix: "", fixBy: "", obs: null, asg: null };
      h.push("CASE-00" + n + ": " + US[k].t + " suspended, because " + f.t + (k === o ? "." : ". It uses the same version."));
    }
  });
  const rel = st.rel.map((r) => {
    if (!tg.includes(r.u) || r.st !== "sch") return r;
    h.push(r.id + " was cancelled.");
    return Object.assign({}, r, { st: "can" });
  });
  return Object.assign(
    {},
    CLR,
    { cs, rel, n, ck, late: st.late && !tg.includes("U2"), cu: o, hs: [...st.hs, ...h.map((t) => ({ t: at + " · " + t }))] },
    more || {},
  );
};
const byHand = (t) => ({ t: "M. Haddad paused it: “" + t + "”", src: "Paused by a person, not by a check." }),
  byChk = (t, id, per) => ({ t, src: "Check " + id + ", covering " + per + "." });
const people = (k, c) => {
  const u = US[k],
    r = {};
  [
    [u.val, "first validator"],
    [u.dev, "built the model"],
    [u.own, "owns the decision"],
    [c.fixBy || (c.asg ? c.asg.p : "R. Lindqvist"), c.fixBy ? "recorded the fix" : "due to fix it"],
    [c.obs ? c.obs.by : "", "recorded the new check"],
  ].forEach(([a, b]) => {
    if (a) (r[a] = r[a] || []).push(b);
  });
  r["E. Novak"] = ["separate validator"];
  return r;
};
const START = () => ({
  op: "",
  ob: "due",
  rcm: "",
  used: {},
  vl: {},
  pu: "U2",
  puE: "",
  pw: "",
  pE: "",
  cf: false,
  pm: "",
  cs: {},
  cu: "U2",
  rmx: "",
  mE: "",
  rw: "M. Haddad",
  asP: "R. Lindqvist",
  asD: "7",
  cm: "",
  hs: [],
  iM: "",
  late: false,
  rel: RL0(),
  nrel: 34,
  nchk: 50,
  ck: 0,
  rlm: "",
  op2: "limit",
  op3: "PD",
  om: "",
  fl: {},
  who: "MH",
  og: "N",
  lm: "",
  clm: "",
  fs: false,
  lk: "rec",
  lkO: false,
  srcO: false,
  lgs: {},
  n: 18,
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
    const nw = s.og === "N",
      jp = nw && s.who === "JP",
      sus = (k) => !!s.cs[k],
      nS = IDS.filter(sus).length,
      od = !s.vl.U2,
      late = pl(lateD(s.ck), "day", "days") + " late",
      rels = nw ? s.rel : LBR,
      nR = rels.filter((r) => r.st === "sch").length;
    const val = (k) => s.vl[k] || { d: US[k].vd, by: US[k].val, nx: US[k].nx, exp: US[k].exp, chk: US[k].chk, how: "" },
      V2 = s.vl.U2 || {},
      past = T0 + s.ck * 6e4 >= DUE,
      rlSim = s.rel.some((r) => r.st === "can");
    const waits = (k) => s.rel.some((r) => r.u === k && r.st === "sch"),
      need = IDS.filter((k) => !sus(k) && !waits(k) && s.rel.some((r) => r.u === k && r.st === "can")),
      lastR = (k) => {
        const a = s.rel.filter((r) => r.u === k && r.st !== "can");
        return a.length ? ", result " + a[a.length - 1].id : "";
      };
    const B = OB[s.ob],
      cur = s.cs[s.cu] ? s.cu : IDS.find(sus) || s.cu,
      C = s.cs[cur],
      ppl = C ? people(cur, C) : {},
      rw = ppl[s.rw] ? s.rw : US[cur].val,
      stay = od ? "The use stays active, and its review stays overdue." : "The use stays active, and its review is up to date.";
    const inject = (t, o, f, lead, only) => {
      const c = s.cs[o];
      if (c && !c.fix && c.why.some((w) => w.t === f.t)) {
        act(t, { iM: "This fault is already on " + c.id + ". Nothing changes." });
        foc("iv1543");
        return;
      }
      act(t, SU(s, o, f, only, { iM: (c ? "Added to " + c.id + ", which was already open. " : "") + lead }));
      foc("iv1543");
    };
    const cr = (t) => {
        act("Tried to bring back: " + US[cur].t + ".", { cm: t });
        foc("cs1543");
      },
      wCase = (t, x, h, msg, more) => {
        const ck = s.ck + 5;
        act(
          t,
          Object.assign(
            {
              ck,
              cs: Object.assign({}, s.cs, { [cur]: Object.assign({}, C, x(ck)) }),
              cm: msg,
              mE: "",
              hs: [...s.hs, { t: tm(ck) + " · " + C.id + ": " + h }],
            },
            more || {},
          ),
        );
        foc("cs1543");
      };
    const shows = (k) => {
      if (!sus(k)) {
        const v = val(k);
        return ["Current result", "This version, approved " + v.d + " by " + v.by];
      }
      const r = s.rel.find((r) => r.u === "U4" && r.st === "out");
      return k === "U2" && !sus("U4") && r
        ? [
            "Backup result",
            "Result " +
              r.id +
              " from " +
              US.U4.v +
              ", released " +
              r.dt +
              ". Approved " +
              val("U4").d +
              " by " +
              val("U4").by +
              "; evidence valid until " +
              val("U4").exp +
              ". It replaces v2.1 in the cash plan.",
          ]
        : ["Result withheld", k === "U3" ? "No approved backup for this purpose" : "No approved backup"];
    };
    const cancel = () => {
        set({ cf: false });
        foc("pw1543");
      },
      sw = (og, who, t) => {
        const id = (a, b) => (a === "B" ? "B" : b),
          lgs = Object.assign({}, s.lgs, { [id(s.og, s.who)]: s.log });
        set({ og, who, lgs, log: [...(lgs[id(og, who)] || []), { t }], op: "", cf: false, om: "", lm: "", clm: "" });
      };
    const full = (u, v, k) => [
      ["Kind of model", u.c],
      ["What it claims", u.cl],
      ["Importance", u.imp],
      ["Limits on use", u.lim],
      ["Main limit", u.ml],
      ["Decision owner", u.own],
      ["Built by", u.dev],
      ["Independent validator", u.val],
      ["Last approved", v.d + " by " + v.by + (v.how ? ", " + v.how : "")],
      ["Based on check", v.chk],
      ["Next review", v.nx + (k === "U2" && od ? ", " + late : "")],
      ["Evidence valid until", v.exp],
      ["Exceptions", u.ex],
      ["Feeds into", u.dn + (k === "LB" ? ", result " + LBR[0].id : lastR(k))],
    ];
    const urow = (k, u, d, t, sub, st, col) =>
        Object.assign(ex(k, s.op, "u" + k), {
          t,
          s: sub,
          r: st,
          col,
          tog: () => set({ op: s.op === k ? "" : k }),
          d: d.map(([a, b]) => ({ k: a, v: b })),
        }),
      flN = (v) => Object.keys(s.fl).filter((x) => x.split("|")[1] === v).length;
    const relT = (r) => (r.st === "sch" ? "Scheduled, " + r.dt : r.st === "can" ? "Cancelled for good" : "Released " + r.dt),
      elseO = "This example uses the other demo organisation. The button loads it and resets the demo.";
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
        nw,
        rv: nw && !jp,
        other: !nw,
        orgN: nw ? "Northwind Analytics (demo)" : "Lender B (demo)",
        now: tm(s.ck),
        kN: nw ? String(IDS.length) : "1",
        kNs: nw ? new Set(IDS.map((k) => US[k].v)).size + " model versions" : "1 model version",
        kO: nw && od ? "1" : "0",
        kOs: nw && od ? late : "nothing late",
        kS: nw ? String(nS) : "0",
        kSs: nw && nS ? "results withheld or replaced" : "all uses active",
        kR: String(nR),
        kRs: nR ? "on schedule" : "none waiting",
        nxP: nw
          ? "Both uses of Payment delay v2.1 are suspended and their two waiting results are cancelled. Past results stay. A mockup cannot prove that a pause took effect."
          : elseO,
        stP: nw
          ? "Its data was 92 days old and the limit is 2 days, so it cannot support the use. Recording it suspends the version."
          : elseO,
        emP: nw ? "" : elseO,
        rcP: nw ? "This pause changed nothing. Your reason is kept." : elseO,
        tT: !nw
          ? "Nothing needs a decision."
          : nS
            ? (nS === 1 ? "1 use is" : nS + " uses are") + " suspended." + (od && !sus("U2") ? " One review is also " + late + "." : "")
            : od
              ? "One review is " + late + ". The use is still active."
              : "Every review is up to date.",
        tP: !nw
          ? "Your one use is active, and its next review is on " + LB.nx + "."
          : nS
            ? jp
              ? "Cases can be opened by people with access to the evidence."
              : "Record what was fixed, then a new check, then ask someone who was not involved to approve the return."
            : od
              ? jp
                ? "Payment delay model v2.1 is past its review date. A validator has to decide."
                : "Payment delay model v2.1 supports the late-payment line in the cash plan. A late review alone does not suspend a use, so someone has to decide."
              : "Payment delay model v2.1 " +
                (V2.how.startsWith("when") ? "came back on " + V2.d + ", approved by " : "was renewed on " + V2.d + " by ") +
                V2.by +
                ".",
        uses: nw
          ? IDS.map((k) => {
              const u = US[k],
                lt = k === "U2" && od,
                id = "USE-000" + k[1];
              return urow(
                k,
                u,
                jp
                  ? [
                      ["Kind of model", u.c],
                      ["What it claims", u.cl],
                      ["Evidence valid until", val(k).exp],
                      ["Outside requests", String(flN(u.v))],
                      ["Other details", "Need access to the evidence"],
                    ]
                  : full(u, val(k), k),
                jp ? u.v : u.t,
                (jp ? "" : u.v + " · ") + id,
                sus(k) ? "Suspended" : lt ? "Active · review late" : "Active",
                sus(k) ? "var(--bad)" : lt ? "var(--wa)" : "var(--prit)",
              );
            })
          : [
              urow(
                "LB",
                LB,
                full(LB, { d: LB.vd, by: LB.val, nx: LB.nx, exp: LB.exp, chk: LB.chk }, "LB"),
                LB.t,
                LB.v + " · USE-B-01",
                "Active",
                "var(--prit)",
              ),
            ],
        clF: () => {
          act("Tried to claim that the cash model predicts cash.", {
            clm: "Refused. An exact calculation that adds up shows the arithmetic is right. It says nothing about whether the cash will arrive.",
          });
          foc("cl1543");
        },
        clM: s.clm,
        rvH: od ? "Overdue review: Payment delay model v2.1" : "Review of Payment delay model v2.1: up to date",
        ob: s.ob,
        setOb: (e) => set({ ob: e.target.value, rcm: "" }),
        obT: B.t,
        obP: sus("U2")
          ? "This use is suspended, so no check can be recorded here. Use “Bring a use back”."
          : s.used[s.ob]
            ? "This check is already recorded."
            : B.p + (B.ok || B.sus ? "" : stay),
        obE: "Approved on: " + val("U2").chk + ". New check: " + B.id + ", " + B.per + ".",
        thr: M0.map(([a, b, c, d], i) => {
          const v = i === 2 && s.ob === "due" && past ? "0, overdue" : B.v[i],
            q = v.indexOf(", ");
          return {
            a,
            b,
            c: V2.fig ? V2.fig[i] : c,
            m: d,
            d: v === "Not judged" ? "\u2014" : q > 0 ? v.slice(0, q) : v,
            e: v === "Not judged" ? "Not judged" : q > 0 ? v[q + 2].toUpperCase() + v.slice(q + 3) : "Within",
          };
        }),
        lkL: [Object.assign(ex(true, s.lkO, "lkT1543"), { r: "", col: "", tog: () => set({ lkO: !s.lkO }) })],
        lk: s.lk,
        setLk: (e) => set({ lk: e.target.value }),
        lkP: LK[s.lk].p,
        lkC: LK[s.lk].c,
        lkR: LK[s.lk].r.map(([a, b, c]) => ({ a, b, c })),
        rec: () => {
          const used = Object.assign({}, s.used, { [s.ob]: 1 }),
            ck = s.ck + 5,
            gone = reach("U2").filter(waits).length;
          if (sus("U2"))
            act("Tried to record a check on a suspended use.", {
              rcm: "Not recorded. This use is suspended. Use “Bring a use back” to record its fix and new check.",
            });
          else if (s.used[s.ob])
            act("Tried to record the same check again.", {
              rcm: B.ok
                ? "This check has already been used for a renewal. A renewal needs a check that was not used before."
                : "This check is already recorded. Choose another one.",
            });
          else if (B.sus)
            act(
              "Recorded a check that suspends the version.",
              SU(s, "U2", byChk(B.sus, B.id, B.per), false, {
                used,
                rcm:
                  "Recorded. Both uses of this version are now suspended. " +
                  (gone ? pl(gone, "waiting result was", "waiting results were") + " cancelled." : "No result was waiting."),
              }),
            );
          else if (B.ok) {
            const v = {
              by: "M. Haddad",
              how: "renewal",
              fig: B.v.map((x) => x.split(", ")[0]),
              d: fd(ck),
              nx: fd(ck, 3),
              exp: fd(ck, 6),
              chk: B.id + ", " + B.per,
            };
            act(
              "Recorded a check within every limit.",
              Object.assign({}, CLR, {
                used,
                ck,
                late: false,
                vl: Object.assign({}, s.vl, { U2: v }),
                hs: [...s.hs, { t: tm(ck) + " · Payment delay v2.1 renewed by M. Haddad on check " + B.id + "." }],
                rcm:
                  "Recorded, and M. Haddad renewed the approval in this demo. The next review is " +
                  v.nx +
                  ", and the evidence is valid until " +
                  v.exp +
                  ".",
              }),
            );
          } else
            act(
              "Recorded a check that does not settle the review.",
              Object.assign(
                {
                  used,
                  ck,
                  rcm: "Recorded. It neither renews nor suspends the use. The review is " + (od ? "still late." : "still up to date."),
                },
                s.ob === "due" ? {} : { late: false, iM: s.late ? "" : s.iM },
              ),
            );
          foc("rc1543");
        },
        rcM: s.rcm,
        pu: s.pu,
        setPu: (e) => set({ pu: e.target.value, pE: "", puE: "", cf: false, pm: "" }),
        puE: s.puE,
        pw: s.pw,
        pwT: s.pw.trim(),
        setPw: (e) => set({ pw: e.target.value, pE: "", cf: false, pm: "" }),
        pE: s.pE,
        cfN: !s.cf,
        cfO: s.cf,
        cfK: (e) => {
          if (e.key === "Escape") cancel();
        },
        ask: () => {
          if (sus(s.pu)) {
            set({ puE: "This use is already suspended. Choose an active one.", pE: "", pm: "" });
            foc("pu1543");
            return;
          }
          if (!s.pw.trim()) {
            set({ pE: "Give a reason. It is kept with the case.", puE: "", pm: "" });
            foc("pw1543");
            return;
          }
          set({ cf: true, pm: "", pE: "", puE: "" });
          foc("cf1543");
        },
        rch: reach(s.pu).map((k) => ({
          t: US[k].t + " (" + US[k].v + ")" + (sus(k) ? ": already suspended, so this reason is added to its case" : ""),
        })),
        rcr: ((a) => (a.length ? a : [{ t: "No waiting result." }]))(
          s.rel.filter((r) => r.st === "sch" && reach(s.pu).includes(r.u)).map((r) => ({ t: r.id + ", due " + r.dt })),
        ),
        cancel,
        pause: () => {
          const why = s.pw.trim(),
            N = reach(s.pu).filter((k) => !sus(k)).length,
            A = reach(s.pu).length - N;
          if (!why || sus(s.pu)) {
            set({
              cf: false,
              pE: why ? "" : "Give a reason. It is kept with the case.",
              puE: why ? "This use is already suspended. Choose an active one." : "",
            });
            foc(why ? "pu1543" : "pw1543");
            return;
          }
          if (s.fs)
            act("The pause did not save.", {
              cf: false,
              fs: false,
              pm: "The pause was not saved. This pause changed nothing. Your reason is kept, so you can try again.",
            });
          else
            act(
              "Paused: " + US[s.pu].t + ".",
              SU(s, s.pu, byHand(why), false, {
                pw: "",
                pm:
                  "Paused in this demo. This pause suspended " +
                  pl(N, "use", "uses") +
                  (A ? " and added its reason to " + pl(A, "case that was", "cases that were") + " already open" : "") +
                  ". Nobody was notified.",
              }),
            );
          foc("ps1543");
        },
        pM: s.pm,
        noC: !nS,
        hasC: !!nS,
        cuL: IDS.filter(sus).map((k) => ch(k === cur, US[k].t, () => set({ cu: k, cm: "", mE: "", rmx: "", rw: US[k].val }))),
        cd: C
          ? [
              ["Case", C.id + ", opened " + C.why[0].at],
              ...C.why.map((w, i) => [
                "Fault" + (C.why.length > 1 ? " " + (i + 1) : ""),
                w.t[0].toUpperCase() + w.t.slice(1) + ". " + w.src + " Recorded " + w.at + ".",
              ]),
              ["Started with", C.oid === C.id ? "This use" : US[C.o].t + ", " + C.oid],
              ["Fix assigned to", C.asg ? C.asg.p + ", due " + C.asg.d : "Nobody yet"],
              ["Fix", C.fix ? C.fix + ", by " + C.fixBy : "None recorded"],
              [
                "New check",
                C.obs ? C.obs.id + ", within limits, covering cases up to " + C.obs.at + ", after the fix" : "None since the fix",
              ],
            ].map(([a, b]) => ({ k: a, v: b }))
          : [],
        asP: s.asP,
        setAsP: (e) => set({ asP: e.target.value }),
        asD: s.asD,
        setAsD: (e) => set({ asD: e.target.value }),
        asg: () => {
          if (C.fix) {
            act("Tried to assign a finished fix.", { cm: "The fix is already recorded, so there is nothing to assign." });
            foc("cs1543");
            return;
          }
          const d = fd(s.ck + Number(s.asD) * 1440);
          wCase(
            "Assigned a fix (proposed step).",
            () => ({ asg: { p: s.asP, d } }),
            "fix assigned to " + s.asP + ", due " + d + ".",
            "Assigned to " + s.asP + ", due " + d + ". Nobody was notified, and the use is still suspended.",
          );
        },
        rm: s.rmx,
        setRm: (e) => set({ rmx: e.target.value, mE: "" }),
        mE: s.mE,
        fix: () => {
          const t = s.rmx.trim(),
            by = C.asg ? C.asg.p : "R. Lindqvist";
          if (!t) {
            set({ mE: "Say what was fixed.", cm: "" });
            foc("rm1543");
            return;
          }
          wCase(
            "Recorded a fix.",
            () => ({ fix: t, fixBy: by, obs: null }),
            by + " recorded a fix, “" + t + "”.",
            "Fix recorded for " + C.id + " by " + by + ". The use is still suspended.",
            { rmx: "" },
          );
        },
        nob: () => {
          if (!C.fix) {
            cr("A check only counts after the fix. Record what was fixed first.");
            return;
          }
          const id = "CHK-00" + (s.nchk + 1),
            by = US[cur].dev;
          wCase(
            "Recorded a new check within limits.",
            (ck) => ({ obs: { id, by, at: tm(ck) } }),
            by + " recorded new check " + id + ", within every limit.",
            "New check " + id + " recorded for " + C.id + " by " + by + ". The use is still suspended.",
            { nchk: s.nchk + 1 },
          );
        },
        rwL: Object.keys(ppl).map((a) => ch(a === rw, a + ", " + ppl[a].join(" and "), () => set({ rw: a, cm: "" }))),
        rein: () => {
          if (!C.fix) return cr("Not yet. Record what was fixed first.");
          if (!C.obs) return cr("Not yet. A new check, made after the fix, is needed.");
          if (rw !== "E. Novak") return cr(rw + " was already involved in this use, so a separate validator must approve its return.");
          if (C.oid !== C.id && IDS.some((k) => sus(k) && s.cs[k].id === C.oid))
            return cr("Not yet. The case that started this, " + C.oid + ", must be closed first.");
          const cs = Object.assign({}, s.cs),
            ck = s.ck + 5;
          delete cs[cur];
          act(
            "Brought back: " + US[cur].t + ".",
            Object.assign({}, CLR, {
              cs,
              ck,
              cu: IDS.find((k) => cs[k]) || cur,
              rw: "M. Haddad",
              vl: Object.assign({}, s.vl, {
                [cur]: {
                  by: rw,
                  how: "when it came back",
                  fig: NV,
                  d: fd(ck),
                  nx: fd(ck, 3),
                  exp: fd(ck, 6),
                  chk: C.obs.id + ", cases up to " + C.obs.at,
                },
              }),
              cm:
                US[cur].t +
                " is active again, approved by E. Novak. " +
                C.id +
                " is closed." +
                (waits(cur) ? "" : " Its cancelled result does not come back and must be scheduled again.") +
                (nS > 1
                  ? " Still suspended: " +
                    IDS.filter((k) => cs[k])
                      .map((k) => US[k].t)
                      .join("; ") +
                    "."
                  : ""),
              hs: [
                ...s.hs,
                { t: tm(ck) + " · " + C.id + " closed: E. Novak approved the return of “" + US[cur].t + "” on check " + C.obs.id + "." },
              ],
            }),
          );
          foc("cs1543");
        },
        cM: s.cm,
        hs: s.hs,
        hsN: !s.hs.length,
        i1: () => {
          if (sus("U2")) act("Outcomes arrived late.", { iM: "This use is already suspended, so nothing more happens." });
          else if (past)
            act("Tried to delay outcomes that are already late.", {
              iM:
                "Nothing changes. The outcomes of check " +
                OB.due.id +
                " were due by 17 Dec 2026 and are already late. That check has already led to a case.",
            });
          else
            act("Outcomes arrived late.", {
              late: true,
              iM: "No outcomes are known yet. They are due by 17 Dec 2026, so there is no case and the use stays active.",
            });
          foc("iv1543");
        },
        i1O: s.late,
        i1b: () => {
          act(
            "73 hours passed without outcomes.",
            SU(
              Object.assign({}, s, { ck: s.ck + 73 * 60 }),
              "U2",
              byChk("no outcomes were known 3 days after the check", OB.due.id, OB.due.per),
              false,
              { used: Object.assign({}, s.used, { due: 1 }), iM: "The outcomes are now late, so both uses of this version are suspended." },
            ),
          );
          foc("iv1543");
        },
        i2: () =>
          inject(
            "Customers changed.",
            "U2",
            byChk("the customer mix changed by 0.31; the limit is 0.20", "CHK-0047", "1 to 14 Dec 2026"),
            "Suspended. The customer mix moved by 0.31, and the limit is 0.20.",
          ),
        i3: () =>
          inject(
            "Past data was revised.",
            "U2",
            byChk("the baseline data was revised after approval", "CHK-0048", "1 to 14 Dec 2026"),
            "Suspended. The data behind the approval has changed, so the approval no longer describes it.",
          ),
        i4: () =>
          inject(
            "The loss limit was passed.",
            "U5",
            byChk("the loss was " + cts(LOSS.v) + "; the limit is " + cts(LOSS.l), "CHK-0049", "1 to 14 Dec 2026"),
            "Suspended by one cent: a loss of " +
              cts(LOSS.v) +
              " against a limit of " +
              cts(LOSS.l) +
              ". No backup exists, so new results are withheld.",
          ),
        i5: () =>
          inject(
            "Evidence ran out.",
            "U2",
            { t: "its evidence ran out on " + val("U2").exp, src: "It rested on check " + val("U2").chk + "." },
            "Suspended. This treats " +
              val("U2").exp +
              " as reached for the cash plan use only. " +
              (sus("U3")
                ? "The call list has its own evidence and its own case."
                : "The call list uses the same version but has its own evidence, so it stays active."),
            true,
          ),
        iM: s.iM,
        claims: IDS.filter((k) => k !== "U4").map((k) => {
          const x = shows(k);
          return { a: US[k].t, b: x[0], c: x[1] };
        }),
        rels: rels.map((r) => ({ a: r.id, b: nw ? US[r.u].t : LB.t, c: relT(r) })),
        again: need.length > 0,
        resch: () => {
          let i = s.nrel;
          const add = need.map((u) => ({ id: "REL-00" + ++i, u, st: "sch", dt: "20 Jan 2027" }));
          act("Scheduled new results.", {
            rel: [...s.rel, ...add],
            nrel: i,
            cm: "",
            rlm: "Scheduled " + add.map((r) => r.id).join(" and ") + " for 20 Jan 2027. The cancelled ones stay cancelled.",
          });
          foc("rl1543");
        },
        rlM: s.rlm,
        op3: s.op3,
        setOp3: (e) => set({ op3: e.target.value, om: "" }),
        op2: s.op2,
        setOp2: (e) => set({ op2: e.target.value, om: "" }),
        scope: () => {
          const m1 = s.op3 === "PD" ? US.U2.v : US.U1.v;
          if (s.op3 === "PD" && s.op2 === "plan")
            act("Checked a purpose: inside.", {
              om: sus("U2")
                ? "This purpose is approved for " + m1 + ", but the use is suspended."
                : "This purpose is approved for " + m1 + ".",
            });
          else {
            const id = [s.who, m1, s.op2].join("|");
            act("Checked a purpose: outside.", {
              fl: Object.assign({}, s.fl, { [id]: 1 }),
              om:
                "Outside the approved purpose of " +
                m1 +
                ". " +
                (s.fl[id] ? "This request was already flagged." : "The request was flagged.") +
                " This answer does not list what is approved. Ask the decision owner if you need a new use.",
            });
          }
          foc("oc1543");
        },
        oM: s.om,
        flags: String(Object.keys(s.fl).length),
        srcL: [
          Object.assign(ex(true, s.srcO, "src1543"), {
            r: "",
            col: "",
            tog: () => set({ srcO: !s.srcO }),
            d: [
              ["Uses: " + IDS.length, "useId, versionId, decisionOwner, developer, validator. Recorded demo data."],
              ["Review: " + (od ? late : "up to date"), "nextReviewAt compared with the demo clock. Worked out here."],
              ["Suspended: " + nS, "status and case history. Simulated here."],
              ["Waiting results: " + nR, "releases with the state “scheduled”. " + (rlSim ? "Simulated here." : "Recorded demo data.")],
              ["Limits", "thresholds: criteria, sourceMaxAgeHours, minimumSample, labels. Demo values set on 3 Aug 2026."],
              ["Check results", "observations: value, limit, unit and period. Simulated here."],
              ["Backup", "fallbackUseId, releaseId, releasedAt, evidenceExpiresAt. Recorded demo data."],
              ["Fix and due date", "No field exists yet for a person or a date. Proposed, not in the product."],
            ].map(([a, b]) => ({ k: a, v: b })),
          }),
        ],
        lb1: () => {
          act("Opened an ID from outside this organisation.", { lm: "Not found." });
          foc("lm1543");
        },
        lb2: () => {
          act("Opened an ID that does not exist.", { lm: "Not found." });
          foc("lm1543");
        },
        lM: s.lm,
        who: s.who,
        setWho: (e) => sw(s.og, e.target.value, "Viewing as " + (e.target.value === "JP" ? "J. Park" : "M. Haddad") + "."),
        og: s.og,
        setOg: (e) => sw(e.target.value, s.who, "Switched organisation."),
        fs: s.fs,
        fsF: () => set({ fs: !s.fs }),
        usTag: nw && (s.hs.length || Object.keys(s.fl).length) ? "Simulated here" : "Recorded demo data",
        rlTag: nw && rlSim ? "Simulated here" : "Recorded demo data",
        hdP: nw && !["denied", "loading"].includes(s.tab),
        back: {
          next: this.back(SU(START(), "U2", byHand("Review is late"), false), "top1543"),
          emp: this.back({ op: "U1" }, "uU1"),
          den: this.back({ who: "JP" }, "top1543"),
          stale: this.back({ ob: "stale" }, "ob21543"),
          rec: this.back(
            { pw: "Review is late", pm: "The pause was not saved. This pause changed nothing. Your reason is kept, so you can try again." },
            "ps1543",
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
