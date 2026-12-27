// #1530 Bound metrics, drafts and matched comparisons: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const c2 = (c) => {
  const a = Math.abs(c),
    d = Math.floor(a / 100).toLocaleString("en-US") + "." + String(a % 100).padStart(2, "0");
  return (c < 0 ? "\u2212" : "") + d;
};
const kv = (a) => a.map(([k, v]) => ({ k, v }));
const FL = [1000000, -2500000, 1250000],
  MM = ["Jan 2027", "Feb 2027", "Mar 2027"],
  SAVED = 500000;
const path = (o) => {
  let c = o;
  return FL.map((f) => (c += f));
};
const read = (t) => {
  t = t.trim();
  if (!t) return ["Enter a USD amount; this input cannot be blank."];
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(t))
    return ["Enter USD such as 5000 or 5,000.00. Use a period for decimals and group digits in threes if using commas."];
  const [a, b] = t.split(",").join("").split(".");
  const c = Number(a) * 100 + Number(((b || "") + "00").slice(0, 2));
  return c > 1e13 ? ["Use a USD amount between 0 and 100,000,000,000."] : [null, c];
};
const facts = (o) => {
  const v = path(o),
    i = v.findIndex((x) => x < 0),
    m = Math.min(...v);
  return { v, i, m, mi: v.indexOf(m), e: v[2] };
};
const say = (o) => {
  const f = facts(o);
  return (
    (f.i < 0 ? "Cash stays at or above zero." : "Cash first goes below zero in " + MM[f.i] + " (USD " + c2(f.v[f.i]) + ").") +
    " The lowest month-end is USD " +
    c2(f.m) +
    " in " +
    MM[f.mi] +
    ". March closes at USD " +
    c2(f.e) +
    "."
  );
};
const START = () => ({
  t: "5,000.00",
  cur: null,
  runs: {},
  n: 1,
  err: false,
  cMsg: "",
  view: "table",
  met: "f",
  why: "",
  whyErr: "",
  other: "draft",
  cmp: null,
  role: "an",
  ack: false,
  exp: "hist",
  snap: false,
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

    const [e, c] = read(s.t),
      same = !e && c === SAVED,
      stale = s.cur !== null && (e || c !== s.cur),
      hasD = s.cur !== null && !stale,
      rid = s.cur !== null ? s.runs[s.cur] : "",
      S = facts(SAVED),
      D = hasD ? facts(s.cur) : null;
    const calc = () => {
      if (e) {
        set({ err: true });
        foc("t1530");
        return;
      }
      if (same) {
        act("The draft matches RUN-2290, so no run was created.", {
          cur: null,
          cMsg: "The draft matches RUN-2290. No new run was created.",
        });
        foc("c1530");
        return;
      }
      const had = s.runs[c],
        id = had || "LOCAL-RUN-" + s.n;
      act(had ? "Opened " + id + " again; identical inputs do not create another run." : id + " calculated in this demo.", {
        cur: c,
        runs: Object.assign({}, s.runs, { [c]: id }),
        n: had ? s.n : s.n + 1,
        cmp: null,
        cMsg: had
          ? "Opened existing " + id + ". Identical inputs do not create another run."
          : "Draft calculated as " + id + " in this tab. RUN-2290 and its review note are unchanged.",
      });
      foc("c1530");
    };
    const setT = (v) => set({ t: v, err: false, cMsg: "", cmp: null }),
      pre = (v) => () => {
        act("Typed " + v + " into opening cash.", { t: v, err: false, cMsg: "", cmp: null });
        foc("t1530");
      };
    const val = {
      f: S.i < 0 ? "None" : MM[S.i] + ", USD " + c2(S.v[S.i]),
      m: "USD " + c2(S.m),
      e: "USD " + c2(S.e),
      s: "53.15",
      a: "1,204 of 50,000 (2.41%)",
    }[s.met];
    const nm = { f: "first_deficit", m: "minimum_cash", e: "ending_cash", s: "weighted_score", a: "action_rate" }[s.met],
      cash = "fme".includes(s.met);
    const mean = {
      f: "First month-end strictly below zero",
      m: "Lowest month-end balance and its month",
      e: "Balance at the last month-end",
      s: "Weighted sum of three scores",
      a: "Cases acted on, as a share of all cases",
    }[s.met];
    const cm = () => {
      if (!s.why) {
        set({ whyErr: "Choose the intended difference first. It is recorded with the comparison.", cmp: null });
        foc("why1530");
        return;
      }
      act(
        "Compared RUN-2290 with " +
          { draft: hasD ? rid : "the draft", r92: "RUN-2292", none: "a missing run", score: "the weighted score" }[s.other] +
          ".",
        { cmp: { w: s.why, o: s.other }, whyErr: "" },
      );
      foc("cmp1530");
    };
    const C = s.cmp;
    let X = ["", "", [], false, "var(--control-border)"];
    if (C) {
      if (C.o === "r92")
        X = [
          "These runs cannot be compared",
          "RUN-2290 and RUN-2292 cannot be compared: horizon differs (Jan 2027\u2013Mar 2027 (3 periods) vs Jan 2027\u2013Dec 2028 (24 periods)). No difference is calculated.",
          [
            ["RUN-2290 closes", "USD 2,500.00 in Mar 2027"],
            ["RUN-2292 closes", "USD \u22121,446,713 in Dec 2028"],
            ["Cause of the gap", "Withheld"],
          ],
          true,
          "var(--bad)",
        ];
      else if (C.o === "none")
        X = [
          "No comparison run is included",
          "RUN-2288 is not available. Nothing is substituted for the missing side, so RUN-2290 is shown on its own.",
          [
            ["RUN-2290 closes", "USD 2,500.00 in Mar 2027"],
            ["Difference", "None"],
          ],
          true,
          "var(--bad)",
        ];
      else if (C.o === "score")
        X = [
          "These figures cannot be compared",
          "One is an amount in USD and the other is a score with no currency. Both are shown; no difference is calculated. Compare closing cash with closing cash from another run.",
          [
            ["Closing cash", "USD 2,500.00"],
            ["Weighted score", "53.15"],
          ],
          true,
          "var(--bad)",
        ];
      else if (same)
        X = [
          "Nothing to compare yet",
          "The draft is the same as RUN-2290, so there is no difference. Change opening cash first.",
          [],
          true,
          "var(--bad)",
        ];
      else if (!hasD)
        X = [
          "The draft has no result yet",
          "Recalculate a changed draft first. An uncalculated draft has nothing to compare.",
          [],
          true,
          "var(--bad)",
        ];
      else if (C.w !== "open")
        X = [
          "Cause withheld",
          "You declared revenue growth, but the input that differs is opening cash. Both runs are shown without a cause. Choose Opening cash as the change you made, or undo that edit.",
          [
            ["RUN-2290 closes", "USD " + c2(S.e)],
            [rid + " closes", "USD " + c2(D.e)],
          ],
          true,
          "var(--bad)",
        ];
      else
        X = [
          "These runs can be compared",
          "Opening cash changed by USD " + c2(s.cur - SAVED) + ". Every month-end moves by the same amount, and nothing else differs.",
          [
            ["Model, version, currency", "Match"],
            ["Horizon and period basis", "Match: Jan\u2013Mar 2027, month-end"],
            ["Opening cash", "USD 5,000.00 against USD " + c2(s.cur)],
            ["Closing cash difference", "USD " + c2(D.e - S.e) + " (" + rid + " minus RUN-2290)"],
          ],
          false,
          "var(--prit)",
        ];
    }
    const all = S.v.concat(D ? D.v : []),
      mn = Math.min(...all, 0),
      mx = Math.max(...all),
      pad = (mx - mn) * 0.12,
      L = mn - pad,
      U = mx + pad,
      z = 100 - ((0 - L) * 100) / (U - L);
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
        t: s.t,
        setT: (ev) => setT(ev.target.value),
        tErr: e && (s.err || s.t.trim()) ? e : "",
        tBad: e ? "true" : "false",
        tMsg: e
          ? "Not read. The saved run is unchanged."
          : same
            ? "Matches the saved run."
            : hasD
              ? "Draft calculated as " + rid + "."
              : "Draft differs from this run. Not calculated yet.",
        calc,
        undo: () => {
          act("Restored opening cash to 5,000.00.", { t: "5,000.00", cur: null, err: false, cMsg: "Matches the saved run.", cmp: null });
          foc("c1530");
        },
        cMsg: s.cMsg,
        kF: "Feb 2027",
        kM: "USD " + c2(S.m),
        kE: "USD " + c2(S.e),
        kD: s.tab === "loading" ? "Calculating" : e ? "Not read" : same ? "No changes" : hasD ? "Calculated" : "Not calculated",
        kDs:
          s.tab === "loading"
            ? "opening cash USD 6,000.00"
            : hasD
              ? rid + "; opening cash USD " + c2(s.cur)
              : "opening_cash as typed: " + (s.t.trim() || "blank"),
        sen: say(SAVED),
        hasD,
        senD: hasD ? "Your draft: " + say(s.cur) : "",
        snap: () => set({ snap: !s.snap }),
        snapO: s.snap,
        snapD: kv([
          ["Run", "RUN-2290, proposed demo fixture"],
          ["Opening cash", "USD 5,000.00"],
          ["Net cash flow", "Jan 10,000.00; Feb \u221225,000.00; Mar 12,500.00"],
          ["Review note", "Draft by M. Haddad, bound to RUN-2290; not a decision"],
        ]),
        views: [
          ["chart", "Chart"],
          ["table", "Exact values table"],
        ].map(([k, t]) => ch(s.view === k, t, () => set({ view: k }))),
        vC: s.view === "chart",
        vT: s.view === "table",
        pS: pts(S.v, L, U),
        pD: D ? pts(D.v, L, U) : "",
        sName: "RUN-2290",
        dName: hasD ? rid : same ? "same as saved" : "not calculated",
        zy: z.toFixed(2),
        zt: "calc(" + z.toFixed(2) + "% - 20px)",
        chartAlt: "Saved: " + say(SAVED) + (hasD ? " Draft: " + say(s.cur) : ""),
        rows: MM.map((m, i) => ({
          m,
          s: c2(S.v[i]),
          d: D ? c2(D.v[i]) : same ? "Same as saved" : "Not calculated",
          b: D || same ? ((D || S).v[i] < 0 ? "Yes" : "No") : "—",
        })),
        mets: [
          ["f", "First deficit"],
          ["m", "Lowest cash"],
          ["e", "Closing cash"],
          ["s", "Weighted score"],
          ["a", "Action rate"],
        ].map(([k, t]) => ch(s.met === k, t, () => set({ met: k }))),
        mDef: kv([
          ["Key", nm + ", revision 1 (proposed)"],
          ["Means", mean],
          ["Unit and scale", cash ? "USD, exact cents" : s.met === "s" ? "Score, 0 to 100" : "Share of cases"],
          ["Covers", cash ? "Jan\u2013Mar 2027, one fictional entity" : s.met === "s" ? "Three scored items" : "50,000 cases"],
          ["Rounding", cash ? "None; whole cents" : s.met === "s" ? "None; exact" : "Shown to 0.01%; exact count kept"],
          ["Uncertainty", "None stated: " + (cash ? "fixed inputs" : "fixture value")],
          ["If missing", "Shown as a dash with the reason"],
          ["Source", cash ? "RUN-2290 and its saved inputs" : "Fixture from issue #1530"],
        ]),
        mUse: kv(
          cash
            ? [
                ["Summary", s.met === "f" ? MM[S.i] : val],
                ["Chart text", val],
                ["Table", s.met === "f" ? MM[S.i] + ", " + c2(S.v[S.i]) : c2(s.met === "m" ? S.m : S.e)],
                ["Sentence", val],
                [
                  "Export preview",
                  s.exp === "hist" || same
                    ? val
                    : (hasD ? "Showing " + rid + " now" : "Nothing shown: the draft is not calculated") + "; choose the saved run",
                ],
              ]
            : [
                ["Rates and scores card", val],
                ["Summary and export", "Not used there"],
              ],
        ),
        why: s.why,
        setWhy: (ev) => set({ why: ev.target.value, whyErr: "", cmp: null }),
        whyErr: s.whyErr,
        whyBad: s.whyErr ? "true" : "false",
        other: s.other,
        setOther: (ev) => set({ other: ev.target.value, cmp: null }),
        cmp: cm,
        cO: !!C,
        cT: X[0],
        cP: X[1],
        cD: kv(X[2]),
        cFix: X[3],
        cBd: X[4],
        fix: () => {
          const keep = !e && !same,
            H = "Choosing a horizon is proposed; the builder is fixed at 24 months today.";
          act(
            "Started a matched pair over the same three months.",
            Object.assign(
              { why: "open", whyErr: "", other: "draft", cmp: null },
              keep
                ? {
                    cMsg: hasD
                      ? "Your draft " + rid + " is kept and covers the same three months. Compare now."
                      : "Your opening cash is kept over the same three months. Recalculate, then compare. " + H,
                  }
                : {
                    t: "6,000.00",
                    cur: null,
                    err: false,
                    cMsg: "Opening cash is set to 6,000.00 over the same three months. Recalculate, then compare. " + H,
                  },
            ),
          );
          foc("c1530");
        },
        roles: [
          ["an", "Analyst"],
          ["vw", "Viewer"],
        ].map(([k, t]) => ch(s.role === k, t, () => set({ role: k }))),
        ovV: s.role === "an" ? "3 of 120" : "Withheld",
        ovP:
          s.role === "an"
            ? "2.5%. Fictional reviewer overrides."
            : "You can see that this metric exists, not its value. Ask the project owner for access.",
        ack: s.ack,
        setAck: (ev) => set({ ack: !!ev.target.checked }),
        ackT: s.ack
          ? "Noted. Averages and percentiles for all 1,000 paths are still withheld, because agreeing does not make the paths appear."
          : "Averages and percentiles for all 1,000 paths are withheld.",
        exps: [
          ["hist", "Saved run, RUN-2290"],
          ["cur", "Current draft"],
        ].map(([k, t]) =>
          ch(s.exp === k, t, () => {
            set({ exp: k });
            foc("exp1530");
          }),
        ),
        xT:
          s.exp === "hist"
            ? "Historical export of RUN-2290 with the inputs it was calculated from."
            : same
              ? "The draft is the same as RUN-2290, so this is that run’s export."
              : hasD
                ? "Export of " + rid + ". It matches the draft on this page."
                : "Export is unavailable: the draft has no matching calculation. Old numbers are not offered under new inputs.",
        xO: s.exp === "hist" || same || hasD,
        xD: (() => {
          const h = s.exp === "hist" || same,
            F = h ? S : D;
          return F
            ? kv([
                ["Run", h ? "RUN-2290" : rid],
                ["Horizon", "Jan–Mar 2027"],
                ["first_deficit, revision 1", F.i < 0 ? "None" : MM[F.i] + ", USD " + c2(F.v[F.i])],
                ["minimum_cash, revision 1", "USD " + c2(F.m) + " in " + MM[F.mi]],
                ["ending_cash, revision 1", "USD " + c2(F.e)],
                ["Unit", "USD, exact cents"],
              ])
            : [];
        })(),
        back: {
          next: this.back(
            {
              t: "6,000.00",
              cur: 600000,
              runs: { 600000: "LOCAL-RUN-1" },
              n: 2,
              cMsg: "Draft calculated as LOCAL-RUN-1 in this tab. RUN-2290 and its review note are unchanged.",
            },
            "c1530",
          ),
          open: this.back({}, "sv1530"),
          den: this.back({ role: "vw" }, "ov1530"),
          stale: this.back({ t: "6,000.00" }, "t1530"),
          rec: this.back({ t: "5,0O0", err: true }, "t1530"),
        },
        p1: pre("15,000.00"),
        p2: pre("14,999.99"),
        p3: pre("5000"),
        p4: pre("5,0O0"),
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      if (typeof out[k] === "string") out.inv[k] = out[k] && out[k] !== "false" ? "true" : "false";
    });
    return out;
  }
}
