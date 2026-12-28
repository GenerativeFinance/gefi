// #1294 Venture round pack: price the round and check runway to the next round: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n, d) => {
  const a = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  return (n < 0 && /[1-9]/.test(a) ? "\u2212" : "") + a;
};
const pts = (o, lo, hi) =>
  o.map((v, i) => ((i * 100) / (o.length - 1)).toFixed(2) + "," + (100 - ((v - lo) * 100) / (hi - lo)).toFixed(2)).join(" ");
const V0 = {
  inv: "5,000,000",
  rev: "25,000,000",
  mult: "6",
  debt: "1,500,000",
  tgt: "10",
  exit: "2032-12-31",
  bd: "2028-07-01",
  bp: "20",
  cd: "2030-01-01",
  cp: "15",
  dc: "na",
};
const LBL = {
  inv: "Investment",
  rev: "Revenue at exit",
  mult: "Exit multiple",
  debt: "Net debt at exit",
  tgt: "Target multiple",
  bp: "Series B dilution",
  cp: "Series C dilution",
};
const num = (t) => {
  t = t.trim();
  return /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(t) ? Number(t.split(",").join("")) : NaN;
};
const val = (inv, rev, mult, debt, tgt, ds) => {
  const eq = Math.max(0, rev * mult - debt),
    ret = ds.reduce((a, d) => (a * (100 - d)) / 100, 1),
    post = (eq * ret) / tgt;
  return { eq, ret, post, pre: post - inv, now: inv / post, exit: (inv / post) * ret };
};
const day = (t) => {
  const [y, m, d] = t.split("-").map(Number);
  return y ? d + " " + MO[m - 1] + " " + y : "not set";
};
const pc = (x) => (x * 100).toFixed(2) + "%";
const CASH = [
  598000000, 546000000, 543000000, 515510000, 488540200, 461301004, 433903024, 407057084, 380774225, 355065709, 329943023, 305417883,
  281502240, 226502240, 235548449, 213535417, 192182124, 171501765, 151507799, 132213954, 113634232, 95782916, 78674574, 62324065,
].map((x) => x / 100);
const COLS = ["No later round", "Series B", "Series B and C", "Series B, C and D"],
  DS = [20, 15, 10],
  G0 = { "6-2": "RUN-2301", "4-2": "RUN-2303", "8-2": "RUN-2304", "6-0": "RUN-2305", "6-1": "RUN-2306" };
const START = () => ({
  v: Object.assign({}, V0),
  ran: Object.assign({}, V0),
  rid: "RUN-2301",
  n: 2307,
  ref: null,
  cells: Object.assign({}, G0),
  cel: null,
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

    const v = s.v,
      r = s.ran,
      N = (k) => num(r[k]),
      R = val(N("inv"), N("rev"), N("mult"), N("debt"), N("tgt"), [N("bp"), N("cp")]),
      stale = Object.keys(V0).some((k) => v[k] !== r[k]);
    const put = (k, t) => set({ v: Object.assign({}, s.v, { [k]: t }), ref: null });
    const refuse = (t, m, k, id) => {
      act("Refused: " + t + "." + (id ? " " + id + " keeps the outcome." : ""), { ref: { t, m, k }, n: s.n + (id ? 1 : 0) });
      foc("e1294");
    };
    const runV = () => {
      const nx = "RUN-" + s.n;
      for (const k of Object.keys(LBL)) {
        const x = num(v[k]);
        if (
          !Number.isFinite(x) ||
          ((k === "inv" || k === "mult" || k === "tgt") && x <= 0) ||
          (k === "rev" && x < 0) ||
          ((k === "bp" || k === "cp") && (x < 0 || x > 100))
        ) {
          refuse(
            LBL[k] + " was not read",
            k === "bp" || k === "cp"
              ? "Enter a percentage from 0 to 100, such as 20 or 12.5."
              : "Enter a number such as 5000000 or 5,000,000. Use a period for decimals.",
            k,
          );
          return;
        }
      }
      if (!v.exit || !v.bd || !v.cd) {
        refuse("A date is missing", "Enter the exit date and both round dates.", !v.exit ? "exit" : !v.bd ? "bd" : "cd");
        return;
      }
      if (v.dc === "act") {
        refuse(
          "Fixed multiple with a day count",
          "A fixed multiple target cannot specify a day-count convention. This case produced no valuation.",
          "dc",
          nx,
        );
        return;
      }
      if (v.bd >= v.exit || v.cd >= v.exit) {
        refuse(
          "Dilution after exit",
          "All future dilution rounds must occur before exit. This case produced no valuation.",
          v.bd >= v.exit ? "bd" : "cd",
          nx,
        );
        return;
      }
      if (v.cd <= v.bd || v.bd <= "2027-01-01") {
        refuse(
          "Rounds are out of order",
          "Series B must follow the valuation date, 1 Jan 2027, and Series C must follow Series B.",
          v.bd <= "2027-01-01" ? "bd" : "cd",
          nx,
        );
        return;
      }
      const q = val(num(v.inv), num(v.rev), num(v.mult), num(v.debt), num(v.tgt), [num(v.bp), num(v.cp)]);
      if (q.ret === 0) {
        refuse(
          "Full future dilution",
          "The investor retains no ownership after the final round. Implied valuation and required ownership are undefined.",
          num(v.bp) === 100 ? "bp" : "cp",
          nx,
        );
        return;
      }
      if (q.eq === 0) {
        refuse("No equity at exit", "Net debt is at least the exit value, so the valuation is undefined.", "debt", nx);
        return;
      }
      if (q.now > 1) {
        refuse(
          "Ownership above 100%",
          "The investment requires " + pc(q.now) + " ownership. The implied post-money is only USD " + usd(q.post) + ".",
          "inv",
          nx,
        );
        return;
      }
      if (!stale) {
        act("Already submitted. " + s.rid + " was returned and no second run was created.", { ref: null });
        foc("res1294");
        return;
      }
      act(nx + " stored in this demo. Post-money USD " + usd(q.post) + ".", { ran: Object.assign({}, v), rid: nx, n: s.n + 1, ref: null });
      foc("res1294");
    };
    const cv = (m, c) => val(5e6, 25e6, m, 1.5e6, 10, DS.slice(0, c)),
      ck = s.cel,
      cc = ck ? ck.split("-").map(Number) : [6, 2],
      cr = ck && s.cells[ck],
      cq = cv(cc[0], cc[1]);
    const lo = 0,
      hi = 6500000,
      z = 100 - (1e6 * 100) / hi,
      CR = "2028-10-31",
      rb = r.bd,
      dd = Math.round((Date.parse(CR) - Date.parse(rb)) / 864e5);
    const load = (o, t) => () => act("Loaded example: " + t + ".", { v: Object.assign({}, V0, o), ref: null });
    const ks = Object.keys(V0),
      mk = (f) => Object.fromEntries(ks.map((k) => [k, f(k)]));
    return Object.assign(
      base,
      { rootRef: this.rootRef, reset: () => set(START()), log: s.log || [], logNone: !(s.log || []).length },
      {
        v,
        on: mk((k) => (e) => put(k, e.target.value)),
        bad: mk((k) => (s.ref && s.ref.k === k ? "true" : "false")),
        run: runV,
        stale,
        rid: s.rid,
        restore: () => act("Restored the inputs of " + s.rid + ".", { v: Object.assign({}, r), ref: null }),
        refT: s.ref ? s.ref.t : "",
        refM: s.ref ? s.ref.m : "",
        refB: "Go to the input",
        refGo: () => foc("i1294-" + s.ref.k),
        kPost: usd(R.post),
        kPre: usd(R.pre),
        kOwn: pc(R.now) + " → " + pc(R.exit),
        kCash: dd > 0 ? dd + " days after" : dd === 0 ? "Same day" : -dd + " days before",
        resT:
          "For USD " +
          usd(N("inv")) +
          ", the investor needs " +
          pc(R.now) +
          " now. Later rounds reduce that to " +
          pc(R.exit) +
          " at exit.",
        work:
          "Exit equity USD " +
          usd(R.eq) +
          " × " +
          pc(R.ret) +
          " kept after dilution ÷ " +
          r.tgt +
          " = post-money USD " +
          usd(R.post) +
          ". Fictional inputs; not a fair value or an offer.",
        own: [
          ["After this round", R.now],
          ["After Series B, " + day(r.bd), (R.now * (100 - N("bp"))) / 100],
          ["After Series C, " + day(r.cd), R.exit],
        ].map(([t, x]) => ({ t, p: pc(x), w: Math.min(100, x * 100).toFixed(2) + "%" })),
        cashT:
          dd > 0
            ? "Cash lasts until your Series B on " + day(rb) + ". It falls below the USD 1,000,000 minimum " + dd + " days later."
            : dd === 0
              ? "Cash falls below the USD 1,000,000 minimum on the day of your Series B."
              : "Cash falls below the USD 1,000,000 minimum " + -dd + " days before your Series B on " + day(rb) + ".",
        nr: day(rb) + " (Series B, from " + s.rid + ")",
        pR: pts(CASH, lo, hi),
        zy: z.toFixed(2),
        zt: "calc(" + z.toFixed(2) + "% - 20px)",
        chartAlt:
          "Month-end cash falls from USD 5,980,000 in January 2027 to USD 623,240.65 in December 2028. It is below the USD 1,000,000 minimum from October 2028.",
        rows: [4, 6, 8].map((m) => ({
          t: m + "×",
          cells: [0, 1, 2, 3].map((c) => {
            const key = m + "-" + c,
              id = s.cells[key],
              q = cv(m, c),
              x = ch(ck === key, "", null);
            return {
              col: COLS[c],
              v: id ? usd(q.post) : "Not run",
              r: id || "No stored run",
              aria: m + " times, " + COLS[c] + ": " + (id ? "USD " + usd(q.post) + ", " + id : "not run"),
              on: x.on,
              bg: x.bg,
              bd: ck === key ? x.bd : id ? "1px solid var(--control-border)" : "1px dashed var(--control-border)",
              go: () => set({ cel: ck === key ? null : key }),
            };
          }),
        })),
        cel: !!ck,
        celT:
          cc[0] +
          "× exit multiple, " +
          COLS[cc[1]]
            .toLowerCase()
            .replace(/series b/, "Series B")
            .replace(/ c/, " C")
            .replace(/ d$/, " D") +
          (cr ? ": " + cr : ": not run"),
        celRun: !!cr,
        celNo: !!ck && !cr,
        celD: [
          ["Post-money", "USD " + usd(cq.post)],
          ["Pre-money", "USD " + usd(cq.pre)],
          ["Ownership now", pc(cq.now)],
          ["Ownership at exit", pc(cq.exit)],
        ].map(([k, v]) => ({ k, v })),
        runCell: () =>
          act("RUN-" + s.n + " stored in this demo for " + cc[0] + "× and " + cc[1] + " later rounds.", {
            cells: Object.assign({}, s.cells, { [ck]: "RUN-" + s.n }),
            n: s.n + 1,
          }),
        ex: {
          full: load({ bp: "100" }, "full future dilution"),
          own: load({ rev: "3,000,000" }, "ownership above 100%"),
          late: load({ cd: "2033-06-01" }, "a round after exit"),
          dc: load({ dc: "act" }, "a fixed multiple with a day count"),
        },
      },
    );
  }
}
