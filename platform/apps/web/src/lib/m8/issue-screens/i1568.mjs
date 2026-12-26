// #1568 Dated project funding gap: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

// Board 1568, funding gap CALC-0118 for PRJ-023. Fictional data. Synchronous, no imports, no crypto. Money is whole US cents (Number).
// Rules marked [main] match project_funding_gap.py. Rules marked [#1980] match project_funding_requirement.py at bbeca1406 (in open pull request #1865, not on main). Rules marked [demo] exist only here.
const R = (() => {
  // ---- small helpers
  const T = (d) => Date.parse(d + "T00:00:00Z"),
    days = (a, b) => Math.round((T(b) - T(a)) / 86400000);
  const isDate = (d) => /^\d{4}-\d\d-\d\d$/.test(String(d)) && !Number.isNaN(T(d)) && new Date(T(d)).toISOString().slice(0, 10) === d;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const say = (d) => +d.slice(8) + " " + MON[+d.slice(5, 7) - 1] + " " + d.slice(0, 4),
    weekday = (d) => WD[new Date(T(d)).getUTCDay()];
  const fmt = (c) => {
    const a = Math.abs(c),
      w = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+$)/g, ",");
    return (c < 0 ? "\u2212" : "") + w + "." + String(a % 100).padStart(2, "0");
  };
  // [demo] '45,000', '44999.99' -> cents. 0 to 9,999,999.99, at most two decimals, never rounded
  function toCents(text) {
    const t = String(text).trim();
    if (!t) return { error: "Enter an amount, such as 45,000.00." };
    if (/^[-\u2212]/.test(t)) return { error: "Enter 0 or more. A payment cannot be entered here." };
    const m = /^(\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d*))?$/.exec(t);
    if (!m) return { error: "Enter an amount in USD between 0 and 9,999,999.99, such as 45,000.00." };
    if ((m[2] || "").length > 2) return { error: "Use at most two decimals. The amount is not rounded." };
    const c = Number(m[1].replace(/,/g, "")) * 100 + Number((m[2] || "").padEnd(2, "0"));
    return c > 999999999 ? { error: "Enter an amount in USD between 0 and 9,999,999.99, such as 45,000.00." } : { cents: c };
  }
  // exact share n/d as a percentage, half up, integer arithmetic
  const pct = (n, d, places = 2) => {
    const k = 10 ** places,
      v = Number((2n * BigInt(n) * 100n * BigInt(k) + BigInt(d)) / (2n * BigInt(d)));
    return Math.floor(v / k) + "." + String(v % k).padStart(places, "0") + "%";
  };
  // Demo fingerprint: a short label that changes when the content changes. It is not a security digest.
  const canon = (v) =>
    Array.isArray(v)
      ? "[" + v.map(canon).join(",") + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.keys(v)
            .sort()
            .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
            .join(",") +
          "}"
        : JSON.stringify(v);
  const fp = (v) => {
    const s = canon(v);
    let a = 0x811c9dc5,
      b = 0x1b873593;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };

  // ---- what is pinned
  const START = "2027-02-01",
    LAST = "2027-05-02",
    END = "2027-05-03"; // END is the first day not covered
  const OPENING = 1500000,
    RESERVE = 1000000,
    HOLIDAYS = { "2027-02-15": "a US bank holiday" };
  const ctx = {
    projectId: "PRJ-023",
    entity: "Northwind Field Research, Inc. (demo)",
    scenario: "Base case",
    cutoff: "2026-12-08",
    currency: "USD",
    decimals: 2,
  };
  const ev = (id, label, date, order, kind, cents) => ({
    id,
    label,
    date,
    order,
    kind,
    state: kind === "payment" ? "due" : "scheduled",
    restriction: "unrestricted",
    instrument: "operating",
    cents,
  });
  const PAY = ev("CFS-01", "Payroll", "2027-02-12", 2, "payment", 5000000),
    REC = ev("CFS-02", "Customer receipts", "2027-02-22", 2, "receipt", 12000000);
  const mth = (month, receipts, payments, inReceipts = receipts, inPayments = payments) => ({
    month,
    receipts,
    payments,
    inReceipts,
    inPayments,
  }); // whole month, then the part inside the 13 weeks
  const RUNS = {
    "RUN-2341": { ...ctx, id: "RUN-2341", kind: "dated", model: "GF-M38", title: "13-week dated cash schedule", events: [PAY, REC] },
    "RUN-2340": {
      ...ctx,
      id: "RUN-2340",
      kind: "plan",
      model: "GF-M31",
      title: "24-month plan",
      months: [mth("2027-02", 12000000, 5000000), mth("2027-03", 0, 0), mth("2027-04", 0, 0), mth("2027-05", 0, 3000000, 0, 0)],
    },
    "RUN-2342": {
      ...ctx,
      id: "RUN-2342",
      kind: "plan",
      model: "GF-M31",
      title: "24-month plan of Coastal Flood Study, Phase 2 (demo)",
      projectId: "PRJ-032",
      months: [],
    },
    "RUN-2343": { ...ctx, id: "RUN-2343", kind: "plan", model: "GF-M42", title: "Project finance case", months: [] },
    // later steps, simulated: they do not exist at the demo clock
    "RUN-2344": {
      ...ctx,
      id: "RUN-2344",
      later: true,
      kind: "dated",
      model: "GF-M38",
      title: "13-week dated cash schedule, customer receipts on 1 Mar",
      events: [PAY, { ...REC, date: "2027-03-01" }],
    },
    "RUN-2345": {
      ...ctx,
      id: "RUN-2345",
      later: true,
      kind: "plan",
      model: "GF-M31",
      title: "24-month plan, customer receipts in March",
      months: [mth("2027-02", 0, 5000000), mth("2027-03", 12000000, 0), mth("2027-04", 0, 0), mth("2027-05", 0, 3000000, 0, 0)],
    },
  };
  // Money that is known about but adds 0 to the base case
  const EXCLUDED = [
    {
      id: "AWD-0009",
      label: "Restricted grant money already in the bank",
      group: "Restricted",
      cents: 2500000,
      why: "It may be spent only on the costs that grant allows. Payroll here is not one of them.",
    },
    {
      id: "AWD-0014",
      label: "Conditional award",
      group: "Conditional",
      cents: 5500000,
      why: "The conditions are open, nothing has been received and no payment date is agreed.",
    },
    {
      id: "APP-0021",
      label: "Grant request, not awarded",
      group: "Not awarded",
      cents: 6000000,
      why: "It is a request. Nobody has decided on it.",
    },
  ];

  // Two more amounts for the same project. They are shown below the table and also add 0.
  const ALSO = [
    { id: "SPN-003", label: "Documented sponsorship commitment", cents: 2000000, why: "Nothing has been received." },
    {
      id: "AWD-0009",
      label: "Grant money still to be paid",
      cents: 6000000,
      why: "It has not been received, and it is restricted when it is.",
    },
  ];

  // ---- which models may be used
  const MODELS = {
    "GF-M31": { name: "Startup plan", use: "plan" },
    "GF-M38": { name: "Cash runway", use: "dated" },
    "GF-M42": { name: "Project finance", issue: 154 },
    "GF-M43": { name: "Infrastructure", issue: 155 },
    "GF-M44": { name: "Renewable project", issue: 156 },
  };
  function qualify(model, use) {
    const m = MODELS[model];
    if (!m) return { refused: "model_unknown", text: "This model is not in the list for funding gaps." };
    if (m.issue)
      return {
        refused: "model_not_qualified",
        issue: m.issue,
        text: m.name + " cases cannot be used yet. The work on that model is still open.",
      };
    return m.use === use
      ? { ok: true }
      : {
          refused: "model_wrong_role",
          text: m.name + (m.use === "plan" ? " gives a monthly plan, not dated cash." : " gives dated cash, not the monthly plan."),
        };
  }

  // ---- the calculation
  // [main] what an item adds to cash: settled money and ordinary scheduled receipts count; everything else and all restricted money is 0
  function delta(e) {
    if (e.restriction === "restricted") return 0;
    if (e.kind === "payment") return -e.cents;
    return e.state === "settled" || (e.instrument === "operating" && e.state === "scheduled") ? e.cents : 0;
  }
  const sort = (rows) => [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  // [main] rows: {id,label,date,order,delta}. A balance equal to the reserve is not a breach.
  function ladder(rows, opening = OPENING, reserve = RESERVE) {
    const s = sort(rows);
    if (new Set(s.map((x) => x.id)).size !== s.length) return { refused: "DUPLICATE_EVENT_ID" };
    if (s.some((x, i) => i && x.date === s[i - 1].date && x.order === s[i - 1].order)) return { refused: "AMBIGUOUS_INTRADAY_ORDER" };
    let bal = opening,
      min = opening,
      minAt = null,
      breach = opening < reserve ? { date: START, id: null, short: reserve - opening } : null;
    const steps = [];
    for (const x of s) {
      bal += x.delta;
      steps.push({ ...x, balance: bal, short: Math.max(0, reserve - bal) });
      if (bal < min) {
        min = bal;
        minAt = x;
      }
      if (!breach && bal < reserve) breach = { date: x.date, id: x.id, short: reserve - bal };
    }
    return {
      steps,
      closing: bal,
      min,
      minDate: minAt ? minAt.date : START,
      minId: minAt && minAt.id,
      breach,
      need: Math.max(0, reserve - min),
    };
  }
  // [main] gross receipts and gross payments of each calendar part must both match. The plan is compared, never added.
  const lastOf = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  function reconcile(events, months) {
    const need = [];
    for (let m = START.slice(0, 7); m + "-01" < END; m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7))
      need.push(m);
    if (months.length !== need.length || months.some((x, i) => x.month !== need[i]))
      return { refused: "MONTHLY_OVERLAP_COVERAGE", rows: [] };
    const rows = months.map((p) => {
      const own = events.filter((e) => e.date.slice(0, 7) === p.month).map(delta),
        rc = own.filter((d) => d > 0).reduce((a, b) => a + b, 0),
        pm = -own.filter((d) => d < 0).reduce((a, b) => a + b, 0),
        last = lastOf(p.month);
      return {
        month: p.month,
        from: p.month + "-01" < START ? START : p.month + "-01",
        to: last > LAST ? LAST : last,
        partial: last > LAST,
        receipts: rc,
        payments: pm,
        planReceipts: p.inReceipts,
        planPayments: p.inPayments,
        dReceipts: rc - p.inReceipts,
        dPayments: pm - p.inPayments,
        outsideReceipts: p.receipts - p.inReceipts,
        outsidePayments: p.payments - p.inPayments,
      };
    });
    return { rows, ...(rows.some((r) => r.dReceipts || r.dPayments) ? { refused: "MONTHLY_OVERLAP_MISMATCH" } : {}) };
  }
  const PINS = [
    ["projectId", "project"],
    ["entity", "company"],
    ["scenario", "scenario"],
    ["cutoff", "information date"],
    ["currency", "currency"],
    ["decimals", "number of decimals"],
  ];
  // Checks in this order: both chosen, models, same context, dates, monthly totals. A refusal returns no amount.
  function calculate(datedId, planId, runs = RUNS, opening = OPENING, reserve = RESERVE) {
    const a = runs[datedId],
      b = runs[planId];
    if (!a || !b) return { refused: "runs_missing", text: "Choose one 13-week schedule and one 24-month plan." };
    for (const [r, use] of [
      [a, "dated"],
      [b, "plan"],
    ]) {
      const q = qualify(r.model, use);
      if (q.refused) return { ...q, run: r.id };
    }
    const differ = PINS.filter(([k]) => a[k] !== b[k]).map(([k, label]) => ({ label, dated: a[k], plan: b[k] }));
    if (differ.length)
      return {
        refused: "SOURCE_CONTEXT_MISMATCH",
        differ,
        text: "The two runs do not describe the same thing: " + differ.map((d) => d.label).join(", ") + ".",
      };
    if (a.cutoff > START) return { refused: "LOOK_AHEAD_CUTOFF", text: "The information date is after the first day of the schedule." };
    if (a.events.some((e) => e.date < START || e.date >= END))
      return { refused: "EVENT_OUTSIDE_HORIZON", text: "A movement is outside the 13 weeks." };
    const base = ladder(
      a.events.map((e) => ({ ...e, delta: delta(e) })),
      opening,
      reserve,
    );
    if (base.refused)
      return {
        ...base,
        text:
          base.refused === "DUPLICATE_EVENT_ID" ? "The same movement is listed twice." : "Two movements on one day have no agreed order.",
      };
    const overlap = reconcile(a.events, b.months);
    if (overlap.refused)
      return {
        refused: overlap.refused,
        overlap,
        text: overlap.rows.length
          ? "The monthly plan and the dated schedule do not agree."
          : "The plan does not cover the same calendar months.",
      };
    const body = { dated: a, plan: b, opening, reserve, start: START, last: LAST, base, overlap: overlap.rows };
    return { ...base, opening, reserve, overlap, events: a.events, fingerprint: fp(body) };
  }
  // the mistake to prevent: the same cash flow added from both runs
  const doubleCounted = (c) => c.closing + c.overlap.rows.reduce((s, r) => s + r.receipts - r.payments, 0);
  // [demo] independent check, one line, no running balance: reserve + payroll - opening
  const byHand = () => ({ need: RESERVE + PAY.cents - OPENING, closing: OPENING - PAY.cents + REC.cents });
  const CALC = { id: "CALC-0118", dated: "RUN-2341", plan: "RUN-2340", preparedBy: "R. Lindqvist", savedOn: "2026-12-09" };
  // [demo] a saved calculation is out of date when a newer run of either kind exists. Its figures stay as they were.
  const current = (calc, latestDated, latestPlan) => calc.dated === latestDated && calc.plan === latestPlan;

  // ---- one hypothetical receipt, by date and place in the day
  // [demo] banking days: Monday to Friday, except 15 Feb 2027
  function bankDay(d) {
    if (!isDate(d)) return { error: "Choose a date." };
    if (d < START || d > LAST) return { error: "Choose a date from " + say(START) + " to " + say(LAST) + "." };
    const w = new Date(T(d)).getUTCDay();
    if (w === 0 || w === 6) return { error: say(d) + " is a " + weekday(d) + ". Money does not settle on that day." };
    return HOLIDAYS[d] ? { error: say(d) + " is " + HOLIDAYS[d] + ". Money does not settle on that day." } : { ok: true };
  }
  const ORDER = { before: 1, after: 3 }; // the day's own movement has order 2
  const sameDay = (c, date) => c.events.find((e) => e.date === date) || null;
  const withRows = (c, extra) => ladder([...c.events.map((e) => ({ ...e, delta: delta(e) })), ...extra], c.opening, c.reserve);
  // t: {date, place:'before'|'after'|'unknown', cents}
  function receipt(c, t) {
    const b = bankDay(t.date);
    if (b.error) return { refused: "date", text: b.error };
    if (!t.cents) return { ...withRows(c, []), added: 0 };
    const at = (place) =>
      withRows(c, [{ id: "TEST", label: "Test receipt", date: t.date, order: ORDER[place], delta: t.cents, test: true }]);
    const other = sameDay(c, t.date);
    if (!other) return { ...at("before"), added: t.cents };
    if (t.place !== "before" && t.place !== "after") {
      const x = at("before"),
        y = at("after"),
        lo = Math.min(x.need, y.need),
        hi = Math.max(x.need, y.need);
      return {
        refused: "AMBIGUOUS_INTRADAY_ORDER",
        low: lo,
        high: hi,
        text:
          "It is not known whether the money arrives before or after " +
          other.label.toLowerCase() +
          " on " +
          say(t.date) +
          ". " +
          (lo === hi
            ? "Either way USD " + fmt(lo) + " is needed."
            : "The amount needed lies between USD " + fmt(lo) + " and USD " + fmt(hi) + "."),
      };
    }
    return { ...at(t.place), added: t.cents };
  }

  // ---- hypothetical ways to fund the gap. None is offered, and none enters the base case.
  const TERMS = {
    grant: { cents: 6000000, date: "2027-04-30", restricted: false },
    credit: {
      limit: 4000000,
      feePpm: 15000,
      ratePpm: 120000,
      arrive: "2027-02-10",
      place: "before",
      repay: "2027-04-30",
      repayPlace: "after",
    },
    equity: { pre: 150000000, shares: 1000000, cost: 150000, arrive: "2027-02-10", place: "before" },
  };
  // Money whose currency, date or company is not settled is not calculated at all
  const UNRESOLVED = [
    { id: "AWD-0014", label: "Conditional award of USD 55,000.00", currency: "USD", entity: ctx.entity, date: null },
    { id: "NTC-0955", label: "European notice, EUR 40,000 to 80,000", currency: "EUR", entity: ctx.entity, date: null },
    {
      id: "EQ-PARENT",
      label: "Equity paid into Northwind Analytics Inc.",
      currency: "USD",
      entity: "Northwind Analytics Inc., parent",
      date: "2027-02-10",
    },
  ];
  const problems = (x) =>
    [x.currency !== ctx.currency && "currency", !x.date && "date", x.entity !== ctx.entity && "company"].filter(Boolean);
  // A grant. Restricted money adds 0 even when it arrives.
  function grant(c, t = TERMS.grant) {
    const b = bankDay(t.date);
    if (b.error) return { refused: "date", text: b.error };
    const l = withRows(c, [
      {
        id: "GRANT",
        label: "Grant payment",
        date: t.date,
        order: ORDER[t.place || "after"],
        delta: t.restricted ? 0 : t.cents,
        test: true,
      },
    ]);
    return { ...l, amount: t.cents, covers: l.need === 0 };
  }
  const feeOf = (p, ppm) => Math.ceil((p * ppm) / 1e6); // [demo] percentage fee, rounded up to a cent
  const interestOf = (p, ppm, n) => Math.ceil((p * ppm * n) / 360e6); // [#1980] simple, actual days / 360, rounded up
  function creditRows(p, t) {
    return [
      { id: "DRAW", label: "Credit draw", date: t.arrive, order: ORDER[t.place], delta: p, test: true },
      { id: "FEE", label: "Draw fee", date: t.arrive, order: ORDER[t.place] + 0.5, delta: -feeOf(p, t.feePpm), test: true },
      {
        id: "INTEREST",
        label: "Interest",
        date: t.repay,
        order: ORDER[t.repayPlace],
        delta: -interestOf(p, t.ratePpm, days(t.arrive, t.repay)),
        test: true,
      },
      { id: "REPAY", label: "Repayment", date: t.repay, order: ORDER[t.repayPlace] + 0.5, delta: -p, test: true },
    ].filter((x) => x.delta);
  }
  const creditAt = (c, p, t) => {
    const fee = feeOf(p, t.feePpm),
      interest = interestOf(p, t.ratePpm, days(t.arrive, t.repay)),
      l = withRows(c, p ? creditRows(p, t) : []);
    const before = l.steps.filter((x) => x.date < t.repay || (x.date === t.repay && x.order < ORDER[t.repayPlace])); // while the loan is outstanding
    return {
      principal: p,
      fee,
      net: p - fee,
      interest,
      cost: fee + interest,
      ladder: l,
      left: Math.max(0, c.reserve - Math.min(c.opening, ...before.map((x) => x.balance))),
    };
  };
  // [#1980] least draw that keeps the reserve while the loan is outstanding, after its own fee
  function credit(c, t = TERMS.credit) {
    for (const [k, d] of [
      ["arrive", t.arrive],
      ["repay", t.repay],
    ]) {
      const b = bankDay(d);
      if (b.error) return { refused: "date", field: k, text: b.error };
    }
    if (t.repay <= t.arrive) return { refused: "date", field: "repay", text: "Repayment must be after the day the money arrives." };
    if (!(t.feePpm >= 0 && t.feePpm <= 100000 && t.ratePpm >= 0 && t.ratePpm <= 300000 && t.limit >= 0))
      return { refused: "terms", text: "Use a fee from 0% to 10%, interest from 0% to 30% and a limit of 0 or more." };
    if (!c.need) return { needed: 0, issues: [], covers: true, ladder: withRows(c, []) };
    const b = c.breach,
      late =
        c.steps.some((x) => x.short > 0 && (x.date < t.arrive || (x.date === t.arrive && x.order < ORDER[t.place]))) ||
        c.opening < c.reserve;
    if (late)
      return {
        needed: null,
        issues: ["too_late"],
        covers: false,
        need: c.need,
        text: "The money arrives after the reserve is broken on " + say(b.date) + ". No amount repairs that.",
      };
    let p = Math.max(0, Math.floor((c.need * 1e6) / (1e6 - t.feePpm)) - 2);
    while (p - feeOf(p, t.feePpm) < c.need) p++;
    const full = creditAt(c, p, t),
      less = creditAt(c, p - 1, t),
      over = Math.max(0, p - t.limit),
      issues = [];
    if (over) issues.push("over_limit");
    if (full.ladder.need > 0) issues.push("repayment_reopens");
    return {
      needed: p,
      ...full,
      oneCentLess: less.left,
      over,
      atLimit: over ? creditAt(c, t.limit, t) : null,
      issues,
      covers: !issues.length,
    };
  }
  // Whole new shares at pre-money / existing shares. The raise covers the need and the closing costs.
  function equity(c, t = TERMS.equity) {
    const b = bankDay(t.arrive);
    if (b.error) return { refused: "date", text: b.error };
    if (!(t.pre > 0) || t.pre % t.shares) return { refused: "terms", text: "The price per share must be a whole number of cents." }; // [main] whole shares only
    const price = t.pre / t.shares,
      at = (n) => {
        const raise = n * price,
          l = withRows(
            c,
            n
              ? [
                  { id: "EQUITY", label: "Equity paid in", date: t.arrive, order: ORDER[t.place], delta: raise, test: true },
                  { id: "COST", label: "Closing costs", date: t.arrive, order: ORDER[t.place] + 0.5, delta: -t.cost, test: true },
                ].filter((x) => x.delta)
              : [],
          );
        return {
          newShares: n,
          raise,
          net: raise - t.cost,
          post: t.pre + raise,
          total: t.shares + n,
          dilution: pct(n, t.shares + n),
          ladder: l,
          left: l.need,
        };
      };
    if (!c.need) return { ...at(0), covers: true, price };
    const n = Math.ceil((c.need + t.cost) / price),
      x = at(n);
    return { ...x, price, covers: x.left === 0, oneShareLess: at(n - 1).left };
  }
  return {
    ORDER,
    withRows,
    fmt,
    toCents,
    pct,
    fp,
    say,
    weekday,
    days,
    START,
    LAST,
    END,
    OPENING,
    RESERVE,
    PROJECT: ctx,
    RUNS,
    EXCLUDED,
    ALSO,
    MODELS,
    qualify,
    delta,
    ladder,
    reconcile,
    calculate,
    doubleCounted,
    byHand,
    CALC,
    current,
    bankDay,
    sameDay,
    receipt,
    TERMS,
    UNRESOLVED,
    problems,
    grant,
    creditAt,
    credit,
    equity,
  };
})();

const F = R.fmt,
  U = (c) => "USD " + F(c),
  D3 = (d) => R.weekday(d).slice(0, 3) + " " + R.say(d),
  DL = (d) => R.weekday(d) + " " + R.say(d),
  lc = (t) => (/^[A-Z]{2}/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1)),
  once = (f) => (e) => {
    if (!(e && e.detail > 1)) f();
  },
  KV = (a) => a.map(([k, v]) => ({ k, v }));
const and_ = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  mon = (m) => MONL[+m.slice(5, 7) - 1];
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  FGC = "var(--tx)",
  MUC = "var(--mu)";
const PPL = { AO: "A. Okafor", RL: "R. Lindqvist", MH: "M. Haddad", JP: "J. Park" },
  CAN = {
    AO: "You can test everything here and keep a comparison.",
    RL: "You can test everything here and prepare a new calculation. A. Okafor keeps comparisons.",
    MH: "You can read, check and test everything here. You keep and prepare nothing.",
    JP: "",
  };
const CALCS = { "CALC-0118": ["RUN-2341", "RUN-2340"], "CALC-0119": ["RUN-2344", "RUN-2345"] },
  CQ = (id) => (CALCS[id] ? R.calculate(...CALCS[id]) : null);
const LATE = (nw) => [nw > 0 ? "RUN-2344" : "RUN-2341", nw > 1 ? "RUN-2345" : "RUN-2340"];
const isCur = (id, nw) => !!CALCS[id] && R.current({ dated: CALCS[id][0], plan: CALCS[id][1] }, ...LATE(nw));
const PAYOF = (c) => c.events.find((e) => e.kind === "payment"),
  RECOF = (c) => c.events.find((e) => e.kind === "receipt");
const B0 = CQ("CALC-0118"),
  PD = PAYOF(B0).date;
const nextBank = (d, n) => {
  let x = d;
  for (let i = 0; i < 10; i++) {
    x = new Date(Date.parse(x + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    if (x < R.START || x > R.LAST) return "";
    if (R.bankDay(x).ok) return x;
  }
  return "";
};
const BEF = nextBank(PD, -1),
  AFT = nextBank(PD, 1);
const pc = (t, max) => {
  const x = String(t).trim().replace(/\s*%$/, "");
  if (!x) return { error: "Enter a percentage from 0 to " + max + "." };
  const q = /^(\d{1,3})(?:\.(\d*))?$/.exec(x);
  if (!q) return { error: "Enter a percentage from 0 to " + max + ", such as " + (max === 10 ? "1.5" : "12") + "." };
  if ((q[2] || "").length > 2) return { error: "Use at most two decimals." };
  const v = Number(q[1]) * 10000 + Number((q[2] || "").padEnd(2, "0")) * 100;
  return v > max * 10000 ? { error: "Enter a percentage from 0 to " + max + "." } : { ppm: v };
};
const pp = (v) => String(v / 10000) + "%";
// values as compared, stored and calculated; the typed text is never compared
const NORM = (s, c) => {
  const e = {},
    T = R.TERMS,
    a = R.toCents(s.ra),
    l = R.toCents(s.cl),
    f = pc(s.cf, 10),
    i = pc(s.ci, 30),
    pl = (d, p, z) => (R.sameDay(c, d) ? p : z);
  if (a.error) e.ra = a.error;
  if (l.error) e.cl = l.error.replace(" A payment cannot be entered here.", "");
  if (f.error) e.cf = f.error;
  if (i.error) e.ci = i.error;
  [
    ["rd", s.rd],
    ["gd", s.gd],
    ["ca", s.ca],
    ["cr", s.cr],
    ["ea", s.ea],
  ].forEach(([k, d]) => {
    const b = R.bankDay(d);
    if (b.error) e[k] = b.error;
  });
  if (!e.ca && !e.cr && s.cr <= s.ca) e.cr = "Choose a day after the money arrives, " + R.say(s.ca) + ".";
  return {
    e,
    receipt: e.ra || e.rd ? null : { cents: a.cents, date: s.rd, place: pl(s.rd, s.rp, "") },
    grant: e.gd ? null : { cents: T.grant.cents, date: s.gd, restricted: !!s.gr, place: pl(s.gd, s.gp, "before") },
    credit:
      e.cl || e.cf || e.ci || e.ca || e.cr
        ? null
        : {
            limit: l.cents,
            feePpm: f.ppm,
            ratePpm: i.ppm,
            arrive: s.ca,
            place: pl(s.ca, s.cap, "before"),
            repay: s.cr,
            repayPlace: pl(s.cr, s.crp, "after"),
          },
    equity: e.ea ? null : { pre: s.ev, shares: T.equity.shares, cost: T.equity.cost, arrive: s.ea, place: pl(s.ea, s.eap, "before") },
  };
};
const wh = (c, d, p) => {
  const o = R.sameDay(c, d);
  return !o || !p ? "" : p === "unknown" ? ", order not known" : ", " + p + " " + lc(o.label);
};
// The need, the breach and the result of any test: one receipt or one of the three cases. An order that is not known is worked out both ways.
// Text, table, chart, headline, buttons and the kept copy all read this.
const RES = (c, kind, t) => {
  if (!t) return null;
  const ts = ["place", "repayPlace"].reduce(
    (a, k) => a.flatMap((q) => (q[k] === "unknown" ? ["before", "after"].map((v) => Object.assign({}, q, { [k]: v })) : [q])),
    [t],
  );
  const all = ts.map((q) => {
    const r = R[kind](c, q);
    if (r.refused) return { t: q, bad: r.text };
    const none = kind === "credit" && r.needed === null,
      at = r.over > 0 ? r.atLimit : r,
      L = none ? c : at.ladder || at;
    return {
      t: q,
      r,
      at,
      none,
      need: L.need,
      min: L.min,
      minDate: L.minDate,
      closing: none ? null : L.closing,
      steps: L.steps,
      covers: kind === "receipt" ? !L.need : r.covers,
    };
  });
  const bad = all.find((x) => x.bad),
    f = (k) => all.map((x) => x[k]),
    lo = Math.min(...f("need")),
    hi = Math.max(...f("need"));
  return bad
    ? { bad: bad.bad }
    : {
        all,
        one: all.length === 1 ? all[0] : null,
        lo,
        hi,
        minLo: Math.min(...f("min")),
        minHi: Math.max(...f("min")),
        closing: all[0].closing,
        col: !hi ? BLU : lo < c.need ? AMB : RED,
        open: [
          ["place", t.arrive || t.date],
          ["repayPlace", t.repay],
        ]
          .filter(([k]) => t[k] === "unknown")
          .map((q) => R.say(q[1]))
          .filter((d, i, a) => a.indexOf(d) === i),
      };
};
const SPAN = (a, b) => (a === b ? F(a) : "Between " + F(a) + " and " + F(b));
// one receipt, in words
const RV = (c, t) => {
  const x = RES(c, "receipt", t);
  if (!x) return null;
  const pay = PAYOF(c),
    { lo, hi, one } = x,
    w = U(t.cents) + " on " + D3(t.date) + wh(c, t.date, t.place),
    late = t.date > pay.date || (t.date === pay.date && t.place === "after");
  return Object.assign(x, {
    w,
    T: lo !== hi ? "Between " + U(lo) + " and " + U(hi) + " is still needed" : hi ? U(hi) + " is still needed" : "Nothing more is needed",
    P: !t.cents
      ? "No test money is entered, so this is the calculation above."
      : !one
        ? R.receipt(c, t).text + (lo === hi ? "" : " Say which comes first to get one amount.")
        : late
          ? w +
            " comes after payroll on " +
            D3(pay.date) +
            ". The reserve is already broken by then, so none of the money counts toward the amount needed."
          : hi
            ? w + " is in time but leaves the balance " + U(hi) + " below the reserve on " + D3(one.minDate) + "."
            : w + " is in time. The lowest balance is " + U(one.min) + ", and a balance equal to the reserve is enough.",
  });
};
// one case in one order, in words: result, colour, the rows named in RN, and a note
const CW = {
  grant: (c, x, t) => [
    t.restricted
      ? "Adds nothing, because it is restricted"
      : x.covers
        ? "Would cover it, if it were awarded and paid then"
        : "Too late, the gap stays",
    x.covers ? BLU : AMB,
    [
      "APP-0021, a request. Nobody has decided on it.",
      F(t.cents),
      "None counted. The match of 12,000.00 is not included.",
      D3(t.date) + wh(c, t.date, t.place),
      F(x.need),
      F(x.min) + " on " + R.say(x.minDate),
      "No",
      F(x.closing),
      "None",
    ],
    t.restricted
      ? "Restricted money may be spent only on what the grant allows. It adds 0 to the balance whenever it arrives."
      : "Even if the full amount came at once and could be spent freely.",
  ],
  credit: (c, x, t) => {
    const r = x.r,
      L = x.at,
      n = R.days(t.arrive, t.repay),
      arr = D3(t.arrive) + wh(c, t.arrive, t.place),
      low = F(x.min) + " on " + R.say(x.minDate);
    if (x.none)
      return [
        "Too late, no amount works",
        RED,
        [
          "Made-up terms. There is no lender.",
          "No amount works",
          "Not calculated",
          (t.place === "unknown" ? "" : "Not before payroll: ") + arr,
          F(x.need),
          low,
          "Not calculated",
          "Not calculated",
          "None",
        ],
        r.text,
      ];
    const ov = r.over > 0,
      re = r.issues.includes("repayment_reopens"),
      lm = ov ? " at the limit" : "";
    return [
      ov
        ? "Not possible: over the debt limit by " + F(r.over) + (re ? ", and paying back opens the gap again" : "")
        : re
          ? "Not possible: paying back on " + R.say(t.repay) + " opens the gap again"
          : "Covers it, in theory",
      ov || re ? RED : BLU,
      [
        "Made-up terms. There is no lender.",
        ov ? F(r.needed) + " needed, limit " + F(L.principal) : F(L.principal),
        "Fee " +
          pp(t.feePpm) +
          (ov ? " at the limit: " : ": ") +
          F(L.fee) +
          ". Interest " +
          pp(t.ratePpm) +
          " for " +
          n +
          (n === 1 ? " day: " : " days: ") +
          F(L.interest) +
          ".",
        arr,
        F(x.need) + lm,
        low,
        F(L.principal) + " on " + D3(t.repay) + wh(c, t.repay, t.repayPlace),
        F(x.closing),
        "None",
      ],
      "Needed before payroll: a draw of " +
        F(r.needed) +
        ". The fee of " +
        F(r.fee) +
        " leaves " +
        F(r.net) +
        ". One cent less leaves " +
        F(r.oneCentLess) +
        " missing." +
        (ov ? " Without a limit, interest is " + F(r.interest) + " and the closing balance is " + F(r.ladder.closing) + "." : ""),
    ];
  },
  equity: (c, x, t) => {
    const r = x.r;
    return [
      x.covers ? "Covers it, in theory" : "Too late, and the shares are given up anyway",
      x.covers ? BLU : AMB,
      [
        "Made-up terms. There is no investor.",
        F(r.raise) + ", " + r.newShares.toLocaleString("en-US") + " new shares",
        "Closing costs " + F(t.cost),
        D3(t.arrive) + wh(c, t.arrive, t.place),
        F(x.need),
        F(x.min) + " on " + R.say(x.minDate),
        "No",
        F(x.closing),
        r.dilution,
      ],
      "One share costs " +
        F(r.price) +
        ". New holders own " +
        r.newShares.toLocaleString("en-US") +
        " of " +
        r.total.toLocaleString("en-US") +
        " shares, whole shares only. The company is then valued at " +
        F(r.post) +
        "." +
        (x.covers ? " One share less leaves " + F(r.oneShareLess) + " missing." : ""),
    ];
  },
};
const uniq = (a) => a.filter((v, i) => a.indexOf(v) === i);
// an order that is not known: its name, and one value for each order when they differ, such as 'Before payroll: 0.00; after payroll: 45,000.00'
const ONM = (c, t, k, v) =>
  (k === "place" ? "" : "paid back ") + v + " " + lc((R.sameDay(c, k === "place" ? t.arrive || t.date : t.repay) || { label: "" }).label);
const OR = (c, t, all, vs) => {
  const u = uniq(vs),
    ks = ["place", "repayPlace"].filter((k) => t[k] === "unknown");
  if (u.length < 2) return u[0];
  const nm = (g) => {
    for (const k of ks) for (const v of ["before", "after"]) if (all.every((x) => (x.t[k] === v) === g.includes(x))) return ONM(c, t, k, v);
    return g.map((x) => ks.map((k) => ONM(c, t, k, x.t[k])).join(" and ")).join(", or ");
  };
  return u
    .map((v) => nm(all.filter((x, i) => vs[i] === v)) + ": " + lc(v).replace(/\.$/, ""))
    .join("; ")
    .replace(/^./, (q) => q.toUpperCase());
};
// a credit draw that fails in every order, for reasons that differ by order: every reason is named
const WHY = (c, t, all) => {
  const on = all.filter((x) => !x.none),
    re = on.filter((x) => x.r.issues.includes("repayment_reopens")),
    ov = on.length ? on[0].r.over : 0,
    q = [];
  if (ov > 0) q.push("over the debt limit by " + F(ov));
  if (re.length)
    q.push(
      "paying back " +
        (re.length < on.length ? re[0].t.repayPlace + " " + lc(R.sameDay(c, t.repay).label) + " " : "") +
        "on " +
        R.say(t.repay) +
        " opens the gap again",
    );
  if (on.length < all.length) q.push("too late if the money comes after " + lc(R.sameDay(c, t.arrive).label) + " on " + R.say(t.arrive));
  return "Not possible: " + and_(q);
};
// one case, in words; used by the boxes, the headline and the kept copy
const CV = (kind, c, t) => {
  const title = { grant: "Delayed grant", credit: "Credit draw", equity: "Equity" }[kind],
    x = RES(c, kind, t);
  if (!x || x.bad)
    return {
      kind,
      title,
      bad: true,
      res: "Not calculated. " + (x ? x.bad : "Some terms have to be corrected."),
      col: AMB,
      rows: [],
      note: "",
    };
  const vs = x.all.map((q) => CW[kind](c, q, t)),
    one = uniq(vs.map((v) => v[0])).length === 1,
    covers = x.all.every((q) => q.covers),
    open = !covers && x.all.some((q) => q.covers),
    day = and_(x.open);
  return {
    kind,
    title,
    x,
    covers,
    open,
    res: one ? vs[0][0] : open ? "Depends on the order on " + day : WHY(c, t, x.all),
    col: one ? vs[0][1] : open ? AMB : RED,
    rows: KV(
      RN.map((k, i) => [
        k,
        OR(
          c,
          t,
          x.all,
          vs.map((v) => v[2][i]),
        ),
      ]),
    ),
    note:
      uniq(vs.map((v) => v[3])).length === 1
        ? vs[0][3]
        : "The order on " + day + " is not known, so each order is shown. Choose it in the terms to see one result.",
  };
};
const RN = ["Based on", "Amount", "Costs", "Arrives", "Still needed", "Lowest balance", "Paid back", "Closing balance", "Share given up"];
// the first earlier version with the same content
const EQ = (q, a) => a.find((z) => z.v < q.v && z.key === q.key);
const TN = {
    ra: "test amount",
    rd: "test date",
    gd: "grant date",
    cl: "debt limit",
    cf: "fee",
    ci: "interest",
    ca: "date the credit arrives",
    cr: "date it is paid back",
    ea: "date the equity arrives",
  },
  KEYS = (k) => ({ grant: ["gd"], credit: ["cl", "cf", "ci", "ca", "cr"], equity: ["ea"] })[k];
const KIN = ["grant", "credit", "equity"];
const VERD = (cs) => {
  const nm = (f) => cs.filter(f).map((x) => x.title.toLowerCase()),
    y = nm((x) => x.covers),
    b = nm((x) => x.bad),
    o = nm((x) => x.open),
    no = cs.length - y.length - b.length - o.length;
  return (
    (y.length
      ? "With these terms, " +
        and_(y) +
        " would cover it, in theory" +
        (no ? ". The " + (no === 1 ? "other does" : "others do") + " not" : "") +
        "."
      : b.length === cs.length
        ? "No case can be calculated yet."
        : o.length
          ? "No case is sure to cover it."
          : "None of the cases calculated here covers it.") +
    (o.length
      ? " " +
        and_(o).replace(/^./, (q) => q.toUpperCase()) +
        (o.length > 1 ? " depend" : " depends") +
        " on an order within the day that is not known."
      : "") +
    (b.length && b.length < cs.length ? " Not calculated: " + and_(b) + "." : "")
  );
};
const VAL = (id, c, n) => ({ calc: id, cf: c.fingerprint, receipt: n.receipt, grant: n.grant, credit: n.credit, equity: n.equity });
const SNAP = (id, c, n, who, when, v) => {
  const x = RV(c, n.receipt);
  return {
    v,
    id,
    who,
    when,
    key: R.fp(VAL(id, c, n)),
    sum: VERD(KIN.map((k) => CV(k, c, n[k]))),
    d: KV([
      [
        "Calculation",
        id + ", fingerprint " + c.fingerprint + ". " + U(c.need) + " needed, first day below the reserve " + R.say(c.breach.date) + ".",
      ],
      ["Test receipt", (n.receipt.cents ? x.w : "None") + ": " + lc(x.T) + ". Closing balance " + U(x.closing) + "."],
      ...KIN.map((k) => {
        const q = CV(k, c, n[k]);
        return [q.title, q.res + ". " + q.rows.map((r) => r.k + ": " + r.v.replace(/\.$/, "")).join(". ") + ". " + q.note];
      }),
    ]),
  };
};
// plan month-end balances, from the months of the plan
const PEND = (c, plan) => {
  let b = c.opening;
  return R.RUNS[plan].months.map((q) => {
    b += q.receipts - q.payments;
    return { m: q.month, b };
  });
};
const eom = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
const CHART = (c, steps, test, dotP, alt, tl) => {
  const far = [...c.events.map((e) => e.date), test ? tl : ""].sort().pop(),
    end = far > "2027-03-08" ? R.LAST : far > "2027-02-26" ? "2027-03-22" : "2027-03-08",
    W_ = R.days(R.START, end),
    X = (d) => (R.days(R.START, d) / W_) * 100,
    sets = [steps, test || []],
    all = [c.opening, c.reserve, 0, ...sets.flat().map((q) => q.balance)],
    lo0 = Math.min(...all),
    hi0 = Math.max(...all),
    sp = hi0 - lo0,
    lo = lo0 - sp * 0.16,
    hi = hi0 + sp * 0.14,
    Y = (v) => 100 - ((v - lo) / (hi - lo)) * 100;
  const line = (st) => {
    let b = c.opening,
      q = ["0," + Y(b).toFixed(2)];
    st.filter((z) => z.date <= end).forEach((z) => {
      q.push(X(z.date).toFixed(2) + "," + Y(b).toFixed(2));
      b = z.balance;
      q.push(X(z.date).toFixed(2) + "," + Y(b).toFixed(2));
    });
    q.push("100," + Y(b).toFixed(2));
    return q.join(" ");
  };
  const S_ = test || steps,
    mn = S_.reduce((a, z) => (z.balance < a.balance ? z : a), { balance: c.opening, date: R.START }),
    last = S_.length ? S_[S_.length - 1].balance : c.opening,
    P2 = (t, x, y, up, col, al) => ({
      t,
      l: x.toFixed(1) + "%",
      x: al || "0",
      y: "calc(" + y.toFixed(1) + "% " + (up ? "- 19px" : "+ 3px") + ")",
      c: col,
    });
  const labs = [
    P2("Reserve " + F(c.reserve).replace(".00", ""), 99, Y(c.reserve), false, AMB, "-100%"),
    P2(F(last).replace(".00", ""), 99, Y(last), true, test ? BLU : FGC, "-100%"),
  ];
  if (mn.date !== R.START) labs.push(P2(F(mn.balance).replace(".00", ""), X(mn.date) + 1, Y(mn.balance), false, test ? BLU : FGC));
  if (!test) labs.push(P2(F(c.opening).replace(".00", ""), 1.5, Y(c.opening), true, FGC));
  const tk = [R.START, ...new Set([...c.events.map((e) => e.date), ...(test && tl ? [tl] : [])]), end].sort(),
    keep = [];
  const must = (d) => d === end || d === PAYOF(c).date;
  tk.forEach((d) => {
    if (keep.some((q) => q === d)) return;
    if (must(d) || ![...keep, PAYOF(c).date, end].some((q) => q !== d && Math.abs(X(q) - X(d)) < 22)) keep.push(d);
  });
  return {
    a: line(steps),
    b: test ? line(test) : "",
    res: Y(c.reserve).toFixed(2),
    zero: Y(0).toFixed(2),
    labs,
    ticks: keep.map((d) => ({
      t: R.say(d).slice(0, -5),
      l: X(d).toFixed(1) + "%",
      x: d === R.START ? "0" : d === end ? "-100%" : "-50%",
      c: MUC,
    })),
    alt,
    dotY: !!dotP,
    dx: dotP ? X(dotP.d).toFixed(1) + "%" : "0",
    dy: dotP ? Y(dotP.b).toFixed(1) + "%" : "0",
  };
};
const AG = (c, b) =>
  b < c.reserve ? "Breach: " + F(c.reserve - b) + " short" : b === c.reserve ? "At the reserve" : F(b - c.reserve) + " above";
const STEPS = (c, st) => [
  { a: D3(R.START), b: "Opening", c: "None", d: F(c.opening), e: AG(c, c.opening), col: FGC },
  ...st.map((z) => ({
    a: D3(z.date),
    b: z.label,
    c: (z.delta > 0 ? "+" : "") + F(z.delta),
    d: F(z.balance),
    e: AG(c, z.balance),
    col: z.balance < c.reserve ? RED : FGC,
  })),
  {
    a: D3(R.LAST),
    b: "Close",
    c: "None",
    d: F(st.length ? st[st.length - 1].balance : c.opening),
    e: AG(c, st.length ? st[st.length - 1].balance : c.opening),
    col: FGC,
  },
];
const WRONG = {
  may: ["All of May", (ms) => ms.map((q) => (q.month === "2027-05" ? { ...q, inReceipts: q.receipts, inPayments: q.payments } : q))],
  cent: [
    "One cent in and out",
    (ms) => ms.map((q) => (q.month === "2027-02" ? { ...q, inReceipts: q.inReceipts + 1, inPayments: q.inPayments + 1 } : q)),
  ],
  nomay: ["No May", (ms) => ms.filter((q) => q.month !== "2027-05")],
};
const DIF = (rows) =>
  rows
    .filter((r) => r.dReceipts || r.dPayments)
    .map(
      (r) =>
        mon(r.month) +
        ": " +
        [
          ["money in", r.dReceipts],
          ["money out", r.dPayments],
        ]
          .filter((q) => q[1])
          .map((q) => q[0] + " is " + F(Math.abs(q[1])) + (q[1] < 0 ? " lower" : " higher") + " in the 13 weeks than in the plan")
          .join(", and ") +
        ".",
    )
    .join(" ");
const RNAME = {
  "RUN-2341": "13-week schedule",
  "RUN-2340": "24-month plan",
  "RUN-2342": "plan of PRJ-032",
  "RUN-2343": "project finance case",
  "RUN-2344": "newer 13-week schedule",
  "RUN-2345": "newer 24-month plan",
};
const TER = () => ({
  gd: R.TERMS.grant.date,
  gp: "unknown",
  gr: false,
  cl: F(R.TERMS.credit.limit),
  cf: "1.5",
  ci: "12",
  ca: R.TERMS.credit.arrive,
  cap: "unknown",
  cr: R.TERMS.credit.repay,
  crp: "unknown",
  ev: R.TERMS.equity.pre,
  ea: R.TERMS.equity.arrive,
  eap: "unknown",
});
const TST = () => Object.assign({ ra: F(B0.need), rd: BEF, rp: "unknown" }, TER());
const DEFK = () => SNAP("CALC-0118", B0, NORM(TST(), B0), "AO", "15 Dec 2026 (demo date)", 1);
const D0C = R.credit(B0),
  TB = {
    next: {
      h: "The comparison is kept on this page",
      b: "Open the kept comparison",
      p:
        "A. Okafor kept the three cases as SIM-0044 version 1, on this page only. " +
        VERD(KIN.map((k) => CV(k, B0, NORM(TST(), B0)[k]))) +
        " The calculation still shows " +
        U(B0.need) +
        " needed before payroll on " +
        R.say(PD) +
        ". Where the money comes from is decided outside GeFi.",
    },
    emp: {
      h: "No runs are chosen",
      b: "Choose the runs",
      p: "The amount needed is not known. That is not the same as zero. Choose one 13-week schedule and one 24-month plan of the same project.",
    },
    den: {
      h: "Nothing to show",
      b: "See it as J. Park (demo)",
      p: "J. Park, read-only, cannot open this page. No amount, date or run is shown, not even whether there is one. Ask A. Okafor, who owns the project. This access rule is proposed.",
    },
    stale: {
      h: "A newer 13-week schedule exists",
      b: "See what is out of date",
      p:
        "RUN-2344 is a newer 13-week schedule (simulated): customers pay on " +
        R.say(R.RUNS["RUN-2344"].events[1].date) +
        " instead of " +
        R.say(RECOF(B0).date) +
        ". CALC-0118 keeps its figures and is marked out of date. The 24-month plan does not have the change yet, so the two runs do not match and no new calculation can be prepared until it does. The example opens as R. Lindqvist, who prepares calculations.",
    },
    rec: {
      h: "The credit case is over the debt limit",
      b: "Test another limit",
      p:
        "The credit case needs a draw of " +
        U(D0C.needed) +
        " and the debt limit is " +
        U(R.TERMS.credit.limit) +
        ". It is " +
        U(D0C.over) +
        " over, and " +
        U(D0C.atLimit.left) +
        " stays uncovered. The amount needed does not change. Test another limit, or treat credit as not possible.",
    },
  };

const START = () =>
  Object.assign(
    {
      who: "AO",
      view: "CALC-0118",
      calcs: ["CALC-0118"],
      nw: 0,
      pd: "RUN-2341",
      pp: "RUN-2340",
      mk: "",
      day: false,
      nt: false,
      ed: "",
      kept: [],
      ok_: "",
      or: "",
      st: "",
      mg: {},
      log: [],
    },
    TST(),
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
    const jp = s.who === "JP",
      id = s.view,
      c = CQ(id) || B0,
      has = !!CQ(id),
      cur = isCur(id, s.nw),
      lt = LATE(s.nw),
      pay = PAYOF(c),
      rec = RECOF(c),
      n = NORM(s, c),
      e_ = n.e,
      mg = s.mg || {};
    const hid = jp || s.tab === "denied" || s.tab === "loading",
      err = has ? e_ : {},
      gap = R.days(pay.date, rec.date),
      old = has && !cur;
    const WHEN = s.nw ? "Later step (simulated)" : "15 Dec 2026 (demo date)";
    const tell = (at, t, o, to) => {
      set(Object.assign({ mg: { at, t, to: to || "" } }, o || {}));
      foc("m" + at + "1568");
    };
    const rec_ = (at, t, logT, o) => {
      act(logT, Object.assign({ mg: { at, t, to: "" } }, o));
      foc("m" + at + "1568");
    };
    const ed = (f, o) => (v) => set(Object.assign({ [f]: v && v.target ? v.target.value : v, mg: {}, st: "" }, o || {}));
    const rv = RV(c, n.receipt),
      rs = rv && rv.one;
    const row_ = (a, t) => {
      const x = RES(c, "receipt", t);
      return x
        ? { a, b: SPAN(x.lo, x.hi), c: SPAN(x.minLo, x.minHi), e: F(x.closing), col: x.col }
        : { a, b: "Not calculated", c: "Not calculated", e: "Not calculated", col: AMB };
    };
    const cents = e_.ra ? null : R.toCents(s.ra).cents,
      tA = cents === null ? null : { cents, date: BEF, place: "" },
      tB = cents === null ? null : { cents, date: AFT, place: "" },
      rA = RES(c, "receipt", tA),
      rB = RES(c, "receipt", tB);
    const go1 = (d, t) => ({ rd: d, rp: "unknown", st: t || "", mg: {} });
    const step = (k) => () => {
      if (R.bankDay(s.rd).error && !/^\d{4}-\d\d-\d\d$/.test(s.rd)) {
        set({ st: "Choose a date first.", mg: {} });
        return;
      }
      const late = s.rd > R.LAST && k < 0,
        early = s.rd < R.START && k > 0,
        d = late ? nextBank(R.END, -1) : early ? nextBank("2027-01-31", 1) : s.rd > R.LAST || s.rd < R.START ? "" : nextBank(s.rd, k);
      if (!d) {
        set({
          st:
            "There is no " +
            (k < 0 ? "earlier" : "later") +
            " banking day in the 13 weeks, " +
            R.say(R.START) +
            " to " +
            R.say(R.LAST) +
            ".",
          mg: {},
        });
        return;
      }
      const g_ = Math.abs(R.days(s.rd, d));
      set(
        go1(
          d,
          late || early
            ? "Moved to the " + (late ? "last" : "first") + " banking day of the 13 weeks, " + DL(d) + "."
            : "Moved to " + DL(d) + "." + (g_ > 1 ? " Days on which money does not settle were skipped." : ""),
        ),
      );
    };
    const cs = KIN.map((k) => CV(k, c, n[k])),
      lim = Math.max(0, ...(cs[1].x ? cs[1].x.all : []).filter((q) => q.r.over > 0).map((q) => q.r.needed)),
      anyBad = Object.keys(e_).length > 0;
    const CB = cs.map((x) =>
      x.bad && KEYS(x.kind).some((k) => e_[k])
        ? Object.assign({}, x, {
            res:
              "Not calculated. To correct below: " +
              and_(
                KEYS(x.kind)
                  .filter((k) => e_[k])
                  .map((k) => TN[k]),
              ) +
              ".",
          })
        : x,
    );
    const key = has && !anyBad ? R.fp(VAL(id, c, n)) : "",
      top = s.kept[s.kept.length - 1];
    const kst = (q, i) =>
      !isCur(q.id, s.nw)
        ? q.id + " is out of date"
        : i < s.kept.length - 1
          ? "Replaced by version " + (q.v + 1)
          : q.id !== id
            ? "Kept for " + q.id
            : q.key === key
              ? "Same as the tests shown"
              : "Differs from the tests shown";
    const plan = R.RUNS[CALCS[id] ? CALCS[id][1] : "RUN-2340"],
      ends = PEND(c, plan.id),
      fE = ends[0],
      planLow = ends.slice(0, 3).some((q) => q.b < c.reserve);
    const LBL = (d) => "Is it before or after " + (R.sameDay(c, d) ? lc(R.sameDay(c, d).label) : "") + " that day?";
    // the check of the monthly plan, as chosen or with a deliberate mistake
    const mk = WRONG[s.mk],
      tq = mk
        ? R.calculate(
            CALCS[id] ? CALCS[id][0] : "RUN-2341",
            "X",
            Object.assign({}, R.RUNS, { X: Object.assign({}, plan, { id: "X", months: mk[1](plan.months) }) }),
          )
        : c,
      ov = tq.refused ? (tq.overlap || { rows: [] }).rows : tq.overlap.rows;
    // the pair of runs chosen below; one function gives text, reason and the only possible action
    const known = Object.keys(CALCS).find((k) => s.calcs.includes(k) && CALCS[k][0] === s.pd && CALCS[k][1] === s.pp),
      fut = Object.keys(CALCS).find((k) => CALCS[k][0] === s.pd && CALCS[k][1] === s.pp),
      pq = R.calculate(s.pd, s.pp);
    const wait =
      s.pd === "RUN-2344" && s.pp === "RUN-2340"
        ? s.nw < 2
          ? " A 24-month plan with the same change has to exist first."
          : " Choose RUN-2345, which has the same change."
        : s.pd === "RUN-2341" && s.pp === "RUN-2345"
          ? " Choose RUN-2344, which has the same change."
          : "";
    const PR =
      !s.pd || !s.pp
        ? { t: pq.text, c: FGC }
        : pq.refused
          ? {
              t: "Refused: " + s.pd + " with " + s.pp + ". " + pq.text + " No amount is given.",
              c: RED,
              d: pq.differ
                ? pq.differ.map((q) => s.pd + " is for " + q.dated + " and " + s.pp + " is for " + q.plan + ".").join(" ") +
                  " PRJ-032 is Coastal Flood Study, Phase 2 (demo): a similar name, but another project."
                : pq.issue
                  ? "It waits for the " + lc(R.MODELS[R.RUNS[s.pp].model].name) + " work, #" + pq.issue + ". Choose a 24-month plan."
                  : pq.overlap
                    ? DIF(pq.overlap.rows) +
                      (pq.overlap.rows.reduce((a, r) => a + r.dReceipts - r.dPayments, 0) === 0
                        ? " The total over the 13 weeks is the same, and it is still refused."
                        : "") +
                      wait
                    : "",
            }
          : known
            ? {
                t:
                  "These two runs agree. They give " +
                  known +
                  (known === id ? ", shown above." : ".") +
                  (isCur(known, s.nw) ? "" : " It is out of date, because a newer run exists."),
                c: FGC,
                b: known === id ? "" : "Show " + known,
                go: () => {
                  set({ view: known, mg: {} });
                  foc("hd1568");
                },
              }
            : {
                t:
                  "These two runs agree: " +
                  U(pq.need) +
                  " is needed before payroll on " +
                  R.say(PAYOF(pq).date) +
                  ", and the closing balance is " +
                  U(pq.closing) +
                  ". No calculation uses them yet.",
                c: FGC,
                b: "Prepare " + fut,
                go: () => {
                  if (s.who !== "RL") {
                    tell("run", "Only R. Lindqvist, who prepares the calculations, can prepare " + fut + ". Nothing changed.", null, "RL");
                    return;
                  }
                  rec_(
                    "run",
                    fut + " is prepared on this page and shown above. " + id_(s.view) + "Nothing is stored in GeFi.",
                    WHEN + ", R. Lindqvist: prepared " + fut + " from " + s.pd + " and " + s.pp + ", because a newer schedule exists.",
                    { calcs: [...s.calcs, fut], view: fut },
                  );
                },
              };
    const id_ = (v) => (v ? v + " keeps its figures. " : "");
    const RUNV = (rid) => {
      const q = R.RUNS[rid];
      return q.kind === "dated"
        ? {
            d: KV(
              q.events.map((x) => [
                D3(x.date),
                x.label + ", " + F(x.cents) + (x.kind === "payment" ? " out" : " in") + ", " + x.id + ", place " + x.order + " that day",
              ]),
            ),
            n: "Of two movements on one day, the one with the lower place counts first.",
          }
        : {
            d: KV(
              PEND(c, rid).map((x, i) => [
                mon(x.m) + " " + x.m.slice(0, 4),
                F(q.months[i].receipts) + " in, " + F(q.months[i].payments) + " out, month-end balance " + F(x.b),
              ]),
            ),
            n:
              "The plan runs from February 2027 to January 2029. The other " +
              (24 - q.months.length) +
              " months are not used here and are not shown.",
          };
    };
    const tabs = {
      next: this.back({ kept: [DEFK()], ok_: "k1" }, "kv1x1568"),
      emp: this.back({ view: "", pd: "", pp: "" }, "hd1568"),
      den: this.back({ who: "JP" }, "den1568"),
      stale: this.back({ who: "RL", nw: 1, pd: "RUN-2344" }, "old1568"),
      rec: this.back({ ed: "credit" }, "cl1568"),
    };
    const swp = (w) => set({ who: w, mg: {}, st: "" });
    const TV = (q) => JSON.stringify([q.grant, q.credit, q.equity]),
      terms = TV(n) !== TV(NORM(TST(), c));
    const nc = R.EXCLUDED,
      tot = nc.reduce((a, q) => a + q.cents, 0),
      wr = (x) => R.calculate(...CALCS[CALCS[id] ? id : "CALC-0118"], R.RUNS, c.opening + x),
      w1 = wr(nc[0].cents),
      w2 = wr(nc[0].cents + nc[1].cents);
    const NK = "Not known",
      nks = "No runs are chosen. Not known is not zero.",
      od = old ? " Out of date." : "";
    const bal = c.steps
      .map((q) => D3(q.date) + " " + q.label.toLowerCase() + ", balance " + (q.balance < 0 ? "minus " + F(-q.balance) : F(q.balance)))
      .join("; ");

    const out = Object.assign(
      base,
      {
        hdP: !["denied", "loading"].includes(s.tab),
        rootRef: this.rootRef,
        wfO: !!s.wf,
        wfX: s.wf ? "true" : "false",
        wfF: () => set({ wf: !s.wf }),
        reset: () => set(Object.assign({ wf: false }, START())),
        log: s.log || [],
        logNone: !(s.log || []).length,
      },
      {
        hdP: !hid,
        h1T: hid ? "Funding gap" : "Funding gap: Coastal Flood Study (demo), PRJ-023",
        inT:
          jp || s.tab === "denied"
            ? ""
            : " Today in this demo is 15 Dec 2026, and all data is fictional. POL-FUND r3 does not allow the tests and other steps on this page outside this demo: it covers only reading and reviewing demo grant notices, and loans and equity are not offered.",
        tb: Object.fromEntries(Object.keys(TB).map((k) => [k, Object.assign({}, TB[k], { go: tabs[k] })])),
        err,
        ok: !jp,
        den: jp,
        gone: jp && s.tab !== "primary",
        tbA: Object.fromEntries(["next", "empty", "loading", "denied", "stale", "recovery"].map((q) => [q, !jp && s.tab === q])),
        cY: has,
        noC: !has,
        who: s.who,
        setWho: (v) => {
          const w = v.target.value;
          if (w !== s.who) swp(w);
          foc("who1568");
        },
        whoT: CAN[s.who],
        k1: has ? U(c.need) : NK,
        k1s: has ? "Before payroll on " + D3(pay.date) + "." + od : nks,
        k2: has ? R.say(c.breach.date) : NK,
        k2s: has ? DL(c.breach.date).split(" ")[0] + ", the day of payroll." + od : nks,
        k3: has ? U(c.min) : NK,
        k3s: has ? F(c.breach.short) + " below the reserve of " + F(c.reserve) + "." + od : nks,
        k4: has ? U(c.closing) : NK,
        k4s: has ? "On " + R.say(R.LAST) + ". It looks fine, but payroll comes first." + od : nks,
        q1: has ? "How much does PRJ-023 need before payroll on " + R.say(pay.date) + "?" : "How much does PRJ-023 need, and by when?",
        hT: has
          ? U(c.need) + " that can be spent freely, in the bank before payroll on " + DL(pay.date) + "."
          : "Not known yet. No runs are chosen.",
        hP: has
          ? "Payroll of " +
            U(pay.cents) +
            " comes " +
            gap +
            " days before customers pay " +
            U(rec.cents) +
            " on " +
            DL(rec.date) +
            ". Money that arrives after payroll does not repair the gap, although the balance ends at " +
            U(c.closing) +
            "."
          : "Choose one 13-week schedule and one 24-month plan below. Until then there is no amount, and that is not the same as zero.",
        oldY: old,
        oldB: "Based on " + id + ", which is out of date.",
        oldT:
          id +
          " is out of date. " +
          [
            lt[0] !== CALCS[id]?.[0] ? lt[0] + " is a newer 13-week schedule" : "",
            lt[1] !== CALCS[id]?.[1] ? lt[1] + " is a newer 24-month plan" : "",
          ]
            .filter(Boolean)
            .join(", and ") +
          ". The figures below stay as they were calculated. " +
          (s.nw < 2
            ? "A new calculation needs a 24-month plan with the same change."
            : s.calcs.includes("CALC-0119")
              ? "CALC-0119 uses the newer runs."
              : "R. Lindqvist can prepare a new calculation from both newer runs, under “Which runs is this based on?”."),
        manyY: s.calcs.length > 1,
        shown: s.calcs.map((k) => ch(k === id, k + (isCur(k, s.nw) ? ", current" : ", out of date"), () => set({ view: k, mg: {} }))),
        cash: STEPS(c, c.steps),
        estT:
          "The opening balance is an estimate for " +
          R.say(R.START) +
          ". It can be spent freely. The customer money is scheduled, not received.",
        g1: CHART(
          c,
          c.steps,
          null,
          eom(fE.m) <= "2027-03-08" ? { d: eom(fE.m), b: fE.b } : null,
          "Balance in USD. Opening " +
            F(c.opening) +
            "; " +
            bal +
            ". The reserve is " +
            F(c.reserve) +
            ". The 24-month plan shows " +
            (fE.b < 0 ? "minus " + F(-fE.b) : F(fE.b)) +
            " at the end of February. The table has the same figures.",
          "",
        ),
        dotT: "Month-end balance in the 24-month plan",
        planT: planLow
          ? "The plan shows " +
            F(fE.b) +
            " at the end of " +
            mon(fE.m) +
            ", so the month-end figures also show the problem, but not the day."
          : "The plan shows " + F(fE.b) + " at the end of " + mon(fE.m) + ". Month-end figures never show the " + F(c.min) + ".",
        handT:
          "Checked by hand: reserve " +
          F(c.reserve) +
          " plus payroll " +
          F(pay.cents) +
          " minus opening " +
          F(c.opening) +
          " is " +
          F(c.reserve + pay.cents - c.opening) +
          (c.reserve + pay.cents - c.opening === c.need ? ". It agrees." : ". It does not agree."),
        nextT:
          "Next: " +
          (old
            ? "use a current calculation before comparing. "
            : top && top.id === id
              ? "SIM-0044 version " + top.v + " is kept" + (top.key === key ? "" : ", and the tests shown now differ from it") + ". "
              : "A. Okafor compares the three cases below. ") +
          "Where the money comes from is decided outside GeFi.",
        ra: s.ra,
        rd: s.rd,
        rp: s.rp,
        setRa: ed("ra"),
        setRd: (v) => set(go1(v.target.value)),
        setRp: ed("rp"),
        rpY: !e_.rd && !!R.sameDay(c, s.rd),
        rpL: LBL(s.rd),
        stepB: step(-1),
        stepF: step(1),
        stT: s.st,
        dw: Object.fromEntries(
          ["rd", "gd", "ca", "cr", "ea"].map((k) => [k, /^\d{4}-\d\d-\d\d$/.test(s[k]) ? DL(s[k]) : "No date chosen"]),
        ),
        mv1: [
          ch(s.rd === BEF, "Before payroll, " + D3(BEF), () => set(go1(BEF))),
          ch(s.rd === AFT, "After payroll, " + D3(AFT), () => set(go1(AFT))),
        ],
        amts: [
          ch(cents === c.need, "The full " + F(c.need), () => set({ ra: F(c.need), mg: {}, st: "" })),
          ch(cents === c.need - 1, "One cent less, " + F(c.need - 1), () => set({ ra: F(c.need - 1), mg: {}, st: "" })),
        ],
        rT: rv ? rv.T : "Not calculated",
        rCol: rv ? rv.col : AMB,
        rP: rv
          ? rv.P
          : "Correct the " +
            and_([e_.ra ? "amount" : "", e_.rd ? "date" : ""].filter(Boolean)) +
            " to see a result. The calculation above is not affected.",
        g2: CHART(
          c,
          c.steps,
          rs && n.receipt.cents ? rs.steps : null,
          null,
          rs && n.receipt.cents
            ? "Test, balance in USD. Opening " +
                F(c.opening) +
                "; " +
                rs.steps
                  .map(
                    (q) =>
                      D3(q.date) + " " + q.label.toLowerCase() + ", balance " + (q.balance < 0 ? "minus " + F(-q.balance) : F(q.balance)),
                  )
                  .join("; ") +
                ". The reserve is " +
                F(c.reserve) +
                ". The table has the same figures."
            : "Only the balance without test money is drawn. " +
                (rv && !rs ? "The order on that day is not known." : rv ? "No test money is entered." : "The test entry has an error."),
          n.receipt ? n.receipt.date : "",
        ),
        mvC: cents === null ? "The test amount on two dates, USD" : "USD " + F(cents) + " on two dates",
        moves: [
          row_("No test money", { cents: 0, date: BEF, place: "" }),
          row_("Before payroll, " + D3(BEF), tA),
          row_("After payroll, " + D3(AFT), tB),
          ...(s.rd !== BEF && s.rd !== AFT
            ? [row_("Your date" + (n.receipt ? ", " + D3(s.rd) + wh(c, s.rd, n.receipt.place) : e_.rd ? ", to correct" : ""), n.receipt)]
            : []),
        ],
        sameT: !rA
          ? "Correct the amount to compare the two dates."
          : !cents
            ? "No test money is entered."
            : "Both dates close at " +
              U(rA.closing) +
              ". " +
              (!rA.hi
                ? "Only the money that arrives before payroll keeps the reserve."
                : "Before payroll it leaves " + U(rA.hi) + " missing, after payroll " + U(rB.hi) + "."),
        dayT: (s.day ? "Hide" : "Show") + " the chart and each day",
        dayP: s.day ? "true" : "false",
        dayO: s.day,
        dayF: () => set({ day: !s.day }),
        days: rs
          ? STEPS(c, rs.steps)
          : [{ a: "Not calculated", b: rv ? "The order on that day is not known" : "The test entry has an error", c: "", d: "", e: "" }],
        csT: VERD(cs),
        cases: CB,
        ct: ["Result", ...RN]
          .map((k, i) => [k, i])
          .filter((q) => q[1] !== 1)
          .map(([k, i]) => ({
            a: k,
            w: i ? "400" : "600",
            ...Object.fromEntries(
              CB.flatMap((x, j) => [
                ["bcd"[j], i ? (x.bad ? "Not calculated" : x.rows[i - 1].v) : x.res],
                ["bcd"[j] + "k", i ? FGC : x.col],
              ]),
            ),
          })),
        ntT: (s.nt ? "Hide" : "Show") + " how each case is worked out",
        ntP: s.nt ? "true" : "false",
        ntO: s.nt,
        ntF: () => set({ nt: !s.nt }),
        notes: CB.map((x) => ({ t: x.title + ".", w: x.bad ? x.res : x.note })),
        ed: { grant: s.ed === "grant", credit: s.ed === "credit", equity: s.ed === "equity" },
        eds: KIN.map((k) =>
          ch(
            s.ed === k,
            (s.ed === k ? "Hide" : "Change") + " the " + k + " terms" + (KEYS(k).some((q) => e_[q]) ? ", to correct" : ""),
            () => set({ ed: s.ed === k ? "" : k, mg: {} }),
          ),
        ),
        gd: s.gd,
        setGd: ed("gd", { gp: "unknown" }),
        gp: s.gp,
        setGp: ed("gp"),
        gpY: !e_.gd && !!R.sameDay(c, s.gd),
        gpL: LBL(s.gd),
        gr: !!s.gr,
        setGr: () => set({ gr: !s.gr, mg: {} }),
        cl: s.cl,
        setCl: ed("cl"),
        cf: s.cf,
        setCf: ed("cf"),
        ci: s.ci,
        setCi: ed("ci"),
        ca: s.ca,
        setCa: ed("ca", { cap: "unknown" }),
        cr: s.cr,
        setCr: ed("cr", { crp: "unknown" }),
        cap: s.cap,
        setCap: ed("cap"),
        crp: s.crp,
        setCrp: ed("crp"),
        capY: !e_.ca && !!R.sameDay(c, s.ca),
        capL: LBL(s.ca),
        crpY: !e_.cr && !!R.sameDay(c, s.cr),
        crpL: LBL(s.cr),
        limY: lim > 0,
        limT: F(lim),
        limGo: () => {
          set({ cl: F(lim), mg: {} });
          foc("cs1568");
        },
        shT: R.TERMS.equity.shares.toLocaleString("en-US"),
        vals: [100000000, 150000000, 300000000].map((v) => ch(s.ev === v, F(v), () => set({ ev: v, mg: {} }))),
        ea: s.ea,
        setEa: ed("ea", { eap: "unknown" }),
        eap: s.eap,
        setEap: ed("eap"),
        eapY: !e_.ea && !!R.sameDay(c, s.ea),
        eapL: LBL(s.ea),
        chg: terms,
        backT: () => {
          set(Object.assign(TER(), { mg: {} }));
          foc("cs1568");
        },
        unY: !s.nt,
        unT:
          "Not calculated: " +
          R.UNRESOLVED.map((x) => {
            const q = R.problems(x);
            return (
              (x.id === "EQ-PARENT" ? "e" + x.label.slice(1) : x.id + ", " + x.label.replace("Conditional", "conditional")) +
              " (" +
              and_(
                [
                  q.includes("currency") ? "another currency with no fixed rate" : "",
                  q.includes("date") ? "no payment date" : "",
                  q.includes("company") ? "another company" : "",
                ].filter(Boolean),
              ) +
              ")"
            );
          }).join("; ") +
          ".",
        unres: R.UNRESOLVED.map((x) => {
          const q = R.problems(x);
          return {
            t: (x.id === "EQ-PARENT" ? "" : x.id + ": ") + x.label + (x.label.endsWith(".") ? "" : "."),
            w: [
              q.includes("currency") ? "It is in " + x.currency + ", and no exchange rate is fixed." : "",
              q.includes("date") ? "No payment date is agreed." : "",
              q.includes("company") ? "That is another company. It is not this project’s cash until it is transferred." : "",
              x.id === "NTC-0955" ? "It is also for research bodies only." : "",
            ]
              .filter(Boolean)
              .join(" "),
          };
        }),
        keep: once(() => {
          const ao = s.who === "AO";
          if (!cur) {
            tell(
              "keep",
              "Not kept. " +
                id +
                " is out of date. " +
                (s.nw < 2
                  ? "A 24-month plan with the same change has to exist before R. Lindqvist can prepare a new calculation."
                  : s.calcs.includes("CALC-0119")
                    ? "Show CALC-0119 first."
                    : "R. Lindqvist can prepare a new one from the two newer runs.") +
                (ao ? "" : " After that, only A. Okafor, treasurer, can keep a comparison."),
            );
            return;
          }
          if (!anyBad && top && top.key === key) {
            tell("keep", "This comparison is already kept as SIM-0044 version " + top.v + ". Nothing was added.");
            return;
          }
          if (!ao) {
            tell(
              "keep",
              "Only A. Okafor, treasurer, can keep a comparison" +
                (anyBad ? ", and only after this is corrected: " + and_(Object.keys(e_).map((k) => TN[k])) : "") +
                ". Nothing changed.",
              null,
              "AO",
            );
            return;
          }
          if (anyBad) {
            tell("keep", "Not kept. Correct first: " + and_(Object.keys(e_).map((k) => TN[k])) + ".");
            return;
          }
          const q = SNAP(id, c, n, "AO", WHEN, s.kept.length + 1),
            was = EQ(q, s.kept);
          rec_(
            "keep",
            "Kept on this page as SIM-0044 version " +
              q.v +
              ". The calculation is unchanged: " +
              U(c.need) +
              " is still needed." +
              (was ? " Its content is the same as version " + was.v + "." : ""),
            WHEN +
              ", A. Okafor: kept the comparison for " +
              id +
              " as SIM-0044 version " +
              q.v +
              (was ? ", with the same content as version " + was.v : "") +
              ".",
            { kept: [...s.kept, q] },
          );
        }),
        keptY: s.kept.length > 0,
        kept: s.kept
          .map((q, i) =>
            Object.assign(ex("k" + q.v, s.ok_, "kv" + q.v + "x1568"), {
              t: "SIM-0044, version " + q.v,
              sub: q.when + ", " + PPL[q.who] + ". " + (EQ(q, s.kept) ? "Same content as version " + EQ(q, s.kept).v + ". " : "") + q.sum,
              st: kst(q, i),
              col: isCur(q.id, s.nw) ? BLU : AMB,
              d: q.d,
              tog: () => set({ ok_: s.ok_ === "k" + q.v ? "" : "k" + q.v }),
            }),
          )
          .reverse(),
        ncT: U(tot) + " is known about, but adds 0 to the balance.",
        money: [...nc.map((q) => ({ a: q.id + ", " + lc(q.label), c: F(q.cents), d: F(0), e: q.why }))],
        ncH:
          "Counted are only the opening balance of " +
          F(c.opening) +
          " and the customer receipts of " +
          F(rec.cents) +
          ", scheduled for " +
          R.say(rec.date) +
          ". Hypothetical money from the tests counts as 0.",
        ncM:
          "Counting the restricted " +
          F(nc[0].cents) +
          " would show " +
          F(w1.need) +
          " needed. Counting the conditional " +
          F(nc[1].cents) +
          " as well would show " +
          (w2.need ? F(w2.need) + " needed" : "no gap at all") +
          ". Both would be wrong.",
        ncA: "Also 0: " + R.ALSO.map((q) => q.id + ", " + lc(q.label) + ", " + F(q.cents) + ". " + q.why).join(" "),
        mtT: mk
          ? tq.refused
            ? "Refused: " + lc(tq.text) + " No amount is given."
            : "They agree."
          : "Yes, and each amount is counted once.",
        mtCol: mk && tq.refused ? RED : FGC,
        mtP: mk
          ? ov.length
            ? DIF(ov) + (s.mk === "cent" ? " The net is equal, and it is still refused." : "")
            : "The plan has to cover February, March, April and May. A missing month is not taken as zero."
          : "The plan is only compared, never added. Opening " +
            F(c.opening) +
            " plus " +
            F(c.closing - c.opening) +
            " over the 13 weeks gives " +
            F(c.closing) +
            ". Adding the plan’s months on top would give " +
            F(R.doubleCounted(c)) +
            ", which is wrong.",
        mtY: ov.length > 0,
        parts: ov.map((r) => ({
          a: +r.from.slice(8) + " to " + R.say(r.to),
          b: F(r.receipts) + " in",
          b2: F(r.payments) + " out",
          c: F(r.planReceipts) + " in",
          c2: F(r.planPayments) + " out",
          d:
            !r.dReceipts && !r.dPayments
              ? F(0)
              : [r.dReceipts ? "In " + F(r.dReceipts) : "", r.dPayments ? "Out " + F(r.dPayments) : ""].filter(Boolean).join(", "),
          col: r.dReceipts || r.dPayments ? RED : FGC,
        })),
        mtR: ov
          .filter((r) => r.outsideReceipts || r.outsidePayments)
          .map(
            (r) =>
              "In " +
              mon(r.month) +
              " the plan also has " +
              [r.outsideReceipts ? F(r.outsideReceipts) + " in" : "", r.outsidePayments ? F(r.outsidePayments) + " out" : ""]
                .filter(Boolean)
                .join(" and ") +
              " after " +
              R.say(r.to) +
              ". That is outside the 13 weeks and is not counted here.",
          )
          .join(" "),
        mks: [
          ch(!s.mk, "As linked", () => set({ mk: "" })),
          ...Object.keys(WRONG).map((k) => ch(s.mk === k, WRONG[k][0], () => set({ mk: k }))),
        ],
        pins: KV([
          [
            "Calculation",
            id +
              (old ? ", out of date" : "") +
              (id === "CALC-0118"
                ? ", saved " + R.say(R.CALC.savedOn) + " by R. Lindqvist. No approval of it is recorded."
                : ", prepared on this page by R. Lindqvist (simulated)."),
          ],
          ["Project", "PRJ-023, Coastal Flood Study (demo)"],
          ["Company", R.PROJECT.entity],
          ["Scenario", R.PROJECT.scenario + ", in USD with two decimals"],
          [
            "Information date",
            CALCS[id] && CALCS[id].some((q) => R.RUNS[q].later)
              ? "Later than 15 Dec 2026 (simulated). Both runs are a later step, so no exact date is given."
              : R.say(R.PROJECT.cutoff),
          ],
          ["Period", R.say(R.START) + " to " + R.say(R.LAST) + ", 13 weeks"],
          [
            "Order within the day",
            "A lower place counts first. " +
              c.events.map((q) => q.id + ", " + lc(q.label) + ": place " + q.order + " on " + R.say(q.date)).join(". ") +
              ". A test receipt takes place " +
              R.ORDER.before +
              " if it comes before, " +
              R.ORDER.after +
              " if after.",
          ],
          ["Opening balance", U(c.opening) + ", can be spent freely"],
          ["Reserve", U(c.reserve) + ". A balance equal to it is enough."],
          ["Demo fingerprint", c.fingerprint],
        ]),
        runs: (CALCS[id] || []).map((r, i) =>
          Object.assign(
            ex(r, s.or, "rn" + i + "x1568"),
            {
              t: r,
              sub: R.RUNS[r].title,
              st: r === lt[i] ? "Current" : "A newer run exists",
              col: r === lt[i] ? BLU : AMB,
              tog: () => set({ or: s.or === r ? "" : r }),
            },
            RUNV(r),
          ),
        ),
        pdY: !has || s.nw > 0 || s.pd !== "RUN-2341",
        pkH: !has ? "Choose the runs" : s.nw > 0 || s.pd !== "RUN-2341" ? "Try other runs" : "Try another plan with RUN-2341",
        pds: ["RUN-2341", ...(s.nw > 0 ? ["RUN-2344"] : [])].map((k) => ch(s.pd === k, k + ", " + RNAME[k], () => set({ pd: k, mg: {} }))),
        pps: ["RUN-2340", ...(s.nw > 1 ? ["RUN-2345"] : []), "RUN-2342", "RUN-2343"].map((k) =>
          ch(s.pp === k, k + ", " + RNAME[k], () => set({ pp: k, mg: {} })),
        ),
        prT: PR.t,
        prCol: PR.c,
        prD: PR.d || "",
        prB: !!PR.b,
        prBT: PR.b || "",
        prGo: once(PR.go || (() => {})),
        mods: ["GF-M42", "GF-M43", "GF-M44"].map((k) => {
          const q = R.qualify(k, "plan");
          return { t: R.MODELS[k].name + " cases.", w: "Not cleared here. Waiting for #" + q.issue + ", still open." };
        }),
        mg: { keep: mg.at === "keep", run: mg.at === "run", demo: mg.at === "demo" },
        mgT: mg.t || "",
        mgS: !!mg.to,
        mgB: mg.to ? "Continue as " + PPL[mg.to] + " (demo)" : "",
        mgGo: () => {
          const a = mg.at;
          swp(mg.to);
          foc(a === "run" ? "prep1568" : "keep1568");
        },
        nwY: s.nw < 2,
        nwT: s.nw
          ? "Add RUN-2345, a plan with the same change (simulated)"
          : "Add RUN-2344, customers pay on " + R.say(R.RUNS["RUN-2344"].events[1].date) + " (simulated)",
        nwGo: once(() => {
          const k = s.nw ? "RUN-2345" : "RUN-2344";
          rec_(
            "demo",
            k +
              " exists now (simulated). " +
              (s.nw
                ? "It matches RUN-2344, so R. Lindqvist can prepare a new calculation."
                : "CALC-0118 is out of date. Its figures did not change."),
            "Later step (simulated): " + k + " was added.",
            { nw: s.nw + 1 },
          );
        }),
      },
    );
    out.inv = {};
    Object.keys(out).forEach((k) => {
      const q = out[k];
      if (typeof q === "string") out.inv[k] = q && q !== "false" ? "true" : "false";
      else if (k === "err" && q) out.inv.err = Object.fromEntries(Object.keys(q).map((j) => [j, q[j] ? "true" : "false"]));
    });
    return out;
  }
}
