// #1575 Cited AI review pattern for analysts: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const run = (g) => {
  let c = 5400000;
  const o = [];
  for (let m = 1; m <= 24; m++) {
    c += 180000 * Math.pow(1 + g / 100, m - 1) * 0.72 - 400000 * Math.pow(1.01, m - 1);
    o.push(c);
  }
  return o;
};
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n) => {
  n = Math.round(n);
  return (n < 0 ? "\u2212" : "") + Math.abs(n).toLocaleString("en-US");
};
const first = (o) => {
  const i = o.findIndex((x) => x < 0);
  return i < 0 ? null : i;
};
const F = [
  ["date", "Date", "30/11/2026", "2026-11-30"],
  ["cur", "Currency", "USD", "USD"],
  ["amt", "Amount", "18,400.00", "18,400.00"],
  ["dest", "Goes to", "INV-0412 (demo)", "opex.vendor_spend"],
];
const START = () => ({
  open: "inv",
  dec: {},
  rej: null,
  reason: "",
  own: "",
  rejErr: false,
  v5: false,
  v5Err: "",
  g: "3",
  gRun: 3,
  gErr: "",
  mon: false,
  s3: "v4",
  saved: false,
  saveErr: false,
  cur: "",
  curErr: false,
  m419: "",
  log: [],
  say: "",
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
    this.focusRef = (el) => {
      if (el) el.focus({ preventScroll: true });
    };
  }
  renderVals() {
    const s = this.state;
    const base = this.base(["inv", "expl", "scen", "para", "ref"]);

    const set = (o) => this.setState(o),
      note = (t, o) => set(Object.assign({ log: [...s.log, { t }], say: t, rej: null, reason: "", own: "", rejErr: false }, o || {}));
    const dec = (k, v) => ({ dec: Object.assign({}, s.dec, { [k]: v }) });
    const ctl = (k, name, ev, okText) => {
      const d = s.dec[k];
      return {
        k,
        pending: !d && s.rej !== k,
        done: !!d,
        rejecting: s.rej === k,
        res: d ? d.t : "",
        accept: () => note("Accepted: " + name + ". Evidence: " + ev + ".", dec(k, { ok: true, t: okText || "Accepted" })),
        reject: () => set({ rej: k, reason: "", own: "", rejErr: false }),
        rejDo: () => {
          const r = s.reason.trim(),
            o = s.own.trim();
          if (!r) {
            set({ rejErr: true });
            return;
          }
          note(
            "Rejected: " + name + ". Reason: " + r + (o ? ". Entered by R. Lindqvist: " + o : "") + ".",
            Object.assign({ v5Err: "" }, dec(k, { ok: !!o, own: o, t: o ? "Your value: " + o : "Rejected, no value yet" })),
          );
        },
        undo: () => {
          const n = Object.assign({}, s.dec);
          delete n[k];
          note("Reopened: " + name + ".", { dec: n, v5Err: "" });
        },
      };
    };
    const fields = F.map(([k, label, raw, val]) =>
      Object.assign(ctl(k, label + " for INV-0412", "DS-031 v3, line 212"), {
        label,
        raw,
        val,
        canUndo: !s.v5,
        aA: "Accept " + label.toLowerCase(),
        aR: "Reject " + label.toLowerCase(),
        aC: "Change decision on " + label.toLowerCase(),
      }),
    );
    const left = F.filter(([k]) => !(s.dec[k] && s.dec[k].ok)).map((x) => x[1].toLowerCase());
    const val = (k) => {
      const d = s.dec[k];
      return d && d.own ? d.own : F.find((x) => x[0] === k)[3];
    };
    const expl = ctl("expl", "explanation of the reserve breach", "A-03 in RUN-2291 and RUN-2292"),
      scen = ctl("scen", s.gRun + "% growth scenario", "simulation from ASM-0007 v4", "Kept as a simulation");
    const b = run(6),
      d = run(2),
      sc = run(s.gRun),
      all = [...b, ...d, ...sc],
      hi = Math.max(...all) * 1.04,
      lo = Math.min(...all, 0) * 1.12;
    const y = (v) => ((hi - v) / (hi - lo)) * 100,
      pts = (o) => o.map((v, i) => ((i / 23) * 100).toFixed(2) + "," + y(v).toFixed(2)).join(" ");
    const fi = first(sc),
      scenText =
        fi === null
          ? "At " + s.gRun + "% a month, cash stays above zero through December 2028 and closes at USD " + usd(sc[23]) + "."
          : "At " +
            s.gRun +
            "% a month, cash first falls below zero in " +
            lab(fi) +
            " (USD " +
            usd(sc[fi]) +
            "), after " +
            fi +
            " full months. It closes at USD " +
            usd(sc[23]) +
            ".";
    const recalc = () => {
      const t = s.g.trim().replace(",", ".").replace("%", ""),
        n = Number(t);
      if (!/^\d+(\.\d{1,2})?$/.test(t) || n > 8) {
        set({ gErr: "Enter a number from 0 to 8 with up to two decimals, for example 4.49." });
        return;
      }
      const nd = Object.assign({}, s.dec);
      delete nd.scen;
      set({ gRun: n, g: t, gErr: "", dec: nd });
    };
    const stale = s.v5 && s.s3 === "v4",
      S = [
        { t: "In the baseline, cash closes at USD 1,196,313 in December 2028.", e: "RUN-2291, closing cash: 1,196,313" },
        {
          t: "If revenue grows 2% a month instead of 6%, cash first falls below zero in August 2028, after 19 full months.",
          e: "RUN-2292, first month below zero: Aug 2028, \u2212258,662",
        },
      ];
    if (s.s3 !== "gone")
      S.push(
        s.s3 === "v5"
          ? {
              t: "Both runs use input set ASM-0007 v4. A proposed v5 adds one November 2026 vendor invoice and has not been run.",
              e: "ASM-0007 v4 in both runs; v5 proposed",
            }
          : {
              t: "Both runs use the current input set, ASM-0007 v4.",
              e: s.v5 ? "Cited: v4. Current: v5 (proposed)" : "ASM-0007 v4, current input set",
              stale,
            },
      );
    const sents = S.map((x, i) =>
      Object.assign(
        { n: i + 1, stale: false },
        x,
        x.stale ? { st: "Out of date", col: "var(--bad)", line: "var(--bad)" } : { st: "Current", col: "var(--prit)", line: "var(--ln)" },
      ),
    );
    const nOk = sents.filter((x) => !x.stale).length,
      done = F.filter(([k]) => s.dec[k] && s.dec[k].ok).length;
    const awaiting = (s.v5 ? 0 : 1) + (s.dec.expl ? 0 : 1) + (s.dec.scen ? 0 : 1) + (s.saved ? 0 : 1);
    return Object.assign(base, {
      fields,
      expl,
      scen,
      focusRef: this.focusRef,
      reason: s.reason,
      own: s.own,
      setReason: (e) => set({ reason: e.target.value }),
      setOwn: (e) => set({ own: e.target.value }),
      rejErr: s.rejErr,
      rejBad: s.rejErr ? "true" : "false",
      rejCancel: () => set({ rej: null, rejErr: false }),
      awaiting,
      abst: s.m419 ? "0" : "1",
      refs: nOk + " of " + sents.length,
      refNote: stale ? "draft.refs_valid; sentence 3 cites a replaced input set" : "draft.refs_valid; every sentence cites a current fact",
      v5: s.v5,
      notV5: !s.v5,
      v5Err: s.v5Err,
      v5val: val("cur") + " " + val("amt") + " (dated " + val("date") + ")",
      mkV5: () => {
        if (left.length) {
          set({ v5Err: "Not created. Still to decide: " + left.join(", ") + "." });
          return;
        }
        note("Created proposed revision ASM-0007 v5 from DS-031 v3, line 212.", { v5: true, v5Err: "", saved: false });
      },
      openPara: () => set({ open: "para" }),
      g: s.g,
      gRun: s.gRun,
      gErr: s.gErr,
      gBad: s.gErr ? "true" : "false",
      setG: (e) => set({ g: e.target.value }),
      gKey: (e) => {
        if (e.key === "Enter") recalc();
      },
      recalc,
      scenText,
      sClose: usd(sc[23]),
      pB: pts(b),
      pD: pts(d),
      pS: pts(sc),
      zy: y(0).toFixed(2),
      zt: "calc(" + y(0).toFixed(2) + "% - 19px)",
      chartAlt:
        "Month-end cash, January 2027 to December 2028. Baseline closes at USD 1,196,313. Downside closes at USD \u22121,446,713. " +
        scenText,
      mon: s.mon,
      monExp: s.mon ? "true" : "false",
      monLabel: s.mon ? "Hide monthly figures" : "Show monthly figures",
      monTog: () => set({ mon: !s.mon }),
      months: b.map((v, i) => ({ m: lab(i), b: usd(v), d: usd(d[i]), s: usd(sc[i]) })),
      sents,
      rewrite: () => note("Rewrote sentence 3 to cite ASM-0007 v4 and v5.", { s3: "v5", saveErr: false }),
      remove: () => note("Removed sentence 3 from the draft.", { s3: "gone", saveErr: false }),
      save: () => {
        if (stale) {
          set({ saveErr: true, saved: false });
          return;
        }
        note("Saved the paragraph draft with " + sents.length + " current references.", { saved: true, saveErr: false });
      },
      saveErr: s.saveErr,
      saved: s.saved,
      nRef: sents.length + " current references",
      cur: s.cur,
      setCur: (e) => set({ cur: e.target.value, curErr: false }),
      curErr: s.curErr,
      m419: s.m419,
      m419no: !s.m419,
      use419: () => {
        if (!s.cur) {
          set({ curErr: true });
          return;
        }
        note("Entered by hand: currency for INV-0419 is " + s.cur + ". No AI used.", { m419: s.cur });
      },
      undo419: () => note("Reopened: currency for INV-0419.", { m419: "" }),
      stInv: s.v5 ? "v5 proposed" : done ? done + " of 4 fields decided" : "To review",
      stExpl: expl.done ? expl.res : "To review",
      stScen: scen.done ? scen.res : "To review",
      stPara: stale ? "Out of date" : s.saved ? "Draft saved" : "To review",
      st419: s.m419 ? "Entered by hand" : "No answer",
      log: s.log,
      logNone: !s.log.length,
      say: s.say,
      reset: () => set(START()),
      toPara: () =>
        set(
          Object.assign(START(), {
            tab: "primary",
            open: "para",
            v5: true,
            dec: Object.fromEntries(F.map((x) => [x[0], { ok: true, t: "Accepted" }])),
          }),
        ),
      toInv: () => set({ tab: "primary", open: "inv" }),
    });
  }
}
