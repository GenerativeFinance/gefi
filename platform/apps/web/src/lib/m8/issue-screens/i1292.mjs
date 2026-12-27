// #1292 Run record with twelve evidence items and status labels: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const R = {
  r38: {
    id: "RUN-2292",
    rcp: "RCP-2292-1",
    t: "RUN-2292, GF-M38 runway",
    l: "Startup Runway Tracker (GF-M38). Downside scenario, 2% growth a month.",
    mv: "model-startup-runway-tracker, runway-1_0_0",
    cfg: "2% revenue growth a month; 24 months from Jan 2027; USD",
    out: "Closing cash USD \u22121,446,713; below zero from Aug 2028",
    sha: "9f3c…e41a",
    at: "12 Dec 2026",
  },
  r32: {
    id: "RUN-2301",
    rcp: "RCP-2301-1",
    t: "RUN-2301, GF-M32 valuation",
    l: "VC Method Valuation (GF-M32). Northwind Series A.",
    mv: "model-vc-method-valuation, vc-valuation-1_0_0",
    cfg: "USD 5,000,000 investment; 6× exit; 10× target; two later rounds",
    out: "Post-money USD 10,098,000; ownership 49.51% now, 33.67% at exit",
    sha: "51d0…7ab2",
    at: "15 Dec 2026",
  },
};
const IT = [
  ["Model and version", "mv"],
  [
    "Dataset snapshot and rights",
    0,
    "This run used no dataset. Inputs were supplied by the caller.",
    "A dataset snapshot bound to the run",
  ],
  ["Cutoff and split", 0, "No data cutoff or split was recorded.", "A protocol or dataset cutoff record"],
  ["Configuration and assumptions", "cfg"],
  ["Runtime and dependencies", "rt"],
  ["Seed and runtime profile", 0, "No randomness declaration was recorded.", "A randomness declaration"],
  ["Schema validation", "sv"],
  ["Redacted logs", 0, "No run kind keeps redacted logs yet.", "A log record; held to a later review"],
  ["Baseline and benchmark", 0, "No baseline was recorded for this run.", "A baseline from a registered protocol"],
  ["Limitations and outcome", "out"],
  ["Reviewer decision", 0, "Nobody has reviewed this run.", "A decision in Reviews (#1295)"],
  ["Reproduction command", 0, "No reproduction command exists for this run kind.", "Exact replay for valuation runs (#1265)"],
];
const START = () => ({ r: "r38", f: "all", open: null, read: "", alt: false, dlg: false, n: 0, nw: null, rep: false, log: [], end: false });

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const r = R[s.r],
      id = s.nw && s.nw.r === s.r ? s.nw.id : r.id,
      isNew = id !== r.id,
      rcp = isNew ? "RCP-" + id.slice(4) + "-1" : r.rcp,
      fail = s.read === "bad";
    const val = {
      mv: r.mv,
      cfg: r.cfg,
      rt: "Python 3.12, linux x86_64; environment sha256:c27a…10fe",
      sv: "Result and receipt match their closed schemas",
      out: r.out,
    };
    const src = {
      mv: "Run manifest",
      cfg: "Run manifest, parameters",
      rt: "Run manifest, sourceDigest and environmentDigest",
      sv: "Result and receipt records",
      out: "Receipt " + rcp + ", output artifact",
    };
    const all = IT.map(([t, k, why, need], i) => {
      const bad = fail && k === "out",
        st = bad ? "Check failed" : k ? "Recorded" : "Not recorded",
        key = "i" + i;
      return Object.assign(ex(key, s.open, "i1292-" + i), {
        n: i + 1,
        t,
        st,
        col: bad ? "var(--bad)" : k ? "var(--prit)" : "var(--mu)",
        v: bad ? "Values withheld" : k ? val[k] : "Not recorded for this run",
        tog: () => set({ open: s.open === key ? null : key }),
        d: (bad
          ? [
              ["Result", "The file differs from its receipt"],
              ["Receipt", "sha256:" + r.sha],
              ["File read", "sha256:03bb…6c1d"],
              ["Next", "Report the receipt. Do not use the figures."],
            ]
          : k
            ? [
                ["Value", val[k]],
                ["Record", src[k]],
              ].concat(
                k === "out"
                  ? [
                      ["Digest", "sha256:" + r.sha + " (demo)"],
                      ["Limitation", "Caller-supplied inputs only"],
                    ]
                  : [],
              )
            : [
                ["Reason", why],
                ["Would supply it", need],
              ]
        ).map(([k, v]) => ({ k, v })),
      });
    });
    const items = all.filter(
        (i) =>
          s.f === "all" ||
          (s.f === "rec" && i.st === "Recorded") ||
          (s.f === "no" && i.st === "Not recorded") ||
          (s.f === "bad" && i.st === "Check failed"),
      ),
      cnt = (x) => all.filter((i) => i.st === x).length;
    return Object.assign(
      base,
      {
        rootRef: this.rootRef,
        hRef: this.hRef,
        nRef: this.nRef,
        noAcc: s.end,
        hasAcc: !s.end,
        pathT: s.end ? "/workspace/runs" : "/workspace/runs?project=PRJ-014&run=RUN-2292",
        reset: () => set(START()),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        runs: Object.keys(R).map((k) => ch(s.r === k, R[k].t, () => set({ r: k, read: "", open: null, dlg: false, rep: false }))),
        rl: r.l,
        rid: r.id,
        rcp,
        head: [
          ["Run", id + (isNew ? ", from the inputs of " + r.id : "")],
          ["Project", "PRJ-014, Northwind Analytics (demo)"],
          ["Created by", "R. Lindqvist, " + (isNew ? "just now in this demo" : r.at)],
          ["Receipt", rcp],
          ["Limitation", "Caller-supplied inputs only"],
        ].map(([k, v]) => ({ k, v })),
        newRun: isNew || s.rep,
        newT: s.rep
          ? "Stored result for a repeated request. " + id + " was returned from storage; nothing was calculated again."
          : "New run, not a reproduction. " + id + " used the same inputs as " + r.id + ", which is unchanged.",
        evN: String(cnt("Recorded")),
        kFail: fail ? "1" : "0",
        kFailSub:
          s.read === "ok" ? "output file matches its receipt" : fail ? "output file differs from its receipt" : "stored files not read yet",
        kOrig: s.rep ? "From storage" : "Calculated",
        kRep: s.rep ? "true" : "false",
        read: () =>
          act(s.alt ? "Read stored evidence: check failed for " + rcp + "." : "Read stored evidence: the file matches " + rcp + ".", {
            read: s.alt ? "bad" : "ok",
            open: s.alt ? "i9" : s.open,
          }),
        rdOk: s.read === "ok",
        rdBad: fail,
        dlg: s.dlg,
        noDlg: !s.dlg,
        ask: () => {
          set({ dlg: true });
          foc("dlg1292");
        },
        cancel: () => {
          set({ dlg: false });
          foc("ask1292");
        },
        dlgKey: (e) => {
          if (e.key === "Escape") {
            set({ dlg: false });
            foc("ask1292");
          }
        },
        newGo: () => {
          const x = "RUN-" + (2320 + s.n);
          act(x + " stored in this demo from the inputs of " + r.id + ".", {
            nw: { r: s.r, id: x },
            n: s.n + 1,
            dlg: false,
            read: "",
            rep: false,
          });
          foc("new1292");
        },
        filts: [
          ["all", "All 12"],
          ["rec", "Recorded, " + cnt("Recorded")],
          ["no", "Not recorded, " + cnt("Not recorded")],
          ["bad", "Check failed, " + cnt("Check failed")],
        ].map(([k, t]) => ch(s.f === k, t, () => set({ f: k, open: null }))),
        items,
        noItems: !items.length,
        altT: s.alt ? "on" : "off",
        altP: s.alt ? "true" : "false",
        alt: () => set({ alt: !s.alt, read: "" }),
        rep: () => {
          act("Repeated the request for " + id + ". The stored result was returned.", { rep: true, tab: "primary" });
          foc("new1292");
        },
        revoke: () => {
          act("Access to PRJ-014 ended.", { end: true, tab: "denied", read: "", open: null });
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
