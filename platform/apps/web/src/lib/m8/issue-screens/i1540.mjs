// #1540 Provider and developer comparison with appeal path: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const CN = { NL: "NL-A v5", DL: "DL-B v2", b13: "MDL-0007 v1.3, build b13", CR: "CR-ALT 2.1" },
  SH = { b13: "b13", CR: "CR-ALT" },
  CE = [
    ["NL", "b13"],
    ["NL", "CR"],
    ["DL", "b13"],
    ["DL", "CR"],
  ];
const FL = { 30: ["DLb13", "feed"], 31: ["DLb13", "feed"], 32: ["NLb13", "build"], 33: ["NLCR", "cause unknown"] },
  LAT = { NLb13: 3.1, NLCR: 2.4, DLb13: 3.3, DLCR: 2.6 },
  CST = { NLb13: 4, NLCR: 3, DLb13: 5, DLCR: 3 };
const B2 = (i) => "B-" + String(i).padStart(2, "0");
const er0 = (f, b, i, ag) => {
  const p = (i - 15) * 600,
    n = i % 4 === 0,
    nl = 41200 + p + (b === "CR" ? (n ? -2100 : 9500) : 0);
  return f === "NL" ? nl : ag ? nl + 3000 : 46100 + p + (b === "b13" ? (n ? -2300 : 9300) : 0);
};
const CO = (i) => new Date(Date.UTC(2024, i, 0)).getUTCDate() + " " + MO[(i - 1) % 12] + " " + (2024 + Math.floor((i - 1) / 12)),
  DAY = (n, k) => {
    const d = new Date(Date.UTC(2026, 9, 7 * n + 12 + k));
    return d.getUTCDate() + " " + MO[d.getUTCMonth()] + " " + d.getUTCFullYear();
  },
  EV = { a: "EV-0041, feed outage notice", b: "EV-0042, corrected month-end cash file" };
const sgn = (a, b) => {
  const n = a + b,
    k = Math.min(a, b);
  let c = 1,
    t = 0;
  for (let i = 0; i <= k; i++) {
    t += c;
    c = (c * (n - i)) / (i + 1);
  }
  return Math.min(1, (2 * t) / Math.pow(2, n));
};
const TC = (n) => ({ 29: 2.0484, 27: 2.0555 })[n] || 2.05;
const study = (rm, ag, min) => {
  const all = [];
  for (let i = 1; i <= 33; i++) if (!rm.includes(i)) all.push(i);
  const ok = all.filter((i) => !FL[i]),
    n = ok.length,
    c = {};
  CE.forEach(([f, b]) => {
    const x = ok.map((i) => er0(f, b, i, ag)),
      m = x.reduce((a, v) => a + v, 0) / n,
      sd = Math.sqrt(x.reduce((a, v) => a + (v - m) * (v - m), 0) / (n - 1)),
      h = (TC(n) * sd) / Math.sqrt(n);
    c[f + b] = { m, lo: m - h, hi: m + h, att: all.length, fail: all.filter((i) => FL[i] && FL[i][0] === f + b).length };
  });
  const w = {};
  ["NL", "DL"].forEach((f) => {
    const a = ok.filter((i) => er0(f, "b13", i, ag) < er0(f, "CR", i, ag)).length;
    w[f] = { a, b: n - a, p: sgn(a, n - a), d: c[f + "b13"].m - c[f + "CR"].m };
  });
  const y = [];
  if (n < min) y.push("few");
  if (w.NL.a > w.NL.b !== w.DL.a > w.DL.b) y.push("flip");
  if (w.NL.p > 0.05 || w.DL.p > 0.05) y.push("same");
  return { all, ok, n, c, w, y, min };
};
const WHY = {
  few: (s) => ["Too few blocks.", s.n + " counted; this demo asks for at least " + s.min + "."],
  flip: () => ["The better build changes with the feed.", "b13 does better on one feed and CR-ALT on the other."],
  same: () => ["The difference is not clear.", "It could be chance on at least one feed."],
};
const AG = study([], true, 29);
const TCX = {
  few: [
    "Rank withheld: too few blocks",
    AG.n + " blocks finished. The minimum in this case is 30, and the repeat delivery of one block does not count twice.",
    "too_few_blocks",
  ],
  cut: ["Rank withheld: cutoffs differ", "One pair saw later data in B-05, so its error is not comparable.", "cutoffs_differ"],
  cls: [
    "Rank withheld: different kinds of model",
    "A cash forecast and a revenue path generator (MDL-0015 v0.2) cannot share one error score.",
    "classes_differ",
  ],
  cond: ["Rank withheld: conditions differ", "Runtime, months, companies and target must be the same for every pair.", "conditions_differ"],
  mix: [
    "Rank withheld: feed revisions mixed",
    "A later DL-B revision needs its own study. The first study stays as it was.",
    "feed_revisions_mixed",
  ],
  flip: [
    "Rank withheld: the better build changes with the feed",
    "This is the recorded demo study: b13 does better on NL-A v5 and CR-ALT on DL-B v2.",
    "winner_changes_with_feed",
  ],
  agree: [
    "Ranked: 1. b13, 2. CR-ALT",
    "If both feeds agreed, b13 would have the lower error in " +
      AG.w.NL.a +
      " of " +
      AG.n +
      " blocks on each. A split this uneven would be unlikely by chance (p = " +
      AG.w.NL.p.toFixed(3) +
      ").",
    "nothing withheld",
  ],
};
const START = () => ({
  fd: "NL",
  st: [{ id: "STY-0112", rm: [], rt: 0, ap: [], up: -1 }],
  si: 0,
  fl: "inc",
  dm: "",
  tc: "flip",
  dir: "p",
  op: "",
  spP: false,
  sdD: false,
  v3: false,
  mv: 1,
  pm: "",
  pr: 0,
  ap: null,
  ab: "fail",
  ag: "",
  ev: "",
  abE: "",
  agE: "",
  evE: "",
  ad: "",
  ac: "",
  ar: "",
  adE: "",
  acE: "",
  arE: "",
  am: "",
  hs: [],
  dc: [],
  cfl: [],
  src: false,
  xm: "",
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
    const S = s.st[s.si],
      R = study(S.rm, false, 29),
      W = R.w[s.fd],
      bw = W.a > W.b ? "b13" : "CR",
      m0 = (n) => usd(Math.round(n)),
      fN = R.all.filter((i) => FL[i]),
      by = (t) => fN.filter((i) => FL[i][1] === t).length;
    const rep = S.rt,
      shB = (l) => l.map(B2).join(" and "),
      lst = s.fl === "inc" ? fN : s.fl === "f8" ? R.all.slice(0, 8) : R.all;
    const f = (i, c) => (FL[i] && FL[i][0] === c ? "Failed: " + FL[i][1] : m0(er0(c.slice(0, 2), c.slice(2), i, false)));
    const PV = [
      {
        k: "nl",
        t: "NL-A v5",
        s: "Data provider (demo)",
        d: [
          ["Coverage", "Jan 2024 to Sep 2026"],
          ["Delay", "1 day"],
          ["Revisions", "None in the study window"],
          ["Outages, last year", "0"],
          ["Allowed use", "Evaluation on synthetic data only"],
          ["Area", "Fictional EU region"],
          ["In a study", "Yes: STY-0112"],
        ],
      },
      {
        k: "dl",
        t: "DL-B v2",
        s: "Data provider (demo)",
        d: [
          ["Coverage", "Jan 2024 to Sep 2026"],
          ["Delay", "9 days for receivables"],
          ["Revisions", "3 in the study window, to receivables"],
          ["Outages, last year", "1, for 4 hours"],
          ["Allowed use", "Evaluation on synthetic data only"],
          ["Area", "Fictional EU region"],
          ["In a study", "Yes: STY-0112"],
        ],
        sp: 1,
      },
    ].concat(
      s.v3
        ? [
            {
              k: "d3",
              t: "DL-B v3",
              s: "Released after the study",
              no: 1,
              d: [
                ["In a study", "No study yet, so no result"],
                ["Effect on STY-0112", "None. It keeps DL-B v2"],
              ],
            },
          ]
        : [],
    );
    const DV = [
      {
        k: "cr",
        t: "CR-ALT 2.1" + (s.mv > 1 ? ", listing 1" : ""),
        s: "Developer build (demo)",
        d: [
          ["Maintainer", "K. Sato" + (s.mv > 1 ? ", until the handover" : "")],
          ["Signed build", "2.1, the one studied"],
          ["Meant for", "Monthly cash forecasts"],
          ["Depends on", "4 pinned packages"],
          ["Support", "Until 30 Jun 2027"],
          ["Results", "STY-0112"],
        ],
        sd: 1,
      },
    ].concat(
      s.mv > 1
        ? [
            {
              k: "c2",
              t: "CR-ALT 2.1, listing 2",
              s: "Developer build (demo)",
              no: 1,
              d: [
                ["Maintainer", "L. Moreau, since the handover"],
                ["Signed build", "New signature; not studied"],
                ["Meant for", "Monthly cash forecasts"],
                ["Results", "None. STY-0112 stays with listing 1"],
              ],
            },
          ]
        : [],
      [
        {
          k: "mv",
          t: "MDL-0007 v1.3, build b13",
          s: "Developer build (demo)",
          d: [
            ["Maintainer", "A. Ribeiro"],
            ["Signed build", "b13, the one studied"],
            ["Meant for", "Cash flow and runway"],
            ["Depends on", "No outside packages (demo)"],
            ["Support", "Until 30 Jun 2027 (demo)"],
            ["Results", "STY-0112"],
          ],
        },
      ],
    );
    const PR = [
      ["NL", "b13"],
      ["NL", "CR"],
      ["DL", "b13"],
      ["DL", "CR"],
    ]
      .map(([a, b]) => ({
        t: CN[a] + " with " + SH[b] + (b === "CR" && s.mv > 1 ? " (listing 1)" : ""),
        w: "Average error USD " + m0(R.c[a + b].m),
      }))
      .concat(
        [{ t: "DL-B v2 with MDL-0015 v0.2", w: "Cannot be chosen: it generates revenue paths, a different kind of model", x: 1 }],
        s.v3 ? [{ t: "DL-B v3 with either build", w: "Cannot be chosen: no comparable study", x: 1 }] : [],
      );
    const A = s.ap,
      fB = s.ab === "fail" ? [30, 31] : [7, 19],
      clr = { dm: "", am: "", abE: "", agE: "", evE: "" },
      NM = { ks: "K. Sato", ar: "A. Ribeiro", lm: "L. Moreau", mh: "M. Haddad", po: "P. Osei" },
      fixed = s.st.some((x) => x.up === s.si);
    const past = s.dc.find((x) => x.k === s.ab),
      both = ["fail", "done"].every((k) => s.dc.some((x) => x.k === k)),
      out0 = !!A && ["mh", "po"].every((k) => s.cfl.some((x) => x.who === k));
    const file = () => {
      const e = { abE: "", agE: "", evE: "", am: "" },
        d = past;
      if (d)
        e.abE =
          shB(fB) +
          (fB.some((b) => S.rm.includes(b)) ? " are not in the study shown. They" : "") +
          " were already decided in " +
          s.st[d.si].id +
          ": appeal " +
          d.n +
          " was " +
          (d.u ? "upheld" : "refused") +
          " by " +
          NM[d.who] +
          " on " +
          DAY(d.n, 2) +
          ". " +
          (both ? "No other blocks are open to appeal in this demo." : "Choose other blocks.") +
          " Whether new evidence can reopen a decision is for the owner to settle.";
      if (!e.abE && !s.ag.trim()) e.agE = "Say why these blocks are wrong.";
      if (!e.abE && !s.ev) e.evE = "Choose the evidence that supports the appeal.";
      if (e.abE || e.agE || e.evE) {
        set(e);
        foc(e.abE ? "ab1540" : e.agE ? "ag1540" : "ev1540");
        return;
      }
      const n = s.dc.length + 1;
      act(
        "Filed an appeal on " + shB(fB) + " in " + S.id + ".",
        Object.assign(e, {
          ap: { n, si: s.si, bl: fB, k: s.ab, ag: s.ag.trim(), ev: s.ev, cf: [] },
          am: "Filed. The blocks counted in " + S.id + " do not change while the appeal is under review.",
          hs: [
            ...s.hs,
            {
              h: DAY(n, 0) + ", " + S.id + ".",
              t: "Appeal " + n + ": K. Sato disputed " + shB(fB) + ". Reason: “" + s.ag.trim() + "”. Evidence: " + EV[s.ev] + ".",
            },
          ],
        }),
      );
      foc("ap1540");
    };
    const dec = (u) => {
      const e = { adE: "", acE: "", arE: "", am: "" },
        w = NM[s.ad],
        P = s.st[A.si],
        inv0 = { ks: "filed this appeal", ar: "owns one of the two builds", lm: "maintains CR-ALT now" }[s.ad],
        old = A.cf.includes(s.ad) || s.cfl.some((x) => x.who === s.ad),
        cz = s.cfl.find((x) => x.who === s.ad),
        yes = s.ac === "yes" && !inv0 && !!w;
      if (!w) e.adE = "Choose who decides.";
      else if (inv0) e.adE = w + " " + inv0 + ", so someone else must decide. No new study was made.";
      else if (old)
        e.adE =
          w +
          " declared a conflict on " +
          (cz.n === A.n ? "this appeal" : "appeal " + cz.n + ", " + DAY(cz.n, 1)) +
          ": advised the DL-B provider. DL-B is in every study here, so someone else must decide. No new study was made.";
      else if (yes)
        e.acE =
          w +
          " declared a conflict, so someone else must decide. The declaration is kept in the history and applies to later appeals. No new study was made.";
      if (!inv0 && !old && !yes) {
        if (!s.ac) e.acE = "Say whether the person deciding has a conflict.";
        if (!s.ar.trim()) e.arE = "Give a reason. It is kept with the decision.";
      }
      if (e.adE || e.acE || e.arE) {
        const o = Object.assign({}, e),
          tag = s.ad;
        if ((inv0 && !old) || (yes && !old)) {
          const why = inv0 ? w + " " + inv0 : w + " declared a conflict: advised the DL-B provider";
          o.ap = Object.assign({}, A, { cf: [...A.cf, tag] });
          if (yes) o.cfl = [...s.cfl, { who: tag, n: A.n }];
          o.hs = [...s.hs, { h: DAY(A.n, 1) + ", " + P.id + ".", t: "Appeal " + A.n + ": decision not accepted. " + why + "." }];
          act("Decision on appeal " + A.n + " not accepted. " + why + ".", o);
        } else set(o);
        foc(o.cfl && o.cfl.length > 1 ? "nr1540" : e.adE ? "ad1540" : e.acE ? "ac1540" : "ar1540");
        return;
      }
      const ids = shB(A.bl),
        aps = [...P.ap, A.n],
        nid = "STY-0112, after appeal" + (aps.length > 1 ? "s " : " ") + aps.join(" and "),
        done = {
          ap: null,
          dm: "",
          ag: "",
          ev: "",
          ad: "",
          ac: "",
          ar: "",
          adE: "",
          acE: "",
          arE: "",
          dc: [...s.dc, { n: A.n, si: A.si, k: A.k, u, who: s.ad }],
          hs: [
            ...s.hs,
            {
              h: DAY(A.n, 2) + ", " + P.id + ".",
              t:
                "Appeal " +
                A.n +
                ": " +
                w +
                (u ? " upheld" : " refused") +
                " it, no conflict declared. Reason: “" +
                s.ar.trim() +
                "”. " +
                (u ? "New study without " + ids + ": " + nid + "." : "No new study."),
            },
          ],
        };
      if (u) {
        const rm = [...P.rm, ...A.bl],
          N = study(rm, false, 29),
          st = [...s.st, { id: nid, rm, rt: P.rt, ap: aps, up: A.si }];
        act(
          "Upheld appeal " + A.n + " on " + ids + " in " + P.id + ".",
          Object.assign(done, {
            st,
            si: st.length - 1,
            am:
              "Upheld. The new study, " +
              nid +
              ", counts " +
              N.n +
              " blocks" +
              (N.n < 29 ? ", below the 29 this demo asks for" : "") +
              ". " +
              (N.y.length ? "The rank is still withheld. " : "") +
              P.id +
              " is unchanged and can be opened above.",
          }),
        );
      } else
        act(
          "Refused appeal " + A.n + " on " + ids + " in " + P.id + ".",
          Object.assign(done, {
            am: "Refused. " + P.id + " still counts " + study(P.rm, false, 29).n + " blocks and no new study was made.",
          }),
        );
      foc("ap1540");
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
        kB: R.n + " of " + R.all.length,
        kBs: R.all.length - R.n + " unfinished" + (rep ? "; B-01 on NL-A v5 with b13 delivered " + (rep + 1) + " times, counted once" : ""),
        kR: "Withheld",
        kRs: R.y.includes("flip") ? "the better build changes with the feed" : "see the reasons",
        kF: String(fN.length),
        kFs: "feed " + by("feed") + ", build " + by("build") + ", runtime 0, unknown " + by("cause unknown"),
        kA: A ? "Under review" : s.dc.length ? "Decided" : "None",
        kAs: A
          ? shB(A.bl) + " in " + s.st[A.si].id + (out0 ? "; no independent reviewer left" : "")
          : s.dc.length
            ? s.dc.length + " on record"
            : "none filed",
        cmpT: s.tab !== "empty",
        empT: s.tab === "empty",
        same:
          "Held the same for all four pairs: runtime Demo-1, month-end cutoffs from " +
          CO(1) +
          " to " +
          CO(33) +
          ", the same 12 fictional companies, and closing cash in USD as the target.",
        feeds: ["NL", "DL"].map((k) =>
          ch(s.fd === k, CN[k], () => {
            set({ fd: k });
          }),
        ),
        win: "On " + CN[s.fd] + ", " + SH[bw] + " has the lower error in " + Math.max(W.a, W.b) + " of " + R.n + " blocks.",
        winS:
          "On average its error is USD " +
          m0(Math.abs(W.d)) +
          " lower. On the other feed, " +
          SH[bw === "b13" ? "CR" : "b13"] +
          " does better.",
        many: s.st.length > 1,
        vers: s.st.map((x, i) =>
          ch(s.si === i, x.id, () => {
            act("Opened " + x.id + ".", Object.assign({}, clr, { si: i }));
            foc("w1540");
          }),
        ),
        iv: CE.map(([a, b]) => {
          const c = R.c[a + b],
            q = (v) => ((v - 35000) / 250).toFixed(2) + "%";
          return {
            n: CN[a] + ", " + SH[b],
            l: q(c.lo),
            w: ((c.hi - c.lo) / 250).toFixed(2) + "%",
            m: q(c.m),
            c: b === "b13" ? "var(--prit)" : "var(--wa)",
          };
        }),
        cells: CE.map(([a, b]) => {
          const c = R.c[a + b],
            x = a + b === "NLb13" ? rep : 0,
            t = c.att + x;
          return {
            n: CN[a] + ", " + SH[b],
            e: m0(c.m) + " (" + m0(c.lo) + " to " + m0(c.hi) + ")",
            f: c.fail + " of " + t,
            t: LAT[a + b].toFixed(1) + " s",
            c: "USD " + ((t * CST[a + b]) / 100).toFixed(2),
          };
        }),
        rkT: "Rank withheld for " + S.id,
        rkP: "No overall winner is shown.",
        why: R.y.map((y) => {
          const q = WHY[y](R);
          return { t: q[0], d: q[1] };
        }),
        avg:
          "Averaged over both feeds, b13 is at USD " +
          m0((R.c.NLb13.m + R.c.DLb13.m) / 2) +
          " and CR-ALT at " +
          m0((R.c.NLCR.m + R.c.DLCR.m) / 2) +
          ". That hides a gap of " +
          m0(Math.abs(R.w.NL.d)) +
          " one way and " +
          m0(Math.abs(R.w.DL.d)) +
          " the other.",
        flt: [
          ["inc", "Unfinished"],
          ["f8", "First 8"],
          ["all", "All"],
        ].map(([k, t]) => ch(s.fl === k, t, () => set({ fl: k }))),
        blT:
          lst.length +
          " shown, from " +
          S.id +
          ". " +
          R.all.length +
          " planned, " +
          (R.all.length - R.n) +
          " unfinished, " +
          R.n +
          " counted.",
        blocks: lst.map((i) => ({
          b: B2(i),
          co: CO(i),
          ru: String(4 + (i === 1 ? rep : 0)),
          a1: f(i, "NLb13"),
          a2: f(i, "NLCR"),
          a3: f(i, "DLb13"),
          a4: f(i, "DLCR"),
        })),
        again: () => {
          const o = { xm: "" };
          if (fixed) o.dm = "Refused. " + S.id + " is fixed, because a later study was made from it. Open the later study to try this.";
          else {
            const t = R.c.NLb13.att + rep + 1;
            o.st = s.st.map((x, i) => (i === s.si ? Object.assign({}, x, { rt: x.rt + 1 }) : x));
            o.dm =
              "B-01 on NL-A v5 with b13 arrived again with the same error. That pair now has " +
              t +
              " runs and a total cost of USD " +
              ((t * CST.NLb13) / 100).toFixed(2) +
              ". " +
              S.id +
              " still counts " +
              R.n +
              " blocks.";
          }
          act(fixed ? "Tried to deliver B-01 again to " + S.id + "." : "Delivered B-01 again.", o);
          foc("d1540");
        },
        bad: () => {
          act("Tried to deliver B-01 with a different error.", {
            xm: "",
            dm: "Refused. A repeat delivery of B-01 must carry the same error. " + S.id + " is unchanged.",
          });
          foc("d1540");
        },
        dMsg: s.dm,
        tc: s.tc,
        setTc: (e) => set({ tc: e.target.value }),
        tcT: (s.tc === "flip" ? "" : "Example, not this study. ") + TCX[s.tc][0],
        tcP: TCX[s.tc][1] + " Proposed rule name: " + TCX[s.tc][2] + ".",
        dirs: [
          ["p", "Data providers"],
          ["d", "Developers"],
        ].map(([k, t]) => ch(s.dir === k, t, () => set({ dir: k, op: "", pm: "" }))),
        list: (s.dir === "p" ? PV : DV).map((x) => {
          const on = x.sp ? s.spP : x.sd ? s.sdD : false;
          return Object.assign(ex(x.k, s.op, "l" + x.k), {
            t: x.t,
            s: x.s,
            r: x.no ? "Unrated" : "In STY-0112",
            col: "var(--prit)",
            tog: () => set({ op: s.op === x.k ? "" : x.k, pm: "" }),
            d: x.d
              .map(([k, v]) => ({ k, v }))
              .concat(
                x.sp
                  ? [{ k: "Sponsored", v: s.spP ? "Yes, disclosed here" : "No" }]
                  : x.sd
                    ? [{ k: "Says of itself", v: s.sdD ? "“Certified accurate”; not checked" : "Nothing" }]
                    : [],
              ),
            tg: !!(x.sp || x.sd),
            tgT: (x.sp ? "Sponsored (demo): " : "Self-declared claim (demo): ") + (on ? "on" : "off"),
            tgP: on ? "true" : "false",
            tgF: () => {
              act(
                (x.sp ? "Sponsored status " : "Self-declared claim ") + (on ? "off." : "on."),
                Object.assign(x.sp ? { spP: !on } : { sdD: !on }, {
                  pm: "Only the disclosure line changed. Errors, block counts and the withheld rank are the same.",
                }),
              );
              foc("pm1540");
            },
          });
        }),
        pMsg: s.pm,
        pairs: PR.map((x, i) => ({
          t: x.t,
          w: x.w,
          on: s.pr === i ? "true" : "false",
          no: x.x ? "true" : "false",
          bd: x.x ? "1px dashed var(--control-border)" : s.pr === i ? "2px solid var(--prit)" : "1px solid var(--control-border)",
          bg: s.pr === i ? "var(--s3)" : "transparent",
          fg: x.x ? "var(--mu)" : "var(--tx)",
          go: x.x ? () => {} : () => set({ pr: i }),
        })),
        prT: "Looking at " + PR[s.pr].t + ". It has study evidence, but no overall rank.",
        stT: s.si || rep ? "Simulated here" : "Recorded demo data",
        apNew: !A,
        apOpen: !!A,
        apDec: !!A && !out0,
        apOut: out0,
        nrT: out0
          ? "No independent reviewer is left. M. Haddad and P. Osei have both declared a conflict. Appeal " +
            A.n +
            " stays open until another reviewer is named. Who names one is for the owner to settle. No new study was made."
          : "",
        apT: A
          ? "Appeal " +
            A.n +
            ", filed on " +
            DAY(A.n, 0) +
            " by K. Sato, who " +
            (s.mv > 1 ? "maintained CR-ALT at listing 1, the one studied," : "maintains CR-ALT,") +
            " against blocks " +
            shB(A.bl) +
            " in " +
            s.st[A.si].id +
            ". Reason: “" +
            A.ag +
            "”. Evidence: " +
            EV[A.ev] +
            ". The decision applies to " +
            s.st[A.si].id +
            ", whichever study is on screen."
          : "",
        ab: s.ab,
        setAb: (e) => set({ ab: e.target.value, abE: "", am: "" }),
        ag: s.ag,
        setAg: (e) => set({ ag: e.target.value, agE: "", am: "" }),
        ev: s.ev,
        setEv: (e) => set({ ev: e.target.value, evE: "", am: "" }),
        abE: s.abE,
        agE: s.agE,
        evE: s.evE,
        file,
        mvA: s.mv < 2,
        mvB: s.mv > 1,
        ad: s.ad,
        setAd: (e) => set({ ad: e.target.value, ac: "", ar: "", adE: "", acE: "", arE: "", am: "" }),
        ac: s.ac,
        setAc: (e) => set({ ac: e.target.value, acE: "", am: "" }),
        ar: s.ar,
        setAr: (e) => set({ ar: e.target.value, arE: "", am: "" }),
        adE: s.adE,
        acE: s.acE,
        arE: s.arE,
        uph: () => dec(true),
        ref: () => dec(false),
        aMsg: s.am,
        apHas: s.hs.length > 0,
        hist: s.hs,
        srcs: [
          Object.assign(ex("y", s.src ? "y" : "", "src1540"), {
            r: s.src ? "Hide" : "Show",
            col: "var(--prit)",
            tog: () => set({ src: !s.src }),
          }),
        ],
        srcT: [
          ["Error, B-01 on NL-A v5 with b13", "USD " + m0(er0("NL", "b13", 1, false)), "error", "Recorded demo data"],
          [
            "Average error and blocks won",
            "USD " + m0(R.c[s.fd + bw].m) + ", " + Math.max(W.a, W.b) + " of " + R.n,
            "Calculated from error",
            "Calculated here from the counted blocks",
          ],
          ["Month-end cutoff, B-01", CO(1), "cutoff", "Recorded demo data"],
          ["Cause of failure, B-32", S.rm.includes(32) ? "Not in this study" : FL[32][1], "failureLayer", "Recorded demo data"],
          [
            "Total cost, NL-A v5 with b13",
            "USD " + (((R.c.NLb13.att + rep) * CST.NLb13) / 100).toFixed(2),
            "costMinor",
            "Calculated here: runs times cost per run",
          ],
          ["Delay, DL-B v2", "9 days", "medianDelayHours", "Demo provider profile; 9 days is " + 9 * 24 + " hours"],
          ["Sponsored, DL-B v2", s.spP ? "Yes" : "No", "sponsored", "Simulated here with the Directory control"],
          [
            "Conflict of interest",
            A && s.ac ? (s.ac === "yes" ? "Declared" : "None") : "Not stated yet",
            "deciderConflict",
            "Simulated here in the appeal form",
          ],
        ].map(([a, b, c, d]) => ({ a, b, c, d })),
        v3T: s.v3 ? "yes" : "no",
        v3P: s.v3 ? "true" : "false",
        v3F: () => {
          act(s.v3 ? "DL-B v3 taken back out." : "DL-B v3 released.", {
            v3: !s.v3,
            dm: "",
            pm: "",
            xm: s.v3 ? "" : "DL-B v3 is listed as unrated. STY-0112 still uses v2 and has not changed.",
            dir: "p",
          });
          if (!s.v3) foc("x1540");
        },
        mix: () => {
          act("Tried to add DL-B v3 rows to " + S.id + ".", {
            dm: "",
            xm: s.v3
              ? "Refused a rank: one study cannot mix two revisions of a feed. DL-B v3 needs its own study."
              : "DL-B v3 is not released yet, so it has no rows to add.",
          });
          foc("x1540");
        },
        mnt: () => {
          if (s.mv > 1)
            act("Tried to change the CR-ALT maintainer again.", {
              dm: "",
              xm: "CR-ALT has already changed maintainer. Use Reset demo to go back.",
            });
          else
            act("CR-ALT changed maintainer.", {
              mv: 2,
              dir: "d",
              op: "c2",
              dm: "",
              pm: "",
              adE: "",
              xm: "CR-ALT has a new listing, with a new maintainer and a new signature. The study stays with listing 1, which is still in the directory. This step is proposed and does not exist in the product.",
            });
          foc("x1540");
        },
        xMsg: s.xm,
        back: {
          next: this.back({ fl: "inc" }, "bl1540"),
          emp: this.back({}, "w1540"),
          den: this.back({}, "w1540"),
          stale: this.back({ v3: true, dir: "p", op: "d3" }, "ld3"),
          rec: this.back({}, "w1540"),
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
