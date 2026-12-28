// #1293 Staging pilot shell with limited navigation and synthetic-data notice: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const NV = [
  ["Projects", "Your pilot projects", "#"],
  ["Venture round pack", "Price a round and check cash", "/issue-designs/1294"],
  ["Run records", "See where a result came from", "/issue-designs/1292"],
  ["Reviews", "Decide on a result", "/issue-designs/1295"],
  ["Export", "Download an approved pack", "/issue-designs/1295"],
];
const START = () => ({ who: "new", ack: false, at: "", busy: false, err: "", fl: false, view: "home", q: "", rm: null, log: [] });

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
    const base = this.base([], () => s.view !== "out");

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

    const ack = () => {
      const bad = s.fl;
      set({ busy: true, err: "" });
      setTimeout(() => {
        const l = this.state.log;
        if (bad) {
          this.setState({
            busy: false,
            fl: false,
            err: "Not recorded. The API did not confirm, so runs stay off. Your place is kept; try again.",
            log: [...l, { t: "Acknowledgement not recorded: control_api_unavailable." }],
          });
          foc("ackb1293");
        } else {
          this.setState({
            busy: false,
            ack: true,
            at: "just now",
            err: "",
            rm: null,
            log: [...l, { t: "Notice pilot-notice-1 acknowledged in this demo." }],
          });
          foc("done1293");
        }
      }, 900);
    };
    const q = s.q.trim().toLowerCase(),
      nav = NV.filter((n) => !q || (n[0] + " " + n[1]).toLowerCase().includes(q)),
      view = (v, id, t) => () => {
        act(t, { view: v, tab: "primary" });
        foc(id);
      };
    return Object.assign(
      base,
      {
        rootRef: this.rootRef,
        hRef: this.hRef,
        nRef: this.nRef,
        noAcc: s.view === "out",
        hasAcc: !(s.view === "out"),
        reset: () => set(START()),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        ackT: s.ack ? "Acknowledged" : "Pending",
        ackSub: "pilot-notice-1",
        pj: "1",
        runK: s.ack ? "Allowed" : "Off",
        vHome: s.view === "home",
        vProto: s.view === "proto",
        needAck: !s.ack,
        acked: s.ack,
        ack,
        ackErr: s.err,
        ackB: s.err ? "Try again" : "I will use synthetic data only",
        ackIdle: !s.busy,
        ackBusy: s.busy,
        doneT:
          s.who === "old"
            ? "Welcome back. You acknowledged this notice on 15 Dec 2026, so you can start runs."
            : "Recorded " + s.at + ". You can start runs in Atlas Runway Plan.",
        start: () => {
          const y = s.ack;
          act(y ? "Run request accepted in this demo." : "Run refused: pilot_notice_not_acknowledged.", { rm: y ? "ok" : "no" });
          foc("run1293");
        },
        runMsg:
          s.rm === "ok"
            ? "Runs are on. Choose inputs in the venture round pack. This demo created no run."
            : s.rm === "no"
              ? "Not started. Confirm the synthetic-data notice above first. No run was created."
              : "",
        runRole: s.rm === "no" ? "alert" : "status",
        runBd: s.rm === "no" ? "var(--bad)" : "var(--prit)",
        q: s.q,
        setQ: (e) => set({ q: e.target.value }),
        nav: nav.map((n) => ({
          t: n[0],
          s: n[1],
          h: n[2],
          go: (e) => {
            if (n[2] === "#") {
              e.preventDefault();
              act("You are already on Projects.");
            }
          },
        })),
        qMsg: nav.length
          ? nav.length + " of 5 pilot pages shown."
          : "No pilot page matches “" + s.q.trim() + "”. Other GeFi modules are prototypes and are not in this pilot.",
        whos: [
          ["new", "First-time analyst"],
          ["old", "Returning analyst"],
        ].map(([k, t]) => ch(s.who === k, t, () => set(Object.assign(START(), { who: k, ack: k === "old" })))),
        flT: s.fl ? "on" : "off",
        flP: s.fl ? "true" : "false",
        fl: () => set({ fl: !s.fl }),
        proto: view("proto", "pro1293", "Opened a saved link to /marketplace."),
        expire: () => {
          act("Sign-in expired.", { view: "out", tab: "primary" });
          fr("n");
        },
        home: view("home", "run1293", "Returned to Atlas Runway Plan."),
        signin: view("home", s.ack ? "done1293" : "ack1293", "Signed in again in this demo."),
      },
    );
  }
}
