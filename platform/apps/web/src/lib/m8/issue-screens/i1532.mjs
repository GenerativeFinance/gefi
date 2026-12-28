// #1532 Worked cash-timing lesson and transfer case: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const cents = (t) => {
  t = t.trim();
  if (!t) return ["Enter an amount."];
  const m = t.replace("\u2212", "-").match(/^(-?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/);
  if (!m) return ["Enter an amount such as 10,000.00 or \u221210,000.00. Group digits in threes."];
  return [null, (m[1] ? -1 : 1) * (Number(m[2].split(",").join("")) * 100 + Number(((m[3] || "") + "00").slice(0, 2)))];
};
const NIL = () => ({ inp: "", amt: "", cur: "", dec: "", lim: "" });
const START = () => ({
  pr: "",
  prE: "",
  ev: false,
  f: NIL(),
  hint: false,
  res: null,
  n: 1,
  atts: [],
  best: "",
  fe: "1",
  u: {},
  uMsg: "",
  wk: false,
  tMsg: "",
  mode: "s",
  hb: 0,
  rv: 1,
  nw: false,
  ret: "",
  run: true,
  cat: "r",
  amE: "",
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
      bg: on ? "var(--pris)" : "transparent",
    });

    const RK = ["", "Not complete", "Assisted", "Independent"],
      PT = { yes: "yes", no: "no, the deficit still happened", ct: "cannot tell" },
      f = s.f;
    const sf = {};
    ["inp", "amt", "cur", "dec", "lim"].forEach(
      (n) => (sf[n] = (e) => set({ f: Object.assign({}, s.f, { [n]: e.target.value }), res: null, amE: "" })),
    );
    const su = {};
    ["d", "a", "t", "r"].forEach((n) => (su[n] = (e) => set({ u: Object.assign({}, s.u, { [n]: e.target.value }), uMsg: "", tMsg: "" })));
    const check = () => {
      const [e, c] = cents(f.amt);
      if (e) {
        set({ amE: e, res: null });
        foc("a1532");
        return;
      }
      const a = f.inp === "three",
        b = Math.abs(c) === 1000000 && f.cur === "USD",
        d = f.dec === "no",
        l = f.lim === "within",
        crit = f.dec === "yes",
        n = [a, b, d, l].filter(Boolean).length,
        o = n === 4 && !crit ? (s.hint ? "Assisted" : "Independent") : "Not complete";
      act("Attempt " + NN + " checked: " + n + " of 4 parts.", {
        res: { a, b, c, d, l, crit, n, o },
        atts: [
          ...s.atts,
          {
            r: s.rv,
            o,
            t:
              "Attempt " +
              NN +
              ": " +
              n +
              " of 4, " +
              (o === "Not complete" ? "not complete" + (s.hint ? ", hint used" : "") : o.toLowerCase()),
          },
        ],
      });
      foc("r1532");
    };
    const R = s.res,
      why = (ok, y, n) => (ok ? y : n),
      old = s.nw,
      NN = s.atts.length + 1,
      cr = s.nw ? 2 : 1,
      VA = s.mode === "h" ? s.atts.slice(s.hb) : s.atts,
      bst = VA.filter((a) => a.r === cr).reduce((q, a) => (RK.indexOf(a.o) > RK.indexOf(q) ? a.o : q), "");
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
        kO: bst || (s.mode === "h" ? "Unavailable" : s.ev && s.rv === cr ? "Viewed" : "Not started"),
        kP: { s: "Session only", a: "Account", h: "Unavailable" }[s.mode],
        kPs: s.mode === "a" ? "proposed; no account store exists" : s.mode === "h" ? "earlier attempts only" : "kept in this tab",
        anT: s.run ? "Your analysis is waiting" : "Your analysis is no longer available",
        noRes: !R,
        runOk: s.run,
        runNo: !s.run,
        ret: () => {
          act("Returned to RUN-2292.", {
            ret: "Back at RUN-2292 · Assumptions & graph. Revenue growth is still 2% a month. No lesson value was copied.",
          });
          foc("ret1532");
        },
        retM: s.ret,
        prs: [
          ["yes", "Yes"],
          ["no", "No, the deficit still happened"],
          ["ct", "Cannot tell"],
        ].map(([k, t]) =>
          ch(s.pr === k, t, () => set(s.ev ? { prE: "Your prediction is locked once the evidence is open." } : { pr: k, prE: "" })),
        ),
        prE: s.prE,
        prT: PT[s.pr] || "",
        show: () => {
          if (!s.pr) {
            set({ prE: "Choose a prediction first. There is no penalty for a wrong guess." });
            foc("q1532");
            return;
          }
          act("Predicted, then opened the evidence.", { ev: true });
          foc("ev1532");
        },
        evO: s.ev,
        evN: !s.ev,
        f,
        sf,
        amE: s.amE,
        check,
        hint: () => {
          act("Opened the hint. This attempt is marked assisted.", { hint: true });
          foc("h1532");
        },
        hO: s.hint,
        resO: !!R,
        resT: R ? (R.o === "Not complete" ? R.n + " of 4 parts" : R.o + ": 4 of 4 parts") : "",
        resP: R
          ? R.crit
            ? "Saying the deficit is resolved is a critical mistake. It rules out independent completion, whatever the other parts say."
            : R.o === "Independent"
              ? "All four parts, with no hint and no critical mistake. This is not a certificate."
              : R.o === "Assisted"
                ? "All four parts are right. A hint was used, so this counts as assisted. This is not a certificate."
                : "Look at the parts marked “Not yet”, then try again. This attempt is kept."
          : "",
        parts: R
          ? [
              {
                a: "Figures used",
                b: R.a ? "Right" : "Not yet",
                c: why(R.a, "All three closes are needed.", "March alone hides the earlier shortfall."),
              },
              {
                a: "Amount and currency",
                b: R.b ? "Right" : "Not yet",
                c: why(
                  R.b,
                  "USD 10,000.00 below zero, exact to the cent.",
                  Math.abs(R.c) === 1000000
                    ? "The number is right; choose its currency."
                    : "Read the lowest month-end, then add the currency.",
                ),
              },
              {
                a: "Decision",
                b: R.d ? "Right" : R.crit ? "Critical mistake" : "Not yet",
                c: why(
                  R.d,
                  "A later recovery does not change the first shortfall.",
                  "Ask whether March can change what happened in February.",
                ),
              },
              {
                a: "Limitation",
                b: R.l ? "Right" : "Not yet",
                c: why(R.l, "Month-end figures hide what happened within each month.", "Think about the days between two month-ends."),
              },
            ]
          : [],
        again: () => {
          act("Started attempt " + NN + ". Earlier attempts are kept.", { f: NIL(), hint: false, res: null });
          foc("ev1532");
        },
        cents: [
          ["1", "\u22120.01"],
          ["0", "0.00"],
        ].map(([k, t]) => ch(s.fe === k, t, () => set({ fe: k, uMsg: "", u: Object.assign({}, s.u, { d: "", a: "", r: "" }) }))),
        febT: s.fe === "1" ? "\u22120.01" : "0.00",
        u: { d: s.u.d || "", a: s.u.a || "", t: s.u.t || "", r: s.u.r || "" },
        su,
        uCheck: () => {
          const ok = s.fe === "1" ? s.u.d === "yes" && s.u.a === "1" && s.u.r === "no" : s.u.d === "no" && s.u.a === "0" && s.u.r === "na";
          act("Checked the one-cent case.", {
            uMsg:
              !s.u.d || !s.u.a || !s.u.r
                ? "Answer all three parts first."
                : ok
                  ? s.fe === "1"
                    ? "Right. One cent below zero is a deficit, first in February."
                    : "Right. Exactly zero is not below zero, so no month has a deficit."
                  : s.fe === "1"
                    ? "Not yet. Any close below zero is a deficit, even by one cent, and March does not undo it."
                    : "Not yet. A deficit must be strictly below zero.",
          });
          foc("um1532");
        },
        uMsg: s.uMsg,
        today: s.wk ? "30 Dec 2026" : "23 Dec 2026",
        trNo: !s.wk,
        trYes: s.wk,
        wkB: s.wk ? "Return to 23 Dec 2026" : "Move the clock 7 days",
        week: () => act("The demo clock is at " + (s.wk ? "23" : "30") + " Dec 2026.", { wk: !s.wk, tMsg: "" }),
        tCheck: () => {
          act("Checked the new case.", {
            tMsg: !s.u.t
              ? "Choose a month first."
              : s.u.t === "6"
                ? "Right. June is the first close below zero. July\u2019s recovery does not remove it."
                : "Not yet. Find the first close with a minus sign.",
          });
          foc("tm1532");
        },
        tMsg: s.tMsg,
        mods: [
          ["s", "Session only"],
          ["a", "Signed in (proposed)"],
          ["h", "History unavailable"],
        ].map(([k, t]) => ch(s.mode === k, t, () => act("Progress: " + t + ".", { mode: k, hb: k === "h" ? s.atts.length : 0 }))),
        modP: {
          s: "Attempts stay in this tab. A reload clears them, and nothing is sent to an account.",
          a: "This would need your account and a stated retention period. Neither exists yet, so nothing is kept beyond this tab.",
          h: "Earlier attempts cannot be loaded. None are invented, and you can still do the lesson.",
        }[s.mode],
        revS: s.nw,
        revP:
          s.rv === 2
            ? "You are on revision 2. Attempts on revision 1 are kept but not counted."
            : "This lesson is now revision 2. Attempts on revision 1 stay listed as an earlier version and do not count for revision 2.",
        lcB: s.nw ? "Undo the lesson change (demo)" : "Lesson changed (demo)",
        lcF: () =>
          act(
            s.nw ? "Undid the lesson change." : "The lesson changed to revision 2.",
            s.nw
              ? Object.assign(
                  { nw: false, rv: 1, atts: s.atts.filter((a) => a.r === 1) },
                  s.rv === 2 ? { f: NIL(), res: null, hint: false, amE: "" } : {},
                )
              : { nw: true },
          ),
        rev2: s.nw && s.rv === 1,
        rev2go: () => {
          act("Started revision 2 with a blank attempt.", { rv: 2, f: NIL(), pr: "", ev: false, hint: false, res: null, prE: "", amE: "" });
          foc("q1532");
        },
        attO: !!VA.length,
        attN: !VA.length,
        atts: VA.map((a) => ({ t: a.t + (old && a.r === 1 ? " (earlier version, not counted)" : "") })),
        reload: () =>
          act(
            "Reloaded the page. Session attempts were cleared.",
            Object.assign(START(), {
              run: s.run,
              nw: s.nw,
              rv: s.nw ? 2 : 1,
              mode: s.mode,
              log: [...s.log, { t: "Reloaded the page. Session attempts were cleared." }],
            }),
          ),
        cats: [
          ["r", "Released (0)"],
          ["l", "Proposed lessons (12)"],
          ["b", "Proposed labs (29)"],
        ].map(([k, t]) => ch(s.cat === k, t, () => set({ cat: k }))),
        catP: {
          r: "No lesson is released. A learning designer and a model reviewer must approve the first case.",
          l: "Only one of the 12 is drafted. The list of the other 11 is not in the repository, so nothing is filled in for them.",
          b: "The list of 29 labs is not in the repository, so no title, family or reviewer is shown.",
        }[s.cat],
        catL: s.cat !== "r",
        catR:
          s.cat === "l"
            ? [
                {
                  a: "Cash timing (this draft)",
                  b: "Tell a first deficit from a later recovery",
                  c: "None; works in the browser",
                  d: "Venture / Growth, GF-M38 (proposed)",
                  e: "Not named",
                },
                { a: "11 more lessons", b: "Not supplied", c: "Not supplied", d: "Not mapped", e: "Not named" },
              ]
            : [{ a: "29 specialist labs", b: "Not supplied", c: "Not supplied", d: "Not mapped", e: "Not named" }],
        back: {
          next: this.back(
            {
              pr: "no",
              ev: true,
              f: { inp: "three", amt: "10,000.00", cur: "", dec: "no", lim: "" },
              res: { a: true, b: false, c: -1000000, d: true, l: false, crit: false, n: 2, o: "Not complete" },
              atts: [{ r: 1, o: "Not complete", t: "Attempt 1: 2 of 4, not complete" }],
            },
            "r1532",
          ),
          q: this.back({}, "q1532"),
          stale: this.back({ nw: true, rv: 2, atts: [{ r: 1, o: "Independent", t: "Attempt 1: 4 of 4, independent" }] }, "q1532"),
          rec: this.back({ pr: "no", ev: true, f: Object.assign(NIL(), { amt: "ten thousand" }), amE: cents("ten thousand")[0] }, "a1532"),
        },
        rnT: s.run ? "yes" : "no",
        rnP: s.run ? "true" : "false",
        rnF: () => set({ run: !s.run, ret: "" }),
        badAmt: () => {
          act("Typed “ten thousand” as the amount.", {
            pr: s.pr || "no",
            prE: "",
            ev: true,
            f: Object.assign({}, s.f, { amt: "ten thousand" }),
            amE: cents("ten thousand")[0],
            res: null,
          });
          foc("a1532");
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
