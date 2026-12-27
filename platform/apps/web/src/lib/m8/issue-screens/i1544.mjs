// #1544 Scenario Studio stress and reverse-stress modes: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const N0 = (v) => v.trim().replace(/,/g, ""),
  mz = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const path = (gr, av, late) => {
  let c = 5400000,
    o = [];
  const mg = av === "5" ? 0.7 : 0.72,
    j = 180000 * Math.pow(1 + gr / 100, 17),
    L = late === "m" ? j * mg : late === "a" ? j : 0;
  for (let i = 0; i < 24; i++) {
    let inn = 180000 * Math.pow(1 + gr / 100, i) * mg;
    if (i === 17) inn -= L;
    if (i === 19) inn += L;
    const op = 400000 * Math.pow(1.01, i);
    c += inn - op;
    o.push({ i, inn, op, c });
  }
  return o;
};
const first = (o, r) => o.find((x) => x.c < r),
  low = (o, h) => o.slice(0, h).reduce((a, x) => (x.c < a.c ? x : a));
const HIST = [1, 3, 13, 95, 229, 281, 248, 105, 20, 5],
  QU = [
    ["Lowest", "225.12"],
    ["1 in 100 is at or below", "735.36"],
    ["5 in 100 are at or below", "919.01"],
    ["25 in 100 are at or below", "1,135.37"],
    ["Half are at or below", "1,309.21"],
    ["75 in 100 are at or below", "1,486.05"],
    ["95 in 100 are at or below", "1,728.59"],
    ["Highest", "2,117.40"],
  ];
const PM = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
  BL = [800, 800, 1400, 800, 800, 800],
  KD = [
    { i: [1000, 1000, 1000, 1000, 1000, 1000], o: 0 },
    { i: [400, 400, 800, 800, 800, 800], o: 800 },
    { i: [1000, 720, 480, 790, 1110, 1000], o: 0 },
  ];
const FM = ["January", "February", "March", "April", "May", "June"],
  BT = BL.reduce((a, v) => a + v, 0),
  RUN = { 6: "RUN-2291", 2: "RUN-2292" };
const kd = (x) => {
  let b = 1000;
  return x.i.map((v, i) => {
    b += v - BL[i];
    return b;
  });
};
const kdT = (x) => {
  const b = kd(x),
    l = FM.filter((n, i) => b[i] < 500);
  return (
    (l.length
      ? "Below USD 500.00 in " + (l.length > 2 ? "every month from " + l[0] + " to " + l[l.length - 1] : l.join(" and ")) + ". "
      : "Never below USD 500.00. ") +
    "Closes at " +
    usd(b[5], 2) +
    "."
  );
};
const src = (gr, av) => (av === "4" && RUN[gr] ? "Recorded demo run " + RUN[gr] : "Proposed calculation");
const wr = (x) =>
  x.v === undefined
    ? x.r
    : "USD " +
      usd(x.v) +
      (x.R === null ? ", not checked against a reserve" : (x.v < x.R ? ", below" : ", not below") + " the reserve of USD " + usd(x.R));
const wm = (x) =>
  "Weighted closing cash is " + wr(x) + ". It is an average of three plans, not a forecast. Earlier comparisons are unchanged.";
const nx2 = () => ({
  n: 2,
  w: ["0.50", "0.30", "0.20"],
  av: "4",
  R: 250000,
  v: 0.5 * path(6, "4", "0")[23].c + 0.3 * path(3, "4", "0")[23].c + 0.2 * path(2, "4", "0")[23].c,
});
const WN = ["Baseline, 6%", "Custom, 3%", "Downside, 2%"],
  CN = ["Revenue and late payment", "Revenue and costs", "Late payment and costs"];
const START = () => ({
  md: "d",
  rv: "250,000",
  av: "4",
  gr: "2",
  dl: "0",
  st: "10",
  hz: "24",
  view: "chart",
  span: "9",
  wf: false,
  w: { a: "0.50", b: "0.30", c: "0.30" },
  wM: "",
  cp: [{ n: 1, w: ["0.50", "0.30", "0.30"], av: "4", R: 250000, r: "Withheld: the weights total 1.10" }],
  sm: "612",
  exO: false,
  tol: "0",
  sM: "",
  sk: "0",
  c: { a: "-0.60", b: "0.30", c: "0.20" },
  who: "AO",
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

    const rN = /^(\d{1,9}|\d{1,3}(,\d{3}){1,2})$/.test(s.rv.trim()) ? Number(N0(s.rv)) : null,
      rvE = rN === null ? "Enter whole dollars, zero or more, such as 250,000. Commas go after every three digits." : "",
      R = rN === null ? 0 : rN,
      A = path(6, s.av, "0"),
      D = path(Number(s.gr), s.av, s.dl),
      D0 = path(Number(s.gr), s.av, "0"),
      P = s.md === "b" ? A : D,
      fb = first(P, R),
      fz = P.find((x) => x.c < 0),
      hz = Number(s.hz),
      jp = s.who === "JP";
    const rev = (stp, h) => {
      let p = null;
      for (let k = 600; k >= 0; k -= stp) {
        const l = low(path(k / 100, s.av, "0"), h);
        if (l.c < R) return { k, l, p, f: first(path(k / 100, s.av, "0"), R) };
        p = { k, l };
      }
      return { k: null, p };
    };
    const E = rev(Number(s.st), hz),
      E24 = rev(1, 24),
      gT = (k) => (k / 100).toFixed(s.st === "10" ? 1 : 2),
      dL = { 0: "", m: ", June margin paid late", a: ", June revenue paid late" }[s.dl];
    const HR =
      E.k === null
        ? [
            "No tested growth falls below the reserve by " + mz(hz - 1),
            "Tested from 6% down to 0%. Even at 0% growth, the lowest month-end is USD " +
              usd(E.p.l.c) +
              ". Looking further ahead can change this.",
          ]
        : E.k === 600
          ? [
              "The reserve is already missed at 6% growth",
              "At the plan itself, cash is first below the reserve in " +
                mz(E.f.i) +
                ", at USD " +
                usd(E.f.c) +
                ". Slower growth leaves less cash, so nothing from 0% to 6% holds. Growth above 6% was not tested.",
            ]
          : [
              "Growth of " + gT(E.p.k) + "% holds the reserve. " + gT(E.k) + "% does not.",
              "That is " +
                ((600 - E.k) / 100).toFixed(s.st === "10" ? 1 : 2) +
                " points below the 6% plan, looking as far as " +
                mz(hz - 1) +
                ". At " +
                gT(E.k) +
                "%, cash is first below the reserve in " +
                mz(E.f.i) +
                "." +
                (s.av === "5" ? " Version 5 uses a 70% gross margin, not 72%." : ""),
            ];
    const wv = ["a", "b", "c"].map((k) => {
        const t = s.w[k].trim();
        return t === "" ? null : /^[-\u2212]?\d(\.\d{1,2})?$/.test(t) ? Math.round(Number(t.replace("\u2212", "-")) * 100) : NaN;
      }),
      bi = [(v) => Number.isNaN(v), (v) => v < 0, (v) => v === null].map((f) => wv.findIndex(f)).find((i) => i >= 0),
      bv = bi === undefined ? 0 : wv[bi],
      hard = bi !== undefined && bv !== null,
      wB =
        bi === undefined
          ? ""
          : (bv === null
              ? "A weight is missing"
              : Number.isNaN(bv)
                ? "Enter each weight as a number such as 0.30"
                : "A weight cannot be below zero") +
            ": " +
            WN[bi],
      wS = wv.reduce((a, v) => a + (v || 0), 0),
      wOk = !wB && wS === 100;
    const cl = [A, path(3, s.av, "0"), path(2, s.av, "0")].map((o) => o[23].c),
      avg = wOk ? wv.reduce((a, v, i) => a + v * cl[i], 0) / 100 : 0,
      top = s.cp[s.cp.length - 1],
      nw = (t) => (t.trim() === "" || t === "missing" ? "missing" : String(Number(t.trim().replace("\u2212", "-")))),
      same = top.av === s.av && ["a", "b", "c"].every((k, i) => nw(s.w[k]) === nw(top.w[i])),
      tw = top.w.join(" / "),
      bA = first(A, R);
    const only = (t, f) => () => {
      if (jp) {
        act("J. Park tried: " + t + ".", {
          wM: t[0] === "c" ? "J. Park can read these results but cannot make a comparison." : s.wM,
          sM: t[0] === "r" ? "J. Park can read these results but cannot repeat a run." : s.sM,
        });
        foc(t[0] === "c" ? "wm1544" : "sr1544");
      } else f();
    };
    const LO = -2000000,
      HI = 6000000,
      pc = (v) => 100 - ((v - LO) * 100) / (HI - LO),
      offT = R > HI,
      rY = rvE || offT ? -10 : pc(R),
      rR = rvE || R > 3000000;
    const CO = "Costs start at USD 400,000, grow 1% a month and stay above gross profit",
      MG = s.av === "5" ? " Version 5 uses a 70% gross margin, not 72%." : "";
    const cause =
      s.md === "b"
        ? (fb ? "Cause: c" + CO.slice(1) + ", even at the 6% plan. " : "") +
          "Cash is lowest in " +
          mz(low(A, 24).i) +
          ", at USD " +
          usd(low(A, 24).c) +
          "."
        : bA && fb && bA.i === fb.i
          ? "Cause: c" + CO.slice(1) + ". The 6% plan also falls below the reserve in " + mz(bA.i) + ", so slower growth is not the cause."
          : "Cause: revenue grows " +
            s.gr +
            "% a month instead of the planned 6%. " +
            CO +
            "." +
            (bA ? " The 6% plan falls below the reserve later, in " + mz(bA.i) + "." : "");
    const st0 = s.span === "24" ? 0 : Math.max(0, Math.min(15, (fb ? fb.i : 19) - 4)),
      PR = P.slice(st0, s.span === "24" ? 24 : st0 + 9);
    const tl = /^\d{1,4}$/.test(s.tol.trim()) ? Number(s.tol) : null,
      repF = (d) => () => {
        if (tl === null) {
          act("Tried to repeat the simulation: the largest difference allowed is not whole cents from 0 to 9999.");
          foc("tol1544");
          return;
        }
        const ok = d <= tl,
          n = s.sm;
        act("Repeated the simulation: " + (ok ? "reproduced" : "not reproduced") + ".", {
          sM:
            (ok ? "Reproduced. " : "Not reproduced. ") +
            "The largest difference is " +
            d +
            " cents and " +
            tl +
            (tl === 1 ? " is" : " are") +
            " allowed. Repeated with seed 1544 on code revision 60ad064aa." +
            (n === "612" ? " The 388 missing paths are still missing." : ""),
        });
        foc("sr1544");
      };
    const cv = ["a", "b", "c"].map((k) => {
        const t = s.c[k].trim().replace("\u2212", "-");
        return /^-?[01](\.\d{1,2})?$/.test(t) && Math.abs(Number(t)) <= 1 ? Number(t) : null;
      }),
      cE = cv.includes(null),
      cEr = (i) => (cv[i] === null ? CN[i] + ": enter a value from \u22121 to 1, with up to two decimals." : ""),
      cd = cE ? 0 : 1 + 2 * cv[0] * cv[1] * cv[2] - cv[0] * cv[0] - cv[1] * cv[1] - cv[2] * cv[2],
      KX = KD[Math.min(2, Number(s.sk))],
      kBad = s.sk === "3";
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
        kB: rvE ? "\u2014" : s.md === "r" ? (E.k === null ? "None" : mz(E.f.i)) : fb ? mz(fb.i) : "Never",
        kBs: rvE
          ? "enter a reserve"
          : s.md === "r"
            ? E.k === null
              ? "by " + mz(hz - 1) + ", growth 0% to 6%"
              : "at " + gT(E.k) + "% growth: USD " + usd(E.f.c)
            : (s.md === "b" ? "baseline, 6% a month" : s.gr + "% a month" + dL) + (fb ? ": USD " + usd(fb.c) : ""),
        kC: "USD " + usd((s.md === "d" ? D : A)[23].c),
        kCs:
          (s.md === "d" ? s.gr + "% growth" + dL + ", " : "baseline, ") +
          (s.md === "d" && s.dl !== "0"
            ? "proposed calculation"
            : src(s.md === "d" ? s.gr : "6", s.av)
                .toLowerCase()
                .replace("run-", "RUN-")),
        kG: rvE
          ? "\u2014"
          : E24.k === 600
            ? "None from 0% to 6%"
            : E24.p && E24.k !== null
              ? (E24.p.k / 100).toFixed(2) + "% a month"
              : "0%",
        kGs: E24.k === 600 && !rvE ? "to Dec 2028; growth above 6% was not tested" : "0.01-point steps, to Dec 2028",
        kW: top.v === undefined ? "Withheld" : same ? "USD " + usd(top.v) : "Out of date",
        kWs:
          top.v === undefined
            ? "comparison " + top.n + ": " + top.r.replace("Withheld: ", "") + (same ? "" : ". Compare again.")
            : same
              ? "comparison " + top.n + ": v" + top.av + ", " + tw
              : "comparison " + top.n + " gave USD " + usd(top.v) + " on v" + top.av + " with " + tw + ". Compare again.",
        tg:
          s.md === "r" || s.av === "5" || (s.md === "d" && (s.gr === "3" || s.dl !== "0"))
            ? "Proposed, not in the product"
            : "Cash from recorded demo run " + (s.md === "b" ? "RUN-2291" : "RUN-2292") + ", breach calculated here",
        tgP: s.av === "4" ? "Two recorded demo runs, one proposed" : "Proposed, not in the product",
        g2: s.av === "4" && s.dl === "0" ? "2 (RUN-2292)" : "2 (proposed)",
        modes: [
          ["b", "Baseline"],
          ["d", "Downside"],
          ["r", "Reverse stress"],
        ].map(([k, t]) => ch(s.md === k, t, () => set({ md: k }))),
        mD: s.md === "d",
        mB: s.md === "b",
        mR: s.md === "r",
        mE: s.md === "r" && !rvE,
        mC: s.md !== "r",
        rv: s.rv,
        setRv: (e) => set({ rv: e.target.value, wM: "" }),
        rvE,
        av: s.av,
        setAv: (e) => set({ av: e.target.value, wM: "" }),
        gr: s.gr,
        setGr: (e) => set({ gr: e.target.value }),
        dl: s.dl,
        setDl: (e) => set({ dl: e.target.value }),
        st: s.st,
        setSt: (e) => set({ st: e.target.value }),
        hz: s.hz,
        setHz: (e) => set({ hz: e.target.value }),
        hT: rvE
          ? "Enter a reserve to see the result"
          : s.md === "r"
            ? HR[0]
            : fb
              ? mz(fb.i) + ": cash falls to USD " + usd(fb.c)
              : "Never, through December 2028",
        hP: rvE
          ? "Closing cash does not depend on it. The breach month and slowest growth do."
          : s.md === "r"
            ? HR[1]
            : cause +
              MG +
              (s.md === "b" || s.dl === "0"
                ? ""
                : " " +
                  (s.dl === "m" ? "June\u2019s gross margin" : "June\u2019s revenue") +
                  " of USD " +
                  usd(D[19].inn - D0[19].inn) +
                  " arrives in mid-August. " +
                  (first(D0, R) && fb && first(D0, R).i === fb.i
                    ? "The delay does not change the month. "
                    : "Without the delay, cash would first fall below the reserve in " +
                      (first(D0, R) ? mz(first(D0, R).i) : "no month") +
                      ". ") +
                  "December closes the same.") +
              (fz ? " Cash is first below zero in " + mz(fz.i) + "." : ""),
        views: [
          ["chart", "Chart"],
          ["table", "Exact values table"],
        ].map(([k, t]) => ch(s.view === k, t, () => set({ view: k }))),
        vC: s.view === "chart",
        vT: s.view === "table",
        pA: pts(
          A.map((x) => x.c),
          LO,
          HI,
        ),
        pB:
          s.md === "d"
            ? pts(
                D.map((x) => x.c),
                LO,
                HI,
              )
            : "",
        dN: s.gr + "% a month" + dL,
        zy: rY.toFixed(2),
        zt: rY < 0 ? "4px" : "calc(" + rY.toFixed(2) + (rY < 12 ? "% + 4px)" : "% - 20px)"),
        zl: rR ? "auto" : "8px",
        zr: rR ? "8px" : "auto",
        zn: rvE || offT || base.narrow ? "" : "Reserve " + usd(R),
        zO: rvE
          ? "No reserve entered, so no reserve line is drawn."
          : offT
            ? "Reserve " + usd(R) + " is above the top of this chart."
            : base.narrow
              ? "The dotted line is the reserve, USD " + usd(R) + "."
              : "",
        chartAlt:
          "Month-end cash. Baseline starts at USD " +
          usd(A[0].c) +
          " and closes at " +
          usd(A[23].c) +
          "." +
          (s.md === "d"
            ? " At " +
              s.gr +
              "% growth it closes at " +
              usd(D[23].c) +
              (fb && !rvE ? " and is first below the reserve in " + mz(fb.i) : "") +
              "."
            : "") +
          (rvE ? "" : " The reserve is USD " + usd(R) + (offT ? ", above the top of the chart" : "") + "."),
        spans: [
          ["9", "Nine months around the result"],
          ["24", "All 24 months"],
        ].map(([k, t]) => ch(s.span === k, t, () => set({ span: k }))),
        rC: "Month-end cash, " + mz(PR[0].i) + " to " + mz(PR[PR.length - 1].i) + ", USD",
        rows: PR.map((x) => ({
          a: usd(A[x.i].c),
          m: mz(x.i),
          i: usd(x.inn),
          o: usd(x.op),
          c: usd(x.c),
          b: rvE ? "\u2014" : x.c < R ? "Yes" : "No",
        })),
        edC: E.k === 600 ? "The plan itself: 6% growth" : E.k === null ? "Lowest growth tested: 0%" : "The two steps on either side",
        edge: (E.k === null ? [E.p] : [E.p, E]).filter(Boolean).map((x) => ({
          g: gT(x.k),
          f: x.f ? mz(x.f.i) + ", USD " + usd(x.f.c) : "None",
          l: "USD " + usd(x.l.c),
          m: mz(x.l.i),
          r: x.l.c < R ? "Below the reserve" : "Holds",
        })),
        eP:
          E.k === null || E.k === 600
            ? ""
            : "These are the first tested steps that differ. The exact point between them is not known, and smaller steps or another end date give another answer.",
        plans: [
          ["Baseline, 6%", A, "6"],
          ["Custom, 3%", path(3, s.av, "0"), "3"],
          ["Downside, 2%", path(2, s.av, "0"), "2"],
        ].map(([a, o, q]) => {
          const z = o.find((x) => x.c < 0);
          return { a, e: src(q, s.av), b: usd(o[23].c), c: z ? String(z.i) : "24 or more", d: z ? mz(z.i) : "None" };
        }),
        w: s.w,
        sw: Object.fromEntries(["a", "b", "c"].map((k) => [k, (e) => set({ w: Object.assign({}, s.w, { [k]: e.target.value }), wM: "" })])),
        wEa: bi === 0 ? wB : "",
        wEb: bi === 1 ? wB : "",
        wEc: bi === 2 ? wB : "",
        wT: wB ? wB + "." : "Weights total " + (wS / 100).toFixed(2) + (wOk ? "." : ". They must total 1.00."),
        cmp: only("compare with weights", () => {
          const n = s.cp.length + 1,
            x = { n, w: [s.w.a, s.w.b, s.w.c].map((t) => t.trim() || "missing"), av: s.av, R: rN },
            r = wB ? wB[0].toLowerCase() + wB.slice(1) : wS !== 100 ? "the weights total " + (wS / 100).toFixed(2) : "";
          if (hard) {
            act("Tried to compare: " + r + ".", { wM: "Refused. " + wB + ". Nothing was saved." });
            foc(["wa1544", "wb1544", "wc1544"][bi]);
            return;
          }
          if (r) x.r = "Withheld: " + r;
          else {
            x.v = avg;
          }
          act("Made comparison " + n + ".", {
            cp: [...s.cp, x],
            wM: r ? "Weighted figure withheld: " + r + ". The plans and earlier comparisons are unchanged." : wm(x),
          });
          foc("wm1544");
        }),
        wM: s.wM,
        cmps: s.cp
          .slice()
          .reverse()
          .map((x) => ({
            t: "Comparison " + x.n + ": " + wr(x),
            d:
              "Weights " +
              x.w.join(" / ") +
              " for 6%, 3% and 2%. Assumptions v" +
              x.av +
              ", " +
              (x.R === null ? "no valid reserve entered" : "reserve USD " + usd(x.R)) +
              ". Simulation not included.",
          })),
        runs: [
          ["612", "612 of 1,000 finished"],
          ["1000", "All 1,000 finished"],
        ].map(([k, t]) => ch(s.sm === k, t, () => set({ sm: k, sM: "" }))),
        full: s.sm === "1000",
        part: s.sm === "612",
        sT: s.sm === "612" ? "No range is shown: 388 of 1,000 paths did not finish" : "Half of the paths close at or below USD 1,309.21",
        sP:
          s.sm === "612"
            ? "The missing paths might be the worst ones, so neither a low point nor a middle value is given."
            : "5 in 100 close at or below USD 919.01, and 120 of 1,000 fall below the reserve in some month. These are samples, not a worst case and not the chance of a real outcome. The middle path reconciles: 1,000.00 opening + " +
              usd(1309.21 - 1000 + BT, 2) +
              " received \u2212 " +
              usd(BT, 2) +
              " of bills = 1,309.21.",
        bT: usd(BT, 2),
        bars: HIST.map((v) => ({ h: Math.max(1, v / 2.81).toFixed(1) + "%" })),
        dist: QU.map(([a, b]) => ({ a, b })),
        bands: HIST.map((v, i) => ({ a: usd(200 * (i + 1)) + " to under " + usd(200 * (i + 2)), b: String(v) })),
        exO: s.exO,
        exT: s.exO ? "shown" : "hidden",
        exP: s.exO ? "true" : "false",
        exF: () => set({ exO: !s.exO }),
        exs: [{ a: "613 to 1,000", b: "The worker stopped (demo). Each number is kept with this reason." }],
        rep: only("repeat the simulation", repF(0)),
        rep4: only("repeat the simulation", repF(4)),
        tol: s.tol,
        setTol: (e) => set({ tol: e.target.value, sM: "" }),
        tE: tl === null ? "Enter whole cents from 0 to 9999." : "",
        sM: s.sM,
        sk: s.sk,
        setSk: (e) => set({ sk: e.target.value }),
        kOk: !kBad,
        kT: kBad ? "Refused. This history covers five months, but the scenarios cover six." : kdT(KX),
        kr: (() => {
          let b = 1000;
          return KX.i.map((v, i) => {
            b += v - BL[i];
            return { a: PM[i] + " 2027", b: usd(v, 2), c: usd(BL[i], 2), d: usd(b, 2) };
          });
        })(),
        kP2: kBad
          ? "Feb to Jun 2020 has no match for Jun 2027, so nothing was calculated. Add the missing month, then try again."
          : "Check: 1,000.00 opening + " +
            usd(
              KX.i.reduce((a, v) => a + v, 0),
              2,
            ) +
            " received \u2212 " +
            usd(BT, 2) +
            " of bills = " +
            usd(1000 + KX.i.reduce((a, v) => a + v, 0) - BT, 2) +
            "." +
            (KX.o ? " Customers still owe " + usd(KX.o, 2) + "." : "") +
            "",
        c: s.c,
        sc: Object.fromEntries(["a", "b", "c"].map((k) => [k, (e) => set({ c: Object.assign({}, s.c, { [k]: e.target.value }) })])),
        cEa: cEr(0),
        cEb: cEr(1),
        cEc: cEr(2),
        cT: cE
          ? "Not checked"
          : cd < -1e-9
            ? "Refused. No three factors can move together like this, so no path is drawn."
            : "Allowed. Three factors can move together like this.",
        cBad: () => {
          act("Tried factor values that conflict.", { c: { a: "0.90", b: "0.90", c: "-0.90" } });
          foc("co1544");
        },
        cOk: () => {
          act("Put the factor values back.", { c: START().c });
          foc("co1544");
        },
        wfO: s.wf,
        wfX: s.wf ? "true" : "false",
        wfR: s.wf ? "180deg" : "0deg",
        wfF: () => set({ wf: !s.wf }),
        src: [
          ["Closing cash, baseline: USD " + usd(path(6, "4", "0")[23].c), "closing_cash", "Recorded demo run RUN-2291, assumptions v4"],
          ["Closing cash, downside: USD " + usd(path(2, "4", "0")[23].c), "closing_cash", "Recorded demo run RUN-2292, assumptions v4"],
          ["Reserve to keep", "declared_reserve", "Typed on this screen. It is not one of the ASM-0007 v4 assumptions."],
          ["First month below the reserve", "first_month_below_reserve", "Calculated here from month-end cash and the reserve"],
          ["Slowest growth that holds", "slowest_growth_holding", "Calculated here. Proposed, not in the product."],
          ["June 2028 receipt paid late", "delayed_receipt", "Calculated here. The recorded model has no setting for late payment."],
          ["Weighted closing cash", "weighted_closing_cash", "Calculated here from the three plans and your weights"],
          [
            "Simulated closing cash and paths not finished",
            "path_closing_cash, excluded_paths",
            "Simulated with seed 1544, from work still under review",
          ],
        ].map(([a, b, c]) => ({ a, b, c })),
        who: s.who,
        setWho: (e) => set({ who: e.target.value, wM: "", sM: "" }),
        back: {
          next: this.back({ w: { a: "0.50", b: "0.30", c: "0.20" }, cp: START().cp.concat([nx2()]), wM: wm(nx2()) }, "wm1544"),
          emp: this.back({ md: "b" }, "hd1544"),
          den: this.back({ who: "JP", md: "b" }, "hd1544"),
          stale: this.back({ av: "5" }, "hd1544"),
          rec: this.back({}, "wa1544"),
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
