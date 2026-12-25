// #1535 Unambiguous decimal input for runway assumptions: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const lab = (i) => MO[i % 12] + " " + (2027 + Math.floor(i / 12));
const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const F = [
  ["open", "Opening cash, USD", 0],
  ["rev", "Revenue in month 1, USD", 0],
  ["g", "Revenue growth, % a month", 1],
  ["m", "Gross margin, % of revenue", 1],
  ["ox", "Operating costs in month 1, USD", 0],
  ["og", "Cost growth, % a month", 1],
];
const pct = (t) => {
  const m = /^(-)?(\d+)(?:\.(\d+))?\s*%?$/.exec(t.trim());
  if (!m || /\s/.test(t.trim())) return NaN;
  const f = m[3] || "",
    d = m[2].padStart(3, "0") + f;
  return Number((m[1] || "") + d.slice(0, d.length - f.length - 2) + "." + d.slice(d.length - f.length - 2));
};
const read = (k, t) => {
  const rate = F.find((f) => f[0] === k)[2];
  t = t.trim();
  if (!t) return { e: rate ? "Enter a percentage; this input cannot be blank." : "Enter a USD amount; this input cannot be blank." };
  const v = rate ? pct(t) : /^-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]+)?$/.test(t) ? Number(t.split(",").join("")) : NaN;
  if (!Number.isFinite(v))
    return {
      e: rate
        ? "Enter a percentage such as 3 or 2.5. Use a period for decimals, with no commas or internal spaces."
        : "Enter USD such as 5400000 or 5,400,000. Use a period for decimals and group digits in threes if using commas.",
    };
  if (!rate && (v < 0 || v > 1e12)) return { e: "Use a USD amount between 0 and 1,000,000,000,000." };
  if (k === "m" && (v < 0 || v > 1)) return { e: "Use a percentage from 0 to 100 (72 = 72% of revenue)." };
  if ((k === "g" || k === "og") && (v <= -1 || v > 1)) return { e: "Use monthly growth above -100% and at most 100% (6 = 6% per month)." };
  return { v: v === 0 ? 0 : v };
};
const ptx = (f) => String(Number((f * 100).toPrecision(12)));
const sim = (x) => {
  let c = x.open;
  const o = [];
  for (let m = 0; m < 24; m++) {
    c += x.rev * Math.pow(1 + x.g, m) * x.m - x.ox * Math.pow(1 + x.og, m);
    o.push(c);
  }
  return o;
};
const say = (k, v) =>
  F.find((f) => f[0] === k)[2] ? "Read as " + ptx(v) + "%, stored as " + v : "Read as USD " + usd(v, Number.isInteger(v) ? 0 : 2);
const T = [
  ["2,5", "g"],
  ["2.5", "g"],
  ["25", "g"],
  ["1 0", "g"],
  ["5,40,000", "open"],
  ["5.400.000", "open"],
  ["5,400,000", "open"],
];
const START = () => ({
  v: { open: "5,400,000", rev: "180000", g: "2,5", m: "72", ox: "400,000", og: "1" },
  ran: { open: 5400000, rev: 180000, g: 0.03, m: 0.72, ox: 400000, og: 0.01 },
  err: "",
  dl: false,
  dlErr: "",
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

    const R = Object.fromEntries(F.map((f) => [f[0], read(f[0], s.v[f[0]])])),
      bad = F.filter((f) => R[f[0]].e),
      same = !bad.length && F.every((f) => R[f[0]].v === s.ran[f[0]]);
    const put = (k, t) => set({ v: Object.assign({}, s.v, { [k]: t }), err: "", dl: false, dlErr: "" });
    const calc = () => {
      if (bad.length) {
        set({
          err:
            bad.map((f) => f[1].split(",")[0]).join(", ") +
            ": correct " +
            (bad.length > 1 ? "these entries" : "this entry") +
            " first. The earlier result has not changed.",
          dlErr: "",
        });
        foc("f1535-" + bad[0][0]);
        return;
      }
      set({ ran: Object.fromEntries(F.map((f) => [f[0], R[f[0]].v])), err: "", dl: false, dlErr: "" });
      foc("res1535");
    };
    const o = sim(s.ran),
      i = o.findIndex((x) => x < 0),
      lo = Math.min(0, ...o),
      hi = Math.max(s.ran.open, ...o),
      span = hi - lo || 1,
      L = lo - span * 0.04,
      U = hi + span * 0.04,
      z = 100 - ((0 - L) * 100) / (U - L);
    const resText =
      "At " +
      ptx(s.ran.g) +
      "% growth a month (stored as " +
      s.ran.g +
      "), " +
      (i < 0
        ? "cash stays above zero through December 2028"
        : "cash first falls below zero in " + lab(i) + " (USD " + usd(o[i]) + "), after " + i + " full months") +
      " and closes at USD " +
      usd(o[23]) +
      ".";
    const g = R.g;
    return Object.assign(
      base,
      { rootRef: this.rootRef, reset: () => set(START()), log: s.log || [], logNone: !(s.log || []).length },
      {
        fields: F.map(([k, label, rate]) => {
          const r = R[k],
            m = /^(\d+),(\d{1,2})%?$/.exec(s.v[k].trim()),
            fx = rate && r.e && m ? m[1] + "." + m[2] : "";
          return {
            label,
            v: s.v[k],
            id: "f1535-" + k,
            did: "d1535-" + k,
            on: (e) => put(k, e.target.value),
            key: (e) => {
              if (e.key === "Enter") calc();
            },
            bad: r.e ? "true" : "false",
            bd: r.e ? "var(--bad)" : "var(--mu2)",
            col: r.e ? "var(--bad)" : "var(--mu)",
            msg: r.e ? "Not read. " + r.e : say(k, r.v),
            fix: !!fx,
            fixT: "Use " + fx + "%",
            fixGo: () => {
              put(k, fx);
              foc("f1535-" + k);
            },
          };
        }),
        calc,
        err: s.err,
        hist: !same,
        ranG: ptx(s.ran.g) + "%",
        resText,
        pR: pts(o, L, U),
        zy: z.toFixed(2),
        zt: z > 50 ? "calc(" + z.toFixed(2) + "% - 20px)" : "calc(" + z.toFixed(2) + "% + 4px)",
        chartAlt: resText,
        dl: () =>
          set(
            !same
              ? {
                  dl: false,
                  dlErr: bad.length
                    ? "No download while an entry is unread. Correct " +
                      bad.map((f) => f[1].split(",")[0].toLowerCase()).join(", ") +
                      " and calculate."
                    : "The result is from earlier inputs. Calculate first.",
                }
              : { dl: true, dlErr: "" },
          ),
        dlErr: s.dlErr,
        dlOn: s.dl && same,
        dlText:
          "Cash runway draft (demo, not saved)\n" +
          F.map(([k, l, r]) => l + ": " + (r ? ptx(s.ran[k]) + "% (stored " + s.ran[k] + ")" : usd(s.ran[k]))).join("\n") +
          "\nResult: " +
          resText,
        kTyped: s.v.g.trim() || "Blank",
        kRead: g.e ? "input.monthly_growth.raw; not read" : "input.monthly_growth.raw; read as " + ptx(g.v) + "%",
        kFrac: g.e ? "None" : String(g.v),
        kBad: String(bad.length),
        kRes: ptx(s.ran.g) + "% a month",
        kResSub: same ? "matches your inputs" : "historical; inputs have changed",
        tries: T.map(([v, k]) => {
          const r = read(k, v);
          return {
            v,
            aria: "Type " + v + " into " + F.find((f) => f[0] === k)[1],
            f: F.find((f) => f[0] === k)[1].split(",")[0],
            r: r.e
              ? {
                  "2,5": "Refused: it could mean 2.5 or 25.",
                  "1 0": "Refused: a rate cannot contain a space.",
                  "5,40,000": "Refused: the digits are not grouped in threes.",
                  "5.400.000": "Refused: a number has only one decimal point.",
                }[v]
              : say(k, r.v) + ".",
            go: () => {
              put(k, v);
              foc("f1535-" + k);
            },
          };
        }),
      },
    );
  }
}
