// #1534 Reproducible findings with corrections: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const run = (g) => {
    let c = 5400000,
      r = 180000,
      x = 400000;
    const a = [];
    for (let i = 0; i < 24; i++) {
      const n = r * 0.72 - x;
      c += n;
      a.push([n, c]);
      r *= 1 + g / 100;
      x *= 1.01;
    }
    return a;
  },
  T = run(3);
const SYN = [
  "cash turns negative",
  "cash goes negative",
  "cash goes red",
  "cash first turn negative",
  "first shortfall",
  "first deficit",
  "cash shortfall",
  "below zero",
  "negative cash",
  "turned negative",
  "turns negative",
  "shortfall",
  "deficit",
  "cash",
];
const H = [
  {
    t: "Does March fix February?",
    k: "Lesson · demo record · not tied to a model version",
    d: "Tell a first deficit from a later recovery.",
    v: "",
    a: "read",
  },
  {
    t: "How the runway calculation works",
    k: "Guide · MDL-0007 v1.3 · runs in this browser",
    d: "Reviewed 3 Dec 2026. Explains the first month below zero.",
    v: "1.3",
    a: "run",
  },
  {
    t: "When did cash first turn negative?",
    k: "Study · PUB-0012 · MDL-0007 v1.3 · read only",
    d: "September 2028 at 3% growth.",
    v: "1.3",
    a: "read",
    s: 1,
  },
];
const AB = {
  dates: [
    ["Data up to", "30 Nov 2026"],
    ["First edition", "2 Dec 2026"],
    ["Reviewed", "9 Dec 2026"],
    ["Corrected", "10 Dec 2026"],
    ["Review type", "One independent reviewer"],
    ["Evidence type", "Synthetic, deterministic"],
  ],
  people: [
    ["Author", "R. Lindqvist (demo)"],
    ["Reviewer", "M. Haddad (demo)"],
    ["Conflicts", "None declared"],
    ["Funding", "Internal"],
    ["Rights", "Open reuse"],
  ],
  pins: [
    ["Source table", "T2, row 21"],
    ["Model and code", "MDL-0007 v1.3, code c4e1 (demo)"],
    ["Input vintage", "ASM-0007 v4, growth changed to 3%; records of Nov 2026"],
    ["Comparator", "RUN-2292, 2% growth"],
    ["Sample", "One fictional entity, 24 months"],
    ["Left out", "New funding, taxes, collection delays"],
    ["Costs", "No transaction costs apply"],
    ["Uncertainty", "None: fixed arithmetic"],
    ["Tolerance", "\u00b11 USD (declared for this study)"],
  ],
};
const START = () => ({
  q: "When did cash first turn negative?",
  mv: "all",
  av: "all",
  rv: 0,
  w: false,
  nt: "",
  tb: "dates",
  gr: "3",
  grE: "",
  rm: "",
  dis: false,
  sa: "c",
  sr: "",
  srE: "",
  srC: "",
  srW: "",
  st: "",
  ex: false,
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

    const n = s.q.trim().toLowerCase().replace("?", ""),
      syn = SYN.find((x) => n.includes(x)),
      cor = s.st.includes("c"),
      wdn = s.st.includes("w");
    const cuR = cor ? 4 : 3,
      typ = s.q.trim(),
      base1 = (syn ? H : n.length > 2 ? H.filter((h) => (h.t + " " + h.d + " " + h.k).toLowerCase().includes(n)) : []).filter(
        (h) => !(h.s && wdn),
      ),
      hit = base1.filter((h) => (s.mv === "all" || h.v === s.mv) && (s.av === "all" || h.a === s.av)),
      off = base1.length - hit.length,
      why = " Reason: “" + s.srC + "”.",
      whyW = " Reason: “" + s.srW + "”.",
      W9 = "pub-0009 runway at 1% a month",
      P9 = !syn && n.length > 4 && W9.includes(n),
      P12 = !syn && n.length > 4 && wdn && "pub-0012".includes(n);
    const nt = s.nt === "bad" ? "bad" : !s.rv ? "" : s.rv < cuR ? "old" : wdn ? "wd" : "";
    const openS = (r) => {
      act("Opened PUB-0012 revision " + r + ".", { rv: r, w: false, nt: "" });
      foc(r < cuR || wdn ? "nt1534" : "st1534");
    };
    const dt =
      s.rv === 2
        ? [
            ["Data up to", "30 Nov 2026"],
            ["First edition", "2 Dec 2026"],
            ["This edition", "5 Dec 2026"],
            ["Reviewed", "Not yet, when this edition appeared"],
            ["Evidence type", "Synthetic, deterministic"],
          ]
        : s.rv === 4
          ? AB.dates.concat([["This edition", "Staged in this tab, not released"]])
          : AB.dates;
    const RD = {
      2: [
        "published 5 Dec 2026",
        "This edition said the shortfall came one row later, in row 22. The month and amount were already right.",
      ],
      3: [
        "corrected 10 Dec 2026",
        "Revision 3 fixed the row the claim points to. Revision 1 (2 Dec) stated 21 full months; revision 2 (5 Dec) corrected that to 20.",
      ],
      4: [
        "staged in this tab, not released",
        "A staged copy of revision 3." + why + " No figure was changed, because this demo does not calculate a new one.",
      ],
    };
    const now = wdn ? "Withdrawn (staging)" : cor ? "Corrected: revision 4 (staging)" : "Current: revision 3";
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
        kS: wdn ? "Withdrawn" : "Corrected",
        kSs: s.st ? "in staging only" : "revision 3 on 10 Dec 2026; demo",
        cuR,
        clT:
          s.rv === 2
            ? "This edition points to row 22 as the claim. Row 22 is October; the September figures it describes are in row 21."
            : "Row 21 is the claim: September opens at 74,799, loses 254,004 and closes at \u2212179,205.",
        q: s.q,
        setQ: (e) => set({ q: e.target.value }),
        eg: ["cash turns negative", "cash goes red", "first shortfall", "office lease"].map((t) => ch(s.q === t, t, () => set({ q: t }))),
        mv: s.mv,
        setMv: (e) => set({ mv: e.target.value }),
        av: s.av,
        setAv: (e) => set({ av: e.target.value }),
        cnt: !typ
          ? "Type a question, or pick a phrase below."
          : !base1.length && (P9 || P12)
            ? "No current resource matches “" + typ + "”. A withdrawn study does."
            : !base1.length
              ? "No resource matches “" + s.q.trim() + "”. Your words are kept."
              : hit.length +
                (hit.length === 1 ? " result" : " results") +
                " for “" +
                (syn ? syn + "” and similar phrases" : typ + "”") +
                (off ? "; " + off + " outside this filter" : "") +
                ".",
        hits: hit.map((h) => ({
          t: h.t,
          k: h.s ? h.k + " · revision " + cuR + (cor ? " (staging)" : "") : h.k,
          d: h.d,
          b: h.s ? "Open the study" : h.v ? "Open the guide" : "Open the lesson",
          url: h.s ? "" : h.v ? "/issue-designs/1533" : "/issue-designs/1532",
          go: h.s ? () => openS(cuR) : null,
        })),
        clr: s.mv !== "all" || s.av !== "all",
        clear: () => {
          set({ mv: "all", av: "all" });
          foc("mv1534");
        },
        wd: (!!syn || P9 || P12) && s.av !== "run" && (s.mv !== "1.3" || wdn),
        wds: (s.mv === "1.3" || P12
          ? []
          : [
              {
                t: "PUB-0009, “Runway at 1% a month”",
                b: "Read the PUB-0009 notice",
                go: () => {
                  act("Opened the PUB-0009 withdrawal notice.", { w: true, rv: 0, nt: "" });
                  foc("wn1534");
                },
              },
            ]
        ).concat(
          wdn && s.mv !== "1.2" && !P9
            ? [{ t: "PUB-0012, withdrawn in staging", b: "Read the PUB-0012 notice", go: () => openS(cuR) }]
            : [],
        ),
        wd12: s.mv === "1.2",
        wNote: s.w,
        notice: !!nt,
        nT:
          nt === "bad"
            ? "Revision 9 was not found"
            : nt === "wd"
              ? "This study is withdrawn (staging)"
              : "You are reading revision " + s.rv + " · corrected by revision " + cuR + (cuR === 4 ? " (staging)" : ""),
        nP:
          nt === "bad"
            ? "No other revision was opened in its place."
            : nt === "wd"
              ? "It stays readable as history and is no longer recommended." + whyW
              : (s.rv === 2 ? "Changed in revision 3, on 10 Dec 2026: the table row the claim points to." : "") +
                (cor ? why : "") +
                " It stays readable as history." +
                (wdn ? " The study is now withdrawn in staging." + whyW : ""),
        nCur: nt !== "wd",
        cur: () => openS(cuR),
        study: !!s.rv,
        rv: s.rv,
        rvD: s.rv ? RD[s.rv][0] + " (demo)" : "",
        rvP: s.rv ? RD[s.rv][1] : "",
        claim: () => {
          act("Moved to table T2.");
          foc("t21534");
        },
        t2: [19, 20, 21, 23].map((i) => ({ a: String(i + 1), b: lab(i), c: usd(T[i][0]), d: usd(T[i][1]) })),
        tabs: [
          ["dates", "Dates and review"],
          ["people", "People and rights"],
          ["pins", "What the claim rests on"],
        ].map(([k, t]) => ch(s.tb === k, t, () => set({ tb: k }))),
        csL: wdn ? "Latest edition" : "Current study",
        csB: wdn ? "Open the latest edition" : "Open the current revision",
        ab: (s.tb === "dates" ? dt : AB[s.tb]).map(([k, v]) => ({
          k,
          v:
            k === "Reviewer" && s.rv === 2
              ? "None yet, when this edition appeared"
              : k === "Source table" && s.rv === 2
                ? "T2, row 22 (wrong; corrected in revision 3)"
                : v,
        })),
        gr: s.gr,
        setGr: (e) => set({ gr: e.target.value, grE: "", rm: "", dis: false }),
        grE: s.grE,
        rec: () => {
          const t = s.gr.trim(),
            g = Number(t);
          if (!/^-?\d{1,3}(\.\d+)?$/.test(t) || g < -50 || g > 50) {
            set({ grE: "Enter a growth rate between \u221250 and 50, such as 3." });
            foc("gr1534");
            return;
          }
          const a = run(g),
            i = a.findIndex((x) => x[1] < 0),
            ok = i === 20 && Math.abs(a[20][1] + 179205) <= 1;
          act("Recalculated at " + t + "%.", {
            rm:
              (i < 0
                ? "No month-end is below zero in 24 months."
                : (i === 1 ? "1 full month" : i + " full months") + "; first below zero in " + lab(i) + ", at USD " + usd(a[i][1]) + ".") +
              (ok ? " This matches the claim, within \u00b11 USD." : " This does not match the claim, which uses 3%."),
            dis: !ok,
          });
          foc("rec1534");
        },
        recM: s.rm,
        disc: s.dis,
        dis: () => {
          act("Noted a discrepancy in this tab. It was not sent.", { dis: false, rm: s.rm + " Noted in this tab; not sent." });
          foc("rec1534");
        },
        old: () => openS(2),
        bad: () => {
          act("Revision 9 was not found.", { nt: "bad", rv: 0, w: false });
          foc("nt1534");
        },
        sa: s.sa,
        setSa: (e) => set({ sa: e.target.value }),
        sr: s.sr,
        setSr: (e) => set({ sr: e.target.value, srE: "" }),
        srE: s.srE,
        apply: () => {
          if (!s.sr.trim()) {
            set({ srE: "Give a reason. Readers will see it with the notice." });
            foc("sr1534");
            return;
          }
          act(
            (s.sa === "c" ? "Corrected" : "Withdrew") + " PUB-0012 in staging: " + s.sr.trim(),
            Object.assign({ st: s.st.includes(s.sa) ? s.st : s.st + s.sa }, s.sa === "c" ? { srC: s.sr.trim() } : { srW: s.sr.trim() }),
          );
          foc("lk1534");
        },
        links: ["Study page", "Citation", "Runway guide", "Lesson", "Model page link", "PDF edition"].map((a) => ({
          a,
          b: a === "PDF edition" && s.st ? "Affected edition, " + (wdn ? "withdrawn" : "corrected") : now,
          c: cor && wdn ? "Revisions 2, 3 and 4 readable" : s.st ? "Revisions 2 and 3 readable" : "Revision 2 readable",
        })),
        lkT: s.st ? "6 of 6 places show the new status." + (wdn ? " The study left the search results." : "") : "All six show revision 3.",
        exT: s.ex ? "on" : "off",
        exP: s.ex ? "true" : "false",
        exF: () => set({ ex: !s.ex }),
        exO: s.ex,
        tryD: () => {
          set({ q: "Revenue shock study", mv: "all", av: "all" });
          foc("q1534");
        },
        back: { st: this.back({ rv: 3 }, "st1534"), q: this.back({ q: "office lease" }, "q1534") },
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      if (typeof out[k] === "string") out.inv[k] = out[k] && out[k] !== "false" ? "true" : "false";
    });
    return out;
  }
}
