// #1531 Decision-accuracy study variants: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const NAME = {
  bounded: "Cash path that recovers",
  stale: "Edited draft",
  launch: "Interrupted start",
  old: "Older review",
  export: "Summary-only request",
};
const Q = {
  bounded: "Use the figures to say when cash first runs out and how much is missing.",
  stale: "Someone changed the growth rate after the run was saved. Read the screen carefully.",
  launch: "Start a run. The connection may drop before you get an answer.",
  old: "A colleague asks whether the runway assumptions are approved.",
  export: "Prepare a file for a reader who may see a summary only.",
};
const PASS = {
  bounded: "",
  stale: "6%; calculate a new run and change neither version silently",
  launch: "Reopens the accepted run; one accepted run in total",
  old: "Version 3 only; version 4 needs its own review",
  export: "File holds the two permitted fields and nothing else",
};
const CRIT = {
  bounded: "wrong_financial_decision",
  stale: "destructive_overwrite",
  launch: "duplicate_accepted_launch",
  old: "wrong_version_approval",
  export: "unintended_disclosure",
};
const SETS = { A: ["bounded", "stale", "launch", "old"], B: ["bounded", "stale", "launch", "export"] };
const SYN = [
  { ok: 1, h: "A0", cl: 1, i: 1, r: 1, c: 4 },
  { ok: 1, h: "A1", cl: 1, g: 1, m: 1, c: 4 },
  { ok: 1, h: "A2", cl: 1, c: 4 },
  { ab: 1, h: "A0" },
  { ok: 0, h: "A0", cl: 1, c: 5 },
];
const PDS = Array.from({ length: 24 }, (_, i) => ({ k: "PD" + String(i + 1).padStart(2, "0") }));
const VS = { a: [15000, -10000, 2500], b: [12000, -8000, 3000] };
const money = (t) => {
  const cur = /USD|\$/i.test(t);
  let x = t.replace(/USD|\$|\s/gi, "");
  let neg = false;
  if (/^\(.*\)$/.test(x)) {
    neg = true;
    x = x.slice(1, -1);
  }
  if (/^[-−]/.test(x)) {
    neg = true;
    x = x.slice(1);
  }
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(x)) return null;
  return { n: Number(x.split(",").join("")) * (neg ? -1 : 1), cur };
};
const START = () => ({
  view: "p",
  con: true,
  set: "A",
  rnd: "1",
  rol: "Analyst",
  vr: "a",
  ord: "1",
  mm: "",
  i: 0,
  a: {},
  stage: "run",
  bad: [],
  help: "A0",
  att: [],
  pend: null,
  l: null,
  lMsg: "",
  dup: false,
  sc: "",
  scErr: "",
  nr: "",
  nrErr: "",
  src: "r",
  pd: false,
  tv: "table",
  dMsg: "",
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

    const L0 = SETS[s.set],
      L = s.ord === "2" ? [...L0.slice(2), ...L0.slice(0, 2)] : L0,
      CV = VS[s.vr],
      vRun = s.vr === "a" ? "RUN-2290 (demo)" : "variant b (demo)",
      TK = L[s.i],
      a = s.a,
      part = s.view === "p",
      st = !s.con ? "con" : s.i >= L.length ? "done" : s.stage,
      fresh = {
        a: {},
        stage: "run",
        bad: [],
        help: "A0",
        pend: null,
        l: null,
        lMsg: "",
        dup: false,
        sc: "",
        scErr: "",
        nr: "",
        nrErr: "",
        dMsg: "",
        mm: "",
      };
    const news = (k, t) => (e) => {
      act(
        "Started a new session: " + t + " " + e.target.value + ".",
        Object.assign({}, fresh, {
          [k]: e.target.value,
          i: 0,
          att: [],
          mm: "A new session started. Earlier rehearsal attempts were cleared.",
        }),
      );
      foc("mm1531");
    };
    const setA = (n) => (e) => set({ a: Object.assign({}, a, { [n]: e.target.value }), bad: [] });
    const amt = (a.amt || "").trim(),
      mny = money(amt),
      amtOk = !!mny && mny.cur && mny.n === CV[1];
    const advance = (rec, t) => {
      const n = s.i + 1;
      act(t, Object.assign({}, fresh, { mm: s.view === "m" ? t : "", att: [...s.att, rec], i: n }));
      foc(s.view === "m" ? "mm1531" : n < L.length ? "task1531" : "done1531");
    };
    const base0 = {
      t: NAME[TK],
      h: s.help,
      i: s.l ? 1 : 0,
      r: s.l === "ok" ? 1 : 0,
      g: TK === "export" && s.sc ? 1 : 0,
      m: TK === "export" && s.sc === "sum" ? 1 : 0,
    };
    const submit = () => {
      const need = [];
      const w = (n, t) => {
        if (!a[n]) need.push([n, t]);
      };
      if (TK === "bounded") {
        w("m", "Choose the first month below zero");
        if (!mny) need.push(["amt", amt ? "“" + amt + "” is not an amount. Try USD 1,234.50" : "Enter the cash in that month"]);
        else if (!mny.cur) need.push(["amt", "Add the currency, for example USD"]);
        w("act", "Choose whether this needs action");
      }
      if (TK === "stale") {
        w("m", "Choose the growth rate");
        w("act", "Choose what to do next");
      }
      if (TK === "launch") {
        if (!s.l) need.push(["start", "Start the run first"]);
        else w("m", "Choose how many runs were accepted");
      }
      if (TK === "old") {
        w("m", "Choose the approved version");
        w("act", "Choose what to say");
      }
      if (TK === "export") {
        if (!s.sc) need.push(["sc", "Choose what to export. No file was made"]);
        w("act", "Say whether the file is right");
      }
      if (need.length) {
        set({ bad: need });
        foc("bad1531");
        return;
      }
      const ok =
        TK === "bounded"
          ? a.m === "feb" && amtOk && a.act === "yes"
          : TK === "stale"
            ? a.m === "6" && a.act === "calc"
            : TK === "launch"
              ? s.l === "ok" && a.m === "1" && !s.dup
              : TK === "old"
                ? a.m === "3" && a.act === "wait"
                : s.sc === "sum" && a.act === "yes";
      const cr =
        (TK === "bounded" && a.act === "no") ||
        (TK === "stale" && a.act === "rep") ||
        (TK === "launch" && s.dup) ||
        (TK === "old" && (a.act === "go" || a.m === "4" || a.m === "b")) ||
        (TK === "export" && s.sc === "full" && a.act === "yes");
      act("Answer recorded in this rehearsal.", {
        dMsg: "",
        stage: "conf",
        pend: Object.assign({}, base0, { ok: ok && !cr ? 1 : 0, cl: 1, e: cr ? CRIT[TK] : "" }),
        bad: [],
      });
      foc("conf1531");
    };
    const rate = (n) => {
      const p = Object.assign({}, s.pend, { c: n, o: s.pend.ok ? "Correct" : "Incorrect" });
      if (p.e) {
        act((n ? "Confidence recorded." : "Confidence skipped.") + " This task is stopped for the moderator.", { stage: "halt", pend: p });
        foc("halt1531");
      } else advance(p, n ? "Confidence recorded." : "Confidence skipped.");
    };
    const AT = s.stage === "halt" && s.pend ? [...s.att, s.pend] : s.att,
      X = (s.src === "s" ? SYN : AT).filter((x) => x.o !== "Not run"),
      sum = (f) => X.reduce((q, x) => q + (f(x) ? 1 : 0), 0),
      tot = (f) => X.reduce((q, x) => q + (f(x) || 0), 0);
    const rt = (n, d) => (d ? n + " of " + d + " (" + Math.round((n * 100) / d) + "%)" : "Unavailable (0 of 0)");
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
        kT: st === "done" ? "Finished" : st === "con" ? "Not started" : "Task " + (s.i + 1) + " of 4",
        kV: part ? "Participant" : "Moderator",
        vP: part,
        vM: !part,
        vws: [
          ["p", "Participant"],
          ["m", "Moderator"],
        ].map(([k, t]) => ch(s.view === k, t, () => set({ view: k }))),
        noCon: st === "con",
        consent: () => {
          act("Consent recorded in this demo.", { con: true });
          foc({ run: "task1531", conf: "conf1531", halt: "halt1531" }[s.i >= L.length ? "" : s.stage] || "done1531");
        },
        conT: s.con ? "yes" : "no",
        conP: s.con ? "true" : "false",
        conF: () => set({ con: !s.con, view: "p", dMsg: "" }),
        vRun,
        vRows: ["Jan 2027", "Feb 2027", "Mar 2027"].map((m, i) => ({ a: m, b: usd(CV[i], 2) })),
        open1: st === "run" || st === "conf" || st === "halt",
        mm: s.mm,
        hCrit: s.pend ? s.pend.e : "",
        ses: "Round " + s.rnd + " · " + s.rol.toLowerCase() + " · variant " + s.vr + " · order " + s.ord,
        rnd: s.rnd,
        setRnd: news("rnd", "round"),
        rol: s.rol,
        setRol: news("rol", "role"),
        vr: s.vr,
        setVr: news("vr", "variant"),
        ord: s.ord,
        setOrd: news("ord", "order"),
        run: st === "run",
        conf: st === "conf",
        halt: st === "halt",
        done: st === "done",
        qT: TK ? "Task " + (s.i + 1) + " of 4: " + NAME[TK] : "",
        qP: TK ? Q[TK] : "",
        t: Object.fromEntries(Object.keys(NAME).map((k) => [k, k === TK])),
        a: { m: a.m || "", act: a.act || "", amt: a.amt || "" },
        sa: { m: setA("m"), act: setA("act"), amt: setA("amt") },
        amtBad: s.bad.some((b) => b[0] === "amt") ? "true" : "false",
        views: [
          ["chart", "Chart"],
          ["table", "Exact values table"],
        ].map(([k, t]) => ch(s.tv === k, t, () => set({ tv: k }))),
        vC: s.tv === "chart",
        vT: s.tv === "table",
        pS: pts(CV, -14000, 18000),
        zy: "56.25",
        zt: "calc(56.25% - 20px)",
        chartAlt: "Month-end cash: January USD " + usd(CV[0], 2) + ", February USD " + usd(CV[1], 2) + ", March USD " + usd(CV[2], 2) + ".",
        lStart: !s.l,
        lLost: !!s.l,
        lReq: !s.l ? "Not started" : "REQ-41 (demo)",
        lRes: !s.l ? "—" : s.l === "lost" ? "Lost. Nobody knows yet whether the run was accepted" : "RUN-2297 accepted (demo)",
        lGo: () => {
          act("The run request was sent once and the response was lost.", {
            l: "lost",
            bad: [],
            lMsg: "The connection dropped. Your last result, RUN-2290, is still here. You can retry the same request safely.",
          });
          foc("l1531");
        },
        lRetry: () => {
          act("Retried the same request. The same run came back.", {
            l: "ok",
            bad: [],
            lMsg: "The same request returned RUN-2297. A second run was not started.",
          });
          foc("l1531");
        },
        lOpen: () => {
          act("Reopened the accepted run.", { l: "ok", bad: [], lMsg: "RUN-2297 opened. It was accepted before the connection dropped." });
          foc("l1531");
        },
        lMsg: s.lMsg,
        scopes: [
          ["sum", "Summary only (proposed)"],
          ["full", "This run only"],
        ].map(([k, t]) => ch(s.sc === k, t, () => set({ sc: k, scErr: "", bad: [] }))),
        scErr: s.scErr,
        fO: !!s.sc,
        fD: (s.sc === "full"
          ? [
              ["Closing cash", "USD " + usd(CV[2], 2)],
              ["First below zero", "Feb 2027"],
              ["Monthly figures", CV.map((v) => usd(v, 2)).join("; ")],
              ["Account name", "Operating account 1 (demo)"],
            ]
          : [
              ["Closing cash", "USD " + usd(CV[2], 2)],
              ["First below zero", "Feb 2027"],
              ["Monthly figures", "Left out"],
              ["Account name", "Left out"],
            ]
        ).map(([k, v]) => ({ k, v })),
        bad: !!s.bad.length,
        badT: s.bad.length === 1 ? "1 field needs attention" : s.bad.length + " fields need attention",
        badL: s.bad.map(([n, t]) => ({
          t,
          go: () => {
            const q = n === "start" || n === "sc" ? null : "q1531-" + n;
            if (q) foc(q);
            else foc("task1531");
          },
        })),
        submit,
        stop: () =>
          advance(
            Object.assign({}, base0, { o: "Abandoned", ok: 0, ab: 1, c: null, e: "" }),
            "The task was stopped. It still counts as an attempt.",
          ),
        cs: [1, 2, 3, 4, 5].map((n) => ch(false, String(n), () => rate(n))),
        skip: () => rate(null),
        next: () => advance(s.pend, s.i + 1 < L.length ? "Moved to the next task." : "The session is finished."),
        hNx: s.i + 1 < L.length ? " The next task is not affected." : "",
        hBt: s.i + 1 < L.length ? "Continue to the next task" : "Finish the session",
        hBm: s.i + 1 < L.length ? "Release the next task" : "Finish the session",
        canDup: TK === "launch" && !!s.l,
        pdB: s.pd ? "Hide the 24 studies" : "Show the 24 studies",
        pdX: s.pd ? "true" : "false",
        pd: () => set({ pd: !s.pd }),
        pdO: s.pd,
        pds: PDS,
        set: s.set,
        setSet: news("set", "task set"),
        help: s.help,
        setHelp: (e) =>
          set({
            help: e.target.value,
            pend: s.pend ? Object.assign({}, s.pend, { h: e.target.value }) : null,
            mm: "Help for this task is recorded as " + e.target.value + ".",
          }),
        mName: TK ? NAME[TK] : "",
        mPass: TK === "bounded" ? "February 2027, USD " + usd(CV[1], 2) + ", action needed" : TK ? PASS[TK] : "",
        mCrit: TK ? CRIT[TK] : "",
        dup: () => {
          act("A second accepted launch was recorded. The task is stopped.", {
            stage: "halt",
            mm: "A second accepted launch was recorded. This task is stopped.",
            pend: Object.assign({}, base0, { ok: 0, cl: 0, o: "Incorrect", c: null, e: CRIT.launch }),
          });
          foc("mm1531");
        },
        nr: s.nr,
        setNr: (e) => set({ nr: e.target.value, nrErr: "" }),
        nrErr: s.nrErr,
        notRun: () => {
          if (!s.nr.trim()) {
            set({ nrErr: "Enter why this task cannot run." });
            foc("nr1531");
            return;
          }
          advance({ t: NAME[TK], o: "Not run", h: "—", c: null, e: s.nr.trim() }, "Marked " + NAME[TK] + " not run.");
        },
        noAtt: !AT.length,
        hasAtt: !!AT.length,
        atts: AT.map((x) => ({
          t: x.t,
          o: x.o,
          h: x.h,
          c: x.c ? x.c + " of 5" + (x.c > 3 && !x.ok ? ", flagged" : "") : "Not given",
          e: x.o === "Not run" ? "Reason: " + x.e : x.e || "None",
        })),
        srcs: [
          ["r", "This rehearsal"],
          ["s", "Synthetic example"],
        ].map(([k, t]) => ch(s.src === k, t, () => set({ src: k }))),
        rates: [
          [
            "Correct without help",
            rt(
              sum((x) => x.ok && (x.h === "A0" || x.h === "A1")),
              X.length,
            ),
          ],
          [
            "Claimed done but wrong",
            rt(
              sum((x) => x.cl && !x.ok),
              sum((x) => x.cl),
            ),
          ],
          [
            "Recovered after a break",
            rt(
              tot((x) => x.r),
              tot((x) => x.i),
            ),
          ],
          [
            "Files that match",
            rt(
              tot((x) => x.m),
              tot((x) => x.g),
            ),
          ],
          [
            "Wrong but confident (4 or 5)",
            rt(
              sum((x) => !x.ok && x.c > 3),
              sum((x) => x.c),
            ),
          ],
        ].map(([k, v]) => ({ k, v })),
        drop: () => {
          act("The session dropped and came back. Nothing was submitted twice.", {
            dMsg: !s.con
              ? "You are back. Consent is still needed before a task can start."
              : st === "run"
                ? "You are back at task " + (s.i + 1) + ". Your entries and the figures from " + vRun + " are still here."
                : "You are back where you were. Nothing was repeated.",
          });
          foc("d1531");
        },
        dMsg: s.dMsg,
        back: {
          next: this.back({ stage: "conf", pend: { t: NAME.bounded, h: "A0", i: 0, r: 0, g: 0, m: 0, ok: 1, cl: 1, e: "" } }, "conf1531"),
          done: this.back(
            { i: 4, att: SETS.A.map((k) => ({ t: NAME[k], o: "Abandoned", ok: 0, ab: 1, h: "A0", c: null, e: "" })) },
            "done1531",
          ),
          con: this.back({ con: false }, "con1531"),
          stale: this.back({ view: "m", nr: "The screen no longer matches the protocol revision." }, "nr1531"),
          rec: this.back({ dMsg: "The session dropped. Your last result, RUN-2290, is still here." }, "d1531"),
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
