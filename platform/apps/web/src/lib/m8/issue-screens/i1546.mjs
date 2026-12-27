// #1546 External model contribution and review: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};

const PN = { RR: "C. Duarte", VA: "M. Haddad", RA: "I. Fischer", AU: "Contributor-17", SP: "A. Okafor", JP: "J. Park" },
  JB = { RR: "rights reviewer", VA: "validator", RA: "release authority", AU: "author", SP: "sponsor", JP: "reader" };
const MAE = 44800,
  REF = 43900,
  NW = ["no", "one", "two", "three", "four", "five", "six"],
  CN = [
    "Signed version",
    "Same result when built twice",
    "Every part is declared",
    "Approved format, no code inside",
    "Memory and time",
    "Independent financial test",
  ];
const minor = (id) => Number(id.split(".")[1]),
  dg = (id) => (({ "1.0": "51c0", 1.1: "9b27" })[id] || (4096 + ((minor(id) * 7919) % 60000)).toString(16)) + "…",
  MT = "512 of 1,024 MB; 18 of 60 seconds; no network",
  SG = "Signed by Contributor-17",
  D4 = "4 declared, 4 used",
  FT = "safetensors; contains no code";
// one build result: [passed, detail] for the five technical checks, then the financial test in words
const BR = {
  "1.0": {
    t: "v1.0",
    c: [
      [1, SG],
      [1, "Two builds, digest " + dg("1.0")],
      [0, "Uses csvx 0.3, which is not declared"],
      [0, "pickle is not an approved format"],
      [1, MT],
    ],
    fin: ["Not run", "Refused before the test"],
  },
  code: {
    t: "A build that runs code (demo)",
    c: [
      [1, SG],
      [1, "Two builds, digest c6e2…"],
      [1, D4],
      [0, "Contains a script that would run"],
      [0, "2,048 MB asked for; 1,024 is the proposed limit"],
    ],
    fin: ["Not run", "Refused before the test"],
  },
};
const build = (id, ver, v3) =>
  BR[id] ||
  (id === "1.3"
    ? {
        t: "v1.3",
        c: [[1, SG], v3 ? [1, "Simulated: two builds, digest 7d03…"] : [0, "Digests 7d03… and 7d9a… differ"], [1, D4], [1, FT], [1, MT]],
        fin: ["Missing", "Needed before it can be accepted"],
      }
    : {
        t: "v" + id,
        c: [
          [1, SG],
          [1, "Two builds, digest " + dg(id)],
          ver.und ? [0, "4 declared, 5 used: tzfeed 2.1 is not declared"] : [1, D4],
          [1, FT],
          [1, MT],
        ],
        fin: [
          "No verdict",
          "Average error USD " +
            usd(MAE) +
            " on DS-031 v3 (demo). No limit was agreed" +
            (ver.q ? "" : ". Waiting for M. Haddad to record it"),
        ],
      });
const V11 = () => ({
    id: "1.1",
    q: "yes",
    qr: "All five technical checks passed on this build",
    own: "yes",
    pl: "yes",
    lic: "",
    red: "",
    ok: false,
    rr: "",
    rel: "",
    lr: "",
    chg: "",
    cby: "",
    can: "",
    und: false,
  }),
  FORM = () => ({ qv: "", qr: "", own: "", pl: "", lic: "", red: "", rr: "", sg: "", sr: "", rE: {} });
const DF = {
    need: "Forecast when invoices are paid",
    sp: "A. Okafor",
    mt: "Contributor-17",
    bk: "Contributor-17",
    own: "Contributor-17 since 2025",
    li: "MIT and BSD-3-Clause",
    da: "DS-031: asked, not answered",
    su: "2027-12-31",
    co: "None",
  },
  FN = {
    need: "the need",
    sp: "a sponsor",
    mt: "a maintainer",
    bk: "a backup maintainer",
    own: "who has owned it",
    li: "the licences",
    da: "the data rights",
    su: "the support date",
    co: "any conflicts, or write None",
  },
  FQ = {
    need: "Need",
    sp: "Sponsor",
    mt: "Maintainer",
    bk: "Backup",
    own: "Owned by",
    li: "Part licences",
    da: "Data rights",
    su: "Supported until",
    co: "Conflicts",
  };
const START = () =>
  Object.assign(
    {
      c: V11(),
      old: [],
      who: "RR",
      lift: false,
      jM: "",
      ckO: false,
      suO: false,
      srO: false,
      ca: "",
      caE: "",
      cM: "",
      pd: "Forecasts when invoices will be paid",
      pM: "",
      bl: "1.1",
      op: "",
      vM: "",
      v3: false,
      dr: false,
      ds: false,
      f: Object.assign({}, DF),
      e: {},
      h: [],
      hN: "",
      mi: "360",
      rq: "1",
      log: [],
    },
    FORM(),
  );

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const kv = (a) => a.map(([k, v]) => ({ k, v })),
      c = s.c,
      vn = "version " + c.id,
      nm = PN[s.who],
      cb = build(c.id, c, s.v3),
      tn = cb.c.filter((x) => x[0]).length;
    const B = [],
      R = [],
      TELL = "Ask for changes, so the author can send a new version.";
    if (c.und)
      B.push([
        "A part is not declared.",
        "The build used tzfeed 2.1, which the list of parts does not name. The author must send a new version.",
      ]);
    if (c.chg) B.push(["Changes were asked for.", "“" + c.chg + "”"]);
    if (!c.q) B.push(["The checks and test of this build are not recorded.", "M. Haddad must record them."]);
    else if (c.q === "no") B.push(["The checks were refused.", "M. Haddad: “" + c.qr + "” " + TELL]);
    if (!c.ok)
      B.push([
        c.own ? "Rights to data made from DS-031 are not decided." : "Owners, part licences and data rights are not decided.",
        "C. Duarte must decide.",
      ]);
    else {
      const x = [
        c.own === "no" && "the owners are not confirmed",
        c.pl === "no" && "the part licences are not confirmed",
        c.lic === "no" && "data made from DS-031 may not be used",
      ]
        .filter(Boolean)
        .join(", and ");
      if (x) B.push([x[0].toUpperCase() + x.slice(1) + ".", "C. Duarte: “" + c.rr + "” " + TELL]);
    }
    if (c.rel === "no") R.push(["The release was refused.", "I. Fischer: “" + c.lr + "” " + TELL]);
    else if (!c.rel)
      R.push([
        "The release sign-off is missing.",
        B.length
          ? "It cannot be signed until " + (B.length === 1 ? "the point above is" : "the points above are") + " settled."
          : "I. Fischer must decide.",
      ]);
    const Y = (
        s.lift ? [] : [["The catalogue is on hold.", "The hold runs to 14 March 2027. The review then lifts or extends it."]]
      ).concat(B, R),
      ready = !B.length && !R.length;
    const ck = cb.c
      .map((x, i) => [CN[i], "M. Haddad", !c.q ? "Open" : x[0] ? (c.q === "no" ? "Passed, but not accepted" : "Passed") : "Refused"])
      .concat([
        ["Owners", "C. Duarte", { yes: "Passed", no: "Not confirmed" }[c.own] || "Open"],
        ["Licences of its parts", "C. Duarte", { yes: "Passed", no: "Not confirmed" }[c.pl] || "Open"],
        ["Data made from DS-031", "C. Duarte", { yes: "Allowed, with a condition", no: "Not allowed" }[c.lic] || "Open"],
        ["Passing that data on", "C. Duarte", c.ok ? "Not allowed" : "Open"],
        ["Backup maintainer named", "From the record", "Passed"],
        ["Support end date", "From the record", "Passed"],
        ["Release sign-off", "I. Fischer", { yes: "Signed", no: "Refused" }[c.rel] || "Open"],
      ]);
    const n = ck.filter((x) => x[2] !== "Open").length,
      deny = (t, o) => {
        act(nm + " was refused: " + t, Object.assign({ jM: t }, o || {}));
        foc("jm1546");
      },
      only = (r, t) =>
        s.who === r
          ? false
          : (deny("Only the " + JB[r] + ", " + PN[r] + ", can " + t + ". " + nm + " is the " + JB[s.who] + ". Nothing changed.", {
              rE: {},
            }),
            true),
      upd = (o) => ({ c: Object.assign({}, c, o) }),
      fail = (k, t) => {
        set({ rE: { [k]: t }, jM: "" });
        foc({ own: "ow1546" }[k] || k + "1546");
      };
    const reader = (key, id, what) => {
      if (s.who !== "JP") return false;
      act("J. Park tried to " + what + ". Refused.", {
        [key]: "J. Park can only read. Choose another person under Acting as to " + what + ". Nothing changed.",
      });
      foc(id);
      return true;
    };
    const left = s.h.includes("m"),
      rec = s.h.includes("r"),
      dis = s.h.lastIndexOf("d") > s.h.lastIndexOf("s"),
      end = s.h.includes("e"),
      off = rec || dis,
      st = rec ? "recalled" : dis ? "disputed" : end ? "ended" : "active",
      lst = s.h[s.h.length - 1];
    const ev = (k) => () => {
      const T = {
        m: ["maintainer leaves", "rehearsed: the maintainer left."],
        d: ["licence is disputed", "rehearsed: the licence was disputed."],
        s: ["dispute is settled", "rehearsed: the dispute was settled."],
        r: ["build is recalled", "rehearsed: the build was recalled."],
        e: ["support ends", "rehearsed: support ended."],
        o: ["start over", "started the rehearsal over."],
      }[k];
      if (s.who === "JP") {
        reader("hN", "rh1546", "run a rehearsal step");
        return;
      }
      const no =
        k === "s" && rec
          ? "Still recalled. Settling a dispute does not bring the build back."
          : k === "s" && !dis
            ? "There is no dispute to settle."
            : k === "d" && rec
              ? "Already recalled, so a dispute stops nothing more."
              : k === "d" && dis
                ? "The licence is already disputed. Settle it first."
                : k === "r" && rec
                  ? "The build is already recalled, for good."
                  : k === "m" && end
                    ? "Support has already ended, so there is nothing to hand over."
                    : k === "m" && left
                      ? "The maintainer has already left. H. Lund has taken over."
                      : k === "e" && end
                        ? "Support has already ended."
                        : "";
      if (no) {
        act(nm + " tried a rehearsal step (" + T[0] + "). " + no, { hN: no + " Nothing changed." });
        foc("rh1546");
        return;
      }
      act(nm + " " + T[1], { h: k === "o" ? [] : [...s.h, k], hN: "" });
      foc("rh1546");
    };
    const HT =
      s.hN ||
      (!s.h.length
        ? "Active. Nothing has happened yet."
        : st === "recalled"
          ? lst === "r"
            ? "Recalled. New installs and runs stop, for good."
            : "Still recalled. " + (lst === "e" ? "Support has ended too." : "The backup maintainer takes over support.")
          : st === "disputed"
            ? lst === "m"
              ? "Still disputed. The backup maintainer takes over support."
              : lst === "e"
                ? "Still disputed. Support has ended too."
                : "Disputed. New installs and runs stop until it is settled."
            : st === "ended"
              ? (lst === "s" ? "The dispute is settled. " : "") + "Support has ended. No new installs; runs may continue without support."
              : lst === "m"
                ? "Still active. The backup maintainer takes over support."
                : "Active again. Installs and runs reopen.");
    const today = "15 December 2026",
      who2 = end
        ? "Support ended on 31 December 2027."
        : left
          ? "H. Lund supports this adapter from " + today + " and answers questions in GeFi."
          : "Contributor-17 still supports it.";
    const aft = (k) => (end && s.h.lastIndexOf(k) > s.h.indexOf("e") ? "" : " from " + today),
      clr = s.h.includes("s") ? "The dispute is settled. " : "",
      again = clr ? clr + "You can start new work again. " : "";
    const NT = rec
      ? "“This build is recalled" + aft("r") + ". Do not start new work with it. " + who2 + " Past results stay readable.”"
      : dis
        ? "“The licence is disputed" + aft("d") + ". Do not start new work until we tell you here. " + who2 + "”"
        : end
          ? "“" + clr + "Support ended on 31 December 2027. You can still run it, but nobody fixes faults. Plan to move to another model.”"
          : left
            ? "“" + again + who2 + " Contributor-17 has left. You do not need to do anything.”"
            : clr
              ? "“" + again + who2 + "”"
              : "None";
    const mi = /^\d{1,6}$/.test(s.mi.trim()) ? Number(s.mi) : null,
      rq = /^\d{1,4}$/.test(s.rq.trim()) ? Number(s.rq) : null,
      eMi = mi === null ? "Support time must be a whole number, zero or more." : "",
      eRq = rq === null ? "Requests must be a whole number, zero or more." : "",
      per = mi / rq;
    const vd = (x) => {
        const b = build(x.id, x, s.v3).c,
          t = b.filter((z) => z[0]).length;
        return [
          [
            "Technical checks",
            !x.q
              ? "Not recorded"
              : t + " of 5 passed" + (x.und ? "; tzfeed 2.1 is not declared" : "") + (x.q === "no" ? "; refused by M. Haddad" : ""),
          ],
        ].concat(
          x.q ? [["Checks reason", (x.und ? "A part is not declared: tzfeed 2.1." : "“" + x.qr + "”") + " M. Haddad"]] : [],
          [
            ["Financial quality", x.q ? "Not shown: no limit agreed" : "Not recorded"],
            [
              "May it be used?",
              !x.ok
                ? "Not decided"
                : x.own === "no" || x.pl === "no"
                  ? "No"
                  : x.lic === "yes"
                    ? "Synthetic evaluation only"
                    : "Not allowed",
            ],
          ],
          x.ok ? [["Rights reason", "“" + x.rr + "” C. Duarte"]] : [],
          [
            ["Looked after?", "Yes, to 31 Dec 2027"],
            [
              "Release",
              x.rel === "yes"
                ? "Signed by I. Fischer"
                : x.rel === "no"
                  ? "Refused by I. Fischer: “" + x.lr + "”" + (x.can ? ". Earlier sign-off, cancelled: “" + x.can + "”" : "")
                  : x.can
                    ? "Sign-off cancelled. I. Fischer had signed: “" + x.can + "”"
                    : "Not signed",
            ],
          ],
          x.chg ? [["Changes asked for", "“" + x.chg + "” " + x.cby]] : [],
        );
      },
      stt = (x) =>
        x.chg ? "Changes asked for" : x.und || x.q === "no" || x.rel === "no" || [x.own, x.pl, x.lic].includes("no") ? "Refused" : "",
      row4 = (a, b, d) => [
        ["Does it work?", a],
        ["May it be used?", b],
        ["Looked after?", d],
      ];
    const au = s.who === "AU",
      seeD = au || (s.ds && ["RR", "VA", "RA"].includes(s.who)),
      full = (o) => Object.keys(DF).map((k) => [FQ[k], o[k]]);
    const VS = [
      {
        k: "v9",
        id: "0.9",
        s: "Draft",
        r: s.ds ? "Sent for review" : "Private draft",
        d: seeD
          ? full(s.f).concat([
              [
                "Review",
                s.ds
                  ? "Waiting. The three reviewers can read these details. " + vn[0].toUpperCase() + vn.slice(1) + " is decided first."
                  : "Not sent. Nobody else can read these details.",
              ],
            ])
          : [
              ["Exists", "Yes"],
              ["Contents", s.ds ? "Sent for review; open to its author and the three reviewers" : "Only its author can open it"],
            ],
        dr: au && !s.ds && !s.dr,
      },
      {
        k: "v10",
        id: "1.0",
        s: "First version sent",
        r: "Changes asked for",
        d: row4("Refused: pickle format, undeclared csvx 0.3", "Rights to data made from DS-031 not decided", "Yes").concat([
          ["Reason kept", "“Use an approved format and declare every part.” M. Haddad"],
        ]),
      },
      {
        k: "v12",
        id: "1.2",
        s: "An earlier rehearsal",
        r: "Withdrawn",
        d: row4(
          "Yes, five technical checks passed",
          "Licence disputed",
          "Rehearsed for v1.2 only: its maintainer left and H. Lund took over",
        ).concat([
          ["New uses", "Stopped for v1.2 only"],
          ["Past results", "Still readable"],
          ["Reason kept", "“Licence dispute not settled.” I. Fischer"],
          ["Proposed successor", "v1.3, not accepted"],
        ]),
      },
      {
        k: "v13",
        id: "1.3",
        s: "Proposed to follow v1.2",
        r: "Not accepted",
        d: row4("Financial test missing", "Not decided", "Yes").concat([
          ["Built twice", s.v3 ? "Simulated: same result, digest 7d03…" : "Results differ"],
          ["Still needed", (s.v3 ? "A" : "Matching builds, a") + " financial test and three sign-offs"],
        ]),
        rt: !s.v3,
      },
      { k: "cur", id: c.id, s: "Current: the version decided above", r: stt(c) || (ready ? "Ready, but on hold" : "In review"), d: vd(c) },
    ]
      .concat(s.old.map((o) => ({ k: "o" + o.id, id: o.id, s: "Replaced by a later version", r: stt(o) || "Replaced", d: vd(o) })))
      .sort((a, b) => Number(a.id.split(".")[0]) - Number(b.id.split(".")[0]) || minor(a.id) - minor(b.id));
    const one = (id) => build(id, id === c.id ? c : s.old.find((o) => o.id === id) || c, s.v3),
      bs = one(s.bl),
      bad = bs.c.filter((x) => !x[0]).length,
      ids = ["1.0", "1.1", "1.3"].concat(
        s.old
          .concat([c])
          .map((x) => x.id)
          .filter((x) => x !== "1.1"),
        ["code"],
      ),
      fu = (k) => (e) => set({ [k]: e.target.value, rE: {} });
    const rn = !c.own,
      refused = ck.filter((x) => /^(Refused|Not confirmed)$/.test(x[2])).length + (c.lic === "no" ? 1 : 0) + (c.q === "no" ? 1 : 0);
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
        vn,
        kV: "Version " + c.id,
        kC: n + " of 12",
        kCs:
          [n < 12 ? 12 - n + " still open" : "", refused ? refused + " refused" : ""].filter(Boolean).join(", ") ||
          "every check has a decision",
        kO: Y.length ? "Not yet" : "With conditions",
        kOs: Y.length ? Y.length + (Y.length === 1 ? " reason" : " reasons") + " against" : "if the hold were lifted",
        oT:
          ready && !s.lift
            ? "Not yet: only the hold is in the way"
            : Y.length
              ? "Not yet, for " + Y.length + (Y.length === 1 ? " reason" : " reasons")
              : "It could be accepted, with a condition",
        hasY: Y.length > 0,
        why: Y.map(([t, d]) => ({ t, d })),
        oP: Y.length
          ? s.lift
            ? "This shows the result as if the hold were lifted. It is still on."
            : "Every reason is listed, not only the first."
          : "Condition: synthetic evaluation only, because financial quality is not shown. The hold is still on, so nothing is accepted now. Acceptance would not allow publishing, installing or passing on the data.",
        lift: s.lift,
        liftF: () => set({ lift: !s.lift }),
        who: s.who,
        setWho: (e) => set({ who: e.target.value, jM: "", rE: {}, dr: false, e: {}, cM: "", caE: "", pM: "", hN: "", vM: "" }),
        jM: s.jM,
        qT: !c.q
          ? "Technical checks: not recorded yet"
          : c.q === "no"
            ? "Refused by M. Haddad"
            : "Technical checks: " + tn + " of 5 passed",
        qF: c.q ? "Financial quality: not shown, no limit agreed" : "Financial quality: not recorded yet",
        qd: kv(
          c.q
            ? [
                ["Recorded by", "M. Haddad, for digest " + dg(c.id)],
                ["Reason", c.und ? "A part is not declared: tzfeed 2.1" : "“" + c.qr + "”"],
                ["Adapter error", "USD " + usd(MAE) + " on average, on DS-031 v3 (demo)"],
                [
                  "MDL-0007 v1.3",
                  "USD " + usd(REF) + " (demo), USD " + usd(MAE - REF) + " lower. The two runs are not confirmed as like for like",
                ],
                [
                  "Right to test",
                  "Assumed for this demo: the DS-031 v3 terms allow testing until 31 Mar 2027. Data made from it is a separate decision",
                ],
              ]
            : [
                ["Build result", "Digest " + dg(c.id) + ", under Test a build"],
                ["Earlier version", "Its checks do not carry over"],
              ],
        ),
        qB: !c.q,
        qv: s.qv,
        setQv: fu("qv"),
        qr: s.qr,
        setQr: fu("qr"),
        qGo: () => {
          if (only("VA", "record these checks")) return;
          if (!s.qv) {
            fail("qv", "Choose whether to accept the checks and test.");
            return;
          }
          if (!s.qr.trim()) {
            fail("qr", "Give a reason. It is kept with the record.");
            return;
          }
          act(
            "M. Haddad " + (s.qv === "yes" ? "recorded" : "refused") + " the checks and test of " + vn + ".",
            Object.assign(upd({ q: s.qv, qr: s.qr.trim() }), {
              qv: "",
              qr: "",
              rE: {},
              jM:
                (s.qv === "yes" ? "Recorded" : "Refused") +
                " for " +
                vn +
                ", digest " +
                dg(c.id) +
                ". The other two questions are unchanged.",
            }),
          );
          foc("jm1546");
        },
        rT: !c.ok ? "Not decided" : c.own === "no" || c.pl === "no" || c.lic === "no" ? "No" : "Yes, for synthetic evaluation only",
        rN: rn,
        own: s.own,
        setOwn: fu("own"),
        pl: s.pl,
        setPl: fu("pl"),
        rd: kv(
          c.ok
            ? [
                ["Decided by", "C. Duarte"],
                ["Owners", c.own === "yes" ? "Confirmed" : "Not confirmed"],
                ["Part licences", c.pl === "yes" ? "Confirmed" : "Not confirmed"],
                ["Data from DS-031", c.lic === "yes" ? "Synthetic evaluation only" : "Not allowed"],
                ["Passing it on", "Not allowed"],
                ["Reason", "“" + c.rr + "”"],
              ]
            : [
                ["Owners, licences", rn ? "Not checked for this build" : "Checked by C. Duarte"],
                ["DS-031 terms", "Forbid passing the data on"],
              ],
        ),
        rF: !c.ok,
        lic: s.lic,
        setLic: fu("lic"),
        red: s.red,
        setRed: fu("red"),
        rr: s.rr,
        setRr: fu("rr"),
        ...Object.fromEntries(["qv", "qr", "own", "pl", "lic", "red", "rr", "sg", "sr"].map((k) => ["rE" + k, s.rE[k] || ""])),
        rGo: () => {
          if (only("RR", "decide on rights")) return;
          const x =
            rn && !s.own
              ? ["own", "Decide whether the owners are confirmed."]
              : rn && !s.pl
                ? ["pl", "Decide whether the licences of its parts are confirmed."]
                : !s.lic
                  ? ["lic", "Decide whether data made from DS-031 may be used."]
                  : !s.red
                    ? ["red", "Decide whether the data may be passed on."]
                    : s.red === "yes"
                      ? ["red", "The DS-031 terms forbid passing the data on, so this cannot be allowed."]
                      : !s.rr.trim()
                        ? ["rr", "Give a reason. It is kept with the decision."]
                        : null;
          if (x) {
            fail(...x);
            return;
          }
          act(
            "C. Duarte recorded the rights decision for " + vn + ".",
            Object.assign(upd({ ok: true, own: c.own || s.own, pl: c.pl || s.pl, lic: s.lic, red: s.red, rr: s.rr.trim() }), {
              own: "",
              pl: "",
              lic: "",
              red: "",
              rr: "",
              rE: {},
              jM: "Rights decision recorded for " + vn + ". The other two questions are unchanged.",
            }),
          );
          foc("jm1546");
        },
        md: kv([
          ["Maintainer", "Contributor-17"],
          ["Backup", "H. Lund"],
          ["Supported until", "31 Dec 2027"],
          ["Decided by", "The record; no person signs this"],
          ["Reason", "The backup is a different person, and support ends after today"],
          ["Data terms end", "31 Mar 2027, so they need a review first"],
        ]),
        lT:
          c.rel === "yes"
            ? "Signed by I. Fischer for " + vn + ": “" + c.lr + "”"
            : c.rel === "no"
              ? "Refused by I. Fischer for " + vn + ": “" + c.lr + "”"
              : "Not signed." + (B.length ? " First: " + B.map((x) => x[0]).join(" ") : ""),
        lB: !c.rel,
        sg: s.sg,
        setSg: fu("sg"),
        sr: s.sr,
        setSr: fu("sr"),
        lGo: () => {
          if (only("RA", "sign off a release")) return;
          if (s.sg !== "no" && B.length) {
            deny("This version cannot be signed. " + B.map((x) => x.join(" ")).join(" ") + " Nothing changed.", { rE: {} });
            return;
          }
          if (!s.sg) {
            fail("sg", "Choose whether to accept or refuse the release.");
            return;
          }
          if (!s.sr.trim()) {
            fail("sr", "Give a reason. It is kept with the decision.");
            return;
          }
          act(
            "I. Fischer " + (s.sg === "yes" ? "signed off " : "refused ") + vn + " for restricted use.",
            Object.assign(upd({ rel: s.sg, lr: s.sr.trim() }), {
              sg: "",
              sr: "",
              rE: {},
              jM:
                s.sg === "yes"
                  ? "Signed for " + vn + ". The hold still applies."
                  : "Release refused for " + vn + ". Next, ask for changes.",
            }),
          );
          foc("jm1546");
        },
        ckO: s.ckO,
        ckT: s.ckO ? "on" : "off",
        ckP: s.ckO ? "true" : "false",
        ckF: () => set({ ckO: !s.ckO }),
        cks: ck.map(([a, b, d]) => ({ a, b, c: d })),
        suO: s.suO,
        suT: s.suO ? "on" : "off",
        suP: s.suO ? "true" : "false",
        suF: () => set({ suO: !s.suO }),
        sub: kv(
          full(
            Object.assign({}, DF, {
              bk: "H. Lund",
              li: c.und
                ? "MIT and BSD-3-Clause for 4 declared parts; tzfeed 2.1 is not declared"
                : "MIT and BSD-3-Clause, for 4 declared parts",
              da: !c.ok
                ? "Data made from DS-031: not decided"
                : c.lic === "yes"
                  ? "Data made from DS-031: synthetic evaluation only"
                  : "Data made from DS-031: not allowed",
              su: "31 Dec 2027",
            }),
          ),
        ),
        ca: s.ca,
        setCa: (e) => set({ ca: e.target.value, caE: "" }),
        caE: s.caE,
        cGo: () => {
          if (!["RR", "VA", "RA"].includes(s.who)) {
            act(nm + " tried to ask for changes. Refused.", {
              cM: "Only a reviewer can ask for changes. " + nm + " is the " + JB[s.who] + ". Nothing changed.",
              caE: "",
            });
            foc("cm1546");
            return;
          }
          if (c.chg) {
            act(nm + " tried to ask for changes again. Refused.", {
              cM: "Changes were already asked for on " + vn + ". The author sends a new version next.",
            });
            foc("cm1546");
            return;
          }
          if (!s.ca.trim()) {
            set({ caE: "Say what must change.", cM: "" });
            foc("ca1546");
            return;
          }
          const sd = c.rel === "yes";
          act(
            nm + " asked for changes to " + vn + "." + (sd ? " The release sign-off was cancelled." : ""),
            Object.assign(upd(Object.assign({ chg: s.ca.trim(), cby: nm }, sd ? { rel: "", lr: "", can: c.lr } : {})), {
              ca: "",
              caE: "",
              jM: "",
              rE: {},
              cM:
                "Changes asked for on " +
                vn +
                "." +
                (sd ? " The release sign-off was cancelled." : "") +
                " The author sees the reason in GeFi; nothing is sent outside.",
            }),
          );
          foc("cm1546");
        },
        cM: s.cM,
        nvB: !!(c.chg || c.und),
        nGo: () => {
          if (s.who !== "AU") {
            act(nm + " tried to send a new version. Refused.", {
              cM: "Only the author, Contributor-17, can send a new version. Nothing changed.",
            });
            foc("cm1546");
            return;
          }
          const id = "1." + (4 + s.old.length);
          act(
            "Contributor-17 sent version " + id + ".",
            Object.assign(FORM(), {
              old: [...s.old, c],
              c: {
                id,
                q: "",
                qr: "",
                own: "",
                pl: "",
                lic: "",
                red: "",
                ok: false,
                rr: "",
                rel: "",
                lr: "",
                chg: "",
                cby: "",
                can: "",
                und: false,
              },
              cM: "Version " + id + " is in review. It keeps none of the earlier checks, rights decisions or sign-offs.",
              ca: "",
              caE: "",
              jM: "",
              op: "",
              bl: id,
            }),
          );
          foc("cm1546");
        },
        pd: s.pd,
        setPd: (e) => {
          if (s.who === "JP") {
            set({ pM: "J. Park can only read. Choose another person under Acting as to change the description. Nothing changed." });
            return;
          }
          set({ pd: e.target.value, pM: "" });
        },
        pM: s.pM,
        pub: kv([
          ["Name", "Receivables adapter"],
          ["Version", c.id],
          ["Description", s.pd.trim() || "Empty"],
          ["Supported until", "31 Dec 2027"],
          ["Format", "safetensors"],
        ]),
        blds: ids.map((k) => ch(s.bl === k, one(k).t, () => set({ bl: k }))),
        bT: bad
          ? "Refused for " + NW[bad] + (bad === 1 ? " reason" : " reasons")
          : "Technical checks: 5 of 5 passed. " +
            (s.bl === "1.3" ? "It still needs a financial test and three sign-offs." : "Financial quality: not shown, no limit agreed."),
        bck: bs.c.map((x, i) => ({ a: CN[i], b: x[0] ? "Passes" : "Refused", c: x[1] })).concat([{ a: CN[5], b: bs.fin[0], c: bs.fin[1] }]),
        vers: VS.map((v) =>
          Object.assign(ex(v.k, s.op, v.k + "1546"), {
            t: "v" + v.id,
            s: v.s,
            r: v.r,
            col: ["Withdrawn", "Changes asked for", "Refused"].includes(v.r) ? "var(--wa)" : "var(--prit)",
            tog: () => set({ op: s.op === v.k ? "" : v.k }),
            d: kv(v.d),
            dr: !!v.dr,
            rt: !!v.rt,
            ed: () => {
              set({ dr: true, vM: "" });
              foc("need1546");
            },
            go: () => {
              if (reader("vM", "vm1546", "show the rebuild")) return;
              act(nm + " showed a matching rebuild of v1.3 (simulated).", {
                v3: true,
                vM: "Simulated: both builds of v1.3 match. It is still not accepted: it needs a financial test and three sign-offs.",
              });
              foc("vm1546");
            },
          }),
        ),
        vM: s.vM,
        drO: s.dr && au,
        f: s.f,
        sf: Object.fromEntries(
          Object.keys(DF).map((k) => [
            k,
            (e) => set({ f: Object.assign({}, s.f, { [k]: e.target.value }), e: Object.assign({}, s.e, { [k]: "" }) }),
          ]),
        ),
        ...Object.fromEntries(Object.keys(DF).map((k) => ["fE" + k, s.e[k] || ""])),
        dCl: () => {
          set({ dr: false, e: {} });
          foc("v91546");
        },
        dGo: () => {
          const e = {};
          Object.keys(DF).forEach((k) => {
            if (!s.f[k].trim()) e[k] = "Enter " + FN[k] + ".";
          });
          if (!e.bk && s.f.bk.trim().toLowerCase() === s.f.mt.trim().toLowerCase())
            e.bk = "The backup must be a different person from the maintainer.";
          if (!e.su) {
            const d = s.f.su.trim(),
              t = new Date(d + "T00:00:00Z");
            if (!/^\d{4}-\d\d-\d\d$/.test(d) || isNaN(t) || t.toISOString().slice(0, 10) !== d)
              e.su = "Enter a real date, such as 2027-12-31.";
            else if (d <= "2026-12-15") e.su = "Support must end after today, 15 December 2026 in this demo.";
          }
          const b = Object.keys(DF).find((k) => e[k]);
          if (b) {
            set({ e });
            foc(b + "1546");
            return;
          }
          act("Contributor-17 sent draft v0.9 for review.", {
            dr: false,
            ds: true,
            e: {},
            vM: "Sent for review in this demo. Reviewers can now open it. Only the need and the support end date would appear in a public listing. People, agreements, licences and data terms stay private.",
          });
          foc("vm1546");
        },
        ev: { m: ev("m"), d: ev("d"), s: ev("s"), r: ev("r"), e: ev("e"), o: ev("o") },
        hT: HT,
        rh: [
          ["New installs", rec ? "Closed for good" : off || end ? "Closed" : "Open"],
          ["New runs", off ? "Stopped" : end ? "Allowed, without support" : "Allowed"],
          ["Supported by", end ? "Nobody after 31 Dec 2027" : left ? "H. Lund, the backup" : "Contributor-17, until 31 Dec 2027"],
          ["Runs to look at", off ? "3, found by digest" : "None"],
          ["Past results", "Readable"],
          ["Notice to users, in GeFi", NT],
        ].map(([a, b]) => ({ a, b })),
        runs: ["RUN-D01", "RUN-D02", "RUN-D03"]
          .map((r) => ({ t: r + " (demo), digest 4e1a…: " + (off ? "needs a look; result still readable" : "not affected") }))
          .concat([{ t: "RUN-D04 (demo), digest a2f5…: used another build, never affected" }]),
        mi: s.mi,
        setMi: (e) => set({ mi: e.target.value }),
        rq: s.rq,
        setRq: (e) => set({ rq: e.target.value }),
        eMi,
        eRq,
        eT:
          eMi || eRq
            ? "Not calculated"
            : rq === 0
              ? "No figure: nobody asked for it"
              : per > 0 && per < 0.05
                ? "Less than 0.1 minutes for each request"
                : per === 1
                  ? "1 minute for each request"
                  : usd(per, mi % rq ? 1 : 0) + " minutes for each request",
        src: Object.assign(ex("src", s.srO ? "src" : "", "src1546"), {
          tog: () => set({ srO: !s.srO }),
          col: "var(--prit)",
          st: s.srO ? "Hide" : "Show",
        }),
        srcs: [
          ["Build digest " + dg(c.id), "artifact.digest, rebuildDigests", "Recorded demo data"],
          ["4 parts declared, " + (c.und ? 5 : 4) + " used", "dependencies, observedDependencies", "Recorded demo data"],
          ["512 MB, 18 seconds", "resources.memoryMb, seconds", "Recorded demo data"],
          ["Limits of 1,024 MB, 60 seconds", "maximumMemoryMb, maximumSeconds", "Proposed test values; no owner has decided them"],
          ["Approved format: safetensors", "artifact.format", "Proposed rule, not decided"],
          ["Average error USD " + usd(MAE), "benchmark", "Recorded demo data; no pass limit exists"],
          ["MDL-0007 v1.3 error USD " + usd(REF), "None proposed", "Demo figure from another design board; not confirmed as like for like"],
          [
            "Right to test on DS-031 v3 until 31 Mar 2027",
            "None proposed",
            "Demo assumption. The end date is in the demo terms; the right to test is not confirmed",
          ],
          [
            "Rights to data made from DS-031: " + (!c.ok ? "not decided" : c.lic === "yes" ? "allowed" : "not allowed"),
            "datasetRights.decision",
            c.ok ? "Simulated here" : "Waiting for a decision",
          ],
          ["Support until 31 Dec 2027", "supportUntil", "Recorded demo data"],
          ["Catalogue on hold to 14 Mar 2027", "catalogueHold", "Freeze set in #1250"],
          ["Support effort", "minutes divided by requests", "Simulated from what you type"],
        ].map(([a, b, d]) => ({ a, b, c: d })),
        back: {
          next: this.back(
            {
              c: Object.assign(V11(), { ok: true, lic: "yes", red: "no", rr: "Terms allow synthetic evaluation only" }),
              ckO: true,
              jM: "Rights decision recorded for version 1.1. The other two questions are unchanged.",
            },
            "jm1546",
          ),
          stale: this.back({ c: Object.assign(V11(), { und: true }), who: "AU" }, "out1546"),
          rec: this.back({ op: "v13", bl: "1.3" }, "v131546"),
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
