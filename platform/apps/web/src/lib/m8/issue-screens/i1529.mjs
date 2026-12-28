// #1529 Question-first home and exact resume: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const NAV = [
  ["home", "Home", "/home", "start overview dashboard resume"],
  ["projects", "Projects", "/workspace/access", "access sign in organization membership"],
  ["data", "Datasets", "/data", "inputs snapshots files"],
  ["conn", "Connections", "/data/connections", "connectors source"],
  ["registry", "Registry", "/models", "models catalogue list"],
  ["builder", "Model Builder", "/models/builder", "assumptions calculate runway"],
  ["scenario", "Scenario Studio", "/scenarios", "compare downside baseline"],
  ["eval", "Evaluation", "/evaluation", "backtest benchmark results"],
  ["market", "Marketplace", "/marketplace", "catalogue discover"],
  ["review", "Reviews", "/reviews", "review approve sign-off"],
  ["cases", "Cases", "/governance", "governance issues"],
  ["evidence", "Evidence & privacy", "/evidence", "privacy proof audit"],
  ["portfolio", "Portfolio (paper)", "/portfolio", "holdings paper"],
  ["reports", "Reports", "/reports", "export print"],
  ["collab", "Collaboration", "/collaboration", "team people comments"],
  ["funding", "Funding & bounties", "/funding", "bounty sponsor"],
  ["learn", "Learning & docs", "/learn", "help guide tutorial"],
  ["admin", "Administration", "/admin", "settings users"],
  ["fed", "Federations", "/federations", "advanced"],
  ["deploy", "Deployments", "/deployments", "release environment"],
  ["monitor", "Monitoring", "/deployments#h-slo", "alerts logs health"],
];
const ACC = {
  out: ["A current browser session is required.", "Sign in through your organization to see your projects.", "Sign in (demo)"],
  exp: [
    "Your session has ended.",
    "Sign in again. No project, run or count is shown until your access is checked.",
    "Sign in again (demo)",
  ],
  mem: [
    "This session does not have workspace access.",
    "You are signed in, but not a member of a workspace here. Ask your administrator, or request access.",
    "Check access again",
  ],
  nop: [
    "This session has no authorized projects.",
    "You are a member of Northwind Analytics (demo), but no project is granted to you. A. Okafor can grant one.",
    "Check access again",
  ],
  link: [
    "Your previous project is no longer available in this session.",
    "The project in your address was not returned by the latest check. No other project was opened in its place.",
    "Check access again",
  ],
  svc: [
    "The workspace access service is unavailable.",
    "Nothing was decided about your access. Try again in a few minutes.",
    "Check access again",
  ],
  off: ["You are offline.", "No request was made. Reconnect, then check again.", "Check access again"],
  mfa: [
    "Your organization requires multi-factor sign-in.",
    "This sign-in did not show that a second factor was used, so no project is shown.",
    "Sign in again (demo)",
    1,
  ],
  cls: [
    "This session is no longer open.",
    "You may have signed out elsewhere, or an administrator may have ended it. The service does not say which.",
    "Sign in again (demo)",
    1,
  ],
  idp: [
    "Your sign-in could not be checked.",
    "The identity service did not answer, so nothing was decided about your access. No demo data is shown in its place.",
    "Check access again",
    1,
  ],
  many: ["Choose an authorized project.", "Two projects are granted to you. Nothing is selected for you.", "Check access again"],
  rev: [
    "Your previous project is no longer available in this session.",
    "The project that was open here was not returned by the latest check. Its run, note and figures were removed from this page.",
    "Check access again",
  ],
};
const START = () => ({
  acc: "ok",
  asg: "yes",
  chk: false,
  hold: false,
  open: null,
  to: "h",
  note: "",
  toErr: "",
  noteErr: "",
  sent: "",
  handMsg: "",
  who: "an",
  gr: "6",
  op: "5,400,000",
  pj: "14",
  dlg: false,
  pjMsg: "",
  mode: "demo",
  menu: false,
  q: "",
  page: "home",
  pt: "",
  ch: null,
  chErr: "",
  adv: false,
  revMsg: "",
  seen: "Today",
  was: false,
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;
    const gt = s.hold || (s.acc !== "ok" && s.acc !== "many"),
      gc = gt || s.chk;

    const base = this.base([], (k) => k === "primary" || !gc);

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

    const ed = (s.gr.trim() !== "6" ? 1 : 0) + (s.op.split(",").join("").trim() !== "5400000" ? 1 : 0),
      ok = s.acc === "ok" && !s.chk,
      pilot = s.mode === "pilot",
      A = ACC[s.acc] || ["", "", ""];
    const wipe = {
      open: null,
      note: "",
      sent: "",
      handMsg: "",
      gr: "6",
      op: "5,400,000",
      pj: "14",
      dlg: false,
      pjMsg: "",
      ch: null,
      adv: false,
      revMsg: "",
      toErr: "",
      noteErr: "",
      chErr: "",
      who: "an",
      pt: "",
    };
    const top14 = { yes: "top1529", gone: "gone1529", none: "none1529" }[s.asg],
      top = s.pj === "14" ? top14 : "none1529";
    const recheck = (t, extra, id) => {
      act(t, Object.assign({ chk: true, hold: gt, acc: "ok", pt: "", page: "home", pj: "14", pjMsg: "", dlg: false }, extra || {}));
      setTimeout(() => {
        const y = this.state.acc,
          a = document.activeElement,
          lost = !a || a === document.body || a.id === "chk1529";
        this.setState({ chk: false, hold: false });
        if (y === "ok" || y === "many") foc(id || top14);
        else if (lost) foc("ref1529");
      }, 700);
    };
    const R = {
      r91: [
        "RUN-2291",
        "Reopened with the exact run you were assigned.",
        [
          ["Project", "PRJ-014, Atlas Runway Plan"],
          ["Model", "MDL-0007 v1.3, ASM-0007 v4"],
          ["Case", "Baseline, 6% revenue growth a month"],
          ["Cash", "Never below zero in 24 months"],
          ["Closing cash, Dec 2028", "USD 1,196,313"],
        ],
      ],
      r92: [
        "RUN-2292, opened separately",
        s.asg === "gone"
          ? "This run is not assigned to you and does not replace RUN-2291, which is still unavailable."
          : "This run is not assigned to you. Your work stays on RUN-2291.",
        [
          ["Model", "MDL-0007 v1.3, ASM-0007 v4 with one override"],
          ["Case", "Downside, 2% revenue growth a month"],
          ["Cash", "First below zero in Aug 2028, after 19 full months"],
          ["Closing cash, Dec 2028", "USD \u22121,446,713"],
        ],
      ],
    };
    const openR = (r) => () => {
      act("Opened " + (r === "r91" ? "RUN-2291" : "RUN-2292") + ".", { open: r });
      foc("run1529");
    };
    const inP = (k) => k === "projects" || k === "review",
      ptN = NAV.find((n) => n[0] === s.pt);
    const list = pilot ? NAV.filter((n) => inP(n[0])) : NAV,
      qq = s.q.trim().toLowerCase(),
      shown = list.filter((n) => !qq || (n[1] + " " + n[2] + " " + n[3]).toLowerCase().includes(qq));
    const pk = s.pt || (pilot || s.page === "projects" ? "projects" : "home"),
      pg = NAV.find((n) => n[0] === pk);
    const closeM = () => {
      set({ menu: false, q: "" });
      foc("mb1529");
    };
    const out = Object.assign(
      base,
      {
        hdP: !["denied", "loading"].includes(s.tab),
        rootRef: this.rootRef,
        reset: () => set(START()),
        log: gc
          ? (s.log || [])
              .map((l) => (l.t === "Access to PRJ-014 ended." ? { t: "Access ended." } : l))
              .filter((l) => !/(PRJ|RUN)-\d/.test(l.t))
          : s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        ready: ok && s.who === "an" && !s.pt,
        kRun:
          s.pj === "11"
            ? "None"
            : s.sent && s.asg === "yes"
              ? "Handed off"
              : s.asg === "yes"
                ? "RUN-2291"
                : s.asg === "gone"
                  ? "Unavailable"
                  : "None",
        kCash: s.asg === "yes" && s.pj === "14" ? "USD 1,196,313" : "Not shown",
        kCashS:
          s.asg === "yes" && s.pj === "14"
            ? "RUN-2291.closing_cash; demo fixture"
            : s.pj === "14" && s.asg === "gone"
              ? "your assigned run is unavailable"
              : "no run is assigned",
        kSeen: s.seen,
        kEd: ed === 0 ? "None" : ed + (ed === 1 ? " field" : " fields"),
        pilot,
        checking: s.chk,
        refused: !ok && !s.chk,
        home: ok && s.who === "an" && !s.pt,
        rev: ok && s.who === "rv" && !s.pt,
        proto: ok && !!s.pt,
        ptT: ptN ? ptN[1] : "",
        ptX: !!ptN && pilot && !inP(ptN[0]),
        ptP:
          ptN && pilot && !inP(ptN[0])
            ? "This page is not part of the pilot. It still opens from a saved address, but the menu and search leave it out."
            : "This page would open here. It is not drawn on this board.",
        ptB: pilot ? "Back to Projects" : "Back to Home",
        me: ok && !s.pt,
        meT: s.who === "rv" ? "M. Haddad · Reviewer in Northwind Analytics (demo)" : "R. Lindqvist · Analyst in Northwind Analytics (demo)",
        shut: gc && s.tab !== "primary",
        openD: !gt,
        revL: gt ? "Access to the project ended" : "Access to PRJ-014 ended",
        shT: s.chk ? "Checking workspace access…" : A[0],
        shP: s.chk ? "No project, run or count is shown until this finishes." : A[1],
        shB: !s.chk,
        shutGo: () => out.aGo(),
        hdP: s.tab === "primary" ? ok : !gc && !["denied", "loading"].includes(s.tab),
        hdO: s.tab === "primary" || gc ? ok || (!s.chk && ["nop", "link", "rev", "many"].includes(s.acc)) : s.tab !== "loading",
        hdN: s.tab === "primary" && s.pj === "11" ? "PRJ-011" : "PRJ-014",
        top:
          s.vw === "w1440" && !s.rn
            ? (pilot
                ? NAV.filter((n) => inP(n[0]))
                : NAV.filter((n) => ["home", "projects", "data", "registry", "builder", "review", "reports"].includes(n[0]))
              ).map((n) => ({ t: n[1] }))
            : [],
        topB: !(s.vw === "w1440" && !s.rn),
        ctT: s.sent ? "Waiting on M. Haddad" : "Continue your work",
        ctQ: s.sent ? "RUN-2291 is with M. Haddad for independent review." : "Finish preparing RUN-2291 for review.",
        ctP: s.sent
          ? "You can still read the run. The reviewer decides next."
          : "Assigned to you on 8 Dec 2026 in PRJ-014, Atlas Runway Plan. The question: do the Baseline assumptions hold?",
        notSent: !s.sent,
        wasSent: !!s.sent,
        canHand: s.asg === "yes" && s.pj === "14" && !s.sent,
        in14: s.pj === "14",
        noT: (s.pj === "11" ? "PRJ-011 SME Credit Pilot" : "PRJ-014") + " is open to you, and nothing in it is waiting on you.",
        back: {
          den: this.back({ acc: "rev" }, "ref1529"),
          empty: this.back({ asg: "none" }, "none1529"),
          stale: this.back({ asg: "gone" }, "gone1529"),
          next: this.back({ open: "r91" }, "run1529"),
          rec: this.back({ gr: "6.5" }, "gr1529"),
        },
        aT: A[0],
        aP: A[1],
        aB: A[2],
        aNew: !!A[3],
        aOpen: s.acc === "many",
        wasOn: s.acc === "rev",
        aGo: () => {
          if (
            s.acc === "off" ||
            s.acc === "svc" ||
            s.acc === "mem" ||
            s.acc === "nop" ||
            s.acc === "rev" ||
            s.acc === "link" ||
            s.acc === "idp" ||
            s.acc === "many"
          ) {
            act("Checked access again. The answer did not change. Use Demo conditions to change it.", { tab: "primary" });
            foc("ref1529");
          } else {
            recheck("Signed in again in this demo.", { tab: "primary" });
            foc("chk1529");
          }
        },
        pBack: () => {
          act("Pressed Back. Access was refused again and no old figure was shown.");
          foc("ref1529");
        },
        grants: [
          ch(false, "PRJ-014", () => recheck("Opened PRJ-014.")),
          ch(false, "PRJ-011", () => {
            act("Opened PRJ-011, which has no assigned work.", { acc: "ok", pj: "11", pt: "", page: "home", pjMsg: "" });
            foc("none1529");
          }),
        ],
        asg: s.asg === "yes" && s.pj === "14",
        gone: s.asg === "gone" && s.pj === "14",
        none: s.asg === "none" || s.pj === "11",
        run: !!s.open,
        rT: s.open ? R[s.open][0] : "",
        rP: s.open ? R[s.open][1] : "",
        rD: s.open ? R[s.open][2].map(([k, v]) => ({ k, v })) : [],
        res91: openR("r91"),
        res92: openR("r92"),
        close: () => {
          set({ open: null });
          foc(top);
        },
        choose: [ch(s.ch === "r92", "RUN-2292, Downside", () => set({ ch: "r92", chErr: "" }))],
        openCh: () => {
          if (!s.ch) set({ chErr: "Choose a run first. Nothing is selected for you." });
          else openR("r92")();
        },
        chErr: s.chErr,
        to: s.to,
        setTo: (e) => set({ to: e.target.value, toErr: "" }),
        toErr: s.toErr,
        toBad: s.toErr ? "true" : "false",
        note: s.note,
        setNote: (e) => set({ note: e.target.value, noteErr: "" }),
        noteErr: s.noteErr,
        noteBad: s.noteErr ? "true" : "false",
        hand: () => {
          if (s.to === "l") {
            set({ toErr: "R. Lindqvist created this run. Choose an independent reviewer." });
            foc("to1529");
            return;
          }
          if (!s.note.trim()) {
            set({ noteErr: "Write a note so the reviewer knows what to check." });
            foc("note1529");
            return;
          }
          act("Handed off RUN-2291 to M. Haddad in this demo.", {
            sent: s.note.trim(),
            handMsg: "RUN-2291 is now in M. Haddad\u2019s review requests. No message was sent and nothing was approved.",
          });
          foc("hand1529");
        },
        handMsg: s.pj === "14" && s.asg === "yes" ? s.handMsg : "",
        hasReq: !!s.sent && s.asg !== "gone",
        reqGone: !!s.sent && s.asg === "gone",
        noReq: !s.sent,
        sent: s.sent,
        revOpen: () => {
          act("M. Haddad opened RUN-2291.", {
            revMsg: "RUN-2291, Baseline: closing cash USD 1,196,313. This is the same run R. Lindqvist prepared. No decision is recorded.",
          });
          foc("rv1529");
        },
        revMsg: s.revMsg,
        asAn: () => {
          act("Returned as R. Lindqvist.", { who: "an", revMsg: "" });
          foc(top);
        },
        gr: s.gr,
        setGr: (e) => set({ gr: e.target.value, pjMsg: "", dlg: false }),
        op: s.op,
        setOp: (e) => set({ op: e.target.value, pjMsg: "", dlg: false }),
        pj: s.pj,
        edT:
          s.pj === "11"
            ? "No assumptions are open in PRJ-011."
            : ed === 0
              ? "No unsaved changes."
              : ed === 1
                ? "One assumption is edited and not saved."
                : "Two assumptions are edited and not saved.",
        setPj: (e) => {
          const v = e.target.value;
          if (v === s.pj) return;
          if (ed) {
            set({ dlg: true });
            foc("dlg1529");
          } else {
            act("Opened PRJ-0" + v + ".", {
              pj: v,
              open: null,
              pjMsg: v === "11" ? "PRJ-011 is open. It has no assigned work for you." : "PRJ-014 is open.",
            });
            foc("pjm1529");
          }
        },
        pjMsg: s.pjMsg,
        dlg: s.dlg,
        keep: () => {
          act("Kept the edits and stayed in PRJ-014.", { dlg: false });
          foc("pj1529");
        },
        dlgKey: (e) => {
          if (e.key === "Escape") {
            act("Kept the edits and stayed in PRJ-014.", { dlg: false });
            foc("pj1529");
          }
        },
        disc: () => {
          act("Discarded the edits and opened PRJ-011.", {
            dlg: false,
            pj: "11",
            gr: "6",
            op: "5,400,000",
            open: null,
            pjMsg: "PRJ-011 is open. The PRJ-014 edits were discarded.",
          });
          foc("pjm1529");
        },
        modes: [
          ch(!pilot, "Demo workspace", () => {
            act("Switched to the full demo menu.", { mode: "demo", q: "", pt: "" });
          }),
          ch(pilot, "Restricted pilot (proposed)", () => {
            act("Switched to the restricted pilot menu.", { mode: "pilot", q: "", page: "projects", pt: "" });
          }),
        ],
        crumb: ok ? "Workspace / " + pg[1] : "Workspace",
        menu: () => {
          if (s.menu) closeM();
          else {
            set({ menu: true });
            foc("mc1529");
          }
        },
        menuX: s.menu ? "true" : "false",
        menuO: s.menu,
        menuC: closeM,
        menuKey: (e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            closeM();
            return;
          }
          if (e.key === "Tab") {
            const f = [...e.currentTarget.querySelectorAll("button,input")],
              i = f.indexOf(document.activeElement);
            if (e.shiftKey && i === 0) {
              e.preventDefault();
              f[f.length - 1].focus();
            } else if (!e.shiftKey && i === f.length - 1) {
              e.preventDefault();
              f[0].focus();
            }
          }
        },
        menuN: pilot
          ? "2 of 21 pages. Three more join when their pages merge: Venture round pack, Run records and Export."
          : "21 pages in 8 groups.",
        q: s.q,
        setQ: (e) => set({ q: e.target.value }),
        advB: !pilot && !qq,
        advT: s.adv ? "Hide advanced operations" : "Advanced operations (3)",
        advX: s.adv ? "true" : "false",
        adv: () => set({ adv: !s.adv }),
        nav: shown
          .filter((n) => pilot || qq || s.adv || !["fed", "deploy", "monitor"].includes(n[0]))
          .map((n) => ({
            t: n[1],
            h: n[2],
            cur: ok && n[0] === pk ? "page" : "false",
            go: () => {
              if (!ok) {
                act("Chose " + n[1] + ". Access is still refused, so it did not open.", { menu: false, q: "" });
                foc("ref1529");
                return;
              }
              act("Chose " + n[1] + " from the menu.", {
                menu: false,
                q: "",
                page: n[0],
                pt: n[0] === "home" || n[0] === "projects" ? "" : n[0],
              });
              foc(n[0] === "home" || n[0] === "projects" ? (s.who === "rv" ? "rq1529" : top) : "pt1529");
            },
          })),
        qMsg: shown.length
          ? shown.length + " of " + list.length + " pages shown."
          : "No page in this menu matches “" + s.q.trim() + "”. Search finds pages, not private project or run names.",
        addr: () => {
          if (!ok) {
            act("Opened /marketplace by address. Access is still refused.", { mode: "pilot" });
            foc("ref1529");
            return;
          }
          act("Opened /marketplace by address.", { mode: "pilot", pt: "market", page: "market" });
          foc("pt1529");
        },
        toProj: () => {
          act("Returned to Projects.", { pt: "", page: pilot ? "projects" : "home" });
          foc(s.who === "rv" ? "rq1529" : top);
        },
        away: () => {
          if (ok)
            recheck("Returned after seven days away.", {
              seen: "7 days ago",
              who: "an",
              open: null,
              gr: "6",
              op: "5,400,000",
              pjMsg: ed ? "Unsaved assumptions from your earlier visit were not kept." : "",
            });
          else {
            act("Returned after seven days away. Access is still refused.", { chk: true, seen: "7 days ago" });
            setTimeout(() => {
              this.setState({ chk: false });
              foc("ref1529");
            }, 700);
          }
        },
        acc: s.acc,
        setAcc: (e) => {
          const v = e.target.value;
          act(
            "Access check answered: " + (ACC[v] ? ACC[v][0] : "Signed in, one project."),
            Object.assign(
              {},
              v === "ok" ? { pj: "14", pjMsg: "", dlg: false, pt: "", page: "home" } : Object.assign({ page: "home" }, wipe),
              { acc: v },
            ),
          );
        },
        revoke: () => {
          act("Access to PRJ-014 ended.", Object.assign({}, wipe, { acc: "rev", page: "home", tab: "primary" }));
          foc(s.chk ? "chk1529" : "ref1529");
        },
        asgs: [
          ["yes", "RUN-2291 assigned"],
          ["gone", "RUN-2291 missing"],
          ["none", "Nothing assigned"],
        ]
          .map(([k, t]) =>
            ch(s.asg === k, t, () => {
              act(
                "Assignment: " + t + ".",
                Object.assign(
                  { asg: k, open: null, ch: null, chErr: "", who: "an", pj: "14", pjMsg: "", dlg: false, pt: "", page: "home", revMsg: "" },
                  k === "none" ? { sent: "", handMsg: "" } : {},
                ),
              );
              if (!ok) foc("ref1529");
              else if (k === "gone") foc("gone1529");
            }),
          )
          .concat([
            ch(s.who === "rv", "See M. Haddad\u2019s view", () => {
              act("Viewing as M. Haddad.", { who: "rv", pt: "", page: "home", revMsg: "" });
              foc(ok ? "rq1529" : "ref1529");
            }),
          ]),
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      if (typeof out[k] === "string") out.inv[k] = out[k] && out[k] !== "false" ? "true" : "false";
    });
    return out;
  }
}
