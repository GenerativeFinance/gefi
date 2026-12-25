// #1295 Second-person bundle review and digest-bound evidence-pack export: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const D1 = ["6e2d…b07c", "6e2d41c89a07f3b5d2e8106c7f94ab3358d1e6720c9bf45a1d83e07b26c5b07c", "10,098,000", "RUN-2301"],
  D2 = ["7a20…d5c1", "7a20c3f1865e9db0427a1fc8e35b690d4ce27815fa03b69d10e74c2f8b96d5c1", "9,466,875", "RUN-2309"];
const WHO = {
  h: ["M. Haddad, assigned reviewer", "M. Haddad", null],
  l: [
    "R. Lindqvist, created the run",
    "R. Lindqvist",
    [
      "You created this run",
      "The person who created the run cannot review its result. Ask an assigned reviewer.",
      "reviewer_is_run_creator",
    ],
  ],
  o: [
    "A. Okafor, requested the review",
    "A. Okafor",
    ["You requested this review", "The person who requested a review cannot decide it. Ask an assigned reviewer.", "reviewer_is_requester"],
  ],
  a: [
    "An AI assistant",
    "an AI assistant",
    [
      "Decisions need a signed-in person",
      "An AI tool, job or service cannot record a review decision. A person must decide.",
      "reviewer_not_a_person",
    ],
  ],
};
const START = () => ({ who: "h", why: "", whyErr: "", ref: null, ch: false, dec: null, dl: "", dam: false, cp: "", log: [], end: false });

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

    const D = s.ch ? D2 : D1,
      w = WHO[s.who],
      stale = !!s.dec && s.dec.ch !== s.ch,
      cur = s.dec && !stale,
      ok = cur && s.dec.ok;
    const decide = (yes) => {
      if (w[2]) {
        act("Refused: " + w[2][2] + ".", { ref: w[2], whyErr: "" });
        foc("ref1295");
        return;
      }
      const y = s.why.trim();
      if (!y) {
        set({ whyErr: "Enter a reason. It is kept with the decision.", ref: null });
        foc("why1295");
        return;
      }
      act((yes ? "Approved" : "Rejected") + " digest " + D[0] + " as " + w[1] + ".", {
        dec: { ok: yes, ch: s.ch, why: y, by: w[1] },
        whyErr: "",
        ref: null,
        dl: "",
      });
      foc("dec1295");
    };
    return Object.assign(
      base,
      {
        rootRef: this.rootRef,
        hRef: this.hRef,
        nRef: this.nRef,
        noAcc: s.end,
        hasAcc: !s.end,
        h1T: s.end ? "Reviews" : "Review the venture round pack",
        reset: () => set(START()),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        ev: cur ? "6 of 12" : "5 of 12",
        ydec: cur ? "Nothing else: your decision is now recorded" : "Your decision",
        dg: D[0],
        dgF: D[1],
        pm: D[2],
        rn: D[3],
        dep: "Series B dilution of " + (s.ch ? "25%" : "20%") + " and Series C of 15%",
        stT: stale ? "Out of date" : cur ? (s.dec.ok ? "Approved" : "Rejected") : "Awaiting decision",
        staleB: stale,
        reopen: () => {
          act("Opened the changed bundle for a new review.", { dec: null, why: "", dl: "" });
          foc("why1295");
        },
        canDecide: !s.dec,
        decided: !!cur,
        decT: cur ? s.dec.by + (s.dec.ok ? " approved" : " rejected") + " this exact bundle, digest " + D[0] + "." : "",
        decWhy: s.dec ? s.dec.why : "",
        why: s.why,
        setWhy: (e) => set({ why: e.target.value, whyErr: "" }),
        whyErr: s.whyErr,
        whyBad: s.whyErr ? "true" : "false",
        refT: s.ref ? s.ref[0] : "",
        refM: s.ref ? s.ref[1] + " (" + s.ref[2] + ")" : "",
        approve: () => decide(true),
        reject: () => decide(false),
        who: w[1],
        whos: Object.keys(WHO).map((k) => ch(s.who === k, WHO[k][0], () => set({ who: k, ref: null, whyErr: "" }))),
        expT: ok
          ? "Ready. The file is checked against the approved digest before you can save it."
          : stale
            ? "Blocked. The bundle changed after it was approved."
            : cur
              ? "Blocked. This bundle was rejected."
              : "Waiting for a decision.",
        expWhy: stale
          ? "Review the changed bundle first."
          : cur
            ? "A rejected bundle cannot be exported."
            : "Available after an independent reviewer approves this exact bundle.",
        notRej: !(cur && !s.dec.ok),
        canDl: !!ok,
        noDl: !ok,
        dl: () => {
          act(s.dam ? "Download withheld: digest mismatch." : "Download checked: digest matches.", {
            dl: s.dam ? "bad" : "ok",
            dam: false,
            cp: "",
          });
          foc("dl1295");
        },
        dlBad: ok && s.dl === "bad",
        dlOk: ok && s.dl === "ok",
        copy: () => {
          const f = (x) => set({ cp: x ? "Copied" : "Copying is blocked here. Select the text instead." });
          try {
            navigator.clipboard.writeText("pnpm evidence:verify export.tar --contents-sha256 " + D[1]).then(
              () => f(true),
              () => f(false),
            );
          } catch (e) {
            f(false);
          }
        },
        cp: s.cp,
        dmT: s.dam ? "on" : "off",
        dmP: s.dam ? "true" : "false",
        dam: () => set({ dam: !s.dam }),
        mutate: () => {
          act("Series B dilution changed" + (s.ch ? " back to 20%" : " to 25%") + ". The digest is now " + (s.ch ? D1 : D2)[0] + ".", {
            ch: !s.ch,
            dl: "",
            ref: null,
          });
          if (s.dec) foc("stale1295");
        },
        revoke: () => {
          act("Access to PRJ-014 ended.", { end: true, tab: "denied", dl: "" });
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
