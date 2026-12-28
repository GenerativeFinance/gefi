// #1558 Evidence questions to approval blockers: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const PN = { w: "T. Weber", v: "N. Varga", o: "A. Okafor", k: "K. Mori", j: "J. Park" },
  MN = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const rd = (t) => {
  const m = t.trim().match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (20\d\d)$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3], MN[m[2]], +m[1]));
  return d.getUTCDate() === +m[1] ? d.getTime() : null;
};
const TG = {
  res: ["Minimum cash reserve, USD 250,000", "What supports the USD 250,000 cash reserve?"],
  a02: ["A-02 First-month revenue, USD 180,000", "Where does first-month revenue of 180,000 come from?"],
  a03: ["A-03 Revenue growth, 2% a month", "What is the 2% growth override based on?"],
};
const PK = { 1: "packet 1: RUN-2292 on ASM-0007 v4", 2: "packet 2: RUN-2305 on ASM-0007 v5 (demo)" },
  RV = { 1: "250,000", 2: "300,000" },
  RQ = (n) => "What supports the USD " + RV[n] + " cash reserve?",
  NW = {
    res: "What supports the reserve? Please cite the policy.",
    a02: "Where does first-month revenue come from? Please cite the export.",
    a03: "What is the growth override based on? Please cite a source.",
  },
  OL = {
    res: "What supports the reserve, and who set it?",
    a02: "Where does first-month revenue come from, and who checked it?",
    a03: "What is the growth override based on, and who chose it?",
  };
const QD = () => ({ t: RQ(1), t0: RQ(1), tg: "res", a: "w", d: "18 Dec 2026", m: true, rev: 1, ar: 1, res: false, cm: [] });
const START = () => ({
  who: "o",
  acc: "ok",
  tg: "res",
  qt: "What supports the USD 250,000 cash reserve?",
  qtE: "",
  asg: "w",
  asE: "",
  due: "18 Dec 2026",
  duE: "",
  mat: true,
  q: null,
  open: false,
  gone: false,
  msg: "",
  cf: false,
  cm: "",
  cmE: "",
  mn: "",
  ra: "v",
  rr: "",
  rrE: "",
  ans: "",
  anE: "",
  ev: "",
  evE: "",
  cur: 1,
  left: false,
  late: false,
  sg: "v",
  sgE: "",
  dc: "",
  dcE: "",
  sn: "",
  snE: "",
  sgM: "",
  signed: null,
  hist: [],
  log: [],
});

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
  }
  renderVals() {
    const s = this.state;
    const gt = s.acc !== "ok" || (s.left && s.who === "w");

    const base = this.base([], (k) => k === "primary" || !gt);

    const set = (o) => this.setState(o),
      foc = (id) =>
        setTimeout(() => {
          const e = this.root && this.root.querySelector('[id="' + id + '"]');
          if (e) e.focus();
        }, 80);
    const act = (t, o) => set(Object.assign({ log: [...(s.log || []), { t }] }, o || {}));

    const Q = s.q,
      now = s.late ? rd("19 Dec 2026") : rd("15 Dec 2026"),
      vis = !gt,
      hs = (t, o) =>
        act(
          vis ? t : "A change was made in a project this viewer cannot see.",
          Object.assign({ hist: [...s.hist, { t: (s.late ? "19 Dec: " : "15 Dec: ") + t }] }, o || {}),
        );
    const others = [
      { id: "Q-121", b: "RUN-2291, forecast horizon", o: "w", d: "22 Dec 2026" },
      { id: "Q-124", b: "RUN-2292, revenue growth", o: "w", d: "8 Jan 2027" },
    ].map((x) => (s.left && x.o === "w" ? Object.assign({}, x, { o: "v" }) : x));
    const all = others
        .concat(
          Q && !Q.res
            ? [
                {
                  id: "Q-118",
                  b: "Packet " + Q.rev + ", " + (Q.tg === "res" ? "minimum cash reserve" : TG[Q.tg][0].split(",")[0]),
                  o: Q.a,
                  d: Q.d,
                },
              ]
            : [],
        )
        .sort((a, b) => rd(a.d) - rd(b.d)),
      me = vis ? all.filter((x) => s.who === "o" || x.o === s.who) : [];
    const od = (d) => (now > rd(d) ? "Overdue, " + d : d),
      aLeft = Q && s.left && Q.a === "w";
    const blk =
      !Q || !Q.m
        ? ""
        : !Q.res && aLeft
          ? "The assigned reviewer has left"
          : Q.rev < s.cur
            ? "It was asked about packet 1, and packet 2 is now current"
            : !Q.res
              ? "The question is unresolved"
              : "";
    const no = (k, t, id) => {
        set({ [k]: t });
        foc(id);
      },
      upd = (o) => Object.assign({}, Q, o);
    const ask = () => {
      if (!s.qt.trim()) return no("qtE", "Write the question.", "qt1558");
      if (s.asg === "k")
        return no("asE", "K. Mori can read selected reports only, so cannot be assigned. No access was granted.", "as1558");
      if (s.asg === "j") return no("asE", "J. Park no longer has access. Choose a current reviewer. No access was granted.", "as1558");
      if (s.asg === "w" && s.left) return no("asE", "T. Weber has left the project. Choose a current reviewer.", "as1558");
      const d = rd(s.due);
      if (!d) return no("duE", "Enter a date such as 18 Dec 2026.", "du1558");
      if (d <= now) return no("duE", "Choose a date after today, " + (s.late ? "19" : "15") + " Dec 2026.", "du1558");
      hs("A. Okafor asked Q-118 and assigned it to " + PN[s.asg] + ".", {
        q: { t: s.qt.trim(), t0: s.qt.trim(), ar: s.cur, tg: s.tg, a: s.asg, d: s.due.trim(), m: s.mat, rev: s.cur, res: false, cm: [] },
        open: true,
        gone: false,
        sgM: "",
        msg: "Q-118 was created once. No value changed, and no message was sent.",
      });
      foc("th1558");
    };
    const openQ = () => {
        act("Opened Q-118.", { open: true, gone: false, msg: "" });
        foc("th1558");
      },
      lost = (t) => () => {
        act(t, { gone: true, open: false });
        foc("gn1558");
      };
    const NEWT = Q ? NW[Q.tg] : "",
      OLDT = Q ? OL[Q.tg] : "",
      canSee = vis && Q && (s.who === "o" || s.who === Q.a || s.who === "v" || s.who === "w");
    const res = () => {
      if (Q.res) return;
      if (s.who === "o") return no("anE", "You asked this question, so you cannot resolve it.", "an1558");
      if (s.who !== Q.a) return no("anE", "Only " + PN[Q.a] + ", the assigned reviewer, can resolve it.", "an1558");
      if (aLeft) return no("anE", "The assigned reviewer has left. Reassign it first.", "an1558");
      if (!s.ans.trim()) return no("anE", "Write the answer.", "an1558");
      if (!s.ev) return no("evE", "Choose the evidence behind the answer.", "ev1558");
      hs(PN[s.who] + " resolved Q-118 with evidence.", {
        q: upd({
          res: true,
          ev: s.ev,
          an: s.ans.trim(),
          by: PN[s.who],
          cm: [...Q.cm, { w: PN[s.who], v: "packet " + Q.rev, t: "Answer: " + s.ans.trim() }],
        }),
        msg: "Q-118 is resolved. Nothing was approved by answering it.",
        anE: "",
        evE: "",
        ans: "",
        ev: "",
        sgM: "",
      });
      foc("ms1558");
    };
    const sign = () => {
      if (!vis || s.signed) return;
      const bad =
        {
          o: "A. Okafor asked for this review, so cannot decide it.",
          l: "R. Lindqvist created the run, so cannot decide it.",
          h: "M. Haddad prepared the v4 inputs, so is not independent here.",
        }[s.sg] || (s.sg === "w" && s.left ? "T. Weber has left the project." : "");
      if (bad) return no("sgE", bad, "sg1558");
      if (!s.dc) return no("dcE", "Choose Approve or Reject.", "dc1558");
      if (blk && s.dc === "Approved") {
        act("Approval was refused: Q-118 is blocking.", { sgM: "Approval is blocked by Q-118. " + blk + "." });
        foc("sm1558");
        return;
      }
      if (s.sn.trim().length < 10) return no("snE", "Enter a reason of at least 10 characters.", "sn1558");
      hs(PN[s.sg] + " " + s.dc.toLowerCase() + " packet " + s.cur + ": " + s.sn.trim(), {
        signed: { w: PN[s.sg], d: s.dc, r: s.sn.trim() },
        msg: "",
        sn: "",
        dc: "",
        sgM: s.dc + " for packet " + s.cur + " only (simulated). No real decision was recorded.",
      });
      foc("sm1558");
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
        kI: vis ? me.length : 0,
        kIs: vis ? (s.who === "o" ? "in this project" : "assigned to the person viewing") : "nothing is counted without access",
        kD: me.length ? me[0].d : "None",
        kDs: me.length && now > rd(me[0].d) ? "overdue" : me.length ? me[0].id : "no open question",
        kB: !vis ? "Not shown" : s.signed ? s.signed.d + " (demo)" : blk ? "Blocked" : "Pending",
        kBs: !vis ? "access needed" : !s.signed && blk ? "by Q-118" : "packet " + s.cur,
        kT: s.late ? "19 Dec 2026" : "15 Dec 2026",
        gone: s.gone,
        toIn: () => {
          set({ gone: false });
          foc("in1558");
        },
        who: s.who,
        setWho: (e) =>
          set({
            who: e.target.value,
            anE: "",
            evE: "",
            msg: "",
            cf: false,
            sgM: "",
            gone: false,
            open: !(s.left && e.target.value === "w") && s.open,
            log: s.left && e.target.value === "w" ? [{ t: "Viewing as T. Weber, who has left the project." }] : s.log,
          }),
        acc: s.acc,
        setAcc: (e) => {
          const v = e.target.value,
            t =
              v === "ok" && s.left && s.who === "w"
                ? "T. Weber has left the project, so there is still no access."
                : v === "ok"
                  ? "Access is current again."
                  : "Access changed. The inbox was emptied and open questions were closed.";
          set({ acc: v, open: false, gone: false, msg: "", cf: false, sgM: "", log: v === "ok" ? [...s.log, { t }] : [{ t }] });
          foc("in1558");
        },
        inT: !vis
          ? "0 open questions. 0 unread."
          : me.length +
            (me.length === 1 ? " open question" : " open questions") +
            (s.who === "o" ? " in this project." : " for you. " + me.length + " unread."),
        inO: !!me.length,
        inb: me.map((x) => ({ a: x.id, b: x.b, c: PN[x.o], d: od(x.d), e: "Missing" })),
        canOpen: !!canSee && !s.open,
        openQ,
        oldL: () => {
          if (canSee) openQ();
          else lost(vis ? "Tried an old link to Q-118." : "Tried an old link.")();
        },
        fakeL: lost("Tried a made-up link."),
        fxT: PK[s.cur],
        fxR: RV[s.cur],
        noT: gt && s.tab !== "primary",
        shutGo: () => {
          set({ tab: "primary", gone: false });
          foc("in1558");
        },
        accL: vis ? "Access to PRJ-014" : "Access to the project",
        pkB: vis ? "Publish packet 2 in this demo" : "Publish the next packet in this demo",
        oldB: vis ? "Try an old link to Q-118" : "Try an old link",
        hdP: s.tab === "primary" ? vis : vis && !["denied", "loading"].includes(s.tab),
        cuP: s.cur,
        askD: vis && !Q && s.who === "o" && !!s.signed,
        askO: vis && !Q && s.who === "o" && !s.signed,
        tg: s.tg,
        setTg: (e) => set({ tg: e.target.value, qtE: "", qt: e.target.value === "res" ? RQ(s.cur) : TG[e.target.value][1] }),
        qt: s.qt,
        setQt: (e) => set({ qt: e.target.value, qtE: "" }),
        qtE: s.qtE,
        asg: s.asg,
        setAsg: (e) => set({ asg: e.target.value, asE: "" }),
        asE: s.asE,
        due: s.due,
        setDue: (e) => set({ due: e.target.value, duE: "" }),
        duE: s.duE,
        mat: s.mat,
        setMat: (e) => set({ mat: !!e.target.checked }),
        ask,
        thr: !!canSee && s.open,
        thS: Q ? (Q.res ? "· resolved" : "· open") : "",
        qShown: Q ? Q.t : "",
        thD: Q
          ? [
              [
                "Asked about",
                Q.tg !== "res"
                  ? TG[Q.tg][0]
                  : "Minimum cash reserve, USD " + RV[Q.rev] + (Q.rev > Q.ar ? " in packet 2 (250,000 when asked)" : ""),
              ],
              ["Attached to", "P" + PK[Q.rev].slice(1)],
              ["Owner", PN[Q.a] + (aLeft ? ", who has left" : "")],
              ["Due", od(Q.d)],
              ["Evidence", Q.res ? (Q.ev === "pol" ? "Treasury policy extract (demo)" : "Bank covenant letter (demo)") : "Missing"],
              [
                "Approval",
                !Q.m
                  ? "Does not wait"
                  : s.signed
                    ? "Packet " + s.cur + " is already decided"
                    : Q.rev < s.cur
                      ? "Waits until this question is carried to packet " + s.cur
                      : Q.res
                        ? "No longer waits for this answer"
                        : "Waits for this answer",
              ],
            ].map(([k, v]) => ({ k, v }))
          : [],
        msg: s.msg,
        cf: s.cf,
        cfA: Q ? Q.t : "",
        cfB: OLDT,
        opQ: !!Q && !Q.res,
        rsQ: !!Q && Q.res,
        rsD:
          Q && Q.res
            ? [
                ["Answer", Q.an],
                ["Evidence", Q.ev === "pol" ? "Treasury policy extract (demo)" : "Bank covenant letter (demo)"],
                ["Answered by", Q.by],
              ].map(([k, v]) => ({ k, v }))
            : [],
        cfK: () => {
          act("Kept the saved question.", { cf: false, msg: "The saved question was kept." });
          foc("ms1558");
        },
        cfU: () => {
          hs("A. Okafor replaced the text of Q-118.", {
            cf: false,
            q: upd({ t: OLDT, cm: [...Q.cm, { w: "A. Okafor", v: "packet " + Q.rev, t: "Changed the question to: " + OLDT }] }),
            msg: "Your text replaced the saved question. Every earlier wording is in the conversation.",
          });
          foc("ms1558");
        },
        chg: !!Q && s.cur > Q.ar,
        canCar: !!Q && Q.rev < s.cur,
        carry: () => {
          hs("Q-118 was carried to packet 2 and reopened.", {
            sgM: "",
            q: upd({ rev: 2, res: false }),
            msg: "Q-118 now belongs to packet 2 and is open. Its due date did not change, and it needs evidence again. Packet 1 no longer lists it as a blocker.",
          });
          foc("ms1558");
        },
        cms: Q ? [{ w: "A. Okafor", v: "packet " + Q.ar, t: Q.t0 }].concat(Q.cm) : [],
        cm: s.cm,
        setCm: (e) => set({ cm: e.target.value, cmE: "" }),
        cmE: s.cmE,
        mn: s.mn,
        setMn: (e) => set({ mn: e.target.value, cmE: "" }),
        addC: () => {
          if (!s.cm.trim()) return no("cmE", "Write a comment.", "cm1558");
          if (s.mn === "j" || (s.mn === "w" && s.left))
            return no("cmE", PN[s.mn] + " cannot see this project, so cannot be mentioned. Your comment is kept here.", "cm1558");
          hs(PN[s.who] + " commented on Q-118.", {
            q: upd({
              cm: [...Q.cm, { w: PN[s.who], v: "packet " + Q.rev, t: s.cm.trim() + (s.mn ? " (mentions " + PN[s.mn] + ")" : "") }],
            }),
            cm: "",
            mn: "",
            msg: "Comment added. A comment never resolves or approves anything, and nobody was notified.",
          });
          foc("ms1558");
        },
        dup: () => {
          act("The repeated question matched Q-118. No second one was created.", {
            msg: "This is the same request as Q-118. There is still one question.",
          });
          foc("ms1558");
        },
        stl: () => {
          if (s.who !== "o") {
            act("Only the person who asked can edit the question.", { msg: "Only A. Okafor, who asked, can edit the question." });
            foc("ms1558");
            return;
          }
          if (Q.t === OLDT) {
            act("The older edit matched the saved text.", {
              msg: "Your older edit is the same as the saved text. Nothing needs choosing.",
            });
            foc("ms1558");
            return;
          }
          if (Q.t !== NEWT)
            hs("A. Okafor changed the question in another tab. An edit from an older copy was then stopped.", {
              cf: true,
              msg: "",
              q: upd({
                t: NEWT,
                cm: [...Q.cm, { w: "A. Okafor, in another tab", v: "packet " + Q.rev, t: "Changed the question to: " + NEWT }],
              }),
            });
          else act("An edit from an older copy was stopped.", { cf: true, msg: "" });
          foc("cf1558");
        },
        ra: s.ra,
        setRa: (e) => set({ ra: e.target.value, rrE: "" }),
        rr: s.rr,
        setRr: (e) => set({ rr: e.target.value, rrE: "" }),
        rrE: s.rrE,
        reas: () => {
          if (Q.res) return;
          if (s.ra === Q.a) return no("rrE", PN[s.ra] + " already has it.", "rr1558");
          if (s.ra === "w" && s.left) return no("rrE", "T. Weber has left the project.", "rr1558");
          if (!s.rr.trim()) return no("rrE", "Give a reason for the change.", "rr1558");
          hs("Q-118 moved from " + PN[Q.a] + " to " + PN[s.ra] + ": " + s.rr.trim(), {
            q: upd({ a: s.ra }),
            rr: "",
            anE: "",
            evE: "",
            sgM: "",
            msg: "Q-118 is now with " + PN[s.ra] + ". The earlier owner stays in the history.",
          });
          foc("ms1558");
        },
        meT: PN[s.who],
        ans: s.ans,
        setAns: (e) => set({ ans: e.target.value, anE: "" }),
        anE: s.anE,
        ev: s.ev,
        setEv: (e) => set({ ev: e.target.value, evE: "" }),
        evE: s.evE,
        res,
        apT: !vis
          ? "Review details are not shown without access."
          : s.signed
            ? "Packet " + s.cur + " is " + s.signed.d.toLowerCase() + " in this demo."
            : blk
              ? "Approval is blocked by Q-118."
              : "Review pending. Nothing is blocking it.",
        apD: !vis
          ? []
          : [
              ["Packet", PK[s.cur].slice(7)],
              ["Blocking", s.signed ? "Nothing; the packet is decided" : blk || "Nothing"],
              ["Decision", s.signed ? s.signed.d + " by " + s.signed.w + ", simulated" : "Not signed"],
            ]
              .concat(s.signed ? [["Reason", s.signed.r]] : [])
              .map(([k, v]) => ({ k, v })),
        sgO: vis && !s.signed,
        dc: s.dc,
        setDc: (e) => set({ dc: e.target.value, dcE: "", sgM: "" }),
        dcE: s.dcE,
        qnT: vis ? "Q-118" : "Not shown",
        sg: s.sg,
        setSg: (e) => set({ sg: e.target.value, sgE: "", sgM: "" }),
        sgE: s.sgE,
        sn: s.sn,
        setSn: (e) => set({ sn: e.target.value, snE: "" }),
        snE: s.snE,
        sign,
        sgM: s.sgM,
        duT: !vis ? "Not shown" : Q ? Q.d : "18 Dec 2026",
        hi: vis ? s.hist : [],
        hiO: vis && !!s.hist.length,
        hiN: !vis || !s.hist.length,
        rev: () => {
          if (s.cur === 2) {
            act(vis ? "Packet 2 is already current." : "A change was made in a project this viewer cannot see.");
            return;
          }
          hs("Packet 2 replaced packet 1. The reserve went from USD 250,000 to 300,000.", {
            cur: 2,
            signed: null,
            sgM: "",
            qt: s.qt === RQ(1) ? RQ(2) : s.qt,
            msg: Q ? "Packet 2 is current. This question still belongs to packet 1." : "",
          });
          if (Q && s.open) foc("ms1558");
        },
        lvB: s.left ? "Bring T. Weber back" : "T. Weber leaves the project",
        leave: () =>
          hs(
            s.left
              ? "T. Weber rejoined the project. Q-121 and Q-124 moved back to T. Weber."
              : "T. Weber left the project. Q-121 and Q-124 moved to N. Varga.",
            Object.assign(
              { left: !s.left, sgM: "", anE: "", evE: "", asE: "", sgE: "", rrE: "", cmE: "", msg: "" },
              !s.left && s.who === "w"
                ? { open: false, cf: false, log: [{ t: "Access changed. The inbox was emptied and open questions were closed." }] }
                : {},
            ),
          ),
        day: () => act("The demo date is 19 Dec 2026.", { late: true, duE: "" }),
        back: (() => {
          const h = [{ t: "15 Dec: A. Okafor asked Q-118 and assigned it to T. Weber." }],
            b = { q: QD(), open: true, hist: h };
          return {
            next: this.back(b, "th1558"),
            emp: this.back({ who: "v" }, "in1558"),
            den: this.back({}, "in1558"),
            stale: this.back(
              Object.assign({}, b, {
                cur: 2,
                hist: [...h, { t: "15 Dec: Packet 2 replaced packet 1. The reserve went from USD 250,000 to 300,000." }],
              }),
              "th1558",
            ),
            rec: this.back(Object.assign({}, b, { msg: "This is the same request as Q-118. There is still one question." }), "ms1558"),
          };
        })(),
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      if (typeof out[k] === "string") out.inv[k] = out[k] && out[k] !== "false" ? "true" : "false";
    });
    return out;
  }
}
