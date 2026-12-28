// #1280 Model detail evidence from the register, with equal-weight disagreements: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const B = "https://github.com/GenerativeFinance/gefi/blob/main/platform/";
const M = {
  m64: {
    id: "GF-M64",
    name: "Options Volatility Arbitrage Engine",
    exp: "Failed",
    stu: "2, both passed",
    lead: "One experiment failed. Two separate studies passed. They tested different things.",
    q1: "Yes: one failed experiment and two passed studies",
    dis: "The experiment was registered on 9 December 2026 and failed. The two studies used their own protocols and passed. A passed study does not change the experiment’s result.",
    ev: [
      [
        "Model experiment",
        "Experiment failed",
        "Against",
        [
          ["Applies to", "The whole GF-M64 v1 protocol"],
          ["Why", "A crossed quote should have been refused, but it returned a provisional price"],
          ["Data", "Public synthetic quotes"],
        ],
        "evaluation/gfm_protocols/GF-M64.json",
      ],
      [
        "Dated paper hedge study",
        "Study passed",
        "For",
        [
          ["Applies to", "One dated paper hedge, reconciled"],
          ["Does not show", "That the arbitrage strategy makes money"],
          ["Data", "Synthetic, with its own protocol"],
        ],
        "evaluation/results/gfm64-dated-paper-hedge/README.md",
      ],
      [
        "Surface holdout study",
        "Study passed",
        "For",
        [
          ["Applies to", "Fitting a volatility surface to held-out strikes"],
          ["Does not show", "Results on market quotes or unseen expiries"],
          ["Data", "240 synthetic quotes, 75 held out"],
        ],
        "evaluation/results/gfm64-svi-synthetic-holdout/README.md",
      ],
    ],
  },
  m32: {
    id: "GF-M32",
    name: "VC Method Valuation",
    exp: "Passed",
    stu: "None",
    lead: "One experiment passed, on hand-made synthetic cases.",
    q1: "Yes: one passed synthetic experiment",
    ev: [
      [
        "Model experiment",
        "Synthetic experiment passed",
        "For",
        [
          ["Applies to", "The arithmetic of vc-valuation-1.0.0"],
          ["Does not show", "That a valuation is fair or a round is worth joining"],
          ["Data", "Hand-constructed public cases"],
        ],
        "evaluation/GFM-EXPERIMENTS-S03.md",
      ],
    ],
  },
  m76: {
    id: "GF-M76",
    name: "GeFi Copilot",
    exp: "None",
    stu: "None",
    lead: "The register has a row for this model and nothing else.",
    q1: "No. Nothing has been admitted",
    ev: [],
  },
};
const L = [
  ["Research specification", "The catalogue lists the model as planned, and no evidence is admitted."],
  ["No admitted evidence", "Code exists, but no experiment or study is admitted."],
  ["Reference studies only", "Reference studies are admitted; no experiment result is. Each study shows its own outcome."],
  ["Experiment not run", "An experiment is registered, and its current attempt has not run."],
  ["Experiment blocked", "The current attempt could not proceed; the record names why."],
  ["Experiment inconclusive", "The current attempt ran and could not decide its criterion."],
  ["Experiment failed", "The current attempt did not meet its registered criterion."],
  ["Synthetic experiment passed", "The current attempt met its registered criterion on public synthetic data."],
  ["Study passed", "One study met its own protocol. It applies to that study only."],
  ["Evidence not loaded", "The register row could not be read. This is not a result."],
];
const START = () => ({ m: "m64", leg: null, from: null });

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

    const ch = (on, t, go) => ({
      on: on ? "true" : "false",
      t,
      go,
      bd: on ? "2px solid var(--prit)" : "1px solid var(--control-border)",
      bg: on ? "var(--pris)" : "transparent",
    });

    const M0 = M[s.m],
      go = (l, id) => {
        set({ leg: l, from: id });
        foc("leg1280");
      };
    return Object.assign(
      base,
      { rootRef: this.rootRef, reset: () => set(START()), log: s.log || [], logNone: !(s.log || []).length },
      {
        models: Object.keys(M).map((k) => ch(s.m === k, M[k].id + " " + M[k].name, () => set({ m: k }))),
        mId: M0.id,
        mName: M0.name,
        mExp: M0.exp,
        mStu: M0.stu,
        mLead: M0.lead,
        q1: M0.q1,
        hasEv: !!M0.ev.length,
        noEv: !M0.ev.length,
        dis: !!M0.dis,
        disT: M0.dis || "",
        ev: M0.ev.map(([t, lab, dir, d, h], i) => ({
          t,
          lab,
          aria: lab + ", " + t + ", " + M0.id + ". Opens what this label means",
          id: "ev1280-" + i,
          leg: () => go(lab, "ev1280-" + i),
          d: [{ k: "Direction", v: dir === "For" ? "Supports the model" : "Counts against the model" }].concat(
            d.map(([k, v]) => ({ k, v })),
          ),
          href: B + h,
        })),
        toNone: () => set({ tab: "primary", m: "m76", leg: null }),
        noneLeg: () => go("Research specification", "ev1280-none"),
        leg: !!s.leg,
        notLeg: !s.leg,
        legFrom: M0.id + " " + M0.name,
        legBack: () => {
          const f = s.from;
          set({ leg: null, from: null });
          foc(f);
        },
        labels: L.map(([t, m]) => ({ t, m, on: t === s.leg, bd: t === s.leg ? "var(--prit)" : "var(--ln)" })),
      },
    );
  }
}
