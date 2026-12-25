// #1573 Post-award obligations and reports: records, rules and page state.
// See screen-logic.mjs for the shared parts. The records are fictional and nothing leaves the page.
import { ScreenLogic } from "./screen-logic.mjs";

const G = (() => {
  const NOW = "2026-12-15T11:00:00Z",
    TODAY = "2026-12-15",
    THROUGH = "2026-11-30",
    USD = { currency: "USD", digits: 2 },
    SCOPE = { project: "PRJ-023", entity: "NFR-INC" };
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0),
    sum = (a) => a.reduce((x, y) => x + y, 0),
    clone = (v) => JSON.parse(JSON.stringify(v));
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
        : JSON.stringify(v === undefined ? null : v);
  const fp = (v) => {
    const s = canon(v);
    let a = 0x811c9dc5,
      b = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ (c + i), 2246822519) >>> 0;
      b = (b ^ (b >>> 13)) >>> 0;
    }
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  };
  const short = (h) => h.slice(0, 4) + "…" + h.slice(-4);
  const money = (c, cur) =>
    (cur === undefined ? "USD " : cur ? cur + " " : "") +
    (c < 0 ? "−" : "") +
    Math.floor(Math.abs(c) / 100)
      .toString()
      .replace(/\B(?=(\d{3})+$)/g, ",") +
    "." +
    String(Math.abs(c) % 100).padStart(2, "0");
  const DAY = 86400000,
    T = (d) => Date.parse(d + "T00:00:00Z"),
    daysBetween = (a, b) => Math.round((T(b) - T(a)) / DAY);
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    words = (d) => +d.slice(8, 10) + " " + M[+d.slice(5, 7) - 1] + " " + d.slice(0, 4);
  const validDay = (d) =>
    typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(T(d)) && new Date(T(d)).toISOString().slice(0, 10) === d;
  const cents = (t) => {
    const m = /^(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(t).trim());
    return m ? +m[1].replace(/,/g, "") * 100 + +((m[2] || "") + "00").slice(0, 2) : null;
  };
  const sunday = (y, m, n) => {
    const f = new Date(Date.UTC(y, m, 1)).getUTCDay();
    return Date.UTC(y, m, 1 + ((7 - f) % 7) + 7 * (n - 1));
  };
  const nyOffset = (ms) => {
    const y = new Date(ms).getUTCFullYear();
    return ms >= sunday(y, 2, 2) + 7 * 3600000 && ms < sunday(y, 10, 1) + 6 * 3600000 ? -4 : -5;
  };
  const nyDay = (iso) => {
    const ms = Date.parse(iso);
    return new Date(ms + nyOffset(ms) * 3600000).toISOString().slice(0, 10);
  };
  const overdueFrom = (d) => {
    const next = T(d) + DAY;
    return new Date(next - nyOffset(next + 5 * 3600000) * 3600000).toISOString().slice(0, 16) + "Z";
  };

  const NAMES = { rl: "R. Lindqvist", mh: "M. Haddad", ao: "A. Okafor", tw: "T. Weber", ko: "K. Osei", jp: "J. Park" };
  const MAY = {
    evidence: ["rl"],
    review: ["mh"],
    save: ["rl"],
    approve: ["mh"],
    prepare_copy: ["rl"],
    approve_copy: ["mh"],
    export_copy: ["ao"],
    fix_evidence: ["ao"],
    prepare_pack: ["ao"],
    approve_pack: ["mh"],
    view: ["rl", "mh", "ao"],
  };
  const may = (what, who) => MAY[what].includes(who);

  const TERMS = {
    award: "AWD-0009",
    application: "APP-0009",
    revision: "v2",
    ref: "TRM-0009",
    amount: 10000000,
    from: "2026-08-01",
    until: "2027-06-01",
    categories: ["compute", "personnel", "travel"],
    matchRequired: 1000000,
    holdback: 1000000,
    zone: "America/New_York",
  };
  const CATS = [
    { id: "personnel", label: "Personnel", budget: 6000000, plan: 1200000 },
    { id: "compute", label: "Compute", budget: 2500000, plan: 500000 },
    { id: "travel", label: "Travel", budget: 1500000, plan: 200000 },
  ];
  const PAYMENTS = [
    { on: "Signed terms", cents: 4000000, state: "received" },
    { on: "Milestone M2 accepted", cents: 3000000, state: "outstanding" },
    { on: "Milestone M3 accepted", cents: 2000000, state: "outstanding" },
    { on: "Final report accepted (holdback, 10%)", cents: 1000000, state: "outstanding" },
  ];
  const O = (id, kind, ms, title, clause, due, need) => ({
    id,
    kind,
    milestoneId: ms,
    title,
    clause,
    dueOn: due,
    ownerId: "rl",
    reviewerId: "mh",
    requiredEvidence: need,
  });
  const OBLIGATIONS = [
    O("OBL-091", "milestone", "M1", "M1 Inception report", "clause 3.1", "2026-09-30", ["DOC-0611"]),
    O("OBL-092", "milestone", "M2", "M2 Tide gauge field test", "clause 3.2", "2026-10-31", ["DOC-0612", "DOC-0613"]),
    O("OBL-093", "report", null, "Period report, 1 Aug to 30 Nov 2026", "clause 5.1", "2026-12-31", ["DOC-0614"]),
    O("OBL-094", "milestone", "M3", "M3 Final flood maps", "clause 3.3", "2027-04-30", ["DOC-0615"]),
    O("OBL-095", "match", null, "Own contribution of USD 10,000", "clause 4.2", "2027-05-31", ["DOC-0616"]),
    O("OBL-096", "report", null, "Final financial report", "clause 5.2", "2027-06-30", ["DOC-0617"]),
    O("OBL-097", "record_keeping", null, "Keep the award records for 3 years", "clause 6.1", "2030-06-30", ["DOC-0618"]),
  ];
  const DOCS = {
    "DOC-0600": "Bank record of the USD 40,000 payment",
    "DOC-0601": "Payroll summary, September",
    "DOC-0602": "Payroll summary, October",
    "DOC-0603": "INV-0331 as first issued",
    "DOC-0604": "INV-0331 corrected",
    "DOC-0605": "Signed time record, October",
    "DOC-0606": "Contractor time record, November",
    "DOC-0607": "AMD-01, funder letter moving M2",
    "DOC-0611": "Inception report",
    "DOC-0612": "Field log",
    "DOC-0613": "Signed field test report",
    "DOC-0614": "Funder's receipt for the period report",
    "DOC-0615": "Final flood maps",
    "DOC-0616": "Statement of own contribution",
    "DOC-0617": "Funder's receipt for the final report",
    "DOC-0618": "Record index at the end date",
  };
  const EVENTS = [
    {
      id: "e1",
      obligationId: "OBL-091",
      actorId: "rl",
      on: "2026-09-28",
      kind: "evidence",
      evidenceId: "DOC-0611",
      sha: "a1",
      occurredOn: "2026-09-28",
    },
    { id: "e2", obligationId: "OBL-091", actorId: "mh", on: "2026-09-29", kind: "review", decision: "accept", reason: "Report complete" },
    { id: "e3", obligationId: "OBL-092", actorId: "rl", on: "2026-10-29", kind: "extension", dueOn: "2026-11-30", doc: "DOC-0607" },
    {
      id: "e4",
      obligationId: "OBL-092",
      actorId: "rl",
      on: "2026-11-23",
      kind: "evidence",
      evidenceId: "DOC-0612",
      sha: "a2",
      occurredOn: "2026-11-20",
    },
  ];
  const SCHEDULES = [
    { version: 1, reviewed: "2026-07-24", by: "mh", m2: "2026-10-31", why: "From the signed terms" },
    { version: 2, reviewed: "2026-10-30", by: "mh", m2: "2026-11-30", why: "AMD-01 moved M2 from 31 Oct to 30 Nov 2026" },
  ];
  function read(o, events) {
    const ev = new Map();
    const files = {};
    let dueOn = o.dueOn,
      waived = false,
      decision = null,
      back = null,
      last = null;
    for (const e of events) {
      if (e.obligationId !== o.id) continue;
      if (e.kind === "evidence") {
        files[e.evidenceId] = (files[e.evidenceId] || 0) + 1;
        ev.set(e.evidenceId, { sha: e.sha, occurredOn: e.occurredOn, file: files[e.evidenceId] });
        decision = null;
        back = null;
        last = e.evidenceId;
      }
      if (e.kind === "evidence_withdrawn") {
        ev.delete(e.evidenceId);
        decision = null;
        back = null;
      }
      if (e.kind === "review") {
        decision = e.decision;
        back = decision === "return" ? { doc: last, by: e.actorId, on: e.on, reason: e.reason } : null;
      }
      if (e.kind === "extension") dueOn = e.dueOn;
      if (e.kind === "waiver") waived = true;
    }
    return { ev, dueOn, waived, decision, back, missing: o.requiredEvidence.filter((i) => !ev.has(i)).sort() };
  }
  function recordObligation(events, e) {
    const no = (r) => ({ events, result: r }),
      before = events.find((x) => x.id === e.id);
    if (before) return no(canon(before) === canon(e) ? "duplicate" : "event_id_conflict");
    const o = OBLIGATIONS.find((x) => x.id === e.obligationId);
    if (!o) return no("obligation_unknown");
    if (events.some((x) => x.obligationId === o.id && x.on > e.on)) return no("event_out_of_order");
    const n = read(o, events);
    if (n.waived) return no("obligation_waived");
    if (e.kind === "review") {
      if (e.actorId !== o.reviewerId || events.some((x) => x.kind === "evidence" && x.obligationId === o.id && x.actorId === e.actorId))
        return no("review_not_independent");
      if (n.missing.length) return no("evidence_missing");
      if (n.decision !== null) return no("already_reviewed");
    } else {
      if (e.actorId !== o.ownerId) return no("owner_required");
      if (e.kind === "evidence" && !o.requiredEvidence.includes(e.evidenceId)) return no("evidence_not_required");
      if (e.kind === "evidence" && e.occurredOn > e.on) return no("evidence_in_future");
      if (e.kind === "evidence_withdrawn" && !n.ev.has(e.evidenceId)) return no("evidence_unknown");
      if (e.kind === "extension" && e.dueOn <= n.dueOn) return no("extension_not_later");
    }
    return { events: [...events, e], result: "recorded" };
  }
  const states = (events, today) =>
    OBLIGATIONS.map((o) => {
      const r = read(o, events),
        done = [...r.ev.values()]
          .map((v) => v.occurredOn)
          .sort()
          .pop();
      const state = r.waived
        ? "waived"
        : r.decision === "accept" && !r.missing.length
          ? done > r.dueOn
            ? "met_late"
            : "met"
          : r.decision === null && !r.missing.length
            ? "in_review"
            : today > r.dueOn
              ? "overdue"
              : r.decision === "return"
                ? "returned"
                : "open";
      return {
        obligationId: o.id,
        state,
        dueOn: r.dueOn,
        ownerId: o.ownerId,
        missing: r.missing,
        evidence: [...r.ev].map(([id, v]) => [id, v.file, v.occurredOn]).sort((a, b) => cmp(a[0], b[0])),
        ...(r.back ? { returned: r.back } : {}),
      };
    }).sort((a, b) => cmp(a.dueOn, b.dueOn) || cmp(a.obligationId, b.obligationId));
  const needs = (o) =>
    o.returned
      ? { kind: "returned", doc: o.returned.doc }
      : o.state === "overdue" && o.missing.length
        ? { kind: "missing", doc: o.missing[0] }
        : o.state === "in_review"
          ? { kind: "review", doc: OBLIGATIONS.find((x) => x.id === o.obligationId).requiredEvidence.slice(-1)[0] }
          : null;
  const STATE_WORDS = {
    open: "Not due yet",
    in_review: "Waiting for review",
    returned: "Returned for changes",
    met: "Met",
    met_late: "Met, late",
    waived: "Waived by the funder",
    overdue: "Overdue",
  };

  const AWARD = {
    id: "AWD-0009",
    revision: "v2",
    ...SCOPE,
    ...USD,
    budget: 10000000,
    documented: 10000000,
    from: TERMS.from,
    until: TERMS.until,
    categories: TERMS.categories,
  };
  const OWN = { ...AWARD, id: "OWN-0009", budget: TERMS.matchRequired, documented: TERMS.matchRequired }; // own contribution: shares the cost ceiling, never part of the award totals
  const row = (id, rev, doc, date, category, eligible, x) => ({
    id,
    revision: rev,
    ...SCOPE,
    ...USD,
    date,
    permitted: true,
    doc,
    category,
    eligible,
    ...x,
  });
  const LABEL = {
    "COST-0501": "Field analysts, September",
    "COST-0502": "Field analysts, October",
    "COST-0507": "Cloud compute, October (INV-0331)",
    "COST-0518": "Model calibration, November",
  };
  const PEOPLE = { "COST-0501": 6, "COST-0502": 6, "COST-0507": null, "COST-0518": 2 };
  function config(S) {
    const gone = S.withdrawn && S.fix !== "replace",
      costs = [
        row("COST-0501", "r1", "DOC-0601", "2026-09-30", "personnel", 400000),
        S.fix === "replace"
          ? row("COST-0502", "r2", "DOC-0605", "2026-10-30", "personnel", 300000)
          : row("COST-0502", "r1", "DOC-0602", "2026-10-30", "personnel", 300000, { permitted: !gone }),
        S.invoice === 1
          ? row("COST-0507", "r1", "DOC-0603", "2026-10-30", "compute", 720000, { invoice: "INV-0331" })
          : row("COST-0507", "r2", "DOC-0604", "2026-10-30", "compute", 600000, { invoice: "INV-0331" }),
        row("COST-0518", "r1", "DOC-0606", "2026-11-24", "personnel", 300000),
      ].filter((c) => !(S.fix === "leave_out" && c.id === "COST-0502"));
    const ch = (id, cost, award, c) => ({
      id,
      award,
      awardRevision: "v2",
      ...SCOPE,
      ...USD,
      cost,
      costRevision: (costs.find((x) => x.id === cost) || {}).revision,
      cents: c,
    });
    return {
      through: THROUGH,
      ...SCOPE,
      awards: [AWARD, OWN],
      receipts: [
        {
          id: "RCT-0009-1",
          award: "AWD-0009",
          awardRevision: "v2",
          ...SCOPE,
          ...USD,
          state: "settled",
          date: "2026-08-14",
          permitted: true,
          doc: "DOC-0600",
          settlement: "BANK-77120",
          cents: 4000000,
        },
      ],
      costs,
      charges: [
        ch("CHG-01", "COST-0501", "AWD-0009", 400000),
        ch("CHG-02", "COST-0502", "AWD-0009", 300000),
        ch("CHG-03", "COST-0507", "AWD-0009", S.invoice === 1 ? 720000 : 600000),
        ch("CHG-04", "COST-0518", "AWD-0009", 200000),
        ch("CHG-05", "COST-0518", "OWN-0009", 100000),
      ].filter((c) => c.costRevision),
    };
  }
  function reconcile(c) {
    const no = (code, id) => ({ refused: code, id: id || null }),
      all = [c.awards, c.receipts, c.costs, c.charges];
    for (const l of all) if (new Set(l.map((x) => x.id)).size !== l.length) return no("DUPLICATE_IDENTITY");
    if (!c.awards.length) return no("AWARDS_REQUIRED");
    for (const l of all) for (const x of l) if (x.project !== c.project || x.entity !== c.entity) return no("REPORT_SCOPE_MISMATCH", x.id);
    const scale = {};
    for (const a of c.awards) {
      if ((scale[a.currency] ??= a.digits) !== a.digits) return no("CURRENCY_MISMATCH", a.id);
      if (a.from >= a.until) return no("INVALID_ELIGIBILITY_WINDOW", a.id);
      if (!a.categories.length) return no("CATEGORIES_REQUIRED", a.id);
      if (a.budget < 0 || a.documented < 0) return no("NEGATIVE_AMOUNT", a.id);
    }
    const got = {},
      spent = {},
      used = {},
      refs = new Set(),
      award = (x) => {
        const a = c.awards.find((y) => y.id === x.award);
        return !a || x.awardRevision !== a.revision
          ? "AWARD_REVISION_MISMATCH"
          : x.currency !== a.currency || x.digits !== a.digits
            ? "CURRENCY_MISMATCH"
            : a;
      };
    const posted = (x) => (x.date > c.through ? "AFTER_REPORT_CUTOFF" : x.permitted !== true ? "EVIDENCE_UNAVAILABLE" : null);
    for (const r of c.receipts) {
      const a = award(r);
      if (typeof a === "string") return no(a, r.id);
      const p = posted(r);
      if (p) return no(p, r.id);
      if (r.state !== "settled") return no("RECEIPT_NOT_SETTLED", r.id);
      if (refs.has(r.settlement)) return no("DUPLICATE_SETTLEMENT", r.id);
      refs.add(r.settlement);
      if (r.cents < 0) return no("NEGATIVE_AMOUNT", r.id);
      got[a.id] = (got[a.id] || 0) + r.cents;
    }
    for (const h of c.charges) {
      const a = award(h);
      if (typeof a === "string") return no(a, h.id);
      const e = c.costs.find((x) => x.id === h.cost);
      if (!e || e.revision !== h.costRevision) return no("EXPENSE_REVISION_MISMATCH", h.cost);
      const p = posted(e);
      if (p) return no(p, e.id);
      if (e.currency !== a.currency || e.digits !== a.digits) return no("CURRENCY_MISMATCH", e.id);
      if (!(a.from <= e.date && e.date < a.until) || !a.categories.includes(e.category)) return no("EXPENSE_INELIGIBLE", e.id);
      if (h.cents < 0) return no("NEGATIVE_AMOUNT", h.id);
      used[e.id] = (used[e.id] || 0) + h.cents;
      if (e.eligible < 0) return no("NEGATIVE_AMOUNT", e.id);
      if (used[e.id] > e.eligible) return no("EXPENSE_OVERALLOCATED", e.id);
      spent[a.id] = (spent[a.id] || 0) + h.cents;
    }
    const awards = [];
    for (const a of [...c.awards].sort((x, y) => cmp(x.id, y.id))) {
      const g = got[a.id] || 0,
        s = spent[a.id] || 0;
      if (g > a.documented) return no("RECEIPTS_EXCEED_AWARD", a.id);
      if (s > Math.min(a.budget, a.documented)) return no("CHARGES_EXCEED_TERMS", a.id);
      awards.push({
        id: a.id,
        currency: a.currency,
        budget: a.budget,
        documented: a.documented,
        received: g,
        spend: s,
        outstanding: a.documented - g,
        unspent: Math.max(0, g - s),
        ahead: Math.max(0, s - g),
        forPayroll: 0,
      });
    }
    const KEYS = ["budget", "documented", "received", "spend", "outstanding", "unspent", "ahead", "forPayroll"],
      totals = [...new Set(awards.map((a) => a.currency))]
        .sort()
        .map((k) =>
          Object.assign({ currency: k }, ...KEYS.map((f) => ({ [f]: sum(awards.filter((a) => a.currency === k).map((a) => a[f])) }))),
        );
    return {
      awards,
      totals,
      allocated: Object.keys(used)
        .sort()
        .map((id) => ({
          id,
          eligible: c.costs.find((x) => x.id === id).eligible,
          used: used[id],
          left: c.costs.find((x) => x.id === id).eligible - used[id],
        })),
    };
  }
  function extraChecks(c) {
    const seen = {};
    for (const e of c.costs) {
      if (!e.invoice) continue;
      if (seen[e.invoice]) return { refused: "INVOICE_ALREADY_USED", id: e.id, first: seen[e.invoice] };
      seen[e.invoice] = e.id;
    }
    for (const k of CATS) {
      const s = sum(
        c.charges
          .filter((h) => h.award === "AWD-0009" && (c.costs.find((e) => e.id === h.cost) || {}).category === k.id)
          .map((h) => h.cents),
      );
      if (s > k.budget) return { refused: "CATEGORY_OVER_BUDGET", id: k.id };
    }
    return null;
  }
  const check = (c) => {
    const r = reconcile(c);
    return r.refused ? r : extraChecks(c) || r;
  };
  function figures(S) {
    const c = config(S),
      r = check(c),
      base = reconcile({ ...c, charges: [] }).awards.find((a) => a.id === "AWD-0009");
    if (r.refused)
      return {
        ok: false,
        refused: r.refused,
        id: r.id,
        awarded: base.documented,
        received: base.received,
        outstanding: base.outstanding,
        spend: null,
        unspent: null,
        own: null,
        forPayroll: 0,
        lines: [],
        allocated: [],
      };
    const a = r.awards.find((x) => x.id === "AWD-0009");
    return {
      ok: true,
      awarded: a.documented,
      received: a.received,
      outstanding: a.outstanding,
      spend: a.spend,
      unspent: a.unspent,
      ahead: a.ahead,
      own: r.awards.find((x) => x.id === "OWN-0009").spend,
      forPayroll: 0,
      allocated: r.allocated,
      lines: c.charges
        .filter((h) => h.award === "AWD-0009")
        .map((h) => {
          const e = c.costs.find((x) => x.id === h.cost);
          return {
            cost: e.id,
            label: LABEL[e.id],
            revision: e.revision,
            category: e.category,
            date: e.date,
            doc: e.doc,
            invoice: e.invoice || null,
            eligible: e.eligible,
            cents: h.cents,
          };
        }),
    };
  }
  const tenths = (d, plan) => (plan === 0 ? null : (d < 0 ? -1 : 1) * Math.floor((Math.abs(d) * 2000 + plan) / (2 * plan))),
    pct = (t) =>
      t === null ? "No plan" : (t < 0 ? "−" : t > 0 ? "+" : "") + Math.floor(Math.abs(t) / 10) + "." + (Math.abs(t) % 10) + "%";
  function variance(S) {
    const f = figures(S);
    if (!f.ok) return null;
    const rows = CATS.map((k) => {
      const spend = sum(f.lines.filter((l) => l.category === k.id).map((l) => l.cents)),
        d = spend - k.plan;
      return {
        id: k.id,
        label: k.label,
        budget: k.budget,
        plan: k.plan,
        spend,
        difference: d,
        tenths: tenths(d, k.plan),
        left: k.budget - spend,
        explain: d > 0 && Math.abs(d) * 10 > k.plan,
        lines: f.lines.filter((l) => l.category === k.id).map((l) => l.cost),
      };
    });
    const t = (f2) => sum(rows.map((r) => r[f2]));
    return {
      rows,
      total: {
        budget: t("budget"),
        plan: t("plan"),
        spend: t("spend"),
        difference: t("difference"),
        tenths: tenths(t("difference"), t("plan")),
        left: t("left"),
      },
    };
  }
  const DISPUTED = [
    {
      cost: "COST-0516",
      label: "Pump hire for the field test",
      cents: 180000,
      date: "2026-11-18",
      raised: "mh",
      why: "Equipment is not one of the three categories in the terms.",
      next: "A. Okafor finds the written term that allows it, or pays it from own funds. Until then it counts as 0.",
    },
  ];
  const by = (c, id) => c.charges.find((h) => h.id === id);
  const TRY = {
    split_ok: (c) => {
      by(c, "CHG-04").cents = 150000;
      by(c, "CHG-05").cents = 150000;
    },
    split_over: (c) => {
      by(c, "CHG-04").cents = 200001;
    },
    split_old_board: (c) => {
      by(c, "CHG-05").cents = 150000;
    },
    rent: (c) => add(c, "COST-0521", "2026-11-30", "rent", 180000),
    equipment: (c) => add(c, "COST-0516", "2026-11-18", "equipment", 180000),
    late: (c) => add(c, "COST-0522", "2026-12-05", "travel", 64000),
    early: (c) => add(c, "COST-0520", "2026-07-28", "travel", 21000),
    euro: (c) => {
      add(c, "COST-0523", "2026-11-12", "compute", 50000);
      c.costs[c.costs.length - 1].currency = "EUR";
    },
    wrong_project: (c) => {
      add(c, "COST-0525", "2026-11-12", "compute", 50000);
      c.costs[c.costs.length - 1].project = "PRJ-032";
    },
    same_invoice: (c) => {
      add(c, "COST-0524", "2026-10-30", "compute", 600000);
      c.costs[c.costs.length - 1].invoice = "INV-0331";
    },
    old_revision: (c) => {
      c.charges.find((h) => h.cost === "COST-0507").costRevision = "r1";
      c.charges.find((h) => h.cost === "COST-0507").cents = 720000;
    },
    over_category: (c) => add(c, "COST-0526", "2026-11-12", "compute", CATS[1].budget - charged(c, "compute") + 1),
    over_award: (c) => add(c, "COST-0527", "2026-11-12", "personnel", TERMS.amount - charged(c) + 1),
    same_payment: (c) => c.receipts.push({ ...c.receipts[0], id: "RCT-0009-2" }),
    promised: (c) => c.receipts.push({ ...c.receipts[0], id: "RCT-0009-2", settlement: "BANK-80001", state: "promised", cents: 3000000 }),
    too_much_received: (c) => c.receipts.push({ ...c.receipts[0], id: "RCT-0009-2", settlement: "BANK-80001", cents: 6000001 }),
  };
  function charged(c, cat) {
    return sum(
      c.charges
        .filter((h) => h.award === "AWD-0009" && (!cat || c.costs.find((e) => e.id === h.cost).category === cat))
        .map((h) => h.cents),
    );
  }
  function add(c, id, date, category, eligible) {
    c.costs.push(row(id, "r1", "DOC-TRY", date, category, eligible));
    c.charges.push({
      id: "CHG-TRY",
      award: "AWD-0009",
      awardRevision: "v2",
      ...SCOPE,
      ...USD,
      cost: id,
      costRevision: "r1",
      cents: eligible,
    });
  }
  const attempt = (S, key) => {
    const c = clone(config(S));
    TRY[key](c);
    return check(c);
  };

  const CASH = {
    opening: 1500000,
    reserve: 1000000,
    events: [
      { id: "payroll", date: "2027-02-12", kind: "payment", cents: 5000000 },
      { id: "customer", date: "2027-02-22", kind: "receipt", state: "scheduled", operating: true, cents: 12000000 },
    ],
  };
  const delta = (e) =>
    e.kind === "payment" ? -e.cents : e.restricted ? 0 : e.state === "settled" || (e.operating && e.state === "scheduled") ? e.cents : 0;
  function gap(extra, opening) {
    let b = opening === undefined ? CASH.opening : opening,
      min = b,
      at = null,
      breach = b < CASH.reserve ? "2027-02-01" : null;
    const rows = [...(extra || []), ...CASH.events]
      .map((e, i) => ({ e, i }))
      .sort((x, y) => cmp(x.e.date, y.e.date) || x.i - y.i)
      .map(({ e }) => {
        const d = delta(e);
        b += d;
        if (b < min) {
          min = b;
          at = e.date;
        }
        if (!breach && b < CASH.reserve) breach = e.date;
        return { id: e.id, date: e.date, counted: d, balance: b };
      });
    return { rows, minimum: min, minimumOn: at, needed: Math.max(0, CASH.reserve - min), firstBreach: breach, close: b };
  }

  const usedDocs = (S) => {
    const c = config(S);
    return [
      ...new Set([
        ...c.costs.map((x) => x.doc),
        ...c.receipts.map((x) => x.doc),
        ...[...S.events].filter((e) => e.kind === "evidence").map((e) => e.evidenceId),
      ]),
    ].sort();
  };
  const withdrawnDocs = (S) => (S.withdrawn ? ["DOC-0602"] : []);
  function content(S) {
    const f = figures(S);
    if (!f.ok) return null;
    const v = variance(S),
      st = states(S.events, TODAY);
    return {
      report: "RPT-0052",
      award: "AWD-0009",
      terms: "v2",
      schedule: 2,
      period: ["2026-08-01", THROUGH],
      awarded: f.awarded,
      received: f.received,
      outstanding: f.outstanding,
      spend: f.spend,
      unspent: f.unspent,
      own: f.own,
      variance: v,
      disputed: DISPUTED.map((d) => [d.cost, d.cents]),
      obligations: st,
      missing: st.flatMap((o) => o.missing.map((d) => [o.obligationId, d])),
      sources: f.lines.map((l) => [l.cost, l.revision, l.doc]),
      lines: f.lines.map((l) => [l.cost, l.category, l.cents]),
      docs: usedDocs(S),
    };
  }
  const START = () => {
    const S = {
      invoice: 2,
      withdrawn: false,
      fix: null,
      events: clone(EVENTS),
      reports: [],
      copy: null,
      handed: [],
      oldCopies: [],
      pack: null,
      oldPacks: [],
    };
    const c1 = content({ ...S, invoice: 1 }),
      c2 = content(S);
    S.reports = [
      {
        version: 1,
        by: "rl",
        saved: "2026-12-02",
        content: c1,
        fp: fp(c1),
        approval: { by: "mh", on: "2026-12-03", reason: "Traced to the invoices on file", ended: "2026-12-08" },
      },
      { version: 2, by: "rl", saved: "2026-12-10", content: c2, fp: fp(c2), approval: null },
    ];
    return S;
  };
  const LINES = ["awarded", "received", "outstanding", "unspent", "spend", "personnel", "compute", "travel", "COST-0501", "COST-0507"]; // what DSP-r3 lets the funder see
  const COPIES = [
    {
      id: "CPY-0031",
      version: 1,
      to: "The funder's grants desk (demo)",
      lines: LINES,
      how: "Handed over by hand on 4 Dec 2026 by A. Okafor",
      delivery: "Not known. No receipt is on file.",
    },
    {
      id: "CPY-0032",
      version: 1,
      to: "T. Weber, independent validator",
      how: "Opened in GeFi on 7 Dec 2026, 09:30 UTC",
      delivery: "Opened once",
    },
  ];
  function reportStatus(S, version) {
    const r = S.reports.find((x) => x.version === version),
      now = content(S),
      nowFp = now ? fp(now) : null;
    if (r.content.docs.some((d) => withdrawnDocs(S).includes(d))) return "held"; // permission withdrawn: kept, not opened or handed over
    if (S.reports.some((x) => x.version > version && x.approval)) return "replaced";
    if (r.fp !== nowFp) return r.approval ? "review_again" : "out_of_date";
    return !r.approval ? "waiting" : r.approval.ended ? "waiting_again" : "approved";
  }
  const REPORT_WORDS = {
    held: "On hold: permission withdrawn",
    replaced: "Replaced by a later version",
    review_again: "Approved earlier, needs review again",
    out_of_date: "Draft, out of date",
    approved: "Approved",
    waiting: "Waiting for M. Haddad",
    waiting_again: "Earlier approval ended, waiting for M. Haddad",
  };
  const current = (S) => S.reports.filter((r) => reportStatus(S, r.version) === "approved").pop() || null;
  const end = (x) => ({ ...x, approval: { ...x.approval, ended: TODAY } }),
    live = (x) => !!x && !!x.approval && !x.approval.ended;
  function settle(S) {
    let q = {
      ...S,
      reports: S.reports.map((r) => (live(r) && ["held", "review_again"].includes(reportStatus(S, r.version)) ? end(r) : r)),
    };
    if (live(q.copy) && !q.copy.handed && copyState(q) !== "approved") q = { ...q, copy: end(q.copy) };
    if (live(q.pack) && packState(q) !== "approved") q = { ...q, pack: end(q.pack) };
    return q;
  }
  const no = (S, code) => ({ S, refused: code }),
    ok = (S) => ({ S: settle(S), refused: null });
  function save(S, who) {
    if (!may("save", who)) return no(S, "preparer_required");
    const c = content(S);
    if (!c) return no(S, "figures_withheld");
    if (S.reports.some((r) => r.fp === fp(c) && reportStatus(S, r.version) !== "replaced")) return no(S, "nothing_changed");
    return ok({
      ...S,
      reports: [...S.reports, { version: S.reports.length + 1, by: who, saved: TODAY, content: c, fp: fp(c), approval: null }],
    });
  }
  function approve(S, version, who, reason) {
    const r = S.reports.find((x) => x.version === version);
    if (!r) return no(S, "version_unknown");
    if (who === r.by) return no(S, "self_review");
    if (!may("approve", who)) return no(S, "reviewer_required");
    const st = reportStatus(S, version);
    if (!["waiting", "waiting_again"].includes(st)) return no(S, st === "approved" ? "already_approved" : st);
    if (!String(reason || "").trim()) return no(S, "reason_required");
    return ok({
      ...S,
      reports: S.reports.map((x) =>
        x === r
          ? {
              ...x,
              past: x.approval ? [...(x.past || []), x.approval] : x.past,
              approval: { by: who, on: TODAY, reason: String(reason).trim() },
            }
          : x,
      ),
    });
  }

  const POLICY = () => ({
    revision: "DSP-r3",
    recipient: "The funder's grants desk (demo)",
    purpose: "period report",
    ends: "2027-01-31T17:00:00Z",
    smallest: 5,
    allowed: [...LINES],
  });
  function copyRows(c) {
    const add = (...v) => {
        const o = {};
        for (const x of v) for (const k in x) o[k] = (o[k] || 0) + x[k];
        return o;
      },
      minus = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, -v]));
    const amount = (id) => c.variance.rows.find((r) => r.id === id).spend,
      L = c.lines.map(([id, cat, v]) => ({ id, cat, v, is: { [id + ":" + v]: 1 } })),
      part = (k) => {
        const l = L.filter((x) => x.cat === k);
        return l.length ? add(...l.map((x) => x.is)) : { [k + ":0"]: 1 };
      };
    const A = { awarded: 1 },
      R = { received: 1 },
      P = add(...CATS.map((k) => part(k.id))),
      f = (id, label, cents, is, people) => ({ id, label, cents, is, people: people === undefined ? null : people });
    return [
      f("awarded", "Awarded", c.awarded, A),
      f("received", "Received", c.received, R),
      f("outstanding", "Outstanding", c.outstanding, add(A, minus(R))),
      f("unspent", "Received but unspent", c.unspent, add(R, minus(P))),
      f("spend", "Eligible spend", c.spend, P),
      ...CATS.map((k) => f(k.id, k.label, amount(k.id), part(k.id))),
      ...L.map((x) => f(x.id, LABEL[x.id], x.v, x.is, PEOPLE[x.id])),
    ];
  }
  function derivable(known, target) {
    const keys = [...new Set([...known, target].flatMap((x) => Object.keys(x)))],
      vec = (x) => keys.map((k) => x[k] || 0),
      gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a)),
      piv = [];
    const red = (v) => {
      let r = v;
      for (const p of piv) {
        const b = r[p.c],
          a = p.r[p.c];
        if (!b) continue;
        r = r.map((x, i) => x * a - p.r[i] * b);
        const g = r.reduce(gcd, 0) || 1;
        r = r.map((x) => x / g);
      }
      return r;
    };
    for (const k of known) {
      const r = red(vec(k)),
        c = r.findIndex((x) => x !== 0);
      if (c >= 0) piv.push({ c, r });
    }
    return red(vec(target)).every((x) => x === 0);
  }
  const small = (x) => x.people !== null && x.people < POLICY().smallest,
    secret = (x) => small(x) || !POLICY().allowed.includes(x.id);
  const holds = (S, to) =>
    [
      ...COPIES.filter((c) => c.lines).map((c) => ({ ...c, ids: c.lines })),
      ...S.handed.map((c) => ({ ...c, to: c.policy.recipient, ids: c.body.rows.map((x) => x.id) })),
    ]
      .filter((c) => c.to === to)
      .map((c) => {
        const rows = copyRows(S.reports.find((r) => r.version === c.version).content);
        return {
          id: c.id,
          shown: rows.filter((x) => c.ids.includes(x.id)),
          secret: rows.filter((x) => !c.ids.includes(x.id) && secret(x)),
        };
      });
  function leaks(shown, hidden, held) {
    const had = held.flatMap((h) => h.shown.map((x) => x.is)),
      now = shown.map((x) => x.is),
      seen = new Set(),
      out = [];
    for (const x of [...hidden, ...held.flatMap((h) => h.secret)]) {
      const k = canon(x.is);
      if (seen.has(k) || shown.some((y) => canon(y.is) === k && y.id === x.id)) continue;
      seen.add(k);
      if (derivable([...had, ...now], x.is) && !derivable(had, x.is)) out.push({ id: x.id, label: x.label, alone: derivable(now, x.is) });
    }
    return out;
  }
  const split = (rows, policy) => {
    const ok = (x) => policy.allowed.includes(x.id) && (x.people === null || x.people >= policy.smallest);
    return [rows.filter(ok), rows.filter((x) => !ok(x))];
  };
  function copy(S, version, policy) {
    const r = S.reports.find((x) => x.version === version);
    if (!r || reportStatus(S, version) !== "approved") return { refused: "report_not_approved" };
    if (Date.parse(NOW) >= Date.parse(policy.ends)) return { refused: "policy_expired" };
    const [shown, hidden] = split(copyRows(r.content), policy),
      held = holds(S, policy.recipient),
      leak = leaks(shown, hidden, held);
    if (leak.length) return { refused: "withheld_value_derivable", leak, held: held.map((h) => h.id) };
    const out = {
      report: "RPT-0052",
      version,
      policy,
      rows: shown.map((x) => ({ id: x.id, label: x.label, cents: x.cents })),
      withheld: hidden.length,
      statement: "This copy shows what was prepared. It does not show that anybody received it.",
    };
    return {
      refused: null,
      copy: out,
      held: held.map((h) => h.id),
      hidden: hidden.map((x) => ({
        id: x.id,
        label: x.label,
        why:
          x.people !== null && x.people < policy.smallest
            ? "Only " + x.people + " people. The smallest group that may be shown is " + policy.smallest + "."
            : secret(x)
              ? "Not in the list for this recipient. Next to the personnel total it could reveal a smaller group."
              : "Left out of this copy, because a withheld cost could be worked out from it.",
      })),
      fp: fp(out),
    };
  }
  const DROP = ["personnel", "COST-0507", "compute", "travel", "COST-0501", "unspent", "spend"];
  function drops(S, version, policy) {
    const r = S.reports.find((x) => x.version === version);
    if (!r) return [];
    const rows = copyRows(r.content),
      held = holds(S, policy.recipient),
      can = DROP.filter((d) => rows.some((x) => x.id === d) && policy.allowed.includes(d));
    const pass = (out) => !leaks(...split(rows, { ...policy, allowed: policy.allowed.filter((a) => !out.includes(a)) }), held).length,
      pickN = (n, from) => (n === 0 ? [[]] : can.slice(from).flatMap((d, i) => pickN(n - 1, from + i + 1).map((t) => [d, ...t])));
    for (let n = 0; n <= can.length; n++) {
      const hit = pickN(n, 0).find(pass);
      if (hit) return hit;
    }
    return null;
  }
  const ALWAYS_WITHHELD = [
    "Names of people",
    "Supplier name on INV-0331",
    "Bank reference of the payment",
    "Internal notes on disputed costs",
    "Evidence files",
  ];
  const known = (S) => [
    ...COPIES,
    ...S.handed.map((c) => ({
      id: c.id,
      version: c.version,
      to: c.policy.recipient,
      how: "Handed over by hand (simulated) on " + words(c.handed.on) + " by " + NAMES[c.handed.by],
      delivery: "Not known. No receipt is on file.",
    })),
  ];
  function prepareCopy(S, who, policy) {
    if (!may("prepare_copy", who)) return no(S, "preparer_required");
    const v = current(S);
    if (!v) return no(S, "report_not_approved");
    const c = copy(S, v.version, policy);
    if (c.refused) return no(S, c.refused);
    if (S.copy && S.copy.fp === c.fp && copyState(S) !== "out_of_date") return no(S, "nothing_changed");
    const old = S.copy && !S.copy.handed ? [...S.oldCopies, S.copy] : S.oldCopies;
    return ok({
      ...S,
      oldCopies: old,
      copy: {
        id: "CPY-" + String(33 + S.handed.length + old.length).padStart(4, "0"),
        version: v.version,
        policy: clone(policy),
        body: c.copy,
        fp: c.fp,
        by: who,
        approval: null,
        handed: null,
      },
    });
  }
  function copyState(S) {
    if (!S.copy) return "none";
    if (S.copy.approval && S.copy.approval.ended && !S.copy.handed) return "out_of_date";
    const c = reportStatus(S, S.copy.version) === "approved" ? copy(S, S.copy.version, S.copy.policy) : { refused: "x" };
    if (c.refused || c.fp !== S.copy.fp) return S.copy.handed ? "handed_old" : "out_of_date";
    return S.copy.handed ? "handed" : S.copy.approval ? "approved" : "waiting";
  }
  const COPY_WORDS = {
    none: "No copy prepared",
    waiting: "Waiting for M. Haddad",
    approved: "Approved, ready to hand over by hand",
    handed: "Handed over by hand (simulated). Delivery is not known.",
    handed_old: "Handed over earlier (simulated). It no longer matches the current report.",
    out_of_date: "Out of date, prepare it again",
  };
  function approveCopy(S, who) {
    if (!S.copy) return no(S, "no_copy");
    if (who === S.copy.by) return no(S, "self_review");
    if (!may("approve_copy", who)) return no(S, "reviewer_required");
    const st = copyState(S);
    return st === "waiting"
      ? ok({ ...S, copy: { ...S.copy, approval: { by: who, on: TODAY } } })
      : no(S, st === "approved" ? "already_approved" : st);
  }
  function exportCopy(S, who) {
    if (!may("export_copy", who)) return no(S, "controller_required");
    const st = copyState(S);
    const done = S.copy && { ...S.copy, handed: { by: who, on: TODAY } };
    return st === "approved"
      ? ok({ ...S, copy: done, handed: [...S.handed, done] })
      : no(S, st === "none" ? "no_copy" : st === "waiting" ? "copy_not_approved" : st);
  }

  const withdraw = (S) => (S.withdrawn ? no(S, "already_withdrawn") : ok({ ...S, withdrawn: true, fix: null }));
  function fixEvidence(S, who, how) {
    if (!may("fix_evidence", who)) return no(S, "controller_required");
    if (!S.withdrawn) return no(S, "nothing_to_fix");
    if (!["replace", "leave_out"].includes(how)) return no(S, "choice_required");
    if (S.fix === how) return no(S, "nothing_changed");
    return ok({ ...S, fix: how });
  }
  const obligation = (S, e) => {
    const r = recordObligation(S.events, e);
    return { S: r.result === "recorded" ? settle({ ...S, events: r.events }) : S, refused: r.result === "recorded" ? null : r.result };
  };

  function closeout(S) {
    const f = figures(S),
      st = states(S.events, TODAY),
      cur = current(S),
      gone = withdrawnDocs(S);
    const residual = st
      .filter((o) => !["met", "met_late", "waived"].includes(o.state))
      .map((o) => ({ ...o, title: OBLIGATIONS.find((x) => x.id === o.obligationId).title }));
    const docs = [...new Set([...usedDocs(S), "DOC-0602", "DOC-0603", "DOC-0604", "DOC-0607"])]
      .sort()
      .map((d) => ({ id: d, label: DOCS[d], included: !gone.includes(d), returned: st.some((o) => o.returned && o.returned.doc === d) }));
    const exceptions = [
      ...st.filter(needs).map((o) => ({ code: "duty", id: o.obligationId, duty: o })),
      ...(f.unspent ? [{ code: "restricted_balance", cents: f.unspent }] : []),
      { code: "outstanding", cents: f.outstanding },
      ...DISPUTED.map((d) => ({ code: "disputed", id: d.cost, cents: d.cents })),
      ...known(S)
        .filter((c) => !cur || c.version !== cur.version)
        .map((c) => ({ code: "old_copy", id: c.id })),
      ...gone.map((d) => ({ code: "withdrawn", id: d })),
    ];
    const blockers = [...(f.ok ? [] : ["figures_withheld"]), ...(cur ? [] : ["report_not_approved"])];
    const body = {
      pack: "CLP-0002",
      schedule: 2,
      through: THROUGH,
      figures: f.ok ? [f.awarded, f.received, f.outstanding, f.spend, f.unspent, f.own] : null,
      reports: S.reports.map((r) => [r.version, r.fp, reportStatus(S, r.version)]),
      docs: docs.map((d) => [d.id, d.included, d.returned]),
      residual: residual.map((o) => [o.obligationId, o.state, o.dueOn, o.missing, o.returned || null]),
      exceptions,
      recipients: known(S).map((c) => c.id),
    };
    return { residual, docs, exceptions, blockers, body, fp: fp(body) };
  }
  function packState(S) {
    if (!S.pack) return "none";
    const c = closeout(S);
    if (S.pack.approval && S.pack.approval.ended) return "approval_ended";
    if (c.fp !== S.pack.fp) return S.pack.approval ? "approval_ended" : "out_of_date";
    return S.pack.approval ? "approved" : "waiting";
  }
  const PACK_WORDS = {
    none: "Not prepared",
    waiting: "Waiting for M. Haddad",
    approved: "Archive approved. The award stays open.",
    out_of_date: "Out of date, prepare it again",
    approval_ended: "Changed after approval, prepare it again",
  };
  function preparePack(S, who) {
    if (!may("prepare_pack", who)) return no(S, "controller_required");
    const c = closeout(S);
    if (c.blockers.length) return no(S, c.blockers[0]);
    if (S.pack && S.pack.fp === c.fp && packState(S) !== "approval_ended") return no(S, "nothing_changed");
    return ok({
      ...S,
      oldPacks: S.pack ? [...S.oldPacks, S.pack] : S.oldPacks,
      pack: { version: S.oldPacks.length + (S.pack ? 2 : 1), by: who, on: TODAY, fp: c.fp, body: c.body, approval: null },
    });
  }
  function approvePack(S, who, accept) {
    if (!S.pack) return no(S, "no_pack");
    if (who === S.pack.by) return no(S, "self_review");
    if (!may("approve_pack", who)) return no(S, "reviewer_required");
    const st = packState(S);
    if (st !== "waiting") return no(S, st === "approved" ? "already_approved" : st);
    if (accept !== true) return no(S, "exceptions_not_confirmed");
    return ok({ ...S, pack: { ...S.pack, approval: { by: who, on: TODAY } } });
  }
  const sponsorship = (s) => (!s.executedAgreement ? { refused: "executed_agreement_required" } : { refused: null });
  return {
    NOW,
    TODAY,
    THROUGH,
    NAMES,
    MAY,
    may,
    TERMS,
    CATS,
    PAYMENTS,
    OBLIGATIONS,
    DOCS,
    SCHEDULES,
    STATE_WORDS,
    REPORT_WORDS,
    COPY_WORDS,
    PACK_WORDS,
    LABEL,
    PEOPLE,
    DISPUTED,
    COPIES,
    ALWAYS_WITHHELD,
    TRY,
    CASH,
    money,
    cents,
    words,
    validDay,
    daysBetween,
    nyDay,
    overdueFrom,
    fp,
    short,
    pct,
    tenths,
    states,
    needs,
    recordObligation,
    config,
    reconcile,
    check,
    figures,
    variance,
    attempt,
    gap,
    content,
    START,
    reportStatus,
    current,
    save,
    approve,
    POLICY,
    copyRows,
    derivable,
    holds,
    drops,
    copy,
    known,
    prepareCopy,
    copyState,
    approveCopy,
    exportCopy,
    withdraw,
    fixEvidence,
    obligation,
    closeout,
    packState,
    preparePack,
    approvePack,
    sponsorship,
  };
})();

const kv = (a) => a.map(([k, v]) => ({ k, v }));
const TABS = {
  next: {
    h: "Version 2 is approved. The funder’s copy comes next",
    p: "M. Haddad approved RPT-0052 version 2 (simulated). Version 1 is kept and marked as replaced. R. Lindqvist now prepares the redacted copy, M. Haddad approves that exact copy, and A. Okafor marks it as handed over by hand. Nothing is sent. M2 is still overdue.",
    b: "Prepare the copy as R. Lindqvist",
  },
  empty: {
    h: "PRJ-032 has no award",
    p: "Coastal Flood Study, Phase 2 (demo) has a similar name, but no award is recorded for it. So there is no schedule, report or balance. A schedule starts only after an award is recorded from evidence (#1572, proposed).",
    b: "See the project without an award",
  },
  loading: {
    h: "Reconciling the award",
    p: "Receipts, costs and duties are being matched. No amount is shown until every check is complete. If one check fails, no partial total appears.",
  },
  denied: {
    h: "Nothing to show",
    p: "There is nothing here that J. Park can open. Ask A. Okafor, who owns the project, about access.",
    b: "See the page as J. Park",
  },
  stale: {
    h: "Report version 1 needs review again",
    p: "RPT-0052 version 1 was approved on 3 Dec 2026. Invoice INV-0331 was corrected on 8 Dec 2026, so version 1 no longer matches the facts. It is kept, with its two known recipients. Version 2 holds the corrected amount and waits for M. Haddad.",
    b: "Compare both versions as M. Haddad",
  },
  recovery: {
    h: "Permission for an evidence file is withdrawn",
    p: "Rehearsal: DOC-0602, the payroll summary for October, may no longer be used. Spend and unspent are withheld, not zero, and both report versions are on hold. A. Okafor chooses other evidence or leaves the cost out. Then R. Lindqvist saves a new version.",
    b: "Settle the cost as A. Okafor",
  },
};
const PP = G.NAMES,
  WD = G.words,
  TD = G.TODAY;
const U = (c) => G.money(c).replace(/\.00$/, ""),
  U0 = (c) => U(c).replace("USD ", ""),
  DF = (c) => (c === 0 ? "0" : (c > 0 ? "+" : "") + U0(c));
const LST = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]),
  PL = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s"),
  low = (t) => t.charAt(0).toLowerCase() + t.slice(1),
  Cap = (t) => t.charAt(0).toUpperCase() + t.slice(1),
  dot = (t) => (/[.?!]$/.test(t) ? t : t + ".");
const AMB = "var(--wa)",
  RED = "var(--bad)",
  BLU = "var(--prit)",
  GRY = "var(--mu)",
  FGC = "var(--tx)";
const NOF = "Permission for DOC-0602 is withdrawn, so spend and unspent cannot be shown.";
const utc = (z) => WD(z.slice(0, 10)) + ", " + z.slice(11, 16) + " UTC",
  DAYS = (a, b) => {
    const n = Math.abs(G.daysBetween(a, b));
    return n.toLocaleString("en-US") + (n === 1 ? " day" : " days");
  };
const OBL = (id) => G.OBLIGATIONS.find((o) => o.id === id),
  TT = (id) => OBL(id).title,
  obs = (S) => G.states(S.events, TD);
const obW = (o) =>
  o.state === "overdue"
    ? "Overdue, " + DAYS(o.dueOn, TD)
    : o.state === "open"
      ? G.STATE_WORDS.open + ", " + DAYS(TD, o.dueOn) + " left"
      : G.STATE_WORDS[o.state];
const obC = (o) => (o.state === "overdue" ? RED : o.state === "in_review" || o.state === "met_late" ? AMB : o.state === "met" ? BLU : GRY);
// the one reading of M2: what is missing, waiting, sent back or done
const M2 = (S) => {
  const o = obs(S).find((x) => x.obligationId === "OBL-092"),
    ev = S.events.filter((e) => e.obligationId === "OBL-092"),
    l = ev[ev.length - 1],
    e = ev.filter((x) => x.evidenceId === "DOC-0613").pop() || null;
  return {
    ...o,
    ret: l.kind === "review" && l.decision === "return" ? l : null,
    done: o.state === "met" || o.state === "met_late",
    file: e,
    ev,
  };
};
// one wording for a duty that is overdue, returned or waiting: first card, duty row, report version and archive all use it
const NEED = (o) => {
  const n = G.needs(o);
  if (!n) return null;
  const q = OBL(o.obligationId),
    f = low(G.DOCS[n.doc]) + " (" + n.doc + ")",
    r = n.kind === "review",
    by = o.obligationId === "OBL-092" && !r ? "by " + WD("2026-12-22") : "as soon as possible",
    a =
      n.kind === "returned"
        ? ["put", "a corrected report on file"]
        : r
          ? ["accept or return", "the " + f]
          : ["put", "the " + f + " on file"];
  return {
    k: n.kind,
    t:
      (n.kind === "returned"
        ? "Returned by " + PP[o.returned.by] + ": "
        : r
          ? "Waiting for review by " + PP[q.reviewerId] + ": "
          : "Missing: ") + f,
    f,
    why: n.kind === "returned" ? o.returned.reason : "",
    w: r ? q.reviewerId : q.ownerId,
    by,
    a: Cap(a[0]) + " " + a[1],
    s: PP[r ? q.reviewerId : q.ownerId] + " " + (r ? "accepts or returns" : "puts") + " " + a[1] + " " + by,
  };
};
const LATE = (o) => (o.state === "overdue" ? " is " + DAYS(o.dueOn, TD) + " overdue. " : ". ");
const m2S = (S) => {
  const x = M2(S),
    d = "M2 is " + DAYS(x.dueOn, TD) + " overdue: ";
  return x.done
    ? "M2 is " + (x.state === "met_late" ? "met, but late." : "met. The report was signed in time.")
    : x.state === "in_review"
      ? "M2 has all its evidence and waits for M. Haddad."
      : x.ret
        ? d + "M. Haddad returned the signed field test report."
        : d + "the signed field test report is missing.";
};
const LASTV = (S) => S.reports[S.reports.length - 1],
  isW = (x) => x === "waiting" || x === "waiting_again",
  WAIT = (S) => S.reports.filter((r) => isW(G.reportStatus(S, r.version))).pop() || null,
  ver = (S, n) => S.reports.find((r) => r.version === n) || null;
const RW = Object.fromEntries(Object.entries(G.REPORT_WORDS).map(([k, v]) => [k, v.replace(": ", ", ")]));
const OM2 = (c) => c.obligations.find((o) => o.obligationId === "OBL-092"),
  FT = (o) => {
    const e = o.evidence.find((x) => x[0] === "DOC-0613");
    return e ? "field test report " + e[1] + ", dated " + WD(e[2]) + (o.returned ? ", returned by " + PP[o.returned.by] : "") : "";
  };
const HELD = (S, n) => G.reportStatus(S, n) === "held",
  src = (c, id) => c.sources.find((q) => q[0] === id) || null;
// why a version differs from the one before it; an amount on hold is never named
const DIFFS = (S, r) => {
  const q = ver(S, r.version - 1);
  if (!q) return "";
  const a = q.content,
    b = r.content,
    h = HELD(S, q.version) || HELD(S, r.version),
    w = [];
  if (!h && a.spend !== b.spend) w.push("eligible spend goes from " + U(a.spend) + " to " + U(b.spend));
  const i = (src(a, "COST-0507") || [])[2] !== (src(b, "COST-0507") || [])[2];
  if (i) w.push("it uses the corrected INV-0331");
  const x = src(a, "COST-0502"),
    y = src(b, "COST-0502");
  if ((x || [])[2] !== (y || [])[2]) w.push(y ? "the October payroll now rests on " + y[2] : "the October payroll is not claimed");
  const m = OM2(a),
    n = OM2(b);
  if (m.state !== n.state) w.push("M2 now reads “" + G.STATE_WORDS[n.state] + "”");
  if (FT(n) && FT(m) !== FT(n))
    w.push(n.returned ? PP[n.returned.by] + " returned " + FT(n).replace(/, returned by.*/, "") : "M2 rests on " + FT(n));
  return w.length ? "Against version " + q.version + ": " + LST(w) + "." : "";
};
// the one next step for the report; headline, table, buttons and messages all read it
const NEXT = (S) => {
  const f = G.figures(S),
    w = WAIT(S),
    c = G.current(S);
  if (!f.ok) return { k: "fix", w: "ao", t: "A. Okafor chooses how to settle the October payroll cost" };
  if (!c)
    return w
      ? { k: "review", w: "mh", v: w.version, t: "M. Haddad reviews report version " + w.version + (w.approval ? " again" : "") }
      : { k: "save", w: "rl", v: LASTV(S).version + 1, t: "R. Lindqvist saves report version " + (LASTV(S).version + 1) };
  const cs = G.copyState(S);
  return cs === "waiting"
    ? { k: "okcopy", w: "mh", t: "M. Haddad approves the exact funder copy " + S.copy.id }
    : cs === "approved"
      ? { k: "give", w: "ao", t: "A. Okafor marks " + S.copy.id + " as handed over by hand" }
      : cs === "handed"
        ? { k: "receipt", w: null, t: "the funder’s receipt for the report is still needed" }
        : { k: "copy", w: "rl", t: "R. Lindqvist prepares the funder’s copy of version " + c.version };
};
const nx = (S) => "Next: " + NEXT(S).t + ".";
const WHY = (c, S) =>
  (({
    self_review: "You prepared this, so you cannot review it. M. Haddad can.",
    reviewer_required: "Only M. Haddad can decide this.",
    preparer_required: "Only R. Lindqvist can do this.",
    controller_required: "Only A. Okafor can do this.",
    owner_required: "Only R. Lindqvist, who owns this duty, can put evidence on file.",
    review_not_independent: "Only M. Haddad, the reviewer of this duty, can decide.",
    evidence_missing: "The signed field test report is still missing.",
    already_reviewed: "This was already reviewed.",
    nothing_changed: "Nothing is different from what is already kept.",
    figures_withheld: NOF,
    report_not_approved: "No report version is approved and up to date yet. " + nx(S),
    review_again: "This version rests on older facts. A new version is needed.",
    out_of_date: "The facts changed after this was prepared. Prepare it again.",
    approval_ended: "The facts changed after the approval. Prepare it again.",
    held: "This version is on hold. Permission for DOC-0602 is withdrawn.",
    replaced: "A later version replaced this one.",
    already_approved: "This is already approved.",
    withheld_value_derivable:
      "A withheld cost could be worked out from the totals shown, or together with an earlier copy. Use the shorter list.",
    copy_not_approved: "M. Haddad has not approved this copy yet.",
    handed: "This copy is already marked as handed over.",
    no_copy: "No copy is prepared yet.",
    handed_old: "That copy was handed over earlier. Prepare a new one.",
    no_pack: "No archive is prepared yet.",
    already_withdrawn: "Permission is already withdrawn.",
  })[c] || "This is not possible now.") + " Nothing changed.";
// what a refused cost means, from the row that caused it
const EXPL = (c, r) => {
  const e = c.costs.find((x) => x.id === r.id),
    used = (id) => c.charges.filter((h) => h.cost === id).reduce((a, h) => a + h.cents, 0);
  return (
    {
      EXPENSE_OVERALLOCATED: () =>
        "This would use " + U(used(r.id)) + " of a cost with " + U(e.eligible) + " eligible. Lower one of the parts.",
      INVOICE_ALREADY_USED: () => e.invoice + " is already counted as " + r.first + ".",
      EXPENSE_REVISION_MISMATCH: () => "This charge uses the first INV-0331. Use the corrected invoice.",
      EXPENSE_INELIGIBLE: () =>
        G.TERMS.categories.includes(e.category)
          ? "Dated " + WD(e.date) + ", before 1 Aug 2026, when the award starts."
          : Cap(e.category) + " is not a category in the terms.",
      AFTER_REPORT_CUTOFF: () => "Dated " + WD(e.date) + ", after 30 Nov 2026. It belongs in the next period.",
      CURRENCY_MISMATCH: () => "The award is in USD. EUR amounts are not converted here.",
      REPORT_SCOPE_MISMATCH: () => "This cost belongs to PRJ-032, a different project with a similar name.",
      DUPLICATE_SETTLEMENT: () => "This bank payment is already counted.",
      RECEIPT_NOT_SETTLED: () => "Promised money is not received money.",
      RECEIPTS_EXCEED_AWARD: () => "Receipts would be higher than " + (r.id === "OWN-0009" ? "own contribution." : "the award."),
      CHARGES_EXCEED_TERMS: () =>
        "Costs would be higher than " + (r.id === "OWN-0009" ? "the own contribution of " + U(G.TERMS.matchRequired) + "." : "the award."),
      CATEGORY_OVER_BUDGET: () => {
        const k = G.CATS.find((x) => x.id === r.id);
        return k.label + " would be higher than its " + U(k.budget) + " budget.";
      },
      EVIDENCE_UNAVAILABLE: () => NOF,
    }[r.refused] || (() => "This cannot be counted.")
  )();
};
const cfg = (S, ed) => {
  const c = JSON.parse(JSON.stringify(G.config(S)));
  ed(c);
  return c;
};
const POL = (d) => {
  const q = G.POLICY();
  q.allowed = q.allowed.filter((a) => !d.includes(a));
  return q;
};
// approvals that a step ended; named in its message and in the history
const LIVE = (x) => !!x && !!x.approval && !x.approval.ended,
  GONE = (x) => !!x && !!x.approval && !!x.approval.ended;
const ENDED = (a, b) => {
  const l = b.reports.filter((r, i) => LIVE(a.reports[i]) && GONE(r)).map((r) => "report version " + r.version);
  if (LIVE(a.copy) && GONE(b.copy) && a.copy.id === b.copy.id) l.push(a.copy.id);
  if (LIVE(a.pack) && GONE(b.pack) && a.pack.version === b.pack.version) l.push("CLP-0002 version " + b.pack.version);
  return l.length ? " This ended the approval of " + LST(l) + "." : "";
};
const CT = (c) =>
  c.id +
  " from report version " +
  c.version +
  ", " +
  PL(c.body.rows.length, "line") +
  " shown, " +
  c.body.withheld +
  " withheld, check code " +
  G.short(c.fp);
const PT = (q) =>
  "CLP-0002 version " + q.version + ", " + PL(q.body.recipients.length, "known copy", "known copies") + ", check code " + G.short(q.fp);
const TESTP = {
  a2: (q) => q.allowed.push("COST-0502"),
  a18: (q) => q.allowed.push("COST-0518"),
  n7: (q) => {
    q.allowed = q.allowed.filter((a) => a !== "COST-0507");
  },
  g7: (q) => {
    q.smallest = 7;
  },
  g2: (q) => {
    q.smallest = 2;
    q.allowed.push("COST-0502", "COST-0518");
  },
  end: (q) => {
    q.ends = G.NOW;
  },
};
const XC = (e, h) =>
  ({
    duty: () => TT(e.id) + LATE(e.duty) + NEED(e.duty).t + ".",
    restricted_balance: () =>
      h
        ? "The restricted balance is withheld."
        : U(e.cents) + " is restricted. Whether it is kept to 31 May 2027 or returned is the funder’s decision. None is recorded.",
    outstanding: () => U(e.cents) + " is outstanding: not received, not promised after an exit.",
    disputed: () => e.id + " is disputed: " + U(e.cents) + ", counted as 0.",
    old_copy: () => e.id + " does not hold a current version.",
    withdrawn: () => e.id + " is listed as not usable. Permission is withdrawn.",
  })[e.code]();
const XCS = (a, h) => {
  const o = a.filter((e) => e.code === "old_copy").map((e) => e.id),
    r = a.filter((e) => e.code !== "old_copy").map((e) => XC(e, h));
  if (o.length) r.push(LST(o) + (o.length === 1 ? " does" : " do") + " not hold a current approved version.");
  return r;
};
const HB = (S) => G.approve(S, 2, "mh", "The corrected invoice explains the change").S;
const F0 = () => ({ dd: "2026-12-14", mr: "", wy: "", wx: "", ak: false, err: {}, mg: {} });

const START = () =>
  Object.assign(
    {
      who: "ao",
      R: G.START(),
      emp: false,
      py: false,
      cat: "compute",
      op: "",
      tm: false,
      tc: false,
      co: false,
      cv: false,
      pa: "2,000.00",
      pb: "1,500.00",
      tk: "same_invoice",
      ca: "now",
      rv: 0,
      rc: "",
      cn: false,
      cs: false,
      ct: "no",
      cto: false,
      po: "",
      log: [],
    },
    F0(),
  );

export class Screen extends ScreenLogic {
  constructor() {
    super(START);
    const attach = this.rootRef;
    this.rootRef = (el) => {
      attach(el);
      if (!el || this.guarded === el) return;
      this.guarded = el;
      let q = {};
      el.addEventListener(
        "mousedown",
        (e) => {
          if (e.timeStamp - q.t < 500 && e.target.closest("button") !== q.b && Math.abs(e.pageX - q.x) < 6 && Math.abs(e.pageY - q.y) < 6)
            e.preventDefault();
        },
        true,
      );
      el.addEventListener(
        "click",
        (e) => {
          const b = e.target.closest("button");
          if (!b || !e.detail) return;
          if (
            e.detail > 1 ||
            (b !== q.b && q.b && !el.contains(q.b) && e.timeStamp - q.t < 500 && Math.abs(e.pageX - q.x) < 6 && Math.abs(e.pageY - q.y) < 6)
          ) {
            e.stopPropagation();
            e.preventDefault();
            return;
          }
          q = { b, t: e.timeStamp, x: e.pageX, y: e.pageY };
        },
        true,
      );
    };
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
    const R = s.R,
      jp = s.who === "jp",
      shut = jp || s.tab === "denied",
      emp = !jp && s.emp,
      ok = !jp && !s.emp,
      nm = PP[s.who],
      err = s.err || {},
      mg = s.mg || {};
    const f = G.figures(R),
      va = G.variance(R),
      N_ = NEXT(R),
      m2 = M2(R),
      m2n = NEED(m2),
      ob = obs(R),
      late = ob.filter((o) => o.state === "overdue" && OBL(o.obligationId).kind === "milestone"),
      cur = G.current(R);
    const say_ = (at) => (mg.at === at ? mg.t : "");
    const tell = (at, id, t, o) => {
      set(Object.assign({ err: {}, mg: { at, t } }, o || {}));
      foc(id + "1573");
    };
    const bad = (k, t) => {
      set({ err: { [k]: t }, mg: {} });
      foc(k + "1573");
    };
    const ed = (k) => (e) => set({ [k]: e.target.value, mg: {}, err: err[k] ? {} : err });
    // every action goes through here: a refusal changes nothing but its message
    const rec = (at, id, r, logT, msg, o) => {
      if (r.refused) {
        tell(at, id, WHY(r.refused, R));
        return;
      }
      const F = (x) => (typeof x === "function" ? x(r.S) : x),
        z = ENDED(R, r.S);
      act(nm + " " + F(logT) + z, Object.assign({ R: r.S, err: {}, mg: { at, t: (F(msg) + z).trim() } }, o || {}));
      foc(id + "1573");
    };
    const ask = (w, t, id) =>
      !w || w === s.who
        ? { no: false, yes: true, t: "", b: "", sw: () => {} }
        : {
            no: true,
            yes: false,
            t,
            b: "Continue as " + PP[w] + " (demo)",
            sw: () => {
              set(Object.assign(F0(), { who: w }));
              foc(id + "1573");
            },
          };
    // ---- figures
    const wh = "Withheld",
      pc = (c) => (c * 100) / f.awarded + "%",
      hat = "repeating-linear-gradient(135deg, var(--wa) 0 4px, var(--was) 4px 9px)",
      seg = (t, v, w, fl, b) => ({ t, v, w, f: fl, b: b || "0" }),
      none = "1px dashed var(--mu)";
    const bars = [
      { t: "", s: [seg("Awarded", U(f.awarded), "100%", "var(--control-border)")] },
      {
        t: "Paid in so far",
        s: [
          seg("Received", U(f.received), pc(f.received), "var(--prit)"),
          seg("Outstanding", U(f.outstanding), "calc(" + pc(f.outstanding) + " - 2px)", "transparent", none),
        ],
      },
      {
        t: "Of the money received",
        s: f.ok
          ? [
              ...(f.spend ? [seg("Eligible spend", U(f.spend), pc(f.spend), "var(--pri)")] : []),
              seg("Unspent, restricted", U(f.unspent), "calc(" + pc(f.unspent) + " - 2px)", hat),
            ]
          : [seg("Spend and unspent", wh, pc(f.received), "transparent", "2px dashed var(--wa)")],
      },
    ];
    const barA =
      "Bridge. " +
      U(f.awarded) +
      " awarded. " +
      U(f.received) +
      " received and " +
      U(f.outstanding) +
      " outstanding. " +
      (f.ok ? "Of the money received, " + U(f.spend) + " is eligible spend and " + U(f.unspent) + " is unspent and restricted." : NOF);
    const pw = G.PAYMENTS,
      pays = [
        { a: "Awarded", b: U(f.awarded), c: "Accepted terms TRM-0009, version 2" },
        { a: "Received", b: U(f.received), c: "14 Aug 2026, RCT-0009-1, bank record DOC-0600" },
        { a: "Outstanding", b: U(f.outstanding), c: "Awarded less received" },
        ...pw
          .filter((q) => q.state !== "received")
          .map((q) => ({
            a: "of which: " + q.on.replace(/ \(.*/, ""),
            b: U(q.cents),
            c: /holdback/.test(q.on)
              ? "The holdback, 10%: kept back until then"
              : q.on.includes("M2") && m2.done
                ? "Reviewed in GeFi. The money has not arrived"
                : "Paid only after this step",
          })),
        { a: "Eligible spend", b: f.ok ? U(f.spend) : wh, c: f.ok ? PL(f.lines.length, "cost") + " to 30 Nov 2026" : NOF },
        { a: "Unspent, restricted", b: f.ok ? U(f.unspent) : wh, c: f.ok ? "Received less eligible spend. For this award only" : NOF },
        { a: "Free for unrelated payroll", b: U(f.forPayroll), c: "Restricted money is never free for it" },
      ];
    const dw = G.DISPUTED[0],
      ACT = [];
    ACT.push({
      a: N_.k === "fix" ? "DOC-0602 withdrawn" : N_.k === "receipt" ? "Funder’s receipt" : "Report RPT-0052",
      b: {
        fix: "Choose other evidence, or leave the cost out",
        review: "Review version " + N_.v + ". " + DIFFS(R, ver(R, N_.v) || R.reports[0]),
        save: "Save version " + N_.v + " with the facts as they are now",
        copy: "Prepare the funder’s copy",
        okcopy: "Approve the exact copy",
        give: "Mark the copy as handed over (simulated)",
        receipt: "Put DOC-0614 on file when it arrives. It does not exist yet, so OBL-093 stays open",
      }[N_.k],
      c: N_.w ? PP[N_.w] : "R. Lindqvist",
      d: N_.k === "review" && N_.v === 2 ? "by 18 Dec 2026 (internal)" : N_.k === "receipt" ? "by 31 Dec 2026" : "as soon as possible",
      col: N_.k === "fix" ? RED : AMB,
    });
    if (m2.done)
      ACT.push({
        a: U(pw[1].cents) + " for M2 not received",
        b: "Ask the funder for the payment outside GeFi. Requesting it is unavailable here",
        c: PP.ao,
        d: "as soon as possible",
        col: AMB,
      });
    else
      ACT.push({
        a: m2.state === "in_review" ? "M2 waits for review" : "M2, " + DAYS(m2.dueOn, TD) + " overdue",
        b: (m2n.k === "returned" ? m2n.t + ". " : "") + m2n.a + ". " + U(pw[1].cents) + " of the outstanding money waits for M2",
        c: PP[m2n.w],
        d: m2n.by + (m2n.k === "review" ? "" : " (internal)"),
        col: m2.state === "in_review" ? AMB : RED,
      });
    ACT.push({
      a: U(dw.cents) + " disputed",
      b: dw.label + " (" + dw.cost + "). Find the written term that allows it, or pay it from own funds",
      c: PP.ao,
      d: "by 8 Jan 2027 (internal)",
      col: AMB,
    });
    ACT.push({
      a: (f.ok ? U(f.unspent) : "Unspent money") + " restricted",
      b: "Use it only for costs of this award. " + (f.ok ? "" : "The amount is withheld. ") + "It cannot pay unrelated payroll",
      c: PP.ao,
      d: "costs to 31 May 2027",
      col: FGC,
    });
    // ---- budget
    const cv = va ? va.rows.find((r) => r.id === s.cat) || va.rows[1] : null,
      OVER = va ? va.rows.filter((r) => r.explain) : [];
    const vars = va
      ? [
          ...va.rows.map((r) => ({
            a: r.label,
            b: U0(r.budget),
            c: U0(r.plan),
            d: U0(r.spend),
            e: DF(r.difference) + " (" + G.pct(r.tenths) + ")",
            f: U0(r.left),
            col: r.explain ? AMB : FGC,
          })),
          {
            a: "Total",
            b: U0(va.total.budget),
            c: U0(va.total.plan),
            d: U0(va.total.spend),
            e: DF(va.total.difference) + " (" + G.pct(va.total.tenths) + ")",
            f: U0(va.total.left),
            col: FGC,
          },
        ]
      : [];
    const bdT = !va
      ? "Withheld. " + NOF
      : "In total, spending is " +
        (va.total.difference < 0 ? U(-va.total.difference) + " under plan. " : "on plan. ") +
        (OVER.length
          ? LST(OVER.map((r) => r.label + " is " + U(r.difference) + " over plan")) + ", because of one invoice, INV-0331."
          : "No category is far over plan.");
    const ln = cv ? f.lines.filter((l) => l.category === cv.id) : [];
    const costs = (cv && cv.id === "compute" ? [] : ln).map((l) => ({
      a: l.label.replace(" (INV-0331)", ""),
      b:
        l.cost +
        ", " +
        WD(l.date) +
        ", evidence " +
        l.doc +
        (l.cents < l.eligible ? ". " + U(l.eligible) + " eligible, " + U(l.eligible - l.cents) + " of it goes to own contribution" : ""),
      v: U(l.cents),
    }));
    const inv = G.figures({ ...R, invoice: 1 }),
      i1 = inv.ok ? inv.lines.find((l) => l.cost === "COST-0507").cents : 0,
      i2 = f.ok ? f.lines.find((l) => l.cost === "COST-0507").cents : 0,
      pl = G.CATS[1].plan;
    // ---- duties
    const obT =
      !late.length && m2.done
        ? m2S(R) + " " + PL(ob.filter((o) => !["met", "met_late"].includes(o.state)).length, "duty", "duties") + " stay open."
        : m2S(R) + " The next due date is " + WD(ob.filter((o) => o.state === "open")[0].dueOn) + ".";
    const obsV = ob.map((o) => {
      const q = OBL(o.obligationId),
        id = "o" + q.id.slice(-2) + "1573",
        nd = NEED(o),
        on = q.requiredEvidence.filter((d) => !o.missing.includes(d) && !(o.returned && o.returned.doc === d));
      return {
        ...ex(id, s.op, id),
        t: q.title,
        st:
          ({ met: "Met, due ", met_late: "Met late, due ", overdue: "Overdue, due ", in_review: "In review, due " }[o.state] || "Due ") +
          WD(o.dueOn),
        col: obC(o),
        tog: () => set({ op: s.op === id ? "" : id }),
        d: kv([
          ["Duty", q.id + ", " + q.clause],
          ["State", obW(o)],
          ["Owner", PP[q.ownerId]],
          ["Reviewer", PP[q.reviewerId]],
          ["On file", on.length ? on.map((d) => G.DOCS[d] + " (" + d + ")").join(", ") : "Nothing yet"],
          nd && nd.k !== "missing"
            ? ["Evidence", dot(nd.t) + (nd.why ? " Reason: " + dot(nd.why) : "")]
            : [
                "Missing",
                o.missing.length
                  ? o.missing.map((d) => G.DOCS[d] + " (" + d + ")").join(", ") +
                    (o.state === "open" ? ". Not needed before the due date" : "")
                  : "Nothing",
              ],
          ...(nd ? [["To put right", nd.s]] : []),
          ["Overdue from", utc(G.overdueFrom(o.dueOn)) + ", when the due day ends in New York"],
          ...(q.milestoneId === "M2" || q.milestoneId === "M3"
            ? [["Payment", U(pw[q.milestoneId === "M2" ? 1 : 2].cents) + " waits for this step. Meeting the duty moves no money"]]
            : q.id === "OBL-096"
              ? [["Payment", "Releases the holdback of " + U(G.TERMS.holdback)]]
              : q.id === "OBL-095" && f.ok
                ? [["So far", U(f.own) + " shown, " + U(G.TERMS.matchRequired - f.own) + " still to show"]]
                : q.id === "OBL-095"
                  ? [["So far", "Withheld. " + NOF]]
                  : q.id === "OBL-093"
                    ? [
                        [
                          "Note",
                          "A report that is prepared, approved or handed over does not end this duty. Only the funder’s receipt does. None exists yet.",
                        ],
                      ]
                    : []),
        ]),
      };
    });
    const HT = (e) =>
      WD(e.on) +
      ", " +
      PP[e.actorId] +
      ": " +
      (e.kind === "extension"
        ? "recorded AMD-01 (" + e.doc + "), which moved the due date to " + WD(e.dueOn)
        : e.kind === "evidence"
          ? "put " + G.DOCS[e.evidenceId].toLowerCase() + " (" + e.evidenceId + ") on file, dated " + WD(e.occurredOn)
          : (e.decision === "accept" ? "accepted M2. " : "returned it. ") + "Reason: " + dot(e.reason)
      ).replace(/([^.])$/, "$1.");
    const ev = (o) => Object.assign({ id: "e" + (R.events.length + 1), obligationId: "OBL-092", actorId: s.who, on: TD }, o);
    const m2Add = () => {
      if (s.who !== "rl") {
        tell("M", "mm", WHY("owner_required", R));
        return;
      }
      if (!G.validDay(s.dd)) {
        bad("dd", "Enter a real date.");
        return;
      }
      if (s.dd > TD) {
        bad("dd", "This date is after today, 15 Dec 2026. Enter the date on the signed report.");
        return;
      }
      if (s.dd < "2026-11-20") {
        bad("dd", "Enter 20 Nov 2026 or later. The field log is dated that day.");
        return;
      }
      rec(
        "M",
        "mm",
        G.obligation(R, ev({ kind: "evidence", evidenceId: "DOC-0613", sha: "d" + R.events.length, occurredOn: s.dd })),
        "put DOC-0613 on file for M2, dated " + WD(s.dd) + ".",
        (S) => "DOC-0613 is on file. M2 now waits for M. Haddad. No money moved. " + RCH(S),
        {},
      );
    };
    const RCH = (S) =>
      LASTV(S) && ["out_of_date", "review_again"].includes(G.reportStatus(S, LASTV(S).version))
        ? "The milestone is part of the report, so R. Lindqvist has to save a new version."
        : "";
    const m2Do = (d) => () => {
      if (s.who === "mh" && !s.mr.trim()) {
        bad("mr", "Give a reason. It is kept with the decision.");
        return;
      }
      rec(
        "M",
        "mm",
        G.obligation(R, ev({ kind: "review", decision: d, reason: s.mr.trim() })),
        (d === "accept" ? "accepted" : "returned") + " the evidence for M2.",
        (S) =>
          (d === "accept"
            ? m2S(S) + " No money moved: " + U(G.figures(S).outstanding) + " is still outstanding. "
            : "M2 is overdue again. " + NEED(M2(S)).s + ". ") + RCH(S),
        { mr: "" },
      );
    };
    // ---- split test, live from what is typed
    const L18 = f.ok ? f.lines.find((l) => l.cost === "COST-0518") : null,
      a1 = G.cents(s.pa),
      a2 = G.cents(s.pb),
      AE = "Enter an amount of 0 or more, such as 1,500 or 1,500.50.";
    let spT = "",
      spC = FGC,
      spN = "";
    if (f.ok) {
      if (a1 === null || a2 === null) spT = "No result yet. Correct the marked amount.";
      else {
        const c = cfg(R, (c) => {
            c.charges.find((h) => h.id === "CHG-04").cents = a1;
            c.charges.find((h) => h.id === "CHG-05").cents = a2;
          }),
          r = G.check(c);
        if (r.refused) {
          spT = "Refused. " + EXPL(c, r);
          spC = RED;
          spN = "The split on file stays as it was. No partial total appears.";
        } else {
          const w = r.awards.find((x) => x.id === "AWD-0009"),
            o = r.awards.find((x) => x.id === "OWN-0009"),
            lf = L18.eligible - a1 - a2;
          spT = a1 === L18.cents && a2 === L18.eligible - L18.cents ? "This is the split on file." : "This split fits.";
          spN =
            "Test result: eligible spend " +
            U(w.spend) +
            ", own contribution " +
            U(o.spend) +
            (lf ? ", and " + U(lf) + " of this cost charged to neither" : "") +
            ". Nothing is kept.";
        }
      }
    }
    let tkT = "",
      tkN = "";
    if (f.ok) {
      const c = cfg(R, G.TRY[s.tk]),
        r = G.check(c),
        m0 = G.reconcile(c);
      if (r.refused) {
        tkT = "Refused. " + EXPL(c, r);
        if (!m0.refused) tkN = "This check is proposed here. The existing offline calculation would accept the cost.";
      } else
        tkT = "Accepted in this test. Eligible spend would be " + U(r.awards.find((x) => x.id === "AWD-0009").spend) + ". Nothing is kept.";
    }
    // ---- cash
    const ca = s.ca === "wrong" && !f.ok ? "now" : s.ca,
      CS = G.CASH,
      g0 = G.gap(),
      gw =
        ca === "wrong"
          ? G.gap([], CS.opening + f.unspent)
          : ca === "m2"
            ? G.gap([{ id: "m2", date: "2027-02-10", kind: "receipt", state: "settled", restricted: true, cents: pw[1].cents }])
            : g0,
      op0 = ca === "wrong" ? CS.opening + f.unspent : CS.opening;
    const cash = [
      { a: "1 Feb 2027", b: "Opening cash" + (ca === "wrong" ? ", grant wrongly added" : ""), c: "", d: U0(op0), col: FGC },
      ...gw.rows.map((r) => ({
        a: WD(r.date),
        b: { payroll: "Payroll", customer: "Customer receipts", m2: "M2 money, restricted" }[r.id],
        c: DF(r.counted),
        d: U0(r.balance),
        col: r.balance < 0 ? RED : FGC,
      })),
    ];
    // ---- report
    const n = R.reports.length,
      rvN = s.rv > 1 && s.rv <= n ? s.rv : (cur || WAIT(R) || LASTV(R)).version,
      rA = R.reports[0],
      rB = ver(R, rvN),
      h1 = HELD(R, 1),
      hB = HELD(R, rvN),
      stB = G.reportStatus(R, rvN),
      ca_ = (c, id) => c.variance.rows.find((r) => r.id === id).spend,
      m2c = (c) => G.STATE_WORDS[OM2(c).state] + (FT(OM2(c)) ? ", " + FT(OM2(c)) : ""),
      iv = (c) => {
        const q = src(c, "COST-0507");
        return q[2] === "DOC-0603" ? "First issue, DOC-0603" : "Corrected, DOC-0604";
      },
      oc = (c) => {
        const q = src(c, "COST-0502");
        return q ? q[2] : "Not claimed";
      };
    const cR = (t, g) => {
        const x = h1 ? null : g(rA.content),
          y = hB ? null : g(rB.content);
        return {
          a: t,
          b: x === null ? wh : U0(x),
          c: y === null ? wh : U0(y),
          d: x === null || y === null ? wh : x === y ? "No change" : DF(y - x),
          col: x === null || y === null || x === y ? GRY : AMB,
        };
      },
      cT = (t, g) => {
        const x = h1 ? wh : g(rA.content),
          y = hB ? wh : g(rB.content);
        return { a: t, b: x, c: y, d: h1 || hB ? wh : x === y ? "No change" : "Changed", col: h1 || hB || x === y ? GRY : AMB };
      };
    const cmpA = [
        cT("Invoice INV-0331", iv),
        cR("Compute", (c) => ca_(c, "compute")),
        ...(rB.content.sources.some((q) => q[2] === "DOC-0602")
          ? []
          : [cR("Personnel", (c) => ca_(c, "personnel")), cT("October payroll evidence", oc)]),
        cR("Eligible spend", (c) => c.spend),
        cR("Received but unspent", (c) => c.unspent),
        cR("Outstanding", (c) => c.outstanding),
        ...(h1 || hB ? [] : [cR("Received", (c) => c.received), cR("Own contribution", (c) => c.own)]),
        cT("Milestone M2", m2c),
      ],
      cmp = cmpA.filter((r) => r.d !== "No change"),
      cmpS = cmpA.filter((r) => r.d === "No change").map((r) => (r.a === "Milestone M2" ? r.a : r.a.toLowerCase())),
      cmpN =
        h1 || hB
          ? (h1 && hB ? "Both versions are" : "Version " + (h1 ? 1 : rvN) + " is") +
            " on hold, because permission for DOC-0602 is withdrawn. The content is kept but not opened."
          : cmpS.length
            ? "No change: " + LST(cmpS) + "."
            : "";
    const RSW = (x) => RW[G.reportStatus(R, x)],
      rpT = "Version 1: " + low(RSW(1)) + ". Version " + rvN + ": " + low(RSW(rvN)) + ".";
    const LS = (x) => x.map((y) => y.label + " " + U(y.cents)).join("; "),
      had = G.holds(R, G.POLICY().recipient),
      know = G.known(R),
      recs = know.map((c) => {
        const id = "c" + c.id.slice(-2) + "1573",
          st = G.reportStatus(R, c.version),
          h = st === "held",
          b = R.handed.find((x) => x.id === c.id),
          k0 = had.find((x) => x.id === c.id);
        return {
          ...ex(id, s.rc, id),
          t: c.id + ", " + c.to,
          s: c.how,
          st:
            st === "approved"
              ? "Holds the current version"
              : "Holds " + (h ? "version " + c.version + ", on hold" : "old version " + c.version),
          col: st === "approved" ? BLU : AMB,
          tog: () => set({ rc: s.rc === id ? "" : id }),
          d: kv([
            ["Holds", "Version " + c.version + ": " + low(RW[st])],
            ["Delivery", c.delivery],
            [
              "Eligible spend in it",
              h
                ? wh + ". Permission for DOC-0602 is withdrawn"
                : k0 && !k0.shown.some((x) => x.id === "spend")
                  ? "Left out of this copy"
                  : U(ver(R, c.version).content.spend),
            ],
            ...(k0
              ? [
                  ["Lines in it", h ? wh : LS(k0.shown)],
                  ["Withheld lines", String(b ? b.body.withheld : k0.secret.length)],
                ]
              : []),
            ["Telling them", "Not available in GeFi. It has to happen outside, by hand"],
          ]),
        };
      });
    const apv = (r) =>
      [...(r.past || []), ...(r.approval ? [r.approval] : [])]
        .map(
          (q) =>
            "Approved " +
            WD(q.on) +
            " by " +
            PP[q.by] +
            ". " +
            (q.reason ? "Reason: " + dot(q.reason) : "") +
            (q.ended ? " Ended " + WD(q.ended) + ", when the facts changed." : ""),
        )
        .join(" ") || "Not approved";
    const ocs = [...R.oldCopies].reverse().map((c) => {
      const id = "c" + c.id.slice(-2) + "1573",
        h = HELD(R, c.version);
      return {
        ...ex(id, s.rc, id),
        t: c.id + ", " + PL(c.body.rows.length, "line"),
        s: "Prepared " + WD(TD) + " by " + PP[c.by] + " from report version " + c.version,
        st: "Not handed over",
        col: GRY,
        tog: () => set({ rc: s.rc === id ? "" : id }),
        d: kv([
          ["Lines in it", h ? wh + ". Permission for DOC-0602 is withdrawn" : LS(c.body.rows)],
          ["Withheld lines", String(c.body.withheld)],
          ["Review", apv(c).trim()],
          ["Check code", G.short(c.fp)],
        ]),
      };
    });
    const nB = hB ? [] : rB.content.obligations.map((o) => [o, NEED(o)]).filter((x) => x[1]);
    const canS = N_.k === "save",
      svV = n + 1,
      rvR = isW(stB),
      ag = stB === "waiting_again";
    const rsT = canS
      ? "The facts changed after version " + n + ". " + NEXT(R).t + "."
      : rvR
        ? "Version " +
          rvN +
          (ag
            ? " matches the facts again, but its approval ended when they changed. M. Haddad has to review it again."
            : " waits for M. Haddad.")
        : stB === "approved"
          ? "Approved by " + PP[rB.approval.by] + " on " + WD(rB.approval.on) + ". Reason: " + dot(rB.approval.reason)
          : stB === "held" && !f.ok
            ? "On hold. First A. Okafor settles the October payroll cost below."
            : RSW(rvN) + ".";
    const svGo = () =>
      rec(
        "R",
        "mr1",
        G.save(R, s.who),
        "saved report version " + svV + ".",
        (S) => "Version " + svV + " is saved. " + nx(S) + " Earlier versions are unchanged.",
        { rv: 0, wy: "" },
      );
    const apGo = () => {
      if (s.who === "mh" && !s.wy.trim()) {
        bad("wy", "Give a reason. It is kept with the version.");
        return;
      }
      rec(
        "R",
        "mr1",
        G.approve(R, rvN, s.who, s.wy),
        "approved report version " + rvN + ".",
        (S) => "Version " + rvN + " is approved. Earlier versions stay on file. " + nx(S),
        { wy: "" },
      );
    };
    // ---- permission
    const wdT = !R.withdrawn
      ? "All evidence is usable now. This rehearsal shows what one withdrawal does."
      : !R.fix
        ? "Permission for DOC-0602 is withdrawn. Spend and unspent are withheld, not zero."
        : R.fix === "replace"
          ? "Settled: the October payroll now rests on DOC-0605."
          : "Settled: the October payroll cost is not claimed.";
    const wdP = !R.withdrawn
      ? "DOC-0602 is the payroll summary for October. Every figure that needs it would be withheld until someone settles the cost. Awarded, received and outstanding would stay."
      : !R.fix
        ? "Every report version that used the file is on hold, kept and unchanged. The recipients stay listed. A. Okafor has two ways on. Reset demo ends the rehearsal."
        : "Versions that used DOC-0602 stay on hold. " +
          nx(R) +
          " The choice can still be changed. That ends the approval of a later version, and changing back does not restore it.";
    const wxGo = () => {
      if (s.who !== "ao") {
        tell("W", "mw", WHY("controller_required", R));
        return;
      }
      if (!s.wx && !R.fix) {
        set({ err: { wx: "Choose one of the two ways first." }, mg: {} });
        foc("wd1573");
        return;
      }
      const w = s.wx || R.fix;
      rec(
        "W",
        "mw",
        G.fixEvidence(R, "ao", w),
        w === "replace" ? "replaced DOC-0602 with DOC-0605." : "left the October payroll cost out.",
        (S) =>
          (w === "replace" ? "The cost now rests on DOC-0605, a signed time record. " : "The cost is no longer claimed. ") +
          "The figures are back. " +
          nx(S),
        { wx: "" },
      );
    };
    // ---- copy
    const cst = G.copyState(R),
      fresh = ["waiting", "approved", "handed"].includes(cst),
      pend = !cur && WAIT(R),
      pS = cur
        ? R
        : pend
          ? { ...R, reports: R.reports.map((x) => (x === pend ? { ...x, approval: { by: "mh", on: TD, reason: "x" } } : x)) }
          : null,
      pv = pS ? G.current(pS) : null,
      own_ = s.who === "rl" || !fresh,
      dr = pv ? G.drops(pS, pv.version, G.POLICY()) || [] : [];
    const prev = pv
        ? own_
          ? G.copy(pS, pv.version, POL(s.cs ? dr : []))
          : G.copy(pS, R.copy.version, R.copy.policy)
        : { refused: "none" },
      cpA = !!pv,
      LK = (x) => x.replace(" (INV-0331)", "");
    const drW =
        pv && dr.length
          ? LST(
              G.copyRows(pv.content)
                .filter((x) => dr.includes(x.id))
                .map((x) => "“" + LK(x.label) + "”"),
            )
          : "",
      cRef = (r) =>
        r.refused === "withheld_value_derivable"
          ? LST(r.leak.map((x) => LK(x.label))) +
            " could be worked out from the totals shown" +
            (r.leak.every((x) => x.alone) ? "" : " and what this recipient already has (" + LST(r.held) + ")") +
            "."
          : r.refused === "policy_expired"
            ? "Policy DSP-r3 has ended, so no copy can be prepared."
            : "No copy is possible now.";
    const cpT = !cpA
      ? "No copy can be prepared. " + nx(R)
      : !cur
        ? "Preview only: version " + pv.version + " is not approved yet."
        : cst === "none"
          ? "Version " + cur.version + " is approved. No copy is prepared yet."
          : R.copy.id +
            ", report version " +
            R.copy.version +
            ": " +
            G.COPY_WORDS[cst].charAt(0).toLowerCase() +
            G.COPY_WORDS[cst].slice(1) +
            (/\.$/.test(G.COPY_WORDS[cst]) ? "" : ".");
    const same = fresh && !prev.refused && prev.fp === R.copy.fp,
      cpP = cpA
        ? (fresh && !same && own_ && !prev.refused ? "The list below differs from " + R.copy.id + ". Prepare it to use it. " : "") +
          "For the funder’s grants desk (demo), purpose: period report. Policy DSP-r3 (demo) ends 31 Jan 2027, 17:00 UTC. The smallest group that may be shown is 5 people. The check also counts what this recipient already has: " +
          LST(had.map((x) => x.id)) +
          "."
        : "";
    let ctT = "";
    if (cpA && s.ct !== "no") {
      const q = G.POLICY();
      TESTP[s.ct](q);
      const r = G.copy(pS, pv.version, q);
      ctT =
        "Test only. " +
        (r.refused
          ? "Refused. " + cRef(r)
          : PL(r.copy.rows.length, "line") +
            " shown, " +
            r.copy.withheld +
            " withheld." +
            (s.ct === "a18"
              ? " Model calibration covers too few people, so it stays withheld."
              : s.ct === "g2"
                ? " DSP-r3 does not allow a group this small."
                : ""));
    }
    const cbP = !!cur && (!fresh || (!same && own_)),
      cpGo = () =>
        rec(
          "C",
          "mc",
          G.prepareCopy(R, s.who, POL(s.cs ? dr : [])),
          (S) => "prepared " + CT(S.copy) + ".",
          (S) =>
            S.copy.id +
            " is prepared: " +
            S.copy.body.rows.length +
            " lines shown, " +
            S.copy.body.withheld +
            " withheld. " +
            (cst === "approved" ? R.copy.id + " is kept, but no longer used. " : "") +
            nx(S),
        );
    const coGo = () =>
        rec(
          "C",
          "mc",
          G.approveCopy(R, s.who),
          (S) => "approved the exact copy " + CT(S.copy) + ".",
          (S) => S.copy.id + " is approved. " + nx(S),
        ),
      chGo = () =>
        rec(
          "C",
          "mc",
          G.exportCopy(R, s.who),
          (S) => "marked as handed over by hand (simulated): " + CT(S.copy) + ".",
          (S) => "Handed over by hand (simulated). Delivery is not known, and no file was made. " + nx(S),
        );
    const cbA = cst === "waiting" && !cbP,
      cbH = cst === "approved" && !cbP,
      aCw = !cur ? null : cbP ? "rl" : cbA ? "mh" : cbH ? "ao" : null;
    // ---- closeout
    const co = G.closeout(R),
      ps = G.packState(R),
      blk_ = co.blockers[0],
      need = ["none", "out_of_date", "approval_ended"].includes(ps),
      pkP = need && !blk_,
      xs = [...XCS(co.exceptions, false), ...(f.ok ? [] : ["The restricted balance is withheld."])];
    const clT =
      (ps === "none"
        ? "Not prepared. "
        : "CLP-0002 version " +
          R.pack.version +
          ": " +
          dot(G.PACK_WORDS[ps]).charAt(0).toLowerCase() +
          dot(G.PACK_WORDS[ps]).slice(1) +
          " ") +
      (need
        ? blk_
          ? "It cannot be prepared yet. " + nx(R)
          : "A. Okafor can prepare it now."
        : ps === "approved"
          ? ""
          : "It lists " + PL(co.residual.length, "duty", "duties") + " that stay open.");
    const pkV = (q) => {
      const b = q.body,
        h = R.withdrawn && b.docs.some((d) => d[0] === "DOC-0602" && d[1]);
      return kv([
        [
          "Figures",
          h
            ? wh + ". " + NOF
            : "Awarded " +
              U(b.figures[0]) +
              ", received " +
              U(b.figures[1]) +
              ", outstanding " +
              U(b.figures[2]) +
              ", eligible spend " +
              U(b.figures[3]) +
              ", unspent " +
              U(b.figures[4]),
        ],
        ["Duties that stay open", b.residual.map((o) => o[0] + " " + TT(o[0]) + " (" + low(G.STATE_WORDS[o[1]]) + ")").join("; ")],
        ["Open items", XCS(b.exceptions, h).join(" ")],
        ["Report versions", b.reports.map((r) => r[0] + ": " + low(RW[r[2]])).join("; ")],
        ["Recipients", b.recipients.join(", ")],
      ]);
    };
    const pks = [...R.oldPacks, ...(R.pack ? [R.pack] : [])].reverse().map((q) => {
      const id = "p" + q.version + (q === R.pack ? "a" : "b") + "1573";
      return {
        ...ex(id, s.po, id),
        t: "CLP-0002, version " + q.version,
        s:
          "Prepared " +
          WD(q.on) +
          " by " +
          PP[q.by] +
          (q.approval
            ? ", approved " +
              WD(q.approval.on) +
              " by " +
              PP[q.approval.by] +
              (q.approval.ended ? ", ended " + WD(q.approval.ended) + " when the facts changed" : "")
            : "") +
          ". Check code " +
          G.short(q.fp),
        st: q === R.pack ? G.PACK_WORDS[ps] : q.approval ? "Earlier version, kept" : "Not approved, kept",
        col: ps === "approved" && q === R.pack ? BLU : AMB,
        tog: () => set({ po: s.po === id ? "" : id }),
        d: pkV(q),
      };
    });
    const pkGo = () =>
      rec(
        "P",
        "mp",
        G.preparePack(R, s.who),
        (S) => "prepared the exit archive " + PT(S.pack) + ".",
        (S) => "CLP-0002 version " + S.pack.version + " is prepared. M. Haddad reviews it next. The award stays open.",
        { ak: false },
      );
    const paGo = () => {
      if (s.who === "mh" && !s.ak) {
        set({ err: { ak: "Tick the box first, to confirm that you read the open items." }, mg: {} });
        foc("cl1573");
        return;
      }
      rec(
        "P",
        "mp",
        G.approvePack(R, s.who, s.ak),
        (S) => "approved the exit archive " + PT(S.pack) + ".",
        "The archive is approved. The award stays open, and so do its duties. No file was made.",
        { ak: false },
      );
    };
    const neu = shut || jp,
      eT = emp || s.tab === "empty";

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
        ok,
        shut: jp,
        emp,
        noS: !jp,
        fOk: f.ok,
        fNo: !f.ok,
        whyF: NOF,
        hdP: !neu && s.tab !== "loading",
        prj: eT ? "PRJ-032" : "PRJ-023",
        crumb: neu ? "/funding" : eT ? "/funding/awards (proposed)" : "/funding/awards/AWD-0009 (proposed, linked to /reports)",
        h1T: neu ? "Funding" : eT ? "Awards of Coastal Flood Study, Phase 2 (demo)" : "Award AWD-0009, Coastal Flood Study (demo)",
        h1P: (neu || eT ? "" : "Restricted grant for PRJ-023. ") + "The demo clock is 15 Dec 2026, 11:00 UTC. All data is fictional.",
        k1: U(f.outstanding),
        k1s: U(f.awarded) + " awarded, " + U(f.received) + " received",
        k2: f.ok ? U(f.unspent) : wh,
        k2s: f.ok ? "For this award only. For unrelated payroll: " + U(f.forPayroll) : NOF,
        k3: f.ok ? U(f.spend) : wh,
        k3s: f.ok ? "To 30 Nov 2026. Disputed: " + U(dw.cents) + ", counts as 0" : NOF,
        k4: String(late.length),
        k4s: late.length
          ? late.map((o) => OBL(o.obligationId).milestoneId + ", due " + WD(o.dueOn) + ", " + DAYS(o.dueOn, TD) + " overdue").join("; ")
          : m2.state === "in_review"
            ? "M2 waits for review"
            : "M2 is " + low(G.STATE_WORDS[m2.state]),
        hT:
          U(f.outstanding) +
          " is outstanding. " +
          (f.ok ? U(f.unspent) + " is received, unspent and restricted." : "What is unspent is withheld."),
        hP: nx(R) + " " + m2S(R) + (f.ok ? "" : " " + NOF),
        bars,
        barA,
        pays,
        pyO: s.py,
        pyP: s.py ? "true" : "false",
        pyT: (s.py ? "Hide" : "Show") + " the figures and the payment plan",
        pyF: () => set({ py: !s.py }),
        acts: ACT,
        bdT,
        vars,
        cts: va ? va.rows.map((r) => ch(cv.id === r.id, "Costs behind " + r.label.toLowerCase(), () => set({ cat: r.id }))) : [],
        drT: cv
          ? ln.length
            ? cv.label +
              ": " +
              PL(ln.length, "cost") +
              " behind " +
              U(cv.spend) +
              (cv.id === "compute" ? ". Cloud compute, October, " + ln[0].cost + ", " + WD(ln[0].date) : "")
            : cv.label + ": no cost in this period"
          : "",
        drN:
          cv && !ln.length ? "The plan to date is " + U(cv.plan) + ". Nothing was charged, so the whole plan shows as a difference." : "",
        costs,
        drL: costs.length > 0,
        drI: !!cv && cv.id === "compute",
        i1: U(i1),
        i1s: DF(i1 - pl) + " against plan. DOC-0603, used in report version 1.",
        i2: U(i2),
        i2s: DF(i2 - pl) + " against plan. DOC-0604, received 8 Dec 2026.",
        iE:
          "The correction took " +
          U(i1 - i2) +
          " off. The " +
          U(i2 - pl) +
          " that is left is real: the October run used more computing than planned.",
        dpT:
          "Disputed, counts as 0: " +
          dw.label +
          " (" +
          dw.cost +
          "), " +
          WD(dw.date) +
          ", " +
          U(dw.cents) +
          ". M. Haddad: equipment is not a category in the terms.",
        obT,
        obs: obsV,
        m2T: m2S(R),
        m2D: kv([
          ...(m2.done || m2.state === "in_review" ? [["State", G.STATE_WORDS[m2.state]]] : []),
          ["Due", WD(m2.dueOn) + ", New York time"],
          ["On file", "Field log (DOC-0612)" + (m2.file && !m2.ret ? ", signed field test report (DOC-0613)" : "")],
          ...(m2.missing.length
            ? [["Missing", "Signed field test report (DOC-0613)"]]
            : m2.ret
              ? [["Evidence", m2n.t + ". Reason: " + dot(m2n.why)]]
              : []),
          ...(m2.done || m2.state === "in_review" ? [] : [["More time", "Only with a letter from the funder. None is on file"]]),
        ]),
        m2A: !m2.done && m2.state !== "in_review",
        m2R: m2.state === "in_review",
        m2B: m2.ret ? "Put the corrected report on file (simulated)" : "Put DOC-0613 on file (simulated)",
        aE: ask("rl", "R. Lindqvist owns this duty and puts the evidence on file.", "dd"),
        aV: ask("mh", "M. Haddad reviews it. The owner cannot review their own evidence.", "mr"),
        dd: s.dd,
        ddW: G.validDay(s.dd) ? WD(s.dd) : "Choose a date",
        setDd: ed("dd"),
        mr: s.mr,
        setMr: ed("mr"),
        err,
        m2Add,
        m2Ok: m2Do("accept"),
        m2No: m2Do("return"),
        mM: say_("M"),
        m2H: m2.ev.map((e) => ({ t: HT(e) })),
        tmO: s.tm,
        tmP: s.tm ? "true" : "false",
        tmT: (s.tm ? "Hide" : "Show") + " terms, schedule versions and M2 history",
        tmF: () => set({ tm: !s.tm }),
        tmD: kv([
          ["Accountable", "A. Okafor, controller"],
          ["Prepared, reviewed", "R. Lindqvist, M. Haddad"],
          ["Eligible costs", "Personnel, compute and travel, dated 1 Aug 2026 to 31 May 2027"],
          ["Own contribution", "The project adds " + U(G.TERMS.matchRequired) + " of its own (match), shown by 31 May 2027"],
          ["Holdback", U(G.TERMS.holdback) + ", 10%: kept back until the final report is accepted"],
          ["Reports", "Period 1 Aug to 30 Nov 2026, due 31 Dec 2026. Final report due 30 Jun 2027"],
          ["Currency", "USD only. An amount in another currency is never converted or added"],
          ["Time zone", "New York. A day ends there, not in UTC"],
          ["Amendment", "AMD-01 (DOC-0607), recorded 29 Oct 2026"],
        ]),
        schs: G.SCHEDULES.map((x) => ({
          a: "Version " + x.version + (x.version === 2 ? ", used now" : ", replaced"),
          b: WD(x.reviewed) + ", " + PP[x.by],
          c: WD(x.m2),
          d: x.why,
        })),
        schN:
          "Nothing else changed." +
          (m2.state === "overdue" ? " Against version 1, M2 would be " + DAYS(G.SCHEDULES[0].m2, TD) + " overdue." : ""),
        spE: L18 ? U(L18.eligible) : "",
        spR: L18 ? U(L18.cents) : "",
        spO: L18 ? U(L18.eligible - L18.cents) : "",
        pa: s.pa,
        pb: s.pb,
        setPa: (e) => set({ pa: e.target.value }),
        setPb: (e) => set({ pb: e.target.value }),
        spa: f.ok && a1 === null ? AE : "",
        spb: f.ok && a2 === null ? AE : "",
        spT,
        spC,
        spN,
        tk: s.tk,
        setTk: (e) => set({ tk: e.target.value }),
        tkT,
        tkN,
        tcO: s.tc,
        tcP: s.tc ? "true" : "false",
        tcT: (s.tc ? "Hide" : "Show") + " 13 other test cases",
        tcF: () => set({ tc: !s.tc }),
        coO: s.co,
        coP: s.co ? "true" : "false",
        coT: (s.co ? "Hide" : "Show") + " the cash dates and what-ifs",
        coF: () => set({ co: !s.co }),
        caT: "No. " + U(g0.needed) + " is needed before payroll on " + WD(g0.firstBreach) + ".",
        caP:
          "The " +
          U(CS.events[0].cents) +
          " is payroll that is not charged to this award. Eligible staff cost of the award is claimed separately, under Personnel. The grant adds USD 0. " +
          (f.ok ? "The restricted " + U(f.unspent) : "The restricted balance (withheld)") +
          " and the outstanding " +
          U(f.outstanding) +
          " cannot pay unrelated payroll. A reserve of " +
          U(CS.reserve) +
          " has to stay.",
        cas: [
          ch(ca === "now", "As it is", () => set({ ca: "now" })),
          ch(ca === "m2", "What if: M2 money arrives", () => set({ ca: "m2" })),
          ...(f.ok ? [ch(ca === "wrong", "Wrong way: count the grant", () => set({ ca: "wrong" }))] : []),
        ],
        caW:
          ca === "wrong"
            ? "Warning, not a forecast. Counting the grant would show only " +
              U(gw.needed) +
              " needed and hide " +
              U(g0.needed - gw.needed) +
              " of the gap. Payroll would still not be covered."
            : ca === "m2"
              ? "What if " +
                U(pw[1].cents) +
                " for M2 arrived on 10 Feb 2027: it is restricted, so it counts as 0 and " +
                U(gw.needed) +
                " is still needed."
              : "",
        caC: (ca === "now" ? "Cash of PRJ-023" : ca === "m2" ? "What if, cash of PRJ-023" : "Wrong way, cash of PRJ-023") + ", in USD",
        cash,
        rpT,
        cmpN,
        rpP: rvN > 2 ? DIFFS(R, rB) : "",
        rvM: n > 2,
        rvs: R.reports
          .slice(1)
          .map((r) => ch(r.version === rvN, "Version " + r.version, () => set({ rv: r.version, mg: {}, err: {}, wy: "" }))),
        rvN: String(rvN),
        cmp,
        recs,
        rsT,
        rvS: canS,
        rvR,
        svB: "Save version " + svV + " (simulated)",
        apB: "Approve version " + rvN + (ag ? " again" : ""),
        aS: ask("rl", "R. Lindqvist prepares the report.", "rs"),
        aR: ask("mh", "Only M. Haddad can approve it. R. Lindqvist prepared it.", "wy"),
        svGo,
        apGo,
        wy: s.wy,
        setWy: ed("wy"),
        mR: say_("R"),
        cnO: s.cn,
        cnP: s.cn ? "true" : "false",
        cnT: (s.cn ? "Hide" : "Show") + " all versions and exact sources",
        cnF: () => set({ cn: !s.cn }),
        vers: R.reports.map((r) => ({
          a: "Version " + r.version,
          b: WD(r.saved) + ", " + PP[r.by],
          c: apv(r),
          d: RSW(r.version),
          e: G.short(r.fp),
          col: G.reportStatus(R, r.version) === "approved" ? BLU : AMB,
        })),
        srO: !hB,
        srN: hB ? "The sources of version " + rvN + " are kept but not opened, because permission for DOC-0602 is withdrawn." : "",
        srcs: hB
          ? []
          : [
              ...rB.content.sources.map((q) => ({
                a: G.LABEL[q[0]] + ", " + q[0],
                b: q[1] === "r2" ? "Version 2" : "Version 1",
                c: G.DOCS[q[2]] + " (" + q[2] + ")",
              })),
              ...rB.content.obligations.flatMap((o) =>
                o.evidence.map((q) => ({
                  a: TT(o.obligationId),
                  b:
                    "File " +
                    q[1] +
                    ", dated " +
                    WD(q[2]) +
                    (o.returned && o.returned.doc === q[0] ? ". Returned by " + PP[o.returned.by] + " on " + WD(o.returned.on) : ""),
                  c: G.DOCS[q[0]] + " (" + q[0] + ")",
                })),
              ),
              { a: "Award terms and duties", b: "Terms version 2", c: "Schedule version " + rB.content.schedule },
            ],
        srP: hB
          ? ""
          : (nB
              .map(
                ([o, q]) =>
                  TT(o.obligationId) +
                  LATE(o) +
                  (q.k === "missing" ? "Missing in it: " + Cap(q.f) : q.t) +
                  "." +
                  (q.why ? " Reason: " + dot(q.why) : ""),
              )
              .join(" ") || "Missing in it: nothing that is overdue.") +
            " Disputed in it: " +
            rB.content.disputed.map((q) => q[0] + ", " + U(q[1])).join("; ") +
            ". To put right: " +
            [...nB.map(([o, q]) => q.s), ...rB.content.disputed.map((q) => "A. Okafor settles " + q[0] + " by 8 Jan 2027")].join("; ") +
            ". These are internal days and move no due date. The report also holds the budget table and the state of all " +
            G.OBLIGATIONS.length +
            " duties.",
        wdT,
        wdP,
        wdA: !R.withdrawn,
        wdB: R.withdrawn,
        wdGo: () =>
          rec("W", "wd", G.withdraw(R), "started the rehearsal: permission for DOC-0602 is withdrawn.", "", { wx: "", wy: "", mg: {} }),
        aW: ask("ao", "Only A. Okafor, the controller, can choose.", "wd"),
        wds: [
          ["replace", "Use the signed time record DOC-0605"],
          ["leave_out", "Leave the cost out"],
        ].map(([a, b]) => ch((s.wx || R.fix) === a, b, () => set({ wx: a, err: {}, mg: {} }))),
        wxGo,
        mW: say_("W"),
        cpT,
        cpP,
        cpA,
        cpL: !prev.refused,
        cpH: !prev.refused ? (!cur ? "Preview: " : "") + PL(prev.copy.rows.length, "line") + " shown" : "",
        cps: prev.refused ? [] : prev.copy.rows.map((x) => ({ t: x.label, v: U(x.cents) })),
        cpW: prev.refused || !prev.hidden.length ? "" : PL(prev.hidden.length, "line") + " withheld",
        cpH2: prev.refused ? [] : prev.hidden.map((x) => ({ t: x.label + ".", w: x.why, c: AMB })),
        cpX:
          cpA && prev.refused
            ? "Refused. " +
              cRef(prev) +
              (dr.length ? " R. Lindqvist can go on with a shorter list, without " + drW + ". It passes the same check." : "")
            : "",
        cpK: s.who === "rl" && cpA && dr.length > 0,
        cpKt: "Use the shorter list, without " + drW,
        ocs,
        ocL: ocs.length > 0,
        cvO: s.cv,
        cvP: s.cv ? "true" : "false",
        cvT:
          (s.cv ? "Hide" : "Show") +
          (prev.refused ? " the rules for this recipient" : " the " + PL(prev.copy.rows.length, "line") + " and the rules"),
        cvF: () => set({ cv: !s.cv }),
        cs: s.cs,
        setCs: () => set({ cs: !s.cs, mg: {} }),
        ct: s.ct,
        setCt: (e) => set({ ct: e.target.value }),
        ctT,
        cbP,
        cbA,
        cbH,
        cpGo,
        coGo,
        chGo,
        aC: ask(
          aCw,
          { rl: "R. Lindqvist prepares the copy.", mh: "M. Haddad approves the exact copy.", ao: "A. Okafor marks the hand-over." }[aCw],
          "cp",
        ),
        mC: say_("C"),
        clT,
        rdH: PL(co.residual.length, "duty stays", "duties stay") + " open",
        rds: co.residual.map((o) => ({
          t: o.title + ".",
          s: "Due " + WD(o.dueOn) + "." + (o.state === "open" ? "" : " " + obW(o) + "."),
          c: obC(o),
        })),
        xcH: PL(xs.length, "open item"),
        xcs: xs.map((t) => ({ t, c: "var(--control-border)" })),
        ctO: s.cto,
        ctP: s.cto ? "true" : "false",
        ctH: (s.cto ? "Hide" : "Show") + " what the archive holds",
        ctF: () => set({ cto: !s.cto }),
        ctD: kv([
          ["Schedule", "Versions 1 and 2"],
          ["Report versions", R.reports.map((r) => "Version " + r.version + ", " + G.short(r.fp) + ": " + low(RSW(r.version))).join("; ")],
          [
            "Evidence, by number",
            co.docs.map((d) => d.id + (d.included ? (d.returned ? " (returned)" : "") : " (not usable)")).join(", ") +
              ". The files stay in GeFi",
          ],
          ["Recipients", know.map((c) => c.id).join(", ")],
          ["Left out", "Names of staff in the cost files, supplier name, bank reference, notes on disputed costs, evidence files"],
        ]),
        pkP,
        pkA: ps === "waiting",
        akT: "I read the " + PL(co.residual.length, "duty", "duties") + " and " + PL(xs.length, "open item") + " above",
        ak: s.ak,
        setAk: () => set({ ak: !s.ak, err: {}, mg: {} }),
        aP: pkP
          ? ask("ao", "A. Okafor, the controller, prepares the archive.", "cl")
          : ps === "waiting"
            ? ask("mh", "M. Haddad reviews the archive.", "cl")
            : ask(null),
        pkGo,
        paGo,
        mP: say_("P"),
        pkL: pks.length > 0,
        pks,
        emGo: () => {
          set({ emp: false });
          foc("hd1573");
        },
        who: s.who,
        setWho: (e) => {
          if (e.target.value !== s.who) set(Object.assign(F0(), { who: e.target.value }));
        },
        tb: Object.fromEntries(
          Object.entries(TABS).map(([k, t]) => [
            k,
            jp
              ? {
                  h: "Nothing to show",
                  p: "There is nothing here that J. Park can open. Ask A. Okafor, who owns the project, about access.",
                  b: "See the page as J. Park",
                }
              : t,
          ]),
        ),
        back: {
          denied: this.back({ who: "jp" }, "dn1573"),
          ...Object.fromEntries(
            [
              ["next", { who: "rl", cv: true, R: HB(G.START()) }, "cp"],
              ["empty", { emp: true }, "em"],
              ["stale", { who: "mh", cn: true }, "rp"],
              ["rec", { R: G.withdraw(G.START()).S }, "wd"],
            ].map(([k, o, id]) => [k, jp ? this.back({ who: "jp" }, "dn1573") : this.back(o, id + "1573")]),
          ),
        },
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
