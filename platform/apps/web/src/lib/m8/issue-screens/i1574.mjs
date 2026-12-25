// #1574 AI permission panel for the model-risk owner: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const run = (g) => {
  let c = 5400000;
  const o = [];
  for (let m = 1; m <= 24; m++) {
    c += 180000 * Math.pow(1 + g / 100, m - 1) * 0.72 - 400000 * Math.pow(1.01, m - 1);
    o.push(c);
  }
  return o;
};
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n) => {
  n = Math.round(n);
  return (n < 0 ? "\u2212" : "") + Math.abs(n).toLocaleString("en-US");
};
const first = (o) => {
  const i = o.findIndex((x) => x < 0);
  return i < 0 ? null : i;
};
const CUR = { var: ["run", "asm"], map: ["led"], ic: ["fact"] },
  CN = { run: "run outputs", asm: "assumptions", led: "synthetic ledger lines", fact: "approved facts" };

export class Screen extends ScreenLogic {
  constructor() {
    super(() => ({ open: "var", cats: { var: [...CUR.var], map: [...CUR.map], ic: [...CUR.ic] }, pmsg: {}, ran: 0 }));
  }
  renderVals() {
    const s = this.state;
    const mo = (f) => Object.fromEntries(["var", "map", "ic"].map((k) => [k, f(k)]));
    const base = this.base(["var", "map", "ic"]);

    const set = (o) => this.setState(o),
      C = ["run", "asm", "led", "fact"];
    const add = (k) => s.cats[k].filter((c) => !CUR[k].includes(c)).map((c) => CN[c]),
      rem = (k) => CUR[k].filter((c) => !s.cats[k].includes(c)).map((c) => CN[c]);
    const diffT = (k) => {
      const a = add(k),
        r = rem(k);
      return !a.length && !r.length
        ? "No change from what is registered."
        : [a.length ? "Adds " + a.join(", ") + "." : "", r.length ? "Removes " + r.join(", ") + "." : ""].filter(Boolean).join(" ");
    };
    const cases = [...Array(18)]
      .map((_, i) => "CS-" + String(i + 1).padStart(2, "0"))
      .concat([...Array(12)].map((_, i) => "DB-" + String(i + 1).padStart(2, "0")))
      .map((id) =>
        id === "DB-11" || id === "DB-12"
          ? { id, g: "missing", ls: "dashed", lc: "var(--wa)", bg: "transparent", fg: "var(--wa)" }
          : { id, g: "\u2713", ls: "solid", lc: "var(--ln)", bg: "var(--s3)", fg: "var(--tx)" },
      );
    const ans = (o) => (first(o) === null ? "Cash stays above zero" : "Cash falls below zero in " + lab(first(o))),
      x = run(4.48),
      z = run(4.49);
    return Object.assign(base, {
      ck: mo((k) => Object.fromEntries(C.map((c) => [c, s.cats[k].includes(c)]))),
      tg: mo((k) =>
        Object.fromEntries(
          C.map((c) => [
            c,
            () =>
              set({
                cats: Object.assign({}, s.cats, { [k]: s.cats[k].includes(c) ? s.cats[k].filter((q) => q !== c) : [...s.cats[k], c] }),
                pmsg: Object.assign({}, s.pmsg, { [k]: "" }),
              }),
          ]),
        ),
      ),
      diff: mo(diffT),
      pmsg: mo((k) => s.pmsg[k] || ""),
      undoP: mo((k) => () => set({ cats: Object.assign({}, s.cats, { [k]: [...CUR[k]] }), pmsg: Object.assign({}, s.pmsg, { [k]: "" }) })),
      prop: mo(
        (k) => () =>
          set({
            pmsg: Object.assign({}, s.pmsg, {
              [k]:
                add(k).length || rem(k).length
                  ? "Draft proposal made in this demo. " +
                    diffT(k) +
                    " A. Okafor would review it. What the operation may read has not changed."
                  : "Nothing to propose. Tick or clear a data category first.",
            }),
          }),
      ),
      cases,
      suiteMsg: s.ran ? "Demo run " + s.ran + " finished: 28 passed, 2 missing (DB-11, DB-12). AI assistance stays off." : "",
      runSuite: () => set({ ran: s.ran + 1 }),
      b48: usd(x[23]),
      b49: usd(z[23]),
      a48: ans(x),
      a49: ans(z),
    });
  }
}
