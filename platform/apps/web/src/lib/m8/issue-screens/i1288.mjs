// #1288 Privacy page certification and capability disclosures for procurement review: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const N = "No audit engagement or report recorded";
const C = ["SOC 2 Type II", "ISO 27001", "ISO 42001"]
  .map((t, i) => ({
    k: "c" + i,
    t,
    g: "a",
    kind: "Independent assessment",
    st: "Not certified",
    d: [
      ["Record", N],
      ["Would need", "An auditor, a scope, dates and a report"],
      ["Decided by", "Company owner, 24 Dec 2026 (#1254). Counsel has not reviewed it"],
      ["As of", "14 Dec 2026"],
    ],
    q: "GeFi is not certified to " + t + ". No audit engagement or report is recorded as of 14 December 2026.",
  }))
  .concat([
    {
      k: "gdpr",
      t: "GDPR and EU AI Act",
      g: "a",
      kind: "Legal self-assessment",
      st: "No statement",
      d: [
        ["Record", "No dated self-assessment reviewed by counsel"],
        ["Would need", "A reviewed self-assessment, linked from #1254"],
        ["Decided by", "Company owner, 24 Dec 2026 (#1254). Counsel has not reviewed it"],
        ["Before", "The page said “Self-assessed alignment”. That card was removed."],
      ],
      q: "GeFi makes no statement about GDPR or EU AI Act alignment. No reviewed self-assessment is recorded.",
    },
    {
      k: "sign",
      t: "Sign-in",
      g: "e",
      kind: "Engineering control",
      st: "In the code, not assessed",
      d: [
        ["Record", "(public)/sign-in/page.tsx and google-session.ts"],
        ["Not recorded", "A live check of sign-in in production"],
        ["Independent test", "None recorded"],
        ["Owner", "Platform engineer"],
      ],
      q: "GeFi’s code includes Google sign-in. No live production check and no independent assessment is recorded.",
    },
    {
      k: "access",
      t: "Project access checks",
      g: "e",
      kind: "Engineering control",
      st: "In the code, not assessed",
      d: [
        ["Record", "Each project request is checked against current access"],
        ["Not recorded", "A live production check"],
        ["Independent test", "None recorded"],
        ["Owner", "Platform engineer"],
      ],
      q: "GeFi’s code checks project access on each request. No independent assessment is recorded.",
    },
  ]);
const START = () => ({ f: "all", open: "c0", copied: null, cpT: "", truth: false });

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
    const ex = (k, cur, id) => ({ id, exp: cur === k ? "true" : "false", open: cur === k, rot: cur === k ? "180deg" : "0deg" });
    const copy = (c) => {
      const done = (ok) => set({ copied: c.k, cpT: ok ? "Copied" : "Copying is blocked here. Select the text instead." });
      try {
        navigator.clipboard.writeText(c.q).then(
          () => done(true),
          () => done(false),
        );
      } catch (e) {
        done(false);
      }
    };
    return Object.assign(
      base,
      { rootRef: this.rootRef, reset: () => set(START()), log: s.log || [], logNone: !(s.log || []).length },
      {
        kinds: [
          ["all", "All claims"],
          ["a", "Assessments"],
          ["e", "Engineering controls"],
        ].map(([k, t]) => ch(s.f === k, t, () => set({ f: k, open: null }))),
        claims: C.filter((c) => s.f === "all" || c.g === s.f).map((c) =>
          Object.assign(ex(c.k, s.open, "c1288-" + c.k), {
            t: c.t,
            kind: c.kind,
            st: c.st,
            col: "var(--tx)",
            d: c.d.map(([k, v]) => ({ k, v })),
            quote: c.q,
            aria: "Copy wording about " + c.t,
            tog: () => set({ open: s.open === c.k ? null : c.k, copied: null }),
            copy: () => copy(c),
            cp: s.copied === c.k,
            cpT: s.cpT,
          }),
        ),
        truth: s.truth,
        notTruth: !s.truth,
        toTruth: () => {
          set({ truth: true, tab: "primary" });
          foc("truth1288");
        },
        noTruth: () => set({ truth: false }),
      },
    );
  }
}
