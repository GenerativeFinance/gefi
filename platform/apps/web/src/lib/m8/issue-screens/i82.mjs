// #82 Resume a saved runway scenario and compare a draft with its last durable run: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const run = (g, pay) => {
  let c = 5400000;
  const o = [];
  for (let m = 0; m < 24; m++) {
    c += 180000 * Math.pow(1 + g / 100, m) * 0.72 - 400000 * Math.pow(1.01, m);
    if (m === pay) c -= 300000;
    o.push(c);
  }
  return o;
};
const sum = (o) => {
  const i = o.findIndex((x) => x < 0);
  return { o, c: usd(o[23]), f: i < 0 ? "Not in 24 months" : lab(i), m: i < 0 ? "24+" : String(i) };
};
const BA = sum(run(6)),
  DO = sum(run(2)),
  EQ = sum(run(2, 18));
const START = () => ({ sc: "eq", pay: 18, runs: [], msg: "", log: [], end: false });

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
    this.hRef = (el) => {
      this.h = el;
    };
    this.nRef = (el) => {
      this.n = el;
    };
  }
  renderVals() {
    const s = this.state;
    const base = this.base([], () => !s.end);

    const set = (o) => this.setState(o),
      foc = (id) =>
        setTimeout(() => {
          const e = this.root && this.root.querySelector('[id="' + id + '"]');
          if (e) e.focus();
        }, 80),
      fr = (k) =>
        setTimeout(() => {
          if (this[k]) this[k].focus();
        }, 80);
    const act = (t, o) => set(Object.assign({ log: [...(s.log || []), { t }] }, o || {}));
    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--s3)" : "transparent",
    });

    const last = s.runs[s.runs.length - 1],
      find = (p) => (p === 18 ? { id: "RUN-2310", pay: 18 } : s.runs.find((r) => r.pay === p)),
      dirty = s.sc === "eq" && !find(s.pay),
      L = last && last.pay !== 18 ? sum(run(2, last.pay)) : null;
    const cur =
      s.sc === "base" ? ["RUN-2291", BA] : s.sc === "down" ? ["RUN-2292", DO] : last ? [last.id, sum(run(2, last.pay))] : ["RUN-2310", EQ];
    const say = (t, o) => {
      act(t, Object.assign({ msg: t }, o || {}));
      foc("msg82");
    };
    const send = (p) => {
      const f = find(p);
      if (f) {
        say("Already submitted. " + f.id + " was returned and no second run was created.");
        return;
      }
      const id = "RUN-" + (2311 + s.runs.length);
      const r = sum(run(2, p));
      say(
        id +
          " stored in this demo with the payment in " +
          lab(p) +
          ". " +
          (r.f === EQ.f
            ? "Cash still first falls below zero in " + r.f + "."
            : "Cash first falls below zero in " + r.f + " instead of " + EQ.f + "."),
        { runs: [...s.runs, { id, pay: p }], sc: "eq", pay: p },
      );
    };
    const all = [...BA.o, ...DO.o, ...EQ.o, 0],
      lo = Math.min(...all) * 1.05,
      hi = 5500000,
      z = 100 - ((0 - lo) * 100) / (hi - lo);
    return Object.assign(
      base,
      {
        rootRef: this.rootRef,
        hRef: this.hRef,
        nRef: this.nRef,
        noAcc: s.end,
        hasAcc: !s.end,
        h1T: s.end ? "Models" : "Atlas Runway Plan",
        reset: () => set(START()),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        scs: [
          ["base", "Baseline, RUN-2291"],
          ["down", "Downside, RUN-2292"],
          ["eq", "Downside with equipment"],
          ["m64", "GF-M64 options engine"],
        ].map(([k, t]) => ch(s.sc === k, t, () => set({ sc: k, msg: "" }))),
        scText: {
          base: "Revenue grows 6% a month. Recorded and unchanged by your draft. The payment date below belongs to Downside with equipment.",
          down: "Revenue grows 2% a month, with no equipment payment. Recorded and unchanged by your draft.",
          eq: "Revenue grows 2% a month, with one equipment payment. This is the scenario you saved.",
          m64: "A catalogue entry, not a saved scenario.",
        }[s.sc],
        canRun: s.sc !== "m64",
        noRun: s.sc === "m64",
        toEq: () => set({ sc: "eq" }),
        pay: String(s.pay),
        setPay: (e) => set({ pay: Number(e.target.value), sc: "eq", msg: "" }),
        months: Array.from({ length: 24 }, (_, i) => ({ v: String(i), t: lab(i) })),
        diff:
          s.pay === 18
            ? "Same as RUN-2310."
            : (dirty ? "Draft: " : "Stored: ") + "payment moves from Jul 2028 to " + lab(s.pay) + ". Nothing else changes.",
        dirty,
        run: () => send(s.pay),
        discard: () =>
          act("Discarded the draft date " + lab(s.pay) + ". Stored runs are unchanged.", { pay: last ? last.pay : 18, msg: "" }),
        msg: s.msg,
        stId: cur[0],
        stC: cur[1].c,
        stM: cur[1].m,
        stF: cur[1].f,
        drK: dirty ? "Not run" : "No changes",
        drSub: dirty ? "draft.payment_month = " + lab(s.pay) : "draft matches a stored run",
        warn2: cur[1].m === "24+" ? "No month below zero in this 24-month plan" : "Cash below zero from " + cur[1].f,
        runs: [
          { n: "Baseline", id: "RUN-2291", r: BA },
          { n: "Downside", id: "RUN-2292", r: DO },
          { n: "With equipment, Jul 2028", id: "RUN-2310", r: EQ },
        ]
          .concat(s.runs.map((x) => ({ n: "With equipment, " + lab(x.pay), id: x.id, r: sum(run(2, x.pay)) })))
          .map((x) => ({ n: x.n, id: x.id, c: x.r.c, f: x.r.f, m: x.r.m })),
        pB: pts(BA.o, lo, hi),
        pS: pts(EQ.o, lo, hi),
        pN: L ? pts(L.o, lo, hi) : "",
        hasN: !!L,
        newLeg: L ? lab(last.pay) + " payment, " + last.id : "",
        zy: z.toFixed(2),
        zt: "calc(" + z.toFixed(2) + "% - 20px)",
        cmp: L
          ? "Moving the payment to " +
            lab(last.pay) +
            " leaves closing cash at USD " +
            L.c +
            ". " +
            (L.f === EQ.f
              ? "The first month below zero stays " + L.f + "."
              : "It moves the first month below zero from " + EQ.f + " to " + L.f + ".")
          : "With the July 2028 payment, cash first falls below zero in " + EQ.f + ". Try October 2028 to see whether a later date helps.",
        chartAlt:
          "Baseline stays above zero and closes at USD " +
          BA.c +
          ". RUN-2310 falls below zero in " +
          EQ.f +
          " and closes at USD " +
          EQ.c +
          "." +
          (L ? " " + last.id + " falls below zero in " + L.f + " and closes at USD " + L.c + "." : ""),
        reload: () =>
          say(
            "Reloaded. " +
              (last ? last.id : "RUN-2310") +
              " and its warnings came back from storage unchanged." +
              (dirty ? " Your saved draft date, " + lab(s.pay) + ", is still not run." : ""),
          ),
        again: () => send(last ? last.pay : 18),
        revoke: () => {
          act("Access to PRJ-014 ended.", { end: true, tab: "denied", msg: "" });
          fr("n");
        },
        restore: () => {
          act("Access restored in this demo.", { end: false, tab: "primary" });
          fr("h");
        },
      },
    );
  }
}
